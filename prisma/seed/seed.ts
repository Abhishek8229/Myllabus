// Idempotent starter catalog. Each course is identified by its slug: an existing slug is never
// rewritten, so re-running the seed cannot clobber learner progress or a course a real
// generation produced. A course is also skipped when a live canonical course already serves its
// cache key. Running the seed again only refreshes vectors that belong to a different embedding
// model, for example after switching GENERATION_MODE from fixture to live.
import { generationConfig } from "@myllabus/config";
import type { Quiz } from "@myllabus/ai";
import {
  embedTexts,
  quizSchema,
  rejectLinks,
  vectorModelName,
  verifyQuiz,
} from "@myllabus/ai";
import { courseCacheKey, topicText } from "@myllabus/core";
import { getDatabase, indexCourse, indexLesson } from "@myllabus/db";
import { contentIdentity, normalizeUrl, repoName } from "@myllabus/ingest";
import type { SeedCourse, SeedLesson, SeedQuestion } from "./courses.ts";
import { retrievedAt, seedCourses } from "./courses.ts";

type Database = ReturnType<typeof getDatabase>;
export type SeedAction = "created" | "reindexed" | "unchanged" | "taken";
export interface SeedResult {
  slug: string;
  action: SeedAction;
  /** Why vectors are missing, when they could not be computed. */
  warning?: string;
}

const choiceIds = ["a", "b", "c", "d"] as const;

/** Builds a QuizV1 with the answer in a different position for each question. */
export function buildQuiz(questions: readonly SeedQuestion[]): Quiz {
  return quizSchema.parse({
    version: 1,
    questions: questions.map(([prompt, answer, distractors, evidence], i) => {
      const texts = [...distractors];
      texts.splice(i % 4, 0, answer);
      return {
        id: "q" + String(i + 1),
        prompt,
        choices: texts.map((text, n) => ({ id: choiceIds[n], text })),
        correctChoiceId: choiceIds[i % 4],
        explanation: evidence,
        evidence,
        sourceRef: { chunkOrdinal: 0 },
      };
    }),
  });
}

export const lessonText = (lesson: SeedLesson) => lesson.excerpt.join("\n\n");

function kahnOrdered(keys: string[], edges: readonly [string, string][]) {
  const indegree = new Map(keys.map((k) => [k, 0]));
  for (const [, to] of edges) indegree.set(to, (indegree.get(to) ?? 0) + 1);
  const ready = keys.filter((k) => indegree.get(k) === 0);
  let seen = 0;
  while (ready.length) {
    const key = ready.pop();
    seen++;
    for (const [from, to] of edges)
      if (from === key) {
        const left = (indegree.get(to) ?? 0) - 1;
        indegree.set(to, left);
        if (left === 0) ready.push(to);
      }
  }
  return seen === keys.length;
}

/**
 * Checks a seed course against the invariants a generated course must meet. Throws with the
 * first problem found, so a bad edit to courses.ts can never reach a database.
 */
export function validateSeedCourse(course: SeedCourse) {
  const fail = (message: string) => {
    throw new Error(course.slug + ": " + message);
  };
  const lessons = course.modules.flatMap((m) => m.lessons);
  const keys = lessons.map((l) => l.key);
  if (lessons.length < 5 || lessons.length > 40) fail("needs 5 to 40 lessons");
  if (new Set(keys).size !== keys.length) fail("duplicate lesson key");
  if (new Set(lessons.map((l) => l.source.url)).size !== lessons.length)
    fail("a source is used twice");
  for (const [from, to] of course.edges)
    if (from === to || !keys.includes(from) || !keys.includes(to))
      fail("invalid edge " + from + ">" + to);
  if (!kahnOrdered(keys, course.edges)) fail("prerequisites contain a cycle");
  rejectLinks({
    title: course.title,
    summary: course.summary,
    modules: course.modules.map((m) => m.title),
  });
  for (const lesson of lessons) {
    const where = lesson.key + ": ";
    if (!/^[a-z0-9-]{1,50}$/.test(lesson.key)) fail(where + "invalid key");
    const { url, type, externalId } = lesson.source;
    if (normalizeUrl(url) !== url) fail(where + "URL is not canonical https");
    if (type === "YOUTUBE_VIDEO") {
      if (
        !externalId ||
        !/^[a-zA-Z0-9_-]{11}$/.test(externalId) ||
        url !== "https://www.youtube.com/watch?v=" + externalId
      )
        fail(where + "video URL and id disagree");
    } else if (type === "GITHUB_README") {
      if (
        !externalId ||
        !repoName.test(externalId) ||
        url !== "https://github.com/" + externalId
      )
        fail(where + "repository URL and owner/repo disagree");
    } else if (
      /(^|\.)(youtube\.com|youtu\.be|github\.com)$/.test(new URL(url).hostname)
    )
      fail(where + "article points at a video or repository host");
    if (
      lesson.minutes < 1 ||
      (type === "YOUTUBE_VIDEO" && (lesson.minutes < 3 || lesson.minutes > 60))
    )
      fail(where + "implausible duration");
    rejectLinks({
      title: lesson.title,
      summary: lesson.summary,
      objectives: lesson.objectives,
    });
    if (lesson.completeness === "FULL_TEXT") {
      if (!lesson.quiz) fail(where + "full-text lessons need a quiz");
      // The same verifier that guards generated quizzes before the study room serves them.
      const quiz = buildQuiz(lesson.quiz ?? []);
      verifyQuiz(quiz, lessonText(lesson));
      rejectLinks(quiz);
    } else if (lesson.quiz)
      fail(where + "metadata-only lessons cannot have a quiz");
  }
}

