// Offline catalog. Published curricula stay pinned by slug and can gain verified supplements.
import { courseLessonLimit, generationConfig } from "@myllabus/config";
import type { Quiz } from "@myllabus/ai";
import {
  boundedText,
  coursePrerequisitesSchema,
  quizSchema,
  rejectLinks,
  verifyQuiz,
} from "@myllabus/ai";
import { courseCacheKey, curatedArtifactModel } from "@myllabus/core";
import type { getDatabase, Prisma } from "@myllabus/db";
import { contentIdentity, normalizeUrl, repoName } from "@myllabus/ingest";
import type {
  SeedAlternate,
  SeedCourse,
  SeedLesson,
  SeedQuestion,
} from "./courses.ts";

type Database = ReturnType<typeof getDatabase>;
export type SeedAction =
  "created" | "supplemented" | "promoted" | "unchanged" | "taken";
export interface SeedResult {
  slug: string;
  action: SeedAction;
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

export const lessonText = (lesson: SeedLesson) =>
  lesson.studyNotes ?? lesson.excerpt.join("\n\n");

function studyChunks(text: string, quiz: Quiz) {
  // QuizV1 expects evidence at ordinal zero. Store the review as a single evidence chunk.
  const chunks = [quiz.questions.map(({ evidence }) => evidence).join("\n")];
  for (let remaining = text; remaining;) {
    const snippet = boundedText(remaining, 420);
    const separator = Math.max(
      snippet.lastIndexOf("\n"),
      snippet.lastIndexOf(" "),
    );
    const chunk =
      snippet.length < remaining.length && separator > snippet.length / 2
        ? snippet.slice(0, separator)
        : snippet;
    chunks.push(chunk);
    remaining = remaining.slice(chunk.length).trimStart();
  }
  return chunks;
}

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
  const main = course.modules.flatMap((m) => m.lessons);
  const lessons = [
    ...main,
    ...(course.readings ?? []).map(({ lesson }) => lesson),
  ];
  const keys = main.map((l) => l.key);
  if (main.length < 5) fail("needs at least five main lessons");
  const maxLessons = courseLessonLimit();
  if (lessons.length > maxLessons)
    fail(`exceeds the configured limit of ${maxLessons} lessons`);
  if (new Set(lessons.map((l) => l.key)).size !== lessons.length)
    fail("duplicate lesson key");
  if (new Set(lessons.map((l) => l.source.url)).size !== lessons.length)
    fail("a source is used twice");
  for (const [from, to] of course.edges)
    if (from === to || !keys.includes(from) || !keys.includes(to))
      fail("invalid edge " + from + ">" + to);
  if (!kahnOrdered(keys, course.edges)) fail("prerequisites contain a cycle");
  rejectLinks({
    title: course.title,
    summary: course.summary,
    prerequisites: coursePrerequisitesSchema.parse(course.prerequisites),
    modules: course.modules.map((m) => m.title),
  });
  for (const lesson of lessons) {
    const where = lesson.key + ": ";
    if (!/^[a-z0-9-]{1,50}$/.test(lesson.key)) fail(where + "invalid key");
    for (const { url, type, externalId } of [
      lesson.source,
      ...(lesson.alternates ?? []),
    ]) {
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
        /(^|\.)(youtube\.com|youtu\.be|github\.com)$/.test(
          new URL(url).hostname,
        )
      )
        fail(where + "article points at a video or repository host");
    }
    if (lesson.minutes < 1) fail(where + "implausible duration");
    rejectLinks({
      title: lesson.title,
      summary: lesson.summary,
      objectives: lesson.objectives,
    });
    if (!lesson.quiz) fail(where + "lesson needs a quiz");
    // The same verifier that guards generated quizzes before the study room serves them.
    const quiz = buildQuiz(lesson.quiz ?? []);
    verifyQuiz(quiz, lessonText(lesson));
    rejectLinks(quiz);
  }
}

function alternateData(
  alternate: SeedAlternate,
  rank: number,
): Prisma.LessonAlternateCreateWithoutLessonInput {
  return {
    rank,
    sourceType: alternate.type,
    sourceUrl: alternate.url,
    sourceTitle: alternate.title,
    sourceAuthor: alternate.author,
    sourceLicense: alternate.license,
    sourceVerifiedAt: new Date(alternate.verifiedAt),
    youtubeVideoId:
      alternate.type === "YOUTUBE_VIDEO"
        ? (alternate.externalId ?? null)
        : null,
    contentCompleteness: "METADATA_ONLY",
    estimatedMinutes: alternate.minutes,
  };
}

