import { briefSchema } from "@myllabus/ai";
// Recovery actions behind the fallback banner: the persistent FIFO build queue, promo codes and
// the limited-source continuation. Everything is scoped to the learner's own course request.
import { createHash, timingSafeEqual } from "node:crypto";
import { fallbackConfig, generationConfig } from "@myllabus/config";
import { getDatabase } from "@myllabus/db";
import type { Prisma } from "@myllabus/db";
import { RateLimited } from "@myllabus/queue";
import { AccessError, accessUseCase, admit, hasUnlimitedAccess } from "../courses/access.ts";
import {
  requestProgressFields,
  requestSnapshot,
  submitCourse,
} from "../intake/generate.ts";
import { resumeCourseBuild } from "../build/status.ts";
import { resumeState } from "../build/session.ts";
import { serviceHealth } from "./health.ts";
import { fallbackView } from "./view.ts";
import type { ServiceStatus } from "./view.ts";
import { z } from "zod";

type Db = ReturnType<typeof getDatabase> | Prisma.TransactionClient;
const requestId = z.uuid();

const requestFields = {
  ...requestProgressFields,
  id: true,
  userId: true,
  topicRaw: true,
  startFromBeginner: true,
  priorKnowledge: true,
  steerDirection: true,
  generationJob: {
    select: {
      ...requestProgressFields.generationJob.select,
      id: true,
      limitedSources: true,
      planningBrief: true,
      build: {
        select: {
          courseId: true,
          status: true,
          pauseReason: true,
          exhaustedProvider: true,
          resumeAvailableAt: true,
        },
      },
    },
  },
  queueEntry: true,
} as const;

async function ownRequest(actor: string, raw: string) {
  const parsed = requestId.safeParse(raw);
  if (!parsed.success) throw new AccessError(404, "NOT_FOUND");
  const row = await getDatabase().courseRequest.findFirst({
    where: { id: parsed.data, userId: actor },
    select: requestFields,
  });
  if (!row) throw new AccessError(404, "NOT_FOUND");
  return row;
}
type OwnRequest = Awaited<ReturnType<typeof ownRequest>>;

function viewOf(row: OwnRequest, services: readonly ServiceStatus[]) {
  const snapshot = requestSnapshot(row);
  const build = row.generationJob?.build ?? null;
  return {
    ...fallbackView({
      request: {
        status: snapshot.status as "WAITING" | "READY" | "FAILED",
        error: snapshot.error,
      },
      build,
      services,
    }),
    ...(snapshot.diagnostics ? { diagnostics: snapshot.diagnostics } : {}),
  };
}

/** 1-based place in line: promo entries first, then join order. Null when not waiting. */
export async function queuePosition(
  db: Db,
  entry: { id: string; priority: boolean; status: string },
) {
  if (entry.status !== "WAITING") return null;
  const ahead = await db.buildQueueEntry.count({
    where: {
      status: "WAITING",
      id: { not: entry.id },
      OR: entry.priority
        ? [{ priority: true, id: { lt: entry.id } }]
        : [{ priority: true }, { priority: false, id: { lt: entry.id } }],
    },
  });
  return ahead + 1;
}

async function queueState(
  db: Db,
  entry: {
    id: string;
    priority: boolean;
    status: string;
    startedRequestId: string | null;
    blockedProvider: string | null;
    createdAt: Date;
  } | null,
) {
  if (!entry || entry.status === "CANCELLED") return null;
  return {
    status: entry.status as "WAITING" | "STARTED",
    position: await queuePosition(db, entry),
    waiting: await db.buildQueueEntry.count({ where: { status: "WAITING" } }),
    priority: entry.priority,
    blockedProvider: entry.blockedProvider,
    startedRequestId: entry.startedRequestId,
    joinedAt: entry.createdAt.toISOString(),
  };
}

function contactLinks(topic: string) {
  const f = fallbackConfig();
  const subject = "Myllabus build access";
  const body =
    'Hi, my Myllabus course build for "' +
    topic.slice(0, 120) +
    "\" hit today's limits. Could I get a promo code?";
  return {
    gmail: f.BUILDER_CONTACT_EMAIL
      ? "https://mail.google.com/mail/?" +
        new URLSearchParams({
          view: "cm",
          fs: "1",
          to: f.BUILDER_CONTACT_EMAIL,
          su: subject,
          body,
        }).toString()
      : null,
    linkedin: f.BUILDER_LINKEDIN_URL || null,
    promoEnabled: f.PROMO_CODES.length > 0,
  };
}

