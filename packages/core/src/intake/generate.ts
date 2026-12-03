import { createHash } from "node:crypto";
import { z } from "zod";
import { generationConfig } from "@myllabus/config";
import {
  normalizeIntake,
  normalizedSchema,
  vectorModelName,
} from "@myllabus/ai";
import { getDatabase, nearestCourse } from "@myllabus/db";
import {
  admit,
  cachedValue,
  enqueueGeneration,
  getRedis,
} from "@myllabus/queue";
import { cachedEmbedding } from "../cache/embeddings.ts";
import {
  applyPriorKnowledgeSkips,
  priorKnowledgeVectors,
} from "../progress/personalize.ts";
export { cachedEmbedding } from "../cache/embeddings.ts";

export const intakeSchema = z
  .strictObject({
    topic: z.string().trim().min(1).max(200),
    startFromBeginner: z.boolean().default(true),
    priorKnowledge: z.string().trim().min(1).max(2000).optional(),
    steerDirection: z.string().trim().min(1).max(500).optional(),
  })
  .refine((i) => i.startFromBeginner === !i.priorKnowledge, {
    error: "Supply prior knowledge when starting above beginner.",
  });
const hash = (v: string) => createHash("sha256").update(v).digest("hex");
/** sha256 of the normalized (topic, level, steer) tuple (ARCHITECTURE.md section 5.1). */
export function courseCacheKey(
  mode: "live" | "fixture",
  topic: string,
  level: string,
  focus: string,
) {
  return hash(
    [
      mode === "fixture" ? "fixture-v1" : "v1",
      topic.toLowerCase(),
      level,
      focus.toLowerCase(),
    ].join("|"),
  );
}
export function topicText(topic: string, level: string, focus: string | null) {
  return "topic: " + topic + "; level: " + level + "; focus: " + (focus ?? "");
}
export async function submitCourse(
  userId: string,
  input: unknown,
  ip = "unknown",
) {
  const parsed = intakeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "INVALID_INTAKE" } as const;
  const c = generationConfig();
  const data = parsed.data;
  const norm = await cachedValue(
    "intake:v1:" +
      hash(
        JSON.stringify([
          c.GENERATION_MODE,
          c.LLM_PROVIDER,
          c.LLM_MODEL_FAST,
          data,
        ]),
      ),
    normalizedSchema,
    2592000,
    () => normalizeIntake(data, { userId }),
  );
  if (!norm.allowed) return { ok: false, error: "UNSUPPORTED_TOPIC" } as const;
  const level = data.startFromBeginner
    ? "BEGINNER"
    : norm.level === "ADVANCED"
      ? "ADVANCED"
      : "INTERMEDIATE";
  const cacheKey = courseCacheKey(
    c.GENERATION_MODE,
    norm.topic,
    level,
    norm.focus,
  );
  // Embedded outside the transaction, and cached for the worker when this becomes a generation.
  const knowledge = data.priorKnowledge
    ? await priorKnowledgeVectors(data.priorKnowledge, { userId })
    : [];
  const db = getDatabase();
  const where = {
    cacheKey,
    kind: "CANONICAL" as const,
    status: "PUBLISHED" as const,
    deletedAt: null,
  };
  const first = await db.course.findFirst({ where, select: { id: true } });
  const vector = first
    ? null
    : await cachedEmbedding(topicText(norm.topic, level, norm.focus), {
        userId,
      });
  const record = await db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${cacheKey},0))`;
      const exact = await tx.course.findFirst({ where, select: { id: true } });
      const near =
        !exact && vector
          ? await nearestCourse(
              tx,
              vector,
              vectorModelName(),
              level,
              c.SEMANTIC_CACHE_MAX_DISTANCE,
            )
          : undefined;
      const createdAt = new Date();
      const base = {
        userId,
        createdAt,
        minRevealAt: new Date(createdAt.getTime() + c.THEATER_MIN_MS),
        topicRaw: data.topic,
        priorKnowledge: data.priorKnowledge ?? null,
        startFromBeginner: data.startFromBeginner,
        steerDirection: data.steerDirection ?? null,
        cacheKey,
      };
      const courseId = exact?.id ?? near?.id;
      if (courseId) {
        await tx.enrollment.upsert({
          where: { userId_courseId: { userId, courseId } },
          create: { userId, courseId },
          update: {},
        });
        await applyPriorKnowledgeSkips(tx, userId, courseId, knowledge);
        return tx.courseRequest.create({
          data: {
            ...base,
            courseId,
            resolution: exact ? "EXACT_CACHE_HIT" : "SEMANTIC_CACHE_HIT",
            semanticDistance: near?.distance ?? null,
            resolvedAt: createdAt,
          },
        });
      }
      const existing = await tx.generationJob.findFirst({
        where: { cacheKey, status: { in: ["QUEUED", "RUNNING"] } },
      });
      const job =
        existing ??
        (await tx.generationJob.create({
          data: {
            cacheKey,
            topic: norm.topic,
            level,
            steerDirection: norm.focus || null,
          },
        }));
      const request = await tx.courseRequest.create({
        data: {
          ...base,
          generationJobId: job.id,
          resolution: existing ? "JOINED_IN_FLIGHT" : null,
          resolvedAt: existing ? createdAt : null,
        },
      });
      if (!existing) {
        await tx.generationJob.update({
          where: { id: job.id },
          data: { bullmqJobId: "course-generate-" + job.id },
        });
        await admit("gen", userId, ip, job.id);
      }
      return request;
    },
    { isolationLevel: "ReadCommitted" },
  );
  // The worker also dispatches committed QUEUED rows after a process or Redis outage.
  if (record.generationJobId) {
    // The committed request is already accepted. Maintenance retries dispatch every 30 seconds.
    await enqueueGeneration(record.generationJobId).catch(() => undefined);
  }
  return {
    ok: true,
    requestId: record.id,
    minRevealAt: record.minRevealAt.toISOString(),
  } as const;
}
export const requestProgressFields = {
  minRevealAt: true,
  resolution: true,
  course: { select: { id: true, slug: true } },
  generationJob: {
    select: {
      status: true,
      stage: true,
      progressPct: true,
      errorCode: true,
    },
  },
} as const;
export function requestSnapshot(r: {
  minRevealAt: Date;
  resolution: string | null;
  course: { id: string; slug: string } | null;
  generationJob: {
    status: string;
    stage: string | null;
    progressPct: number;
    errorCode: string | null;
  } | null;
}) {
  const ready = r.course && Date.now() >= r.minRevealAt.getTime();
  return {
    minRevealAt: r.minRevealAt.toISOString(),
    status:
      r.resolution === "FAILED" || r.generationJob?.status === "FAILED"
        ? "FAILED"
        : ready
          ? "READY"
          : "WAITING",
    stage: r.generationJob?.stage ?? null,
    pct: r.generationJob?.progressPct ?? (r.course ? 100 : 0),
    error: r.generationJob?.errorCode ?? null,
    ...(ready && r.course
      ? { slug: r.course.slug, courseId: r.course.id }
      : {}),
  };
}
export async function readProgress(userId: string, id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  const row = await getDatabase().courseRequest.findFirst({
    where: { userId, id },
    select: requestProgressFields,
  });
  return row ? requestSnapshot(row) : null;
}
export async function watchRequest(
  userId: string,
  id: string,
  onChange: () => void,
) {
  const row = await getDatabase().courseRequest.findFirst({
    where: { id, userId },
    select: { generationJobId: true },
  });
  if (!row?.generationJobId) return () => undefined;
  const sub = getRedis().duplicate();
  sub.on("message", onChange);
  try {
    await sub.subscribe("progress:" + row.generationJobId);
  } catch (error) {
    sub.disconnect();
    throw error;
  }
  return () => {
    sub.disconnect();
  };
}
