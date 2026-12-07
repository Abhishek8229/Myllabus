// Long-course build lifecycle: the whole syllabus is saved before any lesson, topics build one by
// one inside the session window, a timed-out session pauses cleanly before the next unbuilt
// topic, and "Resume Course Build" unlocks 24 hours after the pause. Quizzes stay paused.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { closeDatabase, getDatabase } from "@myllabus/db";
import { request as providerTransport } from "@myllabus/ingest";
import { closeRedis, markProviderExhausted } from "@myllabus/queue";
import { GET as readBuild } from "../../web/src/app/api/courses/[id]/build/route.ts";
import { POST as resume } from "../../web/src/app/api/courses/[id]/build/resume/route.ts";
import { startGenerationWorkers } from "../src/processors/workers.ts";
import {
  call,
  configureAuth,
  configureFixtureGeneration,
  providerStub,
  read,
  resetProviderWindows,
  route,
  settledJob,
  signIn,
  submitIntake,
} from "./support/harness.ts";

const stub = providerStub();
let stopWorkers: (() => Promise<void>) | undefined;
let learner = "",
  outsider = "";
const day = 24 * 3600000;

beforeAll(async () => {
  configureFixtureGeneration();
  configureAuth();
  // Production defaults: quizzes paused, 20-minute sessions, 24-hour resume delay.
  vi.stubEnv("QUIZ_GENERATION_ENABLED", "false");
  stub.server.listen({ onUnhandledRequest: "error" });
  learner = await signIn("learner");
  outsider = await signIn("outsider");
  stopWorkers = await startGenerationWorkers(vi.fn(), providerTransport);
});

afterAll(async () => {
  try {
    await stopWorkers?.();
    await closeDatabase();
    closeRedis();
    stub.server.close();
  } finally {
    vi.unstubAllEnvs();
  }
});

const buildBody = z.object({
  status: z.string(),
  session: z.number(),
  total: z.number(),
  readyCount: z.number(),
  canResume: z.boolean(),
  resumeAvailableAt: z.string().nullable(),
  topics: z.array(
    z.object({
      key: z.string(),
      status: z.string(),
      lessonId: z.string().nullable(),
      alternateShortfall: z.number().nullable(),
      prerequisiteKeys: z.array(z.string()),
    }),
  ),
});

