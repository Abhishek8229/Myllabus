import { getDatabase, indexCourse, indexLesson } from "@myllabus/db";
import { generationConfig } from "@myllabus/config";
import { vectorModelName } from "@myllabus/ai";
import type { Plan, Quiz } from "@myllabus/ai";
import {
  applyPriorKnowledgeSkips,
  cachedPriorKnowledgeVectors,
  planEdges,
} from "@myllabus/core";
import type { VerifiedSource } from "./sources.ts";
export interface Assignment {
  source: VerifiedSource;
  quiz: Quiz | null;
  summary: string;
  embedding: number[];
  chunks: { text: string; vector: number[] }[];
}
export async function assemble(
  id: string,
  plan: Plan,
  assignments: Map<string, Assignment>,
  embedding: number[],
) {
  const db = getDatabase();
  const entries = plan.modules.flatMap((m) => m.lessons);
  if (assignments.size < 5 || assignments.size < 0.7 * entries.length)
    throw new Error("NO_VERIFIED_SOURCES");
  const edges = planEdges(plan, new Set(assignments.keys()));
  await db.$transaction(
    async (tx) => {
      const job = await tx.generationJob.findUniqueOrThrow({ where: { id } });
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${job.cacheKey},0))`;
      const current = await tx.generationJob.findUniqueOrThrow({
        where: { id },
      });
      if (current.status !== "RUNNING") return;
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
          estimatedMinutes: [...assignments.values()].reduce(
            (sum, a) => sum + a.source.metadata.minutes,
            0,
          ),
        },
      });
      await indexCourse(tx, course.id, embedding, vectorModelName());
      const ids = new Map<string, string>();
      for (const [mi, m] of plan.modules.entries()) {
        if (!m.lessons.some((l) => assignments.has(l.key))) continue;
        const module = await tx.module.create({
          data: {
            courseId: course.id,
            position: 1024 * (mi + 1),
            title: m.title,
          },
        });
        for (const [li, l] of m.lessons.entries()) {
          const a = assignments.get(l.key);
          if (!a) continue;
          const s = a.source;
          const quiz = a.quiz;
          const lesson = await tx.lesson.create({
            data: {
              courseId: course.id,
              moduleId: module.id,
              position: 1024 * (li + 1),
              slug: l.key,
              title: l.title,
              summary: a.summary,
              objectives: l.objectives,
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
                create: a.chunks.map(({ text }, ordinal) => ({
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
            a.embedding,
            vectorModelName(),
            a.chunks.map((chunk) => chunk.vector),
          );
          ids.set(l.key, lesson.id);
        }
      }
      for (const e of edges) {
        const from = ids.get(e.from),
          to = ids.get(e.to);
        if (from && to)
          await tx.skillTreeEdge.create({
            data: { courseId: course.id, fromLessonId: from, toLessonId: to },
          });
      }
      const requests = await tx.courseRequest.findMany({
        where: { generationJobId: id },
        select: { userId: true, priorKnowledge: true },
      });
      await tx.enrollment.createMany({
        data: requests.map((r) => ({ userId: r.userId, courseId: course.id })),
        skipDuplicates: true,
      });
      // Statement vectors were cached at intake and warmed before this transaction.
      for (const r of requests) {
        if (!r.priorKnowledge) continue;
        const statements = await cachedPriorKnowledgeVectors(r.priorKnowledge);
        if (statements)
          await applyPriorKnowledgeSkips(tx, r.userId, course.id, statements);
      }
      await tx.courseRequest.updateMany({
        where: { generationJobId: id, resolution: null },
        data: {
          courseId: course.id,
          resolution: "GENERATED",
          resolvedAt: new Date(),
        },
      });
      await tx.courseRequest.updateMany({
        where: { generationJobId: id, resolution: "JOINED_IN_FLIGHT" },
        data: { courseId: course.id },
      });
      await tx.generationJob.update({
        where: { id },
        data: {
          status: "SUCCEEDED",
          stage: "ASSEMBLING",
          courseId: course.id,
          finishedAt: new Date(),
          progressPct: 100,
        },
      });
    },
    { isolationLevel: "ReadCommitted", timeout: 30000 },
  );
}
function quizModelName() {
  const c = generationConfig();
  return c.GENERATION_MODE === "fixture" ? "fixture-v1" : c.LLM_MODEL_FAST;
}
