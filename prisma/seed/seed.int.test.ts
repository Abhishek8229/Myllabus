// Exercise the Prisma CLI entry points against a freshly migrated database.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { afterAll, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  forkCourse,
  getLessonQuiz,
  gradeLessonQuiz,
  lessonDetail,
  prepareTutor,
  readCourse,
  sourceFilters,
} from "@myllabus/core";
import { closeDatabase, getDatabase } from "@myllabus/db";
import { closeRedis } from "@myllabus/queue";
import { GET as browse } from "../../apps/web/src/app/api/courses/route.ts";
import {
  courseCalendar,
  courseMarkdown,
} from "../../apps/web/src/features/roadmap/export.ts";
import { computeStates } from "../../apps/web/src/features/roadmap/node-state.ts";
import { advancedDsaCpp } from "../flagships/advanced-dsa-cpp/course.ts";
import { aiEngineering } from "../flagships/ai-engineering/course.ts";
import { cloudEngineering } from "../flagships/cloud-engineering/course.ts";
import { coreCs } from "../flagships/core-cs/course.ts";
import { fullStackTypeScript } from "../flagships/full-stack-typescript/course.ts";
import { systemDesign } from "../flagships/system-design/course.ts";
import { catalog } from "../publish-flagships.ts";
import { buildQuiz } from "./seed.ts";

const root = resolve(import.meta.dirname, "../..");

function seed(...args: string[]) {
  return execFileSync(
    process.execPath,
    [
      resolve(root, "node_modules/prisma/build/index.js"),
      "db",
      "seed",
      ...args,
    ],
    {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        PATH: process.env["PATH"] ?? "",
        DATABASE_URL: process.env["DATABASE_URL"] ?? "",
        GENERATION_MODE: "fixture",
        MAX_COURSE_LESSONS: "100",
        // No Prisma update check: the test makes no external network calls.
        CHECKPOINT_DISABLE: "1",
      },
    },
  );
}

async function snapshot() {
  const db = getDatabase();
  return {
    courses: await db.course.findMany({
      orderBy: { slug: "asc" },
      include: {
        modules: { orderBy: { position: "asc" } },
        lessons: { orderBy: { slug: "asc" } },
      },
    }),
    chunks: await db.lessonChunk.count(),
    edges: await db.skillTreeEdge.count(),
    usage: await db.llmUsage.count(),
  };
}

const libraryPage = z.object({
  items: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      lessonCount: z.number(),
      sourceMix: z.array(z.string()),
      platform: z.boolean(),
      track: z.string(),
    }),
  ),
});

afterAll(async () => {
  await closeDatabase();
  closeRedis();
  vi.unstubAllEnvs();
});