async function createSeedLesson(
  tx: Prisma.TransactionClient,
  courseId: string,
  moduleId: string,
  position: number,
  lesson: SeedLesson,
  publishedAt: Date,
) {
  const text = lessonText(lesson);
  const { source } = lesson;
  const quiz = lesson.quiz ? buildQuiz(lesson.quiz) : null;
  const chunks = quiz ? studyChunks(text, quiz) : [text];
  return tx.lesson.create({
    data: {
      courseId,
      moduleId,
      position,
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
      sourceVerifiedAt: new Date(source.verifiedAt),
      youtubeVideoId:
        source.type === "YOUTUBE_VIDEO" ? (source.externalId ?? null) : null,
      githubRepoFullName:
        source.type === "GITHUB_README" ? (source.externalId ?? null) : null,
      transcriptOrMarkdown: text,
      contentCompleteness: lesson.completeness,
      contentHash: contentIdentity({
        text,
        completeness: lesson.completeness,
      }).hash,
      contentTokenCount: Math.ceil(Buffer.byteLength(text) / 4),
      ...(lesson.studyNotes
        ? {
            aiNotesMarkdown: lesson.studyNotes,
            aiNotesModel: curatedArtifactModel,
            aiNotesGeneratedAt: publishedAt,
          }
        : {}),
      ...(quiz
        ? {
            cachedQuizJson: quiz,
            quizSchemaVersion: 1,
            quizModel: curatedArtifactModel,
            quizGeneratedAt: publishedAt,
          }
        : {}),
      chunks: {
        create: chunks.map((chunk, ordinal) => ({
          ordinal,
          text: chunk,
          tokenCount: Math.ceil(Buffer.byteLength(chunk) / 4),
        })),
      },
      alternates: {
        create: (lesson.alternates ?? []).map((alternate, index) =>
          alternateData(alternate, index + 1),
        ),
      },
    },
    select: { id: true },
  });
}

async function appendFlagshipAlternates(
  tx: Prisma.TransactionClient,
  courseId: string,
  lessons: SeedLesson[],
): Promise<SeedAction> {
  const targets = lessons.filter((lesson) => lesson.alternates?.length);
  const rows = await tx.lesson.findMany({
    where: { courseId, slug: { in: targets.map(({ key }) => key) } },
    select: {
      id: true,
      slug: true,
      sourceUrl: true,
      sourceType: true,
      quizModel: true,
      alternates: { select: { rank: true, sourceUrl: true } },
    },
  });
  const bySlug = new Map(rows.map((row) => [row.slug, row]));
  const additions: Prisma.LessonAlternateCreateManyInput[] = [];
  for (const lesson of targets) {
    const row = bySlug.get(lesson.key);
    if (
      row?.quizModel !== curatedArtifactModel ||
      row.sourceUrl !== lesson.source.url ||
      row.sourceType !== lesson.source.type
    )
      throw new Error(
        `Flagship supplement target differs from the published lesson: ${lesson.key}`,
      );
    const urls = new Set([
      row.sourceUrl,
      ...row.alternates.map((source) => source.sourceUrl),
    ]);
    const ranks = new Set(row.alternates.map((source) => source.rank));
    for (const alternate of lesson.alternates ?? []) {
      if (urls.has(alternate.url)) continue;
      const rank = [1, 2].find((slot) => !ranks.has(slot));
      if (rank === undefined)
        throw new Error(`No supplemental source slot available: ${lesson.key}`);
      if (alternate.type === "YOUTUBE_VIDEO")
        throw new Error(`Expected a non-video supplement: ${lesson.key}`);
      additions.push({ lessonId: row.id, ...alternateData(alternate, rank) });
      ranks.add(rank);
      urls.add(alternate.url);
    }
  }
  if (!additions.length) return "unchanged";
  await tx.lessonAlternate.createMany({ data: additions });
  return "supplemented";
}

