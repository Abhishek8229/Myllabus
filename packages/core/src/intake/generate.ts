import { createHash } from "node:crypto";
import { z } from "zod";
import { generationConfig } from "@myllabus/config";
import {
  briefSchema,
  contractVersion,
  normalizeIntake,
  normalizedSchema,
  vectorModelName,
} from "@myllabus/ai";
import { getDatabase, nearestCourse } from "@myllabus/db";
import {
  admit,
  cachedValue,
  enqueueGeneration,
  generationJobId,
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
    audience: briefSchema.shape.audience.optional(),
    language: z
      .string()
      .trim()
      .toLowerCase()
      .pipe(briefSchema.shape.language)
      .optional(),
    jurisdiction: briefSchema.shape.jurisdiction.optional(),
    requestedEdition: briefSchema.shape.requestedEdition.optional(),
    scope: briefSchema.shape.scope.optional(),
    intendedUse: briefSchema.shape.intendedUse.optional(),
    asOf: briefSchema.shape.asOf
      .refine(
        (day) => day <= new Date().toISOString().slice(0, 10),
        "The as-of date must be today or earlier",
      )
      .optional(),
    entryCapabilityIds: briefSchema.shape.entryCapabilityIds.optional(),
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
export interface SubmitOptions {
  /** Discovery skips providers that are failing or capped ("Continue with limited sources"). */
  limitedSources?: boolean;
  /** False for promo-unlocked queue starts, which do not use the learner's daily generations. */
  chargeQuota?: boolean;
}
export async function submitCourse(
  userId: string,
  input: unknown,
  ip = "unknown",
  options: SubmitOptions = {},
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
  const brief = briefSchema.parse({
    subject: norm.topic,
    audience: data.audience ?? level,
    intendedUse: data.intendedUse ?? (norm.focus || "general study"),
    scope: data.scope ?? "survey",
    language: data.language ?? "en",
    jurisdiction: data.jurisdiction ?? null,
    requestedEdition:
      data.requestedEdition ??
      /\b(?:version|edition|v)\s*(\d+(?:\.\d+)*)\b/i.exec(data.topic)?.[1] ??
      /\b(?:postgres(?:ql)?|react|python|rust|typescript|kubernetes|wcag|node(?:\.js)?)\s+(\d+(?:\.\d+)*)\b/i.exec(
        data.topic,
      )?.[1] ??
      null,
    asOf: data.asOf ?? new Date().toISOString().slice(0, 10),
    maxTopics: c.COURSE_MAX_TOPICS,
    entryCapabilityIds: [...new Set(data.entryCapabilityIds)].sort(),
  });
  const compatibilityKey = hash(
    JSON.stringify([
      contractVersion,
      c.GENERATION_MODE,
      brief.language,
      brief.jurisdiction?.toLowerCase(),
      brief.requestedEdition?.toLowerCase(),
      brief.scope.toLowerCase(),
      brief.audience.toLowerCase(),
      brief.intendedUse.toLowerCase(),
      data.asOf,
      brief.entryCapabilityIds,
      brief.maxTopics,
    ]),
  );
  const seedCompatible =
    !data.asOf &&
    brief.language === "en" &&
    !brief.jurisdiction &&
    !brief.requestedEdition &&
    brief.scope === "survey" &&
    brief.audience === level &&
    brief.intendedUse === "general study" &&
    !brief.entryCapabilityIds.length &&
    brief.maxTopics >= 5;
  const legacyKey = courseCacheKey(
    c.GENERATION_MODE,
    norm.topic,
    level,
    norm.focus,
  );
  const familyKey = hash(legacyKey + compatibilityKey);
  const seedCutoff = new Date(Date.now() - 90 * 86400000);
  // Embedded outside the transaction, and cached for the worker when this becomes a generation.
  const knowledge = data.priorKnowledge
    ? await priorKnowledgeVectors(data.priorKnowledge, { userId })
    : [];
  const db = getDatabase();
  const freshCourses = () => ({
    OR: [
      { familyKey, compatibilityKey, validUntil: { gt: new Date() } },
      ...(seedCompatible
        ? [
            {
              cacheKey: legacyKey,
              slug: { startsWith: "seed-" },
              createdAt: { gt: seedCutoff },
              familyKey: null,
            },
          ]
        : []),
    ],
    kind: "CANONICAL" as const,
    status: "PUBLISHED" as const,
    deletedAt: null,
  });
  const first = await db.course.findFirst({
    where: freshCourses(),
    select: { id: true },
  });
  const vector = first
    ? null
    : await cachedEmbedding(topicText(norm.topic, level, norm.focus), {
        userId,
      });
  const record = await db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${familyKey},0))`;
      const exact = await tx.course.findFirst({
        where: freshCourses(),
        select: { id: true, cacheKey: true },
      });
      const previous = exact
        ? null
        : await tx.course.findFirst({
            where: { familyKey, status: "PUBLISHED", deletedAt: null },
            orderBy: { createdAt: "desc" },
            select: { id: true },
          });
      const cacheKey =
        exact?.cacheKey ??
        (previous ? hash(familyKey + previous.id) : familyKey);
      const near =
        !exact && !previous && vector
          ? await nearestCourse(
              tx,
              vector,
              vectorModelName(),
              level,
              c.SEMANTIC_CACHE_MAX_DISTANCE,
              {
                compatibilityKey,
                language: brief.language,
                seedCompatible,
                seedCutoff,
              },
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
            planningBrief: brief,
            familyKey,
            compatibilityKey,
            topic: norm.topic,
            level,
            steerDirection: norm.focus || null,
            limitedSources: options.limitedSources ?? false,
          },
        }));
      if (existing && options.limitedSources && !existing.limitedSources)
        await tx.generationJob.update({
          where: { id: existing.id },
          data: { limitedSources: true },
        });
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
          data: { bullmqJobId: generationJobId(job.id) },
        });
        if (options.chargeQuota !== false)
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
