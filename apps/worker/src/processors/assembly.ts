// Database writes of the long-course build (ARCHITECTURE.md section 5.2). Every function is one
// short transaction with no provider calls: the syllabus first, then one lesson per topic, and
// a pause or a finish at the end of each session.
import { getDatabase, indexCourse, indexLesson } from "@myllabus/db";
import type { Prisma } from "@myllabus/db";
import { generationConfig, supportedCourseLessonLimit } from "@myllabus/config";
import type { BuildDiagnostic } from "@myllabus/config";
import { projectPlan, snapshotSchema, vectorModelName } from "@myllabus/ai";
import type { Plan, Quiz, Syllabus } from "@myllabus/ai";
import {
  applyPriorKnowledgeSkips,
  cachedPriorKnowledgeVectors,
  lockLearners,
  planEdges,
  resumeAvailableAt,
  sessionWindow,
  syllabusTopics,
} from "@myllabus/core";
import type { VerifiedSource } from "./sources.ts";

type Tx = Prisma.TransactionClient;
export interface LessonBuild {
  primary: VerifiedSource;
  alternates: VerifiedSource[];
  quiz: Quiz | null;
  summary: string;
  embedding: number[];
  chunks: { text: string; vector: number[] }[];
}
export type PauseReason =
  "SESSION_TIMEOUT" | "PROVIDER_EXHAUSTED" | "BUDGET_EXHAUSTED" | "BUILD_ERROR";