async function publishFlagshipReadings(
  tx: Prisma.TransactionClient,
  courseId: string,
  course: SeedCourse,
  publishedAt: Date,
) {
  const readings = course.readings ?? [];
  if (!readings.length) return false;
  const expected = new Map(
    course.modules.flatMap((module) =>
      module.lessons.map((lesson) => [lesson.key, lesson.source] as const),
    ),
  );
  const rows = await tx.lesson.findMany({
    where: {
      courseId,
      slug: {
        in: readings.flatMap(({ anchor, lesson }) => [anchor, lesson.key]),
      },
    },
    select: {
      id: true,
      slug: true,
      moduleId: true,
      position: true,
      sourceType: true,
      sourceUrl: true,
      quizModel: true,
    },
  });
  const bySlug = new Map(rows.map((row) => [row.slug, row]));
  const newEdges: Prisma.SkillTreeEdgeCreateManyInput[] = [];
  let previousReading: string | undefined;
  let removedAlternates = 0;

  for (const { anchor, lesson } of readings) {
    const video = bySlug.get(anchor);
    const source = expected.get(anchor);
    if (
      video?.quizModel !== curatedArtifactModel ||
      video.sourceType !== "YOUTUBE_VIDEO" ||
      video.sourceUrl !== source?.url
    )
      throw new Error(
        `Reading anchor differs from the published lesson: ${anchor}`,
      );
    // Seeded lessons are spaced by 1024. Use the gap without moving any published row.
    const position = video.position + 512;
    const existing = bySlug.get(lesson.key);
    if (
      existing &&
      (existing.quizModel !== curatedArtifactModel ||
        existing.moduleId !== video.moduleId ||
        existing.position !== position ||
        existing.sourceType !== lesson.source.type ||
        existing.sourceUrl !== lesson.source.url)
    )
      throw new Error(
        `Reading conflicts with a published lesson: ${lesson.key}`,
      );

    const reading =
      existing ??
      (await createSeedLesson(
        tx,
        courseId,
        video.moduleId,
        position,
        lesson,
        publishedAt,
      ));
    if (!existing) {
      newEdges.push({
        courseId,
        fromLessonId: video.id,
        toLessonId: reading.id,
      });
      if (previousReading)
        newEdges.push({
          courseId,
          fromLessonId: previousReading,
          toLessonId: reading.id,
        });
    }
    previousReading = reading.id;
    const removed = await tx.lessonAlternate.deleteMany({
      where: {
        lessonId: video.id,
        sourceType: lesson.source.type,
        sourceUrl: lesson.source.url,
      },
    });
    removedAlternates += removed.count;
  }

  if (newEdges.length) {
    await tx.skillTreeEdge.createMany({ data: newEdges });
    const { _sum, _count } = await tx.lesson.aggregate({
      where: { courseId },
      _sum: { estimatedMinutes: true },
      _count: { _all: true },
    });
    const maxLessons = courseLessonLimit();
    if (_count._all > maxLessons)
      throw new Error(
        `${course.slug}: exceeds the configured limit of ${maxLessons} lessons`,
      );
    await tx.course.update({
      where: { id: courseId },
      data: { estimatedMinutes: _sum.estimatedMinutes ?? 0 },
    });
  }
  return newEdges.length > 0 || removedAlternates > 0;
}

export async function seedCourse(
  db: Database,
  course: SeedCourse,
  publishedAt: Date,
): Promise<SeedResult> {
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
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${course.slug},6))`;
      const pinned = await tx.course.findUnique({
        where: { slug: course.slug },
        select: {
          id: true,
          kind: true,
          status: true,
          visibility: true,
          deletedAt: true,
        },
      });
      if (pinned) {
        if (
          pinned.kind !== "CANONICAL" ||
          pinned.status !== "PUBLISHED" ||
          pinned.visibility !== "PUBLIC" ||
          pinned.deletedAt
        )
          return "taken";
        const supplements = await appendFlagshipAlternates(
          tx,
          pinned.id,
          lessons,
        );
        return (await publishFlagshipReadings(
          tx,
          pinned.id,
          course,
          publishedAt,
        ))
          ? "promoted"
          : supplements;
      }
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
          prerequisites: coursePrerequisitesSchema.parse(course.prerequisites),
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
          const row = await createSeedLesson(
            tx,
            created.id,
            moduleId,
            1024 * (li + 1),
            lesson,
            publishedAt,
          );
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
      await publishFlagshipReadings(tx, created.id, course, publishedAt);
      return "created";
    },
    { isolationLevel: "ReadCommitted", timeout: 30_000 },
  );
  return { slug: course.slug, action };
}
