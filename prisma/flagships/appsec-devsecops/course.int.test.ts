import { afterAll, beforeAll, expect, it, vi } from "vitest";
import {
  forkCourse,
  getLessonQuiz,
  gradeLessonQuiz,
  lessonDetail,
  listCourses,
  prepareTutor,
  readCourse,
  sourceFilters,
} from "@myllabus/core";
import { closeDatabase, getDatabase } from "@myllabus/db";
import { closeRedis } from "@myllabus/queue";
import {
  courseCalendar,
  courseMarkdown,
} from "../../../apps/web/src/features/roadmap/export.ts";
import { computeStates } from "../../../apps/web/src/features/roadmap/node-state.ts";
import { buildQuiz, seedCourse } from "../../seed/seed.ts";
import { validateFlagship } from "../catalog.ts";
import { appSecDevSecOps } from "./course.ts";

beforeAll(() => {
  vi.stubEnv("GENERATION_MODE", "fixture");
  vi.stubEnv("QUIZ_GENERATION_ENABLED", "false");
  vi.stubEnv("MAX_COURSE_LESSONS", "100");
});

afterAll(async () => {
  await closeDatabase();
  closeRedis();
  vi.unstubAllEnvs();
});

it("publishes, lists, studies and forks the sequential application security flagship with offline artifacts", async () => {
  const db = getDatabase();
  const ip = "192.0.2.172";
  const now = new Date();
  const authored = appSecDevSecOps.modules.flatMap(({ lessons }) => lessons);
  const usage = await db.llmUsage.count();

  validateFlagship(appSecDevSecOps);
  expect(appSecDevSecOps.modules).toHaveLength(10);
  expect((await seedCourse(db, appSecDevSecOps, now)).action).toBe("created");
  expect((await seedCourse(db, appSecDevSecOps, now)).action).toBe("unchanged");
  const row = await db.course.findUniqueOrThrow({
    where: { slug: appSecDevSecOps.slug },
  });
  for (const source of sourceFilters) {
    expect(
      await listCourses(null, ip, {
        by: "platform",
        track: "DEEP_MASTERY",
        source,
      }),
    ).toMatchObject({
      ok: true,
      value: {
        items: [{ id: row.id, platform: true, lessonCount: authored.length }],
      },
    });
  }

  const read = await readCourse(null, row.id, ip);
  if (!read.ok) throw new Error(read.error);
  const course = read.value;
  expect(course).toMatchObject({
    status: "PUBLISHED",
    visibility: "PUBLIC",
    build: null,
    prerequisites: appSecDevSecOps.prerequisites,
  });
  const lessons = course.modules.flatMap(({ lessons: nodes }) => nodes);
  expect(lessons.map(({ sourceUrl }) => sourceUrl)).toEqual(
    authored.map(({ source }) => source.url),
  );
  // arXiv and OpenAlex are separate types behind the one Papers filter.
  expect(
    new Set(lessons.map(({ sourceType }) => sourceType)).size,
  ).toBeGreaterThanOrEqual(7);
  expect(lessons.every(({ curatedQuiz }) => curatedQuiz)).toBe(true);
  expect(course.edges).toHaveLength(lessons.length - 1);
  expect(course.edges).toEqual(
    expect.arrayContaining(
      lessons.slice(1).map(({ id }, index) => ({
        from: lessons[index]?.id,
        to: id,
      })),
    ),
  );
  expect([...computeStates(course, {}).states.values()]).toEqual([
    "available",
    ...lessons.slice(1).map(() => "locked"),
  ]);

  const origin = "https://myllabus.example";
  const markdown = courseMarkdown(course, new Map(), origin);
  for (const { sourceUrl } of lessons) expect(markdown).toContain(sourceUrl);
  const calendar = courseCalendar(
    course,
    new Map(),
    {
      days: [1, 2, 3, 4, 5],
      minutesPerDay: 120,
      time: "19:00",
    },
    origin,
  );
  expect(calendar.match(/BEGIN:VEVENT/g)).toHaveLength(lessons.length);

  const learner = await db.user.create({
    data: {
      id: "appsec-flagship-learner",
      name: "AppSec flagship learner",
      email: "appsec-flagship@example.test",
      courseCredits: 0,
    },
  });
  const capstone = lessons.at(-1);
  const questions = authored.at(-1)?.quiz;
  if (!capstone || !questions) throw new Error("Missing architecture quiz");
  const detail = await lessonDetail(null, capstone.id, ip);
  if (!detail.ok) throw new Error(detail.error);
  expect(detail.value.aiNotesMarkdown).toContain("Interview evaluation rubric");
  const quiz = await getLessonQuiz(null, capstone.id, ip);
  if (!quiz.ok) throw new Error(quiz.error);
  expect(quiz.value.questions).toHaveLength(5);
  for (const question of quiz.value.questions)
    expect(question).not.toHaveProperty("correctChoiceId");
  const answers = buildQuiz(questions).questions.map(
    ({ id, correctChoiceId }) => ({
      questionId: id,
      choiceId: correctChoiceId,
    }),
  );
  expect(
    await gradeLessonQuiz(learner.id, capstone.id, ip, { answers }),
  ).toMatchObject({
    ok: true,
    value: { score: 100 },
  });

  const fork = await forkCourse(learner.id, row.id, ip);
  if (!fork.ok) throw new Error(fork.error);
  const copy = await readCourse(learner.id, fork.value.id, ip);
  if (!copy.ok) throw new Error(copy.error);
  expect(copy.value.edges).toHaveLength(course.edges.length);
  const copied = copy.value.modules.flatMap(({ lessons: nodes }) => nodes);
  expect(copied.map(({ sourceUrl }) => sourceUrl)).toEqual(
    lessons.map(({ sourceUrl }) => sourceUrl),
  );
  expect(
    await db.user.findUniqueOrThrow({ where: { id: learner.id } }),
  ).toMatchObject({
    courseCredits: 0,
  });

  const copiedLesson = copied.at(-1);
  if (!copiedLesson) throw new Error("Missing forked lesson");
  expect(await getLessonQuiz(learner.id, copiedLesson.id, ip)).toMatchObject({
    ok: true,
  });
  await db.lesson.update({
    where: { id: copiedLesson.id },
    data: { quizModel: "fixture", contentCompleteness: "FULL_TEXT" },
  });
  expect(await getLessonQuiz(learner.id, copiedLesson.id, ip)).toMatchObject({
    ok: false,
    error: "QUIZ_UNAVAILABLE",
  });
  expect(await db.llmUsage.count()).toBe(usage);

  const tutor = await prepareTutor(
    learner.id,
    capstone.id,
    {
      message: "How do I prove a pinned action SHA contains a compromised tag?",
    },
    ip,
  );
  if (!tutor.ok) throw new Error(tutor.error);
  const reply = await tutor.value();
  expect(reply.citations).toHaveLength(1);
  expect(
    await db.lessonChunk.count({
      where: { lessonId: capstone.id, id: { in: reply.citations } },
    }),
  ).toBe(1);
  expect(
    await db.llmUsage.findMany({
      select: { operation: true, provider: true, costMicroUsd: true },
    }),
  ).toEqual([
    { operation: "TUTOR_REPLY", provider: "fixture", costMicroUsd: 0 },
  ]);
});