describe("long-course build", () => {
  it("saves the master syllabus first, pauses cleanly at the session deadline and resumes 24 hours later", async () => {
    await resetProviderWindows();
    const db = getDatabase();
    // Hold the second module's discovery so the deadline passes while lesson-3 is in progress.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const gate = stub.inject(
      "held module 2 search",
      (u) =>
        u.hostname === "en.wikipedia.org" &&
        u.searchParams.get("gsrsearch") === "Volcanic soil chemistry module 2",
      async () => {
        await held;
        return undefined;
      },
    );
    const { requestId } = await submitIntake(learner, {
      topic: "Volcanic soil chemistry",
    });
    await vi.waitFor(
      () => {
        expect(gate.hits).toBe(1);
      },
      { timeout: 60_000, interval: 50 },
    );

    // The full tree exists before most lessons do, and the requester already points at it.
    const request = await db.courseRequest.findUniqueOrThrow({
      where: { id: requestId },
    });
    const courseId = request.courseId ?? "";
    expect(courseId).not.toBe("");
    expect(request.resolution).toBeNull();
    const course = await db.course.findUniqueOrThrow({
      where: { id: courseId },
      include: { modules: true, build: { include: { topics: true } } },
    });
    expect(course.modules).toHaveLength(2);
    expect(course.build?.topics).toHaveLength(6);
    expect(
      await db.enrollment.count({ where: { courseId, userId: "learner" } }),
    ).toBe(1);
    const tree = await read(
      await readBuild(
        call("GET", `/api/courses/${courseId}/build`, { cookie: learner }),
        route(courseId),
      ),
      buildBody,
    );
    expect(tree.total).toBe(6);
    expect(tree.topics.find((t) => t.key === "lesson-5")).toMatchObject({
      status: "PENDING",
      prerequisiteKeys: ["lesson-4"],
    });
    expect(
      tree.topics.some(
        (t) => t.status === "READY" && t.lessonId && t.alternateShortfall === 2,
      ),
    ).toBe(true);
    expect(tree.topics.find((t) => t.key === "lesson-3")?.status).toBe(
      "BUILDING",
    );
    expect(
      tree.topics.filter((t) => t.status === "PENDING").map((t) => t.key),
    ).toEqual(["lesson-4", "lesson-5"]);

    // The 20-minute window ends while lesson-3 is building.
    await db.$executeRaw`UPDATE course_builds SET session_deadline_at = session_started_at, updated_at = now() WHERE course_id = ${courseId}::uuid`;
    release();
    const job = await vi.waitFor(
      async () => {
        const row = await db.generationJob.findFirstOrThrow({
          where: { build: { courseId } },
        });
        if (row.status !== "PAUSED") throw new Error("still " + row.status);
        return row;
      },
      { timeout: 60_000, interval: 200 },
    );
    stub.clear();
    const paused = await db.courseBuild.findUniqueOrThrow({
      where: { courseId },
      include: { topics: { orderBy: { position: "asc" } } },
    });
    expect(paused).toMatchObject({
      status: "PAUSED",
      pauseReason: "SESSION_TIMEOUT",
      session: 1,
    });
    // The topic in progress finished; the build stopped at the first unbuilt topic.
    expect(paused.topics.map((t) => [t.key, t.status])).toEqual([
      ["lesson-0", "READY"],
      ["lesson-1", "READY"],
      ["lesson-2", "READY"],
      ["lesson-3", "READY"],
      ["lesson-4", "PENDING"],
      ["lesson-5", "PENDING"],
    ]);
    expect(
      (paused.resumeAvailableAt?.getTime() ?? 0) -
        (paused.pausedAt?.getTime() ?? 0),
    ).toBe(day);
    expect(job.finishedAt).toBeNull();

    // Built lessons are playable: real verified sources, at most two locked alternates, no quiz.
    const lessons = await db.lesson.findMany({
      where: { courseId },
      include: { alternates: true, chunks: true },
    });
    expect(lessons).toHaveLength(4);
    const urls = lessons.flatMap((l) => [
      l.sourceUrl,
      ...l.alternates.map((a) => a.sourceUrl),
    ]);
    expect(new Set(urls).size).toBe(urls.length);
    for (const l of lessons) {
      expect(l.sourceUrl).toMatch(/^https:\/\//);
      expect(l.alternates.length).toBeLessThanOrEqual(2);
      expect(l.cachedQuizJson).toBeNull();
      expect(l.chunks.length).toBeGreaterThan(0);
    }
    expect(
      await db.llmUsage.count({
        where: { generationJobId: job.id, operation: "LESSON_QUIZ" },
      }),
    ).toBe(0);
    expect(await db.skillTreeEdge.count({ where: { courseId } })).toBe(3);

    // Resume stays locked for 24 hours and is limited to enrolled learners.
    const path = `/api/courses/${courseId}/build/resume`;
    expect((await resume(call("POST", path), route(courseId))).status).toBe(
      401,
    );
    expect(
      (await resume(call("POST", path, { cookie: outsider }), route(courseId)))
        .status,
    ).toBe(403);
    const locked = await resume(
      call("POST", path, { cookie: learner }),
      route(courseId),
    );
    expect(locked.status).toBe(409);
    expect(await locked.json()).toEqual({ error: "RESUME_LOCKED" });
    const view = await read(
      await readBuild(
        call("GET", `/api/courses/${courseId}/build`),
        route(courseId),
      ),
      buildBody,
    );
    expect(view).toMatchObject({
      status: "PAUSED",
      canResume: false,
      readyCount: 4,
    });

    // A day later the button unlocks and the next session builds the remaining topics.
    await db.$executeRaw`UPDATE course_builds SET paused_at = paused_at - interval '1 day', resume_available_at = resume_available_at - interval '1 day', updated_at = now() WHERE course_id = ${courseId}::uuid`;
    const resumed = await read(
      await resume(call("POST", path, { cookie: learner }), route(courseId)),
      buildBody,
    );
    expect(resumed).toMatchObject({ status: "BUILDING", session: 2 });
    expect(
      (await resume(call("POST", path, { cookie: learner }), route(courseId)))
        .status,
    ).toBe(409);
    const done = await settledJob(requestId);
    expect(done).toMatchObject({
      status: "SUCCEEDED",
      courseId,
      bullmqJobId: "course-generate-" + done.id + "-s2",
    });
    const complete = await db.courseBuild.findUniqueOrThrow({
      where: { courseId },
      include: { topics: true },
    });
    expect(complete.status).toBe("COMPLETE");
    expect(complete.topics.every((t) => t.status === "READY")).toBe(true);
    expect(await db.lesson.count({ where: { courseId } })).toBe(6);
    expect(await db.skillTreeEdge.count({ where: { courseId } })).toBe(5);
    expect(
      await db.courseRequest.findUniqueOrThrow({ where: { id: requestId } }),
    ).toMatchObject({
      resolution: "GENERATED",
      courseId,
    });
  }, 180_000);

  it("pauses before the next topic when an essential provider reaches its 24-hour cap", async () => {
    await resetProviderWindows();
    const db = getDatabase();
    await markProviderExhausted("embeddings", "pacific-day", 3600000, "daily");
    const { requestId } = await submitIntake(learner, {
      topic: "Quantum error correction",
    });
    const courseId = await vi.waitFor(
      async () => {
        const build = await db.courseBuild.findFirstOrThrow({
          where: { course: { requests: { some: { id: requestId } } } },
        });
        if (build.status !== "PAUSED") throw new Error("still " + build.status);
        return build.courseId;
      },
      { timeout: 60_000, interval: 200 },
    );
    expect(
      await db.courseBuild.findUniqueOrThrow({ where: { courseId } }),
    ).toMatchObject({
      pauseReason: "PROVIDER_EXHAUSTED",
      exhaustedProvider: "embeddings",
    });
    expect(
      await db.courseBuildTopic.count({
        where: { courseId, status: "PENDING" },
      }),
    ).toBe(6);
    await resetProviderWindows();
  }, 90_000);
});