it("publishes selected and full flagship batches without rewriting published courses", async () => {
  expect(seed("--", "--course", advancedDsaCpp.slug)).toContain(
    "created   " + advancedDsaCpp.slug,
  );
  const first = await snapshot();
  expect(first.courses).toHaveLength(1);
  expect(first.courses[0]).toMatchObject({
    slug: advancedDsaCpp.slug,
    status: "PUBLISHED",
    visibility: "PUBLIC",
    estimatedMinutes: 4370,
    prerequisites: advancedDsaCpp.prerequisites,
    embeddingModel: null,
  });
  const lessons = first.courses[0]?.lessons ?? [];
  expect(lessons).toHaveLength(46);
  expect(
    lessons.filter((lesson) => lesson.sourceType === "YOUTUBE_VIDEO"),
  ).toHaveLength(40);
  expect(
    lessons.every((lesson) => lesson.aiNotesMarkdown && lesson.cachedQuizJson),
  ).toBe(true);
  expect(first.usage).toBe(0);

  const selected = seed("--", "--flagships", "--course", systemDesign.slug);
  expect(selected).toContain("created   " + systemDesign.slug);
  expect(selected).not.toContain(advancedDsaCpp.slug);
  const published = await snapshot();
  const dsa = published.courses.find(
    ({ slug }) => slug === advancedDsaCpp.slug,
  );
  const design = published.courses.find(
    ({ slug }) => slug === systemDesign.slug,
  );
  if (!dsa || !design) throw new Error("Published catalog is incomplete");
  expect(dsa).toEqual(first.courses[0]);
  expect(published.usage).toBe(0);
  const expected = systemDesign.modules.flatMap((module) => module.lessons);

  expect(seed("--", "--flagships", "--course", systemDesign.slug)).toContain(
    "unchanged " + systemDesign.slug,
  );
  expect(seed("--", "--flagships", "--course", aiEngineering.slug)).toContain(
    "created   " + aiEngineering.slug,
  );
  expect(
    seed("--", "--flagships", "--course", fullStackTypeScript.slug),
  ).toContain("created   " + fullStackTypeScript.slug);
  expect(seed("--", "--flagships", "--course", coreCs.slug)).toContain(
    "created   " + coreCs.slug,
  );
  const protectedCatalog = await snapshot();
  expect(protectedCatalog.courses).toHaveLength(5);

  // The full run publishes every registered flagship that is not published yet.
  const pinned = new Set(protectedCatalog.courses.map(({ slug }) => slug));
  const added = catalog.filter(({ slug }) => !pinned.has(slug));
  expect(added.map(({ slug }) => slug)).toContain(cloudEngineering.slug);
  const fullCatalog = seed();
  for (const slug of pinned) expect(fullCatalog).toContain("unchanged " + slug);
  for (const { slug } of added)
    expect(fullCatalog).toContain("created   " + slug);
  const complete = await snapshot();
  expect(complete.courses).toHaveLength(catalog.length);
  expect(new Set(complete.courses.map(({ slug }) => slug))).toEqual(
    new Set(catalog.map(({ slug }) => slug)),
  );
  const ai = complete.courses.find(({ slug }) => slug === aiEngineering.slug);
  const fullStack = complete.courses.find(
    ({ slug }) => slug === fullStackTypeScript.slug,
  );
  const cs = complete.courses.find(({ slug }) => slug === coreCs.slug);
  const cloud = complete.courses.find(
    ({ slug }) => slug === cloudEngineering.slug,
  );
  if (!ai || !fullStack || !cs || !cloud)
    throw new Error("Published catalog is incomplete");
  expect(complete.courses.filter(({ slug }) => pinned.has(slug))).toEqual(
    protectedCatalog.courses,
  );
  expect(complete.usage).toBe(0);
  const rerun = seed(
    "--",
    "--flagships",
    ...added.flatMap(({ slug }) => ["--course", slug]),
  );
  for (const { slug } of added) expect(rerun).toContain("unchanged " + slug);
  expect(await snapshot()).toEqual(complete);

  for (const source of ["", ...sourceFilters, "readme"]) {
    const url = new URL("http://localhost:3000/api/courses");
    url.searchParams.set("limit", "50");
    if (source) url.searchParams.set("source", source);
    const response = await browse(
      new Request(url, {
        headers: { "x-forwarded-for": "192.0.2.50" },
      }),
    );
    expect(response.status).toBe(200);
    const { items } = libraryPage.parse(await response.json());
    expect(items).toHaveLength(catalog.length);
    expect(items).toEqual(
      expect.arrayContaining(
        complete.courses.map(({ id, title, lessons }): unknown =>
          expect.objectContaining({ id, title, lessonCount: lessons.length }),
        ),
      ),
    );
    expect(items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: dsa.id,
          title: advancedDsaCpp.title,
          lessonCount: 46,
        }),
        expect.objectContaining({
          id: design.id,
          title: systemDesign.title,
          lessonCount: expected.length,
        }),
        expect.objectContaining({
          id: ai.id,
          title: aiEngineering.title,
          lessonCount: ai.lessons.length,
        }),
        expect.objectContaining({
          id: fullStack.id,
          title: fullStackTypeScript.title,
          lessonCount: fullStack.lessons.length,
        }),
        expect.objectContaining({
          id: cs.id,
          title: coreCs.title,
          lessonCount: cs.lessons.length,
        }),
        expect.objectContaining({
          id: cloud.id,
          title: cloudEngineering.title,
          lessonCount: cloud.lessons.length,
        }),
      ]),
    );
    for (const item of items) {
      expect(item).toMatchObject({ platform: true, track: "DEEP_MASTERY" });
      expect(new Set(item.sourceMix)).toEqual(new Set(sourceFilters));
    }
  }

  vi.stubEnv("GENERATION_MODE", "fixture");
  vi.stubEnv("QUIZ_GENERATION_ENABLED", "false");
  vi.stubEnv("MAX_COURSE_LESSONS", "100");
  const ip = "192.0.2.51";
  const roadmap = await readCourse(null, design.id, ip);
  if (!roadmap.ok) throw new Error(roadmap.error);
  const course = roadmap.value;
  expect(course).toMatchObject({
    status: "PUBLISHED",
    visibility: "PUBLIC",
    build: null,
    prerequisites: systemDesign.prerequisites,
    track: "DEEP_MASTERY",
  });
  const nodes = course.modules.flatMap(({ lessons }) => lessons);
  expect(nodes.map(({ title }) => title)).toEqual(
    expected.map(({ title }) => title),
  );
  expect(nodes.map(({ sourceUrl }) => sourceUrl)).toEqual(
    expected.map(({ source }) => source.url),
  );
  expect(nodes.every(({ curatedQuiz }) => curatedQuiz)).toBe(true);
  const byKey = new Map(expected.map(({ key }, i) => [key, nodes[i]?.id]));
  expect(course.edges).toHaveLength(nodes.length - 1);
  expect(course.edges).toEqual(
    expect.arrayContaining(
      systemDesign.edges.map(([from, to]) => ({
        from: byKey.get(from),
        to: byKey.get(to),
      })),
    ),
  );
  const { states } = computeStates(course, {});
  const firstNode = nodes[0];
  const secondNode = nodes[1];
  if (!firstNode || !secondNode) throw new Error("Missing first roadmap nodes");
  expect(states.get(firstNode.id)).toBe("available");
  expect(states.get(secondNode.id)).toBe("locked");

  const capstone = design.lessons.find(({ slug }) => slug === "cap-defense");
  const reading = design.lessons.find(({ slug }) => slug === "pagination-qa");
  const authoredQuiz = expected.find(({ key }) => key === "cap-defense")?.quiz;
  if (!capstone || !reading || !authoredQuiz)
    throw new Error("Missing flagship artifacts");
  const detail = await lessonDetail(null, capstone.id, ip);
  if (!detail.ok) throw new Error(detail.error);
  expect(detail.value.aiNotesMarkdown).toContain("Full-credit evidence");
  expect(await getLessonQuiz(null, reading.id, ip)).toMatchObject({ ok: true });
  const publicQuiz = await getLessonQuiz(null, capstone.id, ip);
  if (!publicQuiz.ok) throw new Error(publicQuiz.error);
  expect(publicQuiz.value.questions).toHaveLength(5);
  for (const question of publicQuiz.value.questions)
    expect(Object.keys(question).sort()).toEqual(["choices", "id", "prompt"]);
  const answers = buildQuiz(authoredQuiz).questions.map(
    ({ id, correctChoiceId }) => ({
      questionId: id,
      choiceId: correctChoiceId,
    }),
  );
  const db = getDatabase();
  const learner = await db.user.create({
    data: {
      id: "system-design-learner",
      name: "Design learner",
      email: "design@example.test",
    },
  });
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
  const copies = copied.value.modules.flatMap(({ lessons }) => lessons);
  expect(copies.map(({ sourceUrl }) => sourceUrl)).toEqual(
    nodes.map(({ sourceUrl }) => sourceUrl),
  );
  const copiedCapstone = copies.at(-1);
  if (!copiedCapstone) throw new Error("Missing capstone copy");
  expect(await getLessonQuiz(learner.id, copiedCapstone.id, ip)).toMatchObject({
    ok: true,
  });
  expect(await db.user.findUnique({ where: { id: learner.id } })).toMatchObject(
    {
      courseCredits: learner.courseCredits,
    },
  );
  const markdown = courseMarkdown(
    copied.value,
    new Map(),
    "https://myllabus.test",
  );
  for (const node of copies) {
    expect(markdown).toContain(node.title);
    expect(markdown).toContain(node.sourceUrl);
  }
  const calendar = courseCalendar(
    copied.value,
    new Map(),
    {
      days: [0, 1, 2, 3, 4, 5, 6],
      time: "19:00",
      minutesPerDay: 120,
    },
    "https://myllabus.test",
  );
  expect(calendar.match(/BEGIN:VEVENT/g)).toHaveLength(copies.length);

  await db.lesson.update({
    where: { id: copiedCapstone.id },
    data: { quizModel: "fixture", contentCompleteness: "FULL_TEXT" },
  });
  const unavailable = { ok: false, status: 404, error: "QUIZ_UNAVAILABLE" };
  expect(await getLessonQuiz(learner.id, copiedCapstone.id, ip)).toMatchObject(
    unavailable,
  );
  expect(
    await gradeLessonQuiz(learner.id, copiedCapstone.id, ip, { answers }),
  ).toMatchObject(unavailable);
  expect(await db.llmUsage.count()).toBe(0);

  const tutor = await prepareTutor(
    learner.id,
    capstone.id,
    {
      message: "How should a buyer's ambiguous payment capture be reconciled?",
    },
    ip,
  );
  if (!tutor.ok) throw new Error(tutor.error);
  const reply = await tutor.value();
  expect(reply.onTopic).toBe(true);
  expect(reply.citations).toHaveLength(1);
  const citation = await db.lessonChunk.findFirst({
    where: { id: { in: reply.citations }, lessonId: capstone.id },
  });
  expect(citation?.text).toContain("capture");
  expect(await db.llmUsage.count({ where: { operation: "EMBEDDING" } })).toBe(
    0,
  );
}, 120_000);
