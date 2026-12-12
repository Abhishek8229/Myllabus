import { randomInt } from "node:crypto";
import { z } from "zod";
import {
  getDatabase,
  findPersonalNote,
  putPersonalNote,
  deletePersonalNote,
} from "@myllabus/db";
import type { Prisma } from "@myllabus/db";
import { quizSchema, verifyQuiz } from "@myllabus/ai";
import {
  AccessError,
  accessUseCase,
  admit,
  courseId,
  lessonId,
  readable,
} from "../courses/access.ts";
import { recordActivity } from "../streaks/activity.ts";
import { lockLearners } from "./learner-lock.ts";
import { admitQuizAttempt } from "../guard/inputs.ts";
import { curatedArtifactModel, quizzesEnabled } from "../courses/curated.ts";

type Tx = Prisma.TransactionClient;
async function guardCourse(tx: Tx, actor: string, id: string) {
  // Learner lock first, then the course row (see ./learner-lock.ts).
  await lockLearners(tx, [actor]);
  await tx.$queryRaw`SELECT id FROM courses WHERE id=${id}::uuid FOR SHARE`;
  if (
    !(await tx.course.findFirst({
      where: { id, ...readable(actor) },
      select: { id: true },
    }))
  )
    throw new AccessError(404, "NOT_FOUND");
}
async function lessonCourse(actor: string | null, id: string) {
  const found = await getDatabase().lesson.findFirst({
    where: { id: lessonId(id), course: readable(actor) },
    select: { courseId: true },
  });
  if (!found) throw new AccessError(404, "NOT_FOUND");
  return found.courseId;
}
async function lessonWrite<T>(
  actor: string,
  id: string,
  ip: string,
  run: (tx: Tx, course: string) => Promise<T>,
) {
  await admit("edit", actor, ip);
  const course = await lessonCourse(actor, id);
  return getDatabase().$transaction(
    async (tx) => {
      await guardCourse(tx, actor, course);
      if (
        !(await tx.lesson.findFirst({
          where: { id, courseId: course },
          select: { id: true },
        }))
      )
        throw new AccessError(404, "NOT_FOUND");
      return run(tx, course);
    },
    { isolationLevel: "ReadCommitted" },
  );
}
export const visitCourse = accessUseCase(
  async (actor: string, raw: string, ip: string) => {
    const id = courseId(raw);
    await admit("edit", actor, ip);
    await getDatabase().$transaction(
      async (tx) => {
        await guardCourse(tx, actor, id);
        await tx.enrollment.upsert({
          where: { userId_courseId: { userId: actor, courseId: id } },
          create: { userId: actor, courseId: id },
          update: { updatedAt: new Date() },
        });
      },
      { isolationLevel: "ReadCommitted" },
    );
    return { id };
  },
);
export const lessonDetail = accessUseCase(
  async (actor: string | null, id: string, ip: string) => {
    await admit("read", actor, ip);
    const lesson = await getDatabase().lesson.findFirst({
      where: { id: lessonId(id), course: readable(actor) },
      select: {
        transcriptOrMarkdown: true,
        aiNotesMarkdown: true,
        practiceLinks: {
          orderBy: { position: "asc" },
          select: {
            id: true,
            provider: true,
            title: true,
            url: true,
            difficulty: true,
          },
        },
      },
    });
    if (!lesson) throw new AccessError(404, "NOT_FOUND");
    return lesson;
  },
);
const readProgressFields = {
  status: true,
  skipReason: true,
  videoPositionSeconds: true,
  bestQuizScore: true,
  updatedAt: true,
} as const;
export function progressView(row: {
  status: string;
  skipReason: string | null;
  videoPositionSeconds: number | null;
  bestQuizScore: number | null;
  updatedAt: Date;
}) {
  return {
    status: row.status,
    reason: row.skipReason,
    videoPositionSeconds: row.videoPositionSeconds,
    bestQuizScore: row.bestQuizScore,
    updatedAt: row.updatedAt.toISOString(),
  };
}
export const readLessonProgress = accessUseCase(
  async (actor: string, id: string, ip: string) => {
    await admit("read", actor, ip);
    await lessonCourse(actor, id);
    const row = await getDatabase().lessonProgress.findUnique({
      where: { userId_lessonId: { userId: actor, lessonId: id } },
      select: readProgressFields,
    });
    return row
      ? progressView(row)
      : {
          status: "NOT_STARTED",
          reason: null,
          videoPositionSeconds: null,
          bestQuizScore: null,
          updatedAt: null,
        };
  },
);
const progressInput = z
  .strictObject({
    status: z.enum(["NOT_STARTED", "IN_PROGRESS", "COMPLETED", "SKIPPED"]),
    reason: z.literal("USER_MARKED_KNOWN").optional(),
    videoPositionSeconds: z.number().int().min(0).max(86400).optional(),
    viewed: z.literal(true).optional(),
  })
  .refine(
    (p) =>
      (p.status === "SKIPPED" || p.reason === undefined) &&
      (!p.viewed || p.status === "IN_PROGRESS"),
  );