async function lockJob(tx: Tx, id: string) {
  const job = await tx.generationJob.findUniqueOrThrow({ where: { id } });
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${job.cacheKey},0))`;
  return tx.generationJob.findUniqueOrThrow({ where: { id } });
}
async function lockBuild(tx: Tx, courseId: string) {
  await tx.$queryRaw`SELECT course_id FROM course_builds WHERE course_id=${courseId}::uuid FOR UPDATE`;
}

/**
 * Saves the full master syllabus: the canonical course, every module, one PENDING topic per
 * planned lesson and the build row. Requesters are enrolled and their requests point at the
 * course, so the tree opens as soon as the 15-second progress screen ends.
 */
export async function persistSyllabus(
  id: string,
  snapshot: Plan | Syllabus,
  embedding: number[],
) {
  const plan = projectPlan(snapshot);
  const c = generationConfig();
  const db = getDatabase();
  const published = await db.$transaction(
    async (tx) => {
      const job = await lockJob(tx, id);
      const existing = await tx.courseBuild.findUnique({
        where: { generationJobId: id },
      });
      if (existing) return existing;
      if (job.status !== "RUNNING") return null;
      const topics = syllabusTopics(plan);
      const lessonLimit =
        "schemaVersion" in snapshot
          ? Math.min(snapshot.maxTopics, supportedCourseLessonLimit)
          : c.MAX_COURSE_LESSONS;
      if (!topics.length || topics.length > lessonLimit)
        throw new Error("INVALID_PLAN");
      const slug =
        plan.title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .slice(0, 75)
          .replace(/^-|-$/g, "") || "course";
      const course = await tx.course.create({
        data: {
          slug: slug + "-" + id,
          kind: "CANONICAL",
          status: "PUBLISHED",
          publishedAt: new Date(),
          title: plan.title,
          summary: plan.summary,
          topic: job.topic,
          level: job.level,
          steerDirection: job.steerDirection,
          cacheKey: job.cacheKey,
          familyKey: job.familyKey,
          compatibilityKey: job.compatibilityKey,
          ...("schemaVersion" in snapshot
            ? {
                language: snapshot.intent.language,
                validUntil: new Date(snapshot.validUntil),
                prerequisites: snapshot.prerequisites ?? [],
              }
            : {}),
          estimatedMinutes: 0,
        },
      });
      await indexCourse(tx, course.id, embedding, vectorModelName());
      const modules: string[] = [];
      for (const [mi, m] of plan.modules.entries())
        modules.push(
          (
            await tx.module.create({
              data: {
                courseId: course.id,
                position: 1024 * (mi + 1),
                title: m.title,
              },
              select: { id: true },
            })
          ).id,
        );
      await tx.courseBuild.create({
        data: {
          courseId: course.id,
          generationJobId: id,
          ...sessionWindow(
            new Date(0), // The deferred publication trigger anchors this duration to commit.
            c.GENERATION_SESSION_MS,
          ),
          plan: snapshot,
        },
      });
      await tx.courseBuildTopic.createMany({
        data: topics.map((t) => ({
          courseId: course.id,
          moduleId: modules[t.moduleIndex] ?? "",
          moduleIndex: t.moduleIndex,
          lessonIndex: t.lessonIndex,
          position: t.position,
          key: t.key,
          title: t.title.slice(0, 200),
          objectives: t.objectives,
        })),
      });
      const requests = await tx.courseRequest.findMany({
        where: { generationJobId: id },
        select: { userId: true },
      });
      await tx.enrollment.createMany({
        data: requests.map((r) => ({ userId: r.userId, courseId: course.id })),
        skipDuplicates: true,
      });
      await tx.courseRequest.updateMany({
        where: { generationJobId: id },
        data: { courseId: course.id },
      });
      return tx.courseBuild.findUniqueOrThrow({
        where: { courseId: course.id },
      });
    },
    { isolationLevel: "ReadCommitted", timeout: 30000 },
  );
  return published
    ? db.courseBuild.findUniqueOrThrow({
        where: { courseId: published.courseId },
      })
    : null;
}

/** Keeps the stored edges equal to the transitive reduction over the lessons built so far. */
async function syncEdges(tx: Tx, courseId: string, plan: Plan) {
  const ready = await tx.courseBuildTopic.findMany({
    where: { courseId, status: "READY" },
    select: { key: true, lessonId: true },
  });
  const ids = new Map(
    ready.flatMap((t) => (t.lessonId ? [[t.key, t.lessonId] as const] : [])),
  );
  const want = new Map<string, { from: string; to: string }>();
  for (const e of planEdges(plan, new Set(ids.keys()))) {
    const from = ids.get(e.from),
      to = ids.get(e.to);
    if (from && to) want.set(from + ">" + to, { from, to });
  }
  const existing = await tx.skillTreeEdge.findMany({
    where: { courseId },
    select: { fromLessonId: true, toLessonId: true },
  });
  const have = new Set(
    existing.map((e) => e.fromLessonId + ">" + e.toLessonId),
  );
  for (const e of existing)
    if (!want.has(e.fromLessonId + ">" + e.toLessonId))
      await tx.skillTreeEdge.delete({
        where: {
          fromLessonId_toLessonId: {
            fromLessonId: e.fromLessonId,
            toLessonId: e.toLessonId,
          },
        },
      });
  for (const [key, e] of want)
    if (!have.has(key))
      await tx.skillTreeEdge.create({
        data: { courseId, fromLessonId: e.from, toLessonId: e.to },
      });
}

/**
 * Enrolled requesters whose prior-knowledge answers apply to this course. Read before the topic
 * writes, so their learner locks can be taken ahead of the course row.
 */
async function skipRequesters(tx: Tx, courseId: string) {
  const requests = await tx.courseRequest.findMany({
    where: { courseId, priorKnowledge: { not: null } },
    select: { userId: true, priorKnowledge: true },
    distinct: ["userId", "priorKnowledge"],
  });
  if (!requests.length) return [];
  const enrolled = new Set(
    (
      await tx.enrollment.findMany({
        where: { courseId, userId: { in: requests.map((r) => r.userId) } },
        select: { userId: true },
      })
    ).map((e) => e.userId),
  );
  return requests.flatMap((r) =>
    r.priorKnowledge && enrolled.has(r.userId)
      ? [{ userId: r.userId, priorKnowledge: r.priorKnowledge }]
      : [],
  );
}

/**
 * Applies the requesters' prior knowledge to the lessons built so far. The caller already holds
 * their learner locks, so the lock re-taken inside applyPriorKnowledgeSkips never waits.
 */
async function applySkips(
  tx: Tx,
  courseId: string,
  requesters: readonly { userId: string; priorKnowledge: string }[],
) {
  for (const r of requesters) {
    // Statement vectors were cached at intake and warmed before the topic loop.
    const statements = await cachedPriorKnowledgeVectors(r.priorKnowledge);
    if (statements)
      await applyPriorKnowledgeSkips(tx, r.userId, courseId, statements);
  }
}

function quizModelName() {
  const c = generationConfig();
  return c.GENERATION_MODE === "fixture" ? "fixture-v1" : c.LLM_MODEL_FAST;
}

/** Writes one built topic: its lesson, primary and alternates, vectors, edges and skips. */
export async function persistTopicLesson(
  topicId: string,
  plan: Plan,
  built: LessonBuild,
) {
  const db = getDatabase();
  await db.$transaction(
    async (tx) => {
      const topic = await tx.courseBuildTopic.findUniqueOrThrow({
        where: { id: topicId },
      });
      await lockBuild(tx, topic.courseId);
      const current = await tx.courseBuildTopic.findUniqueOrThrow({
        where: { id: topicId },
      });
      if (current.status !== "BUILDING") return;
      // Lock order (packages/core/src/progress/learner-lock.ts): learner advisory locks before
      // anything below touches the courses row (the lesson insert, the estimatedMinutes update,
      // the skips). Progress and note writes take the same locks in the same order. A learner who
      // enrolls while this transaction runs is picked up with the next topic.
      const requesters = await skipRequesters(tx, topic.courseId);
      await lockLearners(
        tx,
        requesters.map((r) => r.userId),
      );
      // A delayed attempt may re-enter after a different topic committed a canonical mirror.
      // Serialize the final resource checks and writes under the same course-build row lock.
      const ids = [built.primary.id, ...built.alternates.map((a) => a.id)];
      const used = [
        ...(await tx.lesson.findMany({
          where: { courseId: topic.courseId, urlCacheId: { in: ids } },
          select: { urlCacheId: true },
        })),
        ...(await tx.lessonAlternate.findMany({
          where: {
            lesson: { courseId: topic.courseId },
            urlCacheId: { in: ids },
          },
          select: { urlCacheId: true },
        })),
      ];
      if (used.length) throw new Error("SOURCE_ASSIGNMENT_CHANGED");
      const s = built.primary;
      const quiz = built.quiz;
      const lesson = await tx.lesson.create({
        data: {
          courseId: topic.courseId,
          moduleId: topic.moduleId,
          position: 1024 * (topic.lessonIndex + 1),
          slug: topic.key,
          title: topic.title,
          summary: built.summary,
          objectives: topic.objectives,
          estimatedMinutes: s.metadata.minutes,
          sourceType: s.sourceType,
          sourceUrl: s.normalizedUrl,
          sourceTitle: s.title,
          sourceAuthor: s.author,
          sourceLicense: s.metadata.license,
          sourceVerifiedAt: s.fetchedAt,
          urlCacheId: s.id,
          youtubeVideoId:
            s.sourceType === "YOUTUBE_VIDEO" ? s.metadata.externalId : null,
          githubRepoFullName:
            s.sourceType === "GITHUB_README" ? s.metadata.externalId : null,
          transcriptOrMarkdown: s.contentMarkdown,
          contentCompleteness: s.contentCompleteness,
          contentHash: s.contentHash,
          contentTokenCount: s.contentTokenCount ?? 0,
          ...(quiz
            ? {
                cachedQuizJson: quiz,
                quizSchemaVersion: 1,
                quizGeneratedAt: new Date(),
                quizModel: quizModelName(),
              }
            : {}),
          chunks: {
            create: built.chunks.map(({ text }, ordinal) => ({
              text,
              ordinal,
              tokenCount: Math.ceil(Buffer.byteLength(text) / 4),
            })),
          },
        },
      });
      await indexLesson(
        tx,
        lesson.id,
        built.embedding,
        vectorModelName(),
        built.chunks.map((chunk) => chunk.vector),
      );
      if (built.alternates.length)
        await tx.lessonAlternate.createMany({
          data: built.alternates.slice(0, 2).map((a, i) => ({
            lessonId: lesson.id,
            rank: i + 1,
            urlCacheId: a.id,
            sourceType: a.sourceType,
            sourceUrl: a.normalizedUrl,
            sourceTitle: a.title,
            sourceAuthor: a.author,
            sourceLicense: a.metadata.license,
            contentCompleteness: a.contentCompleteness,
            estimatedMinutes: a.metadata.minutes,
            youtubeVideoId:
              a.sourceType === "YOUTUBE_VIDEO" ? a.metadata.externalId : null,
            sourceVerifiedAt: a.fetchedAt,
          })),
        });
      await tx.courseBuildTopic.update({
        where: { id: topicId },
        data: {
          status: "READY",
          lessonId: lesson.id,
          alternateShortfall: 2 - built.alternates.length,
          builtAt: new Date(),
        },
      });
      await tx.course.update({
        where: { id: topic.courseId },
        data: { estimatedMinutes: { increment: s.metadata.minutes } },
      });
      await syncEdges(tx, topic.courseId, plan);
      await applySkips(tx, topic.courseId, requesters);
    },
    { isolationLevel: "ReadCommitted", timeout: 30000 },
  );
}

export async function startTopic(topicId: string, session: number) {
  await getDatabase().courseBuildTopic.updateMany({
    where: { id: topicId, status: "PENDING" },
    data: { status: "BUILDING", session },
  });
}

/** No verified source exists for this topic; the rest of the course carries on. */
export async function topicUnavailable(topicId: string) {
  await getDatabase().courseBuildTopic.updateMany({
    where: { id: topicId, status: "BUILDING" },
    data: { status: "UNAVAILABLE", builtAt: new Date() },
  });
}

/**
 * Ends the session cleanly before the first unbuilt topic: built lessons stay playable, the
 * rest return to PENDING, and resume unlocks BUILD_RESUME_DELAY_MS from now.
 */
export async function pauseBuild(
  id: string,
  reason: PauseReason,
  exhaustedProvider: string | null = null,
  diagnostics: readonly BuildDiagnostic[] = [],
) {
  const c = generationConfig();
  const db = getDatabase();
  return db.$transaction(
    async (tx) => {
      const job = await lockJob(tx, id);
      const build = await tx.courseBuild.findUnique({
        where: { generationJobId: id },
      });
      if (build?.status !== "BUILDING" || job.status !== "RUNNING") return null;
      const pausedAt = new Date();
      await tx.courseBuildTopic.updateMany({
        where: { courseId: build.courseId, status: "BUILDING" },
        data: { status: "PENDING" },
      });
      const paused = await tx.courseBuild.update({
        where: { courseId: build.courseId },
        data: {
          status: "PAUSED",
          pauseReason: reason,
          exhaustedProvider:
            reason === "PROVIDER_EXHAUSTED" ? exhaustedProvider : null,
          pausedAt,
          resumeAvailableAt: resumeAvailableAt(
            pausedAt,
            c.BUILD_RESUME_DELAY_MS,
          ),
        },
      });
      await tx.generationJob.update({
        where: { id },
        data: { status: "PAUSED", ...diagnosticFields(diagnostics) },
      });
      return paused;
    },
    { isolationLevel: "ReadCommitted" },
  );
}

/**
 * Closes a build once every topic is READY or UNAVAILABLE. A build with no lesson at all fails
 * as a whole and its empty course is removed, so the cache key is free for a later attempt.
 */
export async function finishBuild(
  id: string,
  failureCode: string,
  diagnostics: readonly BuildDiagnostic[],
) {
  const db = getDatabase();
  return db.$transaction(
    async (tx) => {
      const job = await lockJob(tx, id);
      const build = await tx.courseBuild.findUnique({
        where: { generationJobId: id },
      });
      if (!build || job.status !== "RUNNING") return "skipped" as const;
      const ready = await tx.courseBuildTopic.count({
        where: { courseId: build.courseId, status: "READY" },
      });
      if (!ready) {
        await removeEmptyCourse(
          tx,
          id,
          build.courseId,
          failureCode,
          diagnostics,
        );
        return "failed" as const;
      }
      await syncEdges(
        tx,
        build.courseId,
        projectPlan(snapshotSchema.parse(build.plan)),
      );
      await tx.courseBuild.update({
        where: { courseId: build.courseId },
        data: { status: "COMPLETE", completedAt: new Date() },
      });
      await tx.courseRequest.updateMany({
        where: { generationJobId: id, resolution: null },
        data: {
          courseId: build.courseId,
          resolution: "GENERATED",
          resolvedAt: new Date(),
        },
      });
      await tx.generationJob.update({
        where: { id },
        data: {
          status: "SUCCEEDED",
          stage: "ASSEMBLING",
          courseId: build.courseId,
          finishedAt: new Date(),
          progressPct: 100,
        },
      });
      return "complete" as const;
    },
    { isolationLevel: "ReadCommitted", timeout: 30000 },
  );
}

export function diagnosticFields(dependencies: readonly BuildDiagnostic[]) {
  return dependencies.length
    ? { errorMessage: JSON.stringify({ dependencies }) }
    : {};
}

async function removeEmptyCourse(
  tx: Tx,
  id: string,
  courseId: string,
  code: string,
  diagnostics: readonly BuildDiagnostic[],
) {
  // Learners who joined the empty course through the cache are told it failed too.
  await tx.courseRequest.updateMany({
    where: { courseId, generationJobId: null },
    data: {
      resolution: "FAILED",
      generationJobId: id,
      semanticDistance: null,
      resolvedAt: new Date(),
    },
  });
  await tx.generationJob.update({
    where: { id },
    data: {
      status: "FAILED",
      finishedAt: new Date(),
      errorCode: code,
      ...diagnosticFields(diagnostics),
    },
  });
  await tx.course.delete({ where: { id: courseId } });
}

/**
 * A session that keeps failing after its retries: with lessons built, the build pauses with
 * BUILD_ERROR; with none, the empty course is removed and the job fails. Returns true when
 * the job failed, so the caller refunds the generation.
 */
export async function failBuild(
  id: string,
  code: string,
  diagnostics: readonly BuildDiagnostic[],
) {
  const c = generationConfig();
  const db = getDatabase();
  return db.$transaction(
    async (tx) => {
      const job = await lockJob(tx, id);
      const build = await tx.courseBuild.findUnique({
        where: { generationJobId: id },
      });
      if (!build) return null;
      if (job.status !== "RUNNING" && job.status !== "QUEUED") return false;
      const ready = await tx.courseBuildTopic.count({
        where: { courseId: build.courseId, status: "READY" },
      });
      if (!ready) {
        await removeEmptyCourse(tx, id, build.courseId, code, diagnostics);
        return true;
      }
      const pausedAt = new Date();
      await tx.courseBuildTopic.updateMany({
        where: { courseId: build.courseId, status: "BUILDING" },
        data: { status: "PENDING" },
      });
      await tx.courseBuild.update({
        where: { courseId: build.courseId },
        data: {
          status: "PAUSED",
          pauseReason: "BUILD_ERROR",
          exhaustedProvider: null,
          pausedAt,
          resumeAvailableAt: resumeAvailableAt(
            pausedAt,
            c.BUILD_RESUME_DELAY_MS,
          ),
        },
      });
      await tx.generationJob.update({
        where: { id },
        data: {
          status: "PAUSED",
          errorCode: code,
          ...diagnosticFields(diagnostics),
        },
      });
      return false;
    },
    { isolationLevel: "ReadCommitted" },
  );
}
