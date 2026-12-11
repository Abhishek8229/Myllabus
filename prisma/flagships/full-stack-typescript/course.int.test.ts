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
import { buildQuiz, seedCourse } from "../../seed/seed.ts";
import { validateFlagship } from "../catalog.ts";
import { fullStackTypeScript } from "./course.ts";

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

it("publishes the full-stack chain with native source filters, study, fork, and export support", async () => {
  const db = getDatabase();
  const ip = "192.0.2.150";
  const now = new Date();
  const authored = fullStackTypeScript.modules.flatMap(
    ({ lessons }) => lessons,
  );
  const usage = await db.llmUsage.count();

  validateFlagship(fullStackTypeScript);
  expect(await seedCourse(db, fullStackTypeScript, now)).toMatchObject({
    action: "created",
  });
  expect(await seedCourse(db, fullStackTypeScript, now)).toMatchObject({
    action: "unchanged",
  });
  const row = await db.course.findUniqueOrThrow({
    where: { slug: fullStackTypeScript.slug },
  });

  for (const source of sourceFilters) {
    expect(
      await listCourses(null, ip, {
        by: "platform",
        source,
        track: "DEEP_MASTERY",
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
    prerequisites: fullStackTypeScript.prerequisites,
    build: null,
  });

  const lessons = course.modules.flatMap(({ lessons: nodes }) => nodes);
  expect(lessons.map(({ sourceUrl }) => sourceUrl)).toEqual(
    authored.map(({ source }) => source.url),
  );
  expect(new Set(lessons.map(({ sourceType }) => sourceType)).size).toBe(7);
  expect(lessons.every(({ curatedQuiz }) => curatedQuiz)).toBe(true);
  expect(course.edges).toHaveLength(lessons.length - 1);
  expect(course.edges).toEqual(
    expect.arrayContaining(
      lessons
        .slice(1)
        .map(({ id }, index) => ({ from: lessons[index]?.id, to: id })),
    ),
  );

  const origin = "https://myllabus.example";
  const outline = courseMarkdown(course, new Map(), origin);
  for (const { sourceUrl } of lessons) expect(outline).toContain(sourceUrl);
  expect(
    courseCalendar(
      course,
      new Map(),
      {
        days: [1, 2, 3, 4, 5],
        minutesPerDay: 120,
        time: "19:00",
      },
      origin,
    ).match(/BEGIN:VEVENT/g),
  ).toHaveLength(lessons.length);

  const learner = await db.user.create({
    data: {
      id: "full-stack-flagship-learner",
      email: "full-stack-flagship@example.test",
      name: "Full-stack flagship learner",
      courseCredits: 0,
    },
  });
  const capstone = lessons.at(-1);
  const questions = authored.at(-1)?.quiz;
  if (!capstone || !questions)
    throw new Error("Capstone architecture quiz is missing");

  const detail = await lessonDetail(null, capstone.id, ip);
  if (!detail.ok) throw new Error(detail.error);
  expect(detail.value.aiNotesMarkdown).toContain(
    "Automated verification rubric",
  );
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
  ).toMatchObject({ ok: true, value: { score: 100 } });

  const fork = await forkCourse(learner.id, course.id, ip);
  if (!fork.ok) throw new Error(fork.error);
  const copy = await readCourse(learner.id, fork.value.id, ip);
  if (!copy.ok) throw new Error(copy.error);
  expect(copy.value.edges).toHaveLength(course.edges.length);
  expect(
    copy.value.modules.flatMap(({ lessons: nodes }) =>
      nodes.map(({ sourceUrl }) => sourceUrl),
    ),
  ).toEqual(lessons.map(({ sourceUrl }) => sourceUrl));
  expect(await db.user.findUnique({ where: { id: learner.id } })).toMatchObject(
    { courseCredits: 0 },
  );
  expect(await db.llmUsage.count()).toBe(usage);

  const tutor = await prepareTutor(
    learner.id,
    capstone.id,
    { message: "Why does StudioDesk need a durable outbox?" },
    ip,
  );
  if (!tutor.ok) throw new Error(tutor.error);
  const reply = await tutor.value();
  expect(reply.onTopic).toBe(true);
  expect(reply.citations).toHaveLength(1);
  expect(
    await db.lessonChunk.count({
      where: { lessonId: capstone.id, id: { in: reply.citations } },
    }),
  ).toBe(1);
  expect(await db.llmUsage.count({ where: { operation: "EMBEDDING" } })).toBe(
    0,
  );
});