export const updateLessonProgress = accessUseCase(
  async (actor: string, id: string, ip: string, input: unknown) => {
    const parsed = progressInput.safeParse(input);
    if (!parsed.success) throw new AccessError(422, "INVALID_PROGRESS");
    return lessonWrite(actor, id, ip, async (tx, course) => {
      const now = new Date(),
        where = { userId_lessonId: { userId: actor, lessonId: id } };
      const prev = await tx.lessonProgress.findUnique({ where });
      const input = parsed.data;
      const status =
        input.viewed && prev && prev.status !== "NOT_STARTED"
          ? prev.status
          : input.status;
      const skipReason =
        status === "SKIPPED"
          ? input.viewed
            ? (prev?.skipReason ?? "USER_MARKED_KNOWN")
            : "USER_MARKED_KNOWN"
          : null;
      const completedAt =
        status === "COMPLETED" ? (prev?.completedAt ?? now) : null;
      const finished = status === "COMPLETED" && prev?.status !== "COMPLETED";
      await tx.enrollment.upsert({
        where: { userId_courseId: { userId: actor, courseId: course } },
        create: { userId: actor, courseId: course },
        update: { updatedAt: now },
      });
      const data = {
        status,
        skipReason,
        completedAt,
        lastViewedAt: now,
        startedAt: status === "NOT_STARTED" ? null : (prev?.startedAt ?? now),
        ...(input.videoPositionSeconds !== undefined
          ? { videoPositionSeconds: input.videoPositionSeconds }
          : {}),
      };
      const row = await tx.lessonProgress.upsert({
        where,
        create: { userId: actor, lessonId: id, courseId: course, ...data },
        update: data,
        select: readProgressFields,
      });
      if (finished) {
        const lesson = await tx.lesson.findUniqueOrThrow({
          where: { id },
          select: { estimatedMinutes: true },
        });
        await recordActivity(tx, actor, now, 1, 0, lesson.estimatedMinutes);
      }
      if (!input.viewed) await enrollmentCompletion(tx, actor, course, now);
      return progressView(row);
    });
  },
);
/** Sets or clears enrollments.completed_at once every lesson is completed or skipped. */
export async function enrollmentCompletion(
  tx: Tx,
  userId: string,
  courseId: string,
  now: Date,
) {
  const pending = await tx.lesson.count({
    where: {
      courseId,
      progress: { none: { userId, status: { in: ["COMPLETED", "SKIPPED"] } } },
    },
  });
  const where = { userId, courseId };
  if (pending)
    await tx.enrollment.updateMany({
      where: { ...where, completedAt: { not: null } },
      data: { completedAt: null },
    });
  else
    await tx.enrollment.updateMany({
      where: { ...where, completedAt: null },
      data: { completedAt: now },
    });
}
const noteInput = z.strictObject({
  markdown: z
    .string()
    .max(20000)
    .refine((markdown) => !markdown.includes("\u0000")),
});
export const getLessonNote = accessUseCase(
  async (actor: string, id: string, ip: string) => {
    await admit("read", actor, ip);
    await lessonCourse(actor, id);
    const note = await findPersonalNote(getDatabase(), actor, id);
    return {
      markdown: note?.markdown ?? "",
      updatedAt: note?.updatedAt.toISOString() ?? null,
    };
  },
);
export const saveLessonNote = accessUseCase(
  async (actor: string, id: string, ip: string, input: unknown) => {
    const parsed = noteInput.safeParse(input);
    if (!parsed.success) throw new AccessError(422, "INVALID_NOTES");
    return lessonWrite(actor, id, ip, async (tx) => {
      const note = await putPersonalNote(tx, actor, id, parsed.data.markdown);
      return {
        markdown: note.markdown,
        updatedAt: note.updatedAt.toISOString(),
      };
    });
  },
);
export const removeLessonNote = accessUseCase(
  async (actor: string, id: string, ip: string) =>
    lessonWrite(actor, id, ip, async (tx) => {
      await deletePersonalNote(tx, actor, id);
      return { markdown: "", updatedAt: null };
    }),
);
async function lockedQuiz(tx: Tx, actor: string | null, id: string) {
  const row = await tx.lesson.findFirst({
    where: { id: lessonId(id), course: readable(actor) },
    select: {
      cachedQuizJson: true,
      quizSchemaVersion: true,
      quizModel: true,
      contentCompleteness: true,
      transcriptOrMarkdown: true,
      estimatedMinutes: true,
    },
  });
  if (!row) throw new AccessError(404, "NOT_FOUND");
  const curated = row.quizModel === curatedArtifactModel;
  const parsed = quizSchema.safeParse(row.cachedQuizJson);
  if (
    !quizzesEnabled(curated) ||
    (!curated && row.contentCompleteness !== "FULL_TEXT") ||
    !parsed.success ||
    parsed.data.version !== row.quizSchemaVersion
  )
    throw new AccessError(404, "QUIZ_UNAVAILABLE");
  try {
    return {
      quiz: verifyQuiz(parsed.data, row.transcriptOrMarkdown),
      minutes: row.estimatedMinutes,
      curated,
    };
  } catch {
    throw new AccessError(404, "QUIZ_UNAVAILABLE");
  }
}
export const getLessonQuiz = accessUseCase(
  async (actor: string | null, id: string, ip: string) => {
    await admit("read", actor, ip);
    const { quiz, curated } = await lockedQuiz(getDatabase(), actor, id);
    return {
      version: quiz.version,
      questions: quiz.questions.map(({ id, prompt, choices }) => {
        const offset = curated ? randomInt(choices.length) : 0;
        return {
          id,
          prompt,
          choices: [...choices.slice(offset), ...choices.slice(0, offset)],
        };
      }),
    };
  },
);
const attemptInput = z.strictObject({
  answers: z
    .array(
      z.strictObject({
        questionId: z.string().max(80),
        choiceId: z.string().max(80),
      }),
    )
    .length(5),
});
export const gradeLessonQuiz = accessUseCase(
  async (actor: string, id: string, ip: string, input: unknown) => {
    // The body carries only question and choice IDs; the lesson comes from the URL and is
    // verified against the database, and the answer key never leaves the server.
    const parsed = attemptInput.safeParse(input);
    if (!parsed.success) throw new AccessError(422, "INVALID_ANSWERS");
    await admitQuizAttempt(actor, lessonId(id));
    return lessonWrite(actor, id, ip, async (tx, course) => {
      const { quiz, minutes } = await lockedQuiz(tx, actor, id);
      const answers = new Map(
        parsed.data.answers.map((a) => [a.questionId, a.choiceId]),
      );
      if (
        answers.size !== quiz.questions.length ||
        !quiz.questions.every((q) =>
          q.choices.some((c) => c.id === answers.get(q.id)),
        )
      )
        throw new AccessError(422, "INVALID_ANSWERS");
      const results = quiz.questions.map((q) => ({
        questionId: q.id,
        correct: q.correctChoiceId === answers.get(q.id),
        explanation: q.explanation,
        evidence: q.evidence,
      }));
      const totalCount = results.length,
        correctCount = results.filter((r) => r.correct).length,
        score = Math.round((100 * correctCount) / totalCount);
      const now = new Date();
      await tx.quizAttempt.create({
        data: {
          userId: actor,
          lessonId: id,
          quizSchemaVersion: quiz.version,
          answers: parsed.data.answers,
          totalCount,
          correctCount,
          score,
        },
      });
      await tx.enrollment.upsert({
        where: { userId_courseId: { userId: actor, courseId: course } },
        create: { userId: actor, courseId: course },
        update: { updatedAt: now },
      });
      const where = { userId_lessonId: { userId: actor, lessonId: id } };
      const prev = await tx.lessonProgress.findUnique({ where });
      const bestScore = Math.max(score, prev?.bestQuizScore ?? 0);
      const passed = score >= 80;
      const finished = passed && prev?.status !== "COMPLETED";
      const data = {
        bestQuizScore: bestScore,
        lastViewedAt: now,
        ...(passed
          ? {
              status: "COMPLETED" as const,
              completedAt: prev?.completedAt ?? now,
              skipReason: null,
            }
          : {}),
      };
      await tx.lessonProgress.upsert({
        where,
        create: {
          userId: actor,
          courseId: course,
          lessonId: id,
          startedAt: now,
          ...data,
        },
        update: data,
      });
      await recordActivity(
        tx,
        actor,
        now,
        finished ? 1 : 0,
        1,
        finished ? minutes : 0,
      );
      if (finished) await enrollmentCompletion(tx, actor, course, now);
      return { score, bestScore, totalCount, correctCount, results };
    });
  },
);
