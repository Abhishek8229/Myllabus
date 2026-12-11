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
import { aiEngineering } from "./course.ts";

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

it("publishes the AI engineering chain with all seven primary source categories and native study flows", async () => {
  const ip = "192.0.2.148";
  const db = getDatabase();
  const now = new Date();
  const authored = aiEngineering.modules.flatMap(({ lessons }) => lessons);
  const usage = await db.llmUsage.count();

  validateFlagship(aiEngineering);
  expect(await seedCourse(db, aiEngineering, now)).toMatchObject({
    action: "created",
  });
  expect(await seedCourse(db, aiEngineering, now)).toMatchObject({
    action: "unchanged",
  });
  expect(await db.llmUsage.count()).toBe(usage);

  const row = await db.course.findUniqueOrThrow({
    where: { slug: aiEngineering.slug },
  });
  for (const source of sourceFilters) {
    expect(
      await listCourses(null, ip, { by: "platform", source }),
    ).toMatchObject({
      ok: true,
      value: {
        items: [
          {
            id: row.id,
            platform: true,
            track: "DEEP_MASTERY",
            lessonCount: authored.length,
          },
        ],
      },
    });
  }

  const result = await readCourse(null, row.id, ip);
  if (!result.ok) throw new Error(result.error);
  const course = result.value;
  const lessons = course.modules.flatMap((module) => module.lessons);
  expect(course).toMatchObject({
    kind: "CANONICAL",
    status: "PUBLISHED",
    visibility: "PUBLIC",
    prerequisites: aiEngineering.prerequisites,
    build: null,
  });
  expect(
    lessons.map(({ title, sourceType, sourceUrl }) => [
      title,
      sourceType,
      sourceUrl,
    ]),
  ).toEqual(
    authored.map(({ title, source }) => [title, source.type, source.url]),
  );
  expect(new Set(lessons.map(({ sourceType }) => sourceType)).size).toBe(
    sourceFilters.length,
  );
  expect(lessons.every(({ curatedQuiz }) => curatedQuiz)).toBe(true);
  expect(course.edges).toHaveLength(lessons.length - 1);
  expect(course.edges).toEqual(
    expect.arrayContaining(
      lessons
        .slice(1)
        .map(({ id }, index) => ({ from: lessons[index]?.id, to: id })),
    ),
  );

  const file = courseMarkdown(course, new Map(), "https://myllabus.example");
  for (const lesson of lessons) expect(file).toContain(lesson.sourceUrl);
  const calendar = courseCalendar(
    course,
    new Map(),
    {
      days: [1, 2, 3, 4, 5],
      minutesPerDay: 120,
      time: "19:00",
    },
    "https://myllabus.example",
  );
  expect(calendar.match(/BEGIN:VEVENT/g)).toHaveLength(authored.length);

  const capstone = course.modules.at(-1)?.lessons[0];
  const questions = aiEngineering.modules.at(-1)?.lessons[0]?.quiz;
  if (!capstone || !questions)
    throw new Error("Capstone architecture quiz is missing");
  const detail = await lessonDetail(null, capstone.id, ip);
  if (!detail.ok) throw new Error(detail.error);
  expect(detail.value.aiNotesMarkdown).toContain("Milestone 1");
  const publicQuiz = await getLessonQuiz(null, capstone.id, ip);
  if (!publicQuiz.ok) throw new Error(publicQuiz.error);
  expect(publicQuiz.value.questions).toHaveLength(5);
  for (const question of publicQuiz.value.questions)
    expect(question).not.toHaveProperty("correctChoiceId");

  const learner = await db.user.create({
    data: {
      id: "ai-flagship-learner",
      email: "ai-flagship@example.test",
      name: "AI flagship learner",
      courseCredits: 0,
    },
  });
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
  const fork = await forkCourse(learner.id, course.id, ip);
  if (!fork.ok) throw new Error(fork.error);
  const copied = await readCourse(learner.id, fork.value.id, ip);
  if (!copied.ok) throw new Error(copied.error);
  expect(copied.value.edges).toHaveLength(course.edges.length);
  expect(
    copied.value.modules
      .flatMap(({ lessons: nodes }) => nodes)
      .map(({ sourceUrl }) => sourceUrl),
  ).toEqual(lessons.map(({ sourceUrl }) => sourceUrl));
  expect(await db.user.findUnique({ where: { id: learner.id } })).toMatchObject(
    { courseCredits: 0 },
  );

  const ordinaryQuiz = await db.lesson.findFirstOrThrow({
    where: { courseId: fork.value.id, slug: "capstone-architecture" },
  });
  await db.lesson.update({
    where: { id: ordinaryQuiz.id },
    data: { quizModel: "fixture", contentCompleteness: "FULL_TEXT" },
  });
  expect(await getLessonQuiz(learner.id, ordinaryQuiz.id, ip)).toMatchObject({
    ok: false,
    error: "QUIZ_UNAVAILABLE",
  });
  expect(
    await gradeLessonQuiz(learner.id, ordinaryQuiz.id, ip, { answers }),
  ).toMatchObject({
    ok: false,
    error: "QUIZ_UNAVAILABLE",
  });
  expect(await db.llmUsage.count()).toBe(usage);

  const tutor = await prepareTutor(
    learner.id,
    capstone.id,
    {
      message:
        "How does Research Desk keep the protected write behind human approval?",
    },
    ip,
  );
  if (!tutor.ok) throw new Error(tutor.error);
  const reply = await tutor.value();
  expect(reply).toMatchObject({ onTopic: true });
  expect(reply.citations).toHaveLength(1);
  expect(
    await db.lessonChunk.findMany({
      where: { lessonId: capstone.id, id: { in: reply.citations } },
    }),
  ).toHaveLength(1);
  expect(await db.llmUsage.count({ where: { operation: "EMBEDDING" } })).toBe(
    0,
  );
});