/** Everything the fallback banner needs for one request. */
export const requestFallback = accessUseCase(
  async (actor: string, raw: string, ip: string) => {
    await admit("read", actor, ip);
    const row = await ownRequest(actor, raw);
    const services = await serviceHealth();
    const db = getDatabase();
    return {
      ...viewOf(row, services),
      services,
      topic: row.topicRaw,
      limitedSources: row.generationJob?.limitedSources ?? false,
      queue: await queueState(db, row.queueEntry),
      contact: contactLinks(row.topicRaw),
    };
  },
);

/** Option 2: join the persistent FIFO build queue. Re-joining after leaving goes to the back. */
export const joinBuildQueue = accessUseCase(
  async (actor: string, raw: string, ip: string) => {
    await admit("edit", actor, ip);
    const row = await ownRequest(actor, raw);
    const view = viewOf(row, await serviceHealth());
    if (!view.active) throw new AccessError(409, "QUEUE_NOT_NEEDED");
    const db = getDatabase();
    const entry = await db.$transaction(async (tx) => {
      const current = await tx.buildQueueEntry.findUnique({
        where: { courseRequestId: row.id },
      });
      if (current && current.status !== "CANCELLED") return current;
      if (current)
        await tx.buildQueueEntry.delete({ where: { id: current.id } });
      return tx.buildQueueEntry.create({
        data: {
          userId: actor,
          courseRequestId: row.id,
          priority: current?.priority ?? false,
          blockedProvider: view.blockedProvider,
        },
      });
    });
    return queueState(db, entry);
  },
);

export const leaveBuildQueue = accessUseCase(
  async (actor: string, raw: string, ip: string) => {
    await admit("edit", actor, ip);
    const row = await ownRequest(actor, raw);
    await getDatabase().buildQueueEntry.updateMany({
      where: { courseRequestId: row.id, status: "WAITING" },
      data: { status: "CANCELLED" },
    });
    return null;
  },
);

const codeInput = z.strictObject({ code: z.string().trim().min(1).max(64) });
const promoHash = (code: string) =>
  createHash("sha256")
    .update("promo:v1:" + code.toUpperCase())
    .digest("hex");

/**
 * Option 3: redeem a promo code from the builder. A valid code moves the learner's queue entry
 * into the priority lane.
 * Each learner can use a code once; PROMO_CODES may cap total redemptions per code.
 */