/** The text each vector is computed from, matching the worker's choices. */
function embeddingInputs(course: SeedCourse) {
  const lessons = course.modules.flatMap((m) => m.lessons);
  return [
    topicText(course.topic, course.level, null),
    ...lessons.map((l) => [l.title, ...l.objectives].join("\n")),
    ...lessons.map(lessonText),
  ];
}

async function embedCourse(course: SeedCourse) {
  const inputs = embeddingInputs(course);
  try {
    const vectors: number[][] = [];
    for (let i = 0; i < inputs.length; i += 96)
      vectors.push(...(await embedTexts(inputs.slice(i, i + 96), {})));
    const count = course.modules.flatMap((m) => m.lessons).length;
    const [topic] = vectors;
    if (!topic) throw new Error("MISSING_EMBEDDING");
    return {
      topic,
      lessons: vectors.slice(1, 1 + count),
      chunks: vectors.slice(1 + count),
    };
  } catch (error) {
    return error instanceof Error ? error.message : "EMBEDDING_FAILED";
  }
}
type Vectors = Exclude<Awaited<ReturnType<typeof embedCourse>>, string>;

async function writeVectors(
  tx: Parameters<Parameters<Database["$transaction"]>[0]>[0],
  courseId: string,
  vectors: Vectors,
  course: SeedCourse,
) {
  const model = vectorModelName();
  await indexCourse(tx, courseId, vectors.topic, model);
  const rows = await tx.lesson.findMany({
    where: { courseId },
    select: { id: true, slug: true },
  });
  const lessons = course.modules.flatMap((m) => m.lessons);
  for (const [i, lesson] of lessons.entries()) {
    const row = rows.find((r) => r.slug === lesson.key);
    const embedding = vectors.lessons[i];
    const chunk = vectors.chunks[i];
    if (!row || !embedding || !chunk) throw new Error("Seed lesson mismatch");
    await indexLesson(tx, row.id, embedding, model, [chunk]);
  }
}

