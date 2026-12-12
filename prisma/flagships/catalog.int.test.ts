import { afterAll, beforeAll, expect, it, vi } from "vitest";
import {
  courseCacheKey,
  editCourse,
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
import { buildQuiz, seedCourse } from "../seed/seed.ts";
import { advancedDsaCpp } from "./advanced-dsa-cpp/course.ts";
import { validateFlagship } from "./catalog.ts";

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

it("publishes a zero-usage flagship with native discovery, grading, forks, and tutor context", async () => {
  const db = getDatabase();
  const ip = "192.0.2.144";
  const now = new Date();
  validateFlagship(advancedDsaCpp);
  const before = await db.llmUsage.count();
  const readings = advancedDsaCpp.readings ?? [];
  expect(readings).toHaveLength(6);
  const formerAlternates = new Map(
    readings.map(({ anchor, lesson }) => [
      anchor,
      { ...lesson.source, minutes: lesson.minutes },
    ]),
  );
  const original = {
    ...advancedDsaCpp,
    readings: [],
    modules: advancedDsaCpp.modules.map((module) => ({
      ...module,
      lessons: module.lessons.map((lesson) => {
        const alternate = formerAlternates.get(lesson.key);
        return alternate
          ? { ...lesson, alternates: [...(lesson.alternates ?? []), alternate] }
          : lesson;
      }),
    })),
  };
  expect((await seedCourse(db, original, now)).action).toBe("created");
  const snapshot = () =>
    db.course.findUniqueOrThrow({
      where: { slug: advancedDsaCpp.slug },
      include: {
        skillTreeEdges: { orderBy: { fromLessonId: "asc" } },
        modules: {
          orderBy: { position: "asc" },
          include: {
            lessons: {
              orderBy: { position: "asc" },
              include: { chunks: { orderBy: { ordinal: "asc" } } },
            },
          },
        },
      },
    });
  const pinned = await snapshot();
  const supplementRows = () =>
    db.lessonAlternate.findMany({
      where: { lesson: { courseId: pinned.id } },
      orderBy: [{ lessonId: "asc" }, { rank: "asc" }],
    });
  const previousSupplements = await supplementRows();
  const retries = await Promise.all([
    seedCourse(db, advancedDsaCpp, now),
    seedCourse(db, advancedDsaCpp, now),
  ]);
  expect(retries.map(({ action }) => action).sort()).toEqual([
    "promoted",
    "unchanged",
  ]);
  const after = await snapshot();
  const {
    modules: updatedModules,
    skillTreeEdges: updatedEdges,
    updatedAt,
    estimatedMinutes,
    ...updatedCourse
  } = after;
  expect({
    ...updatedCourse,
    estimatedMinutes: pinned.estimatedMinutes,
    updatedAt: pinned.updatedAt,
    modules: updatedModules.map((module) => ({
      ...module,
      lessons: module.lessons.filter(
        (lesson) => lesson.sourceType === "YOUTUBE_VIDEO",
      ),
    })),
    skillTreeEdges: updatedEdges.filter(({ toLessonId }) =>
      pinned.modules.some((module) =>
        module.lessons.some(({ id }) => id === toLessonId),
      ),
    ),
  }).toEqual(pinned);
  expect(updatedAt.getTime()).toBeGreaterThanOrEqual(
    pinned.updatedAt.getTime(),
  );
  expect(estimatedMinutes).toBe(4370);
  const currentSupplements = await supplementRows();
  const promotedUrls = new Set(
    [...formerAlternates.values()].map(({ url }) => url),
  );
  expect(currentSupplements).toEqual(
    previousSupplements.filter(({ sourceUrl }) => !promotedUrls.has(sourceUrl)),
  );
  expect(await db.llmUsage.count()).toBe(before);

  const course = await db.course.findUniqueOrThrow({
    where: { slug: advancedDsaCpp.slug },
  });
  expect(course).toMatchObject({
    kind: "CANONICAL",
    status: "PUBLISHED",
    visibility: "PUBLIC",
  });
  for (const source of sourceFilters) {
    const result = await listCourses(null, ip, { by: "platform", source });
    expect(result).toMatchObject({
      ok: true,
      value: {
        items: [
          {
            id: course.id,
            platform: true,
            track: "DEEP_MASTERY",
            lessonCount: 46,
          },
        ],
      },
    });
  }
  const detail = await readCourse(null, course.id, ip);
  if (!detail.ok) throw new Error(detail.error);
  const lessons = detail.value.modules.flatMap((module) => module.lessons);
  const videos = lessons.filter(
    ({ sourceType }) => sourceType === "YOUTUBE_VIDEO",
  );
  const expectedEdges = videos.slice(1).map(({ id }, index) => ({
    from: videos[index]?.id,
    to: id,
  }));
  expect(detail.value.edges).toEqual(expect.arrayContaining(expectedEdges));
  expect(detail.value.edges).toHaveLength(50);
  const storedReadings = updatedModules
    .flatMap((module) => module.lessons)
    .filter(({ sourceType }) => sourceType !== "YOUTUBE_VIDEO");
  expect(storedReadings.map(({ sourceUrl }) => sourceUrl)).toEqual(
    readings.map(({ lesson }) => lesson.source.url),
  );
  expect(new Set(storedReadings.map(({ sourceType }) => sourceType)).size).toBe(
    6,
  );
  expect(lessons.every((lesson) => lesson.curatedQuiz)).toBe(true);
  for (const [index, storedReading] of storedReadings.entries()) {
    const anchor = updatedModules
      .flatMap((module) => module.lessons)
      .find(({ slug }) => slug === readings[index]?.anchor);
    if (!anchor) throw new Error("Reading anchor missing");
    expect(storedReading.moduleId).toEqual(anchor.moduleId);
    expect(storedReading.position).toEqual(anchor.position + 512);
    expect(storedReading.aiNotesMarkdown).toContain("```cpp");
    const incoming = [anchor.id, storedReadings[index - 1]?.id].filter(Boolean);
    expect(
      detail.value.edges
        .filter(({ to }) => to === storedReading.id)
        .map(({ from }) => from)
        .sort(),
    ).toEqual(incoming.sort());
    const readingQuiz = await getLessonQuiz(null, storedReading.id, ip);
    if (!readingQuiz.ok) throw new Error(readingQuiz.error);
    expect(readingQuiz.value.questions).toHaveLength(5);
  }
  const architecture = lessons.find(
    ({ title }) => title === "Design the transit analysis engine",
  );
  const authored = advancedDsaCpp.modules.at(-1)?.lessons[0]?.quiz;
  if (!architecture || !authored)
    throw new Error("Capstone architecture lesson missing");
  const stored = await lessonDetail(null, architecture.id, ip);
  if (!stored.ok) throw new Error(stored.error);
  expect(stored.value.aiNotesMarkdown).toContain("Milestone 1");
  expect(
    await db.lessonChunk.count({ where: { lessonId: architecture.id } }),
  ).toBeGreaterThan(1);
  const quiz = await getLessonQuiz(null, architecture.id, ip);
  if (!quiz.ok) throw new Error(quiz.error);
  expect(quiz.value.questions).toHaveLength(5);
  expect(
    quiz.value.questions.every(
      (question) => !Object.hasOwn(question, "correctChoiceId"),
    ),
  ).toBe(true);

  const user = await db.user.create({
    data: {
      id: "flagship-learner",
      name: "Flagship learner",
      email: "flagship@example.test",
    },
  });
  const answers = buildQuiz(authored).questions.map(
    ({ id, correctChoiceId }) => ({
      questionId: id,
      choiceId: correctChoiceId,
    }),
  );
  expect(
    await gradeLessonQuiz(user.id, architecture.id, ip, { answers }),
  ).toMatchObject({
    ok: true,
    value: { score: 100 },
  });
  const fork = await forkCourse(user.id, course.id, ip);
  if (!fork.ok) throw new Error(fork.error);
  const forkDetail = await readCourse(user.id, fork.value.id, ip);
  if (!forkDetail.ok) throw new Error(forkDetail.error);
  expect(
    forkDetail.value.modules.flatMap((module) => module.lessons),
  ).toHaveLength(46);
  expect(
    forkDetail.value.modules
      .flatMap((module) => module.lessons)
      .map((lesson) => lesson.alternates),
  ).toEqual(lessons.map((lesson) => lesson.alternates));
  expect(await db.user.findUnique({ where: { id: user.id } })).toMatchObject({
    courseCredits: user.courseCredits,
  });
  const firstModule = forkDetail.value.modules[0];
  if (!firstModule) throw new Error("Fork module missing");
  const order = firstModule.lessons.map(({ id }) => id).reverse();
  expect(
    await editCourse(
      user.id,
      fork.value.id,
      {
        action: "reorder",
        target: "lesson",
        moduleId: firstModule.id,
        ids: order,
        version: fork.value.version,
      },
      ip,
    ),
  ).toMatchObject({ ok: true });

  // Model-produced pinned artifacts must stay paused even when a quiz is already stored.
  const copied = await db.lesson.findFirstOrThrow({
    where: { courseId: fork.value.id, slug: "capstone-architecture" },
  });
  await db.lesson.update({
    where: { id: copied.id },
    data: { quizModel: "fixture", contentCompleteness: "FULL_TEXT" },
  });
  const unavailable = { ok: false, status: 404, error: "QUIZ_UNAVAILABLE" };
  const regular = await readCourse(user.id, fork.value.id, ip);
  if (!regular.ok) throw new Error(regular.error);
  expect(
    regular.value.modules
      .flatMap((module) => module.lessons)
      .find(({ id }) => id === copied.id)?.curatedQuiz,
  ).toBeUndefined();
  expect(await getLessonQuiz(user.id, copied.id, ip)).toMatchObject(
    unavailable,
  );
  expect(
    await gradeLessonQuiz(user.id, copied.id, ip, { answers }),
  ).toMatchObject(unavailable);
  expect(await db.llmUsage.count()).toBe(before);

  const tutor = await prepareTutor(
    user.id,
    architecture.id,
    { message: "How does the graph snapshot own station names?" },
    ip,
  );
  if (!tutor.ok) throw new Error(tutor.error);
  const reply = await tutor.value();
  expect(reply.onTopic).toBe(true);
  expect(reply.citations).toHaveLength(1);
  expect(await db.llmUsage.count({ where: { operation: "EMBEDDING" } })).toBe(
    0,
  );
}, 30_000);

it("includes the standalone lessons on a fresh flagship install", async () => {
  const db = getDatabase();
  const fresh = {
    ...advancedDsaCpp,
    slug: "seed-flagship-dsa-fresh",
    topic: "Fresh flagship DSA fixture",
  };
  expect((await seedCourse(db, fresh, new Date())).action).toBe("created");
  const row = await db.course.findUniqueOrThrow({
    where: { slug: fresh.slug },
    select: {
      estimatedMinutes: true,
      _count: { select: { lessons: true, skillTreeEdges: true } },
    },
  });
  expect(row).toEqual({
    estimatedMinutes: 4370,
    _count: { lessons: 46, skillTreeEdges: 50 },
  });
});

it("checks the full flagship size and applies the configurable boundary when forking or editing", async () => {
  const db = getDatabase();
  const ip = "192.0.2.149";
  const user = await db.user.create({
    data: {
      id: "lesson-limit-learner",
      name: "Lesson limit learner",
      email: "limit@example.test",
      unlimited: true,
    },
  });
  vi.stubEnv("MAX_COURSE_LESSONS", "45");
  expect(() => {
    validateFlagship(advancedDsaCpp);
  }).toThrow(/45 lessons/);
  vi.stubEnv("MAX_COURSE_LESSONS", "100");
  validateFlagship(advancedDsaCpp);

  const course = await db.course.create({
    data: {
      slug: "course-lesson-limit",
      title: "Course size boundary",
      summary: "Course size boundary",
      topic: "Course size boundary",
      level: "ADVANCED",
      kind: "CANONICAL",
      visibility: "PUBLIC",
      status: "PUBLISHED",
      publishedAt: new Date(),
      cacheKey: courseCacheKey(
        "fixture",
        "Course size boundary",
        "ADVANCED",
        "",
      ),
      estimatedMinutes: 1000,
    },
  });
  const module = await db.module.create({
    data: { courseId: course.id, position: 1024, title: "Boundary module" },
  });
  const lesson = (index: number) => ({
    courseId: course.id,
    moduleId: module.id,
    position: (index + 1) * 1024,
    slug: `lesson-${index}`,
    title: `Lesson ${index}`,
    summary: "Lesson fixture",
    estimatedMinutes: 10,
    sourceType: "WEB_ARTICLE" as const,
    sourceUrl: `https://example.test/lesson/${index}`,
    sourceTitle: "Fixture",
    sourceVerifiedAt: new Date(),
    transcriptOrMarkdown: "Fixture",
    contentCompleteness: "METADATA_ONLY" as const,
    contentHash: "0".repeat(64),
    contentTokenCount: 2,
  });
  await db.lesson.createMany({
    data: Array.from({ length: 100 }, (_, index) => lesson(index)),
  });
  const fork = await forkCourse(user.id, course.id, ip);
  if (!fork.ok) throw new Error(fork.error);
  const detail = await readCourse(user.id, fork.value.id, ip);
  if (!detail.ok) throw new Error(detail.error);
  const ownedModule = detail.value.modules[0];
  if (!ownedModule) throw new Error("Boundary fork module missing");
  expect(ownedModule.lessons).toHaveLength(100);
  const regenerate = {
    action: "regenerate",
    target: "module",
    id: ownedModule.id,
    version: fork.value.version,
  };
  // The configured count passes the size check. This fixture has no full source text to regenerate.
  expect(
    await editCourse(user.id, fork.value.id, regenerate, ip),
  ).toMatchObject({ error: "SOURCE_TEXT_REQUIRED" });
  vi.stubEnv("MAX_COURSE_LESSONS", "99");
  expect(
    await editCourse(user.id, fork.value.id, regenerate, ip),
  ).toMatchObject({ error: "TOO_MANY_LESSONS" });
  expect(await forkCourse(user.id, course.id, ip)).toMatchObject({
    status: 422,
    error: "FORK_LESSON_LIMIT",
  });
  expect(
    await editCourse(
      user.id,
      fork.value.id,
      {
        action: "reorder",
        target: "lesson",
        moduleId: ownedModule.id,
        ids: ownedModule.lessons.map(({ id }) => id).reverse(),
        version: fork.value.version,
      },
      ip,
    ),
  ).toMatchObject({ ok: true });
  vi.stubEnv("MAX_COURSE_LESSONS", "100");
  await db.lesson.create({ data: lesson(100) });
  expect(await forkCourse(user.id, course.id, ip)).toMatchObject({
    status: 422,
    error: "FORK_LESSON_LIMIT",
  });
  expect(await db.course.count({ where: { ownerId: user.id } })).toBe(1);
});