export const redeemPromo = accessUseCase(
  async (actor: string, raw: string, input: unknown, ip: string) => {
    await admit("edit", actor, ip);
    const parsed = codeInput.safeParse(input);
    if (!parsed.success) throw new AccessError(422, "INVALID_PROMO");
    const row = await ownRequest(actor, raw);
    const offered = promoHash(parsed.data.code);
    // Compare digests in constant time so response timing reveals nothing about valid codes.
    const match = fallbackConfig().PROMO_CODES.find((c) =>
      timingSafeEqual(Buffer.from(promoHash(c.code)), Buffer.from(offered)),
    );
    if (!match) throw new AccessError(422, "INVALID_PROMO");
    const db = getDatabase();
    const entry = await db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${offered},7))`;
        const used = await tx.promoRedemption.findUnique({
          where: { userId_codeHash: { userId: actor, codeHash: offered } },
        });
        if (used) throw new AccessError(409, "PROMO_USED");
        if (
          match.maxRedemptions !== null &&
          (await tx.promoRedemption.count({ where: { codeHash: offered } })) >=
            match.maxRedemptions
        )
          throw new AccessError(409, "PROMO_EXHAUSTED");
        await tx.promoRedemption.create({
          data: { userId: actor, codeHash: offered },
        });
        const current = await tx.buildQueueEntry.findUnique({
          where: { courseRequestId: row.id },
        });
        if (current?.status === "WAITING")
          return tx.buildQueueEntry.update({
            where: { id: current.id },
            data: { priority: true },
          });
        if (current)
          await tx.buildQueueEntry.delete({ where: { id: current.id } });
        return tx.buildQueueEntry.create({
          data: { userId: actor, courseRequestId: row.id, priority: true },
        });
      },
      { isolationLevel: "ReadCommitted" },
    );
    return queueState(db, entry);
  },
);

/**
 * The "Not recommended" continuation: build now from whichever sources still work. A live job
 * switches to limited sources; a failed request starts a new limited build. Locked while an
 * essential service (LLM, embeddings, PostgreSQL, Redis) fails.
 */
export const continueWithLimitedSources = accessUseCase(
  async (actor: string, raw: string, ip: string) => {
    await admit("edit", actor, ip);
    const row = await ownRequest(actor, raw);
    const view = viewOf(row, await serviceHealth());
    if (view.essentialDown)
      throw new AccessError(423, "ESSENTIAL_SERVICE_DOWN");
    if (!view.active) throw new AccessError(409, "BUILD_HEALTHY");
    const job = row.generationJob;
    if (job && (job.status === "QUEUED" || job.status === "RUNNING")) {
      await getDatabase().generationJob.update({
        where: { id: job.id },
        data: { limitedSources: true },
      });
      return { requestId: row.id };
    }
    if (job?.status === "PAUSED") throw new AccessError(409, "BUILD_PAUSED");
    const result = await submitCourse(actor, intakeOf(row), ip, {
      limitedSources: true,
    });
    if (!result.ok) throw new AccessError(422, result.error);
    return { requestId: result.requestId };
  },
);

function intakeOf(row: OwnRequest) {
  const parsed = briefSchema.safeParse(row.generationJob?.planningBrief);
  const brief = parsed.success ? parsed.data : null;
  return {
    ...(brief
      ? {
          audience: brief.audience,
          scope: brief.scope,
          language: brief.language,
          intendedUse: brief.intendedUse,
          jurisdiction: brief.jurisdiction,
          requestedEdition: brief.requestedEdition,
          entryCapabilityIds: brief.entryCapabilityIds,
          ...(brief.asOf !== new Date().toISOString().slice(0, 10)
            ? { asOf: brief.asOf }
            : {}),
        }
      : {}),
    topic: row.topicRaw,
    startFromBeginner: row.startFromBeginner,
    // A brief without a study budget was planned as Deep Mastery (or before course types existed).
    courseType: brief?.studyBudget?.courseType ?? "DEEP_MASTERY",
    ...(row.priorKnowledge ? { priorKnowledge: row.priorKnowledge } : {}),
    ...(row.steerDirection ? { steerDirection: row.steerDirection } : {}),
  };
}

const failing = (s: ServiceStatus) =>
  s.state === "error" || s.state === "down" || s.state === "exhausted";

/**
 * Maintenance tick: once no essential service fails, start the oldest waiting builds whose
 * blocking provider has reset, at most BUILD_QUEUE_DISPATCH_PER_TICK per call.
 */
export async function dispatchBuildQueue() {
  const services = await serviceHealth();
  if (services.some((s) => s.essential && failing(s))) return 0;
  const blocked = new Set(services.filter(failing).map((s) => s.service));
  const db = getDatabase();
  const limit = generationConfig().BUILD_QUEUE_DISPATCH_PER_TICK;
  const entries = await db.buildQueueEntry.findMany({
    where: { status: "WAITING" },
    orderBy: [{ priority: "desc" }, { id: "asc" }],
    take: 50,
    include: { courseRequest: { select: requestFields } },
  });
  let started = 0;
  for (const entry of entries) {
    if (started >= limit) break;
    if (entry.blockedProvider && blocked.has(entry.blockedProvider)) continue;
    const startedRequestId = await startQueued(entry);
    if (startedRequestId === undefined) continue;
    await db.buildQueueEntry.updateMany({
      where: { id: entry.id, status: "WAITING" },
      data:
        startedRequestId === null
          ? { status: "CANCELLED" }
          : { status: "STARTED", startedAt: new Date(), startedRequestId },
    });
    if (startedRequestId !== null) started++;
  }
  return started;
}

/** The request that now carries the build, null to drop the entry, undefined to keep waiting. */
async function startQueued(entry: {
  userId: string;
  courseRequest: OwnRequest;
}): Promise<string | null | undefined> {
  const request = entry.courseRequest;
  const job = request.generationJob;
  if (job && (job.status === "QUEUED" || job.status === "RUNNING"))
    return request.id;
  if (job?.status === "PAUSED" && job.build) {
    if (!resumeState(job.build, new Date(), await hasUnlimitedAccess(entry.userId)).canResume)
      return undefined;
    const resumed = await resumeCourseBuild(
      entry.userId,
      job.build.courseId,
      "queue:" + entry.userId,
    );
    return resumed.ok ? request.id : undefined;
  }
  if (requestSnapshot(request).status !== "FAILED") return request.id;
  try {
    // Queue starts keep the learner limit, but not the IP limit of whichever IP they joined from.
    const result = await submitCourse(
      entry.userId,
      intakeOf(request),
      "queue:" + entry.userId,
    );
    return result.ok ? result.requestId : null;
  } catch (error) {
    if (error instanceof RateLimited || (error instanceof AccessError && error.message === "NO_COURSE_CREDITS"))
      return undefined;
    throw error;
  }
}