async function seedCourse(
  db: Database,
  course: SeedCourse,
  publishedAt: Date,
): Promise<SeedResult> {
  const model = vectorModelName();
  const existing = await db.course.findUnique({
    where: { slug: course.slug },
    select: { id: true, embeddingModel: true },
  });
  if (existing?.embeddingModel === model)
    return { slug: course.slug, action: "unchanged" };
  const vectors = await embedCourse(course);
  const warning = typeof vectors === "string" ? vectors : undefined;
  if (existing) {
    if (typeof vectors === "string")
      return { slug: course.slug, action: "unchanged", warning: vectors };
    // The cache key depends on GENERATION_MODE, so move it with the vectors when it is free.
    const key = courseCacheKey(
      generationConfig().GENERATION_MODE,
      course.topic,
      course.level,
      "",
    );
    await db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key},0))`;
        const holder = await tx.course.findFirst({
          where: {
            cacheKey: key,
            kind: "CANONICAL",
            status: { not: "ARCHIVED" },
            deletedAt: null,
          },
          select: { id: true },
        });
        if (!holder)
          await tx.course.update({
            where: { id: existing.id },
            data: { cacheKey: key },
          });
        await writeVectors(tx, existing.id, vectors, course);
      },
      { isolationLevel: "ReadCommitted", timeout: 30_000 },
    );
    return { slug: course.slug, action: "reindexed" };
  }
  const cacheKey = courseCacheKey(
    generationConfig().GENERATION_MODE,
    course.topic,
    course.level,
    "",
  );
  const lessons = course.modules.flatMap((m) => m.lessons);
  const action = await db.$transaction(
    async (tx): Promise<SeedAction> => {
      // The same lock intake and assembly take, so a seed never races a generation.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${cacheKey},0))`;
      if (
        await tx.course.findUnique({
          where: { slug: course.slug },
          select: { id: true },
        })
      )
        return "unchanged";
      const live = await tx.course.findFirst({
        where: {
          cacheKey,
          kind: "CANONICAL",
          status: { not: "ARCHIVED" },
          deletedAt: null,
        },
        select: { id: true },
      });
      if (live) return "taken";
      const created = await tx.course.create({
        data: {
          slug: course.slug,
          kind: "CANONICAL",
          status: "PUBLISHED",
          visibility: "PUBLIC",
          publishedAt,
          title: course.title,
          summary: course.summary,
          topic: course.topic,
          level: course.level,
          tags: course.tags,
          cacheKey,
          estimatedMinutes: lessons.reduce((n, l) => n + l.minutes, 0),
        },
        select: { id: true },
      });
      const ids = new Map<string, string>();
      for (const [mi, module] of course.modules.entries()) {
        const { id: moduleId } = await tx.module.create({
          data: {
            courseId: created.id,
            position: 1024 * (mi + 1),
            title: module.title,
          },
          select: { id: true },
        });
        for (const [li, lesson] of module.lessons.entries()) {
          const text = lessonText(lesson);
          const { source } = lesson;
          const quiz = lesson.quiz ? buildQuiz(lesson.quiz) : null;
          const row = await tx.lesson.create({
            data: {
              courseId: created.id,
              moduleId,
              position: 1024 * (li + 1),
              slug: lesson.key,
              title: lesson.title,
              summary: lesson.summary,
              objectives: lesson.objectives,
              estimatedMinutes: lesson.minutes,
              sourceType: source.type,
              sourceUrl: source.url,
              sourceTitle: source.title,
              sourceAuthor: source.author,
              sourceLicense: source.license,
              sourceVerifiedAt: new Date(retrievedAt),
              youtubeVideoId:
                source.type === "YOUTUBE_VIDEO"
                  ? (source.externalId ?? null)
                  : null,
              githubRepoFullName:
                source.type === "GITHUB_README"
                  ? (source.externalId ?? null)
                  : null,
              transcriptOrMarkdown: text,
              contentCompleteness: lesson.completeness,
              contentHash: contentIdentity({
                text,
                completeness: lesson.completeness,
              }).hash,
              contentTokenCount: Math.ceil(Buffer.byteLength(text) / 4),
              ...(quiz
                ? {
                    cachedQuizJson: quiz,
                    quizSchemaVersion: 1,
                    quizModel: "seed-v1",
                    quizGeneratedAt: new Date(retrievedAt),
                  }
                : {}),
              chunks: {
                create: {
                  ordinal: 0,
                  text,
                  tokenCount: Math.ceil(Buffer.byteLength(text) / 4),
                },
              },
            },
            select: { id: true },
          });
          ids.set(lesson.key, row.id);
        }
      }
      // The x_skill_tree_edges_prevent_cycle trigger checks these again.
      await tx.skillTreeEdge.createMany({
        data: course.edges.map(([from, to]) => ({
          courseId: created.id,
          fromLessonId: ids.get(from) ?? "",
          toLessonId: ids.get(to) ?? "",
        })),
      });
      if (typeof vectors !== "string")
        await writeVectors(tx, created.id, vectors, course);
      return "created";
    },
    { isolationLevel: "ReadCommitted", timeout: 30_000 },
  );
  return {
    slug: course.slug,
    action,
    ...(warning && action === "created" ? { warning } : {}),
  };
}

/** Seeds the starter catalog. Safe to run any number of times. */
export async function seedDatabase(
  db: Database = getDatabase(),
  now = new Date(),
) {
  for (const course of seedCourses) validateSeedCourse(course);
  const results: SeedResult[] = [];
  for (const [i, course] of seedCourses.entries())
    // One hour apart, newest first, so the trending and new orderings are stable.
    results.push(
      await seedCourse(db, course, new Date(now.getTime() - i * 3_600_000)),
    );
  return results;
}
