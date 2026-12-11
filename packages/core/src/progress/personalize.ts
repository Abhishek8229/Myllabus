// Applies "What Have You Learned So Far?" to an enrollment (ARCHITECTURE.md section 5.1).
// Statement vectors are computed before any transaction, because embedding is a provider call.
// Inside the transaction, lessons whose embedding is within PRIOR_KNOWLEDGE_SKIP_MAX_DISTANCE
// of a statement are marked SKIPPED with PRIOR_KNOWLEDGE_MATCH. Lessons the learner has already
// touched, including skips they undid, are never changed, so applying twice is harmless.
import { generationConfig } from "@myllabus/config";
import { lessonEmbeddings } from "@myllabus/db";
import type { Prisma } from "@myllabus/db";
import { vectorModelName } from "@myllabus/ai";
import type { Context } from "@myllabus/ai";
import { cachedEmbeddings, peekEmbeddings } from "../cache/embeddings.ts";
import { enrollmentCompletion } from "./lessons.ts";
import { lockLearners } from "./learner-lock.ts";
import { matchPriorKnowledge, splitPriorKnowledge } from "./prior-knowledge.ts";

/** Statement vectors for a prior-knowledge answer, embedded in one batch when not cached. */
export async function priorKnowledgeVectors(text: string, ctx: Context) {
  return cachedEmbeddings(splitPriorKnowledge(text), ctx);
}

/**
 * The same vectors from the cache only, or null when any is missing. Safe inside a
 * transaction: it reads Redis and never calls a provider.
 */
export async function cachedPriorKnowledgeVectors(text: string) {
  const found = await peekEmbeddings(splitPriorKnowledge(text));
  return found.every((v) => v !== null) ? found : null;
}

/** Marks matching lessons as known. The learner must already be enrolled in the course. */
export async function applyPriorKnowledgeSkips(
  tx: Prisma.TransactionClient,
  userId: string,
  courseId: string,
  statements: readonly (readonly number[])[],
) {
  if (!statements.length) return [];
  const lessons = await lessonEmbeddings(tx, courseId, vectorModelName());
  const matches = matchPriorKnowledge(
    lessons,
    statements,
    generationConfig().PRIOR_KNOWLEDGE_SKIP_MAX_DISTANCE,
  );
  if (!matches.length) return [];
  // Serialize with the learner's other progress and streak writes. Callers that touch the course
  // row in the same transaction take this lock first (./learner-lock.ts); taking it again here
  // is a no-op for them and keeps standalone callers safe.
  await lockLearners(tx, [userId]);
  const now = new Date();
  const created = await tx.lessonProgress.createManyAndReturn({
    data: matches.map((m) => ({
      userId,
      courseId,
      lessonId: m.lessonId,
      status: "SKIPPED" as const,
      skipReason: "PRIOR_KNOWLEDGE_MATCH" as const,
      startedAt: now,
    })),
    skipDuplicates: true,
    select: { lessonId: true },
  });
  if (created.length) await enrollmentCompletion(tx, userId, courseId, now);
  return created.map((row) => row.lessonId);
}
