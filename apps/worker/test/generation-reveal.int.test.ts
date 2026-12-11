// Stage 3 critical path: intake through the web Route Handlers, generation in the worker, and the
// server-owned reveal threshold. A course is never exposed to its requester before
// course_requests.min_reveal_at, even when it is ready or served from the cache, and the same
// input regenerates the same course from empty caches.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { closeDatabase, getDatabase } from "@myllabus/db";
import { request as providerTransport } from "@myllabus/ingest";
import { closeRedis, getRedis } from "@myllabus/queue";
import { POST as generate } from "../../web/src/app/api/courses/generate/route.ts";
import { GET as poll } from "../../web/src/app/api/requests/[id]/route.ts";
import { GET as events } from "../../web/src/app/api/requests/[id]/events/route.ts";
import { GET as browse } from "../../web/src/app/api/courses/route.ts";
import { GET as me } from "../../web/src/app/api/me/route.ts";
import { startGenerationWorkers } from "../src/processors/workers.ts";
import {
  call,
  configureAuth,
  configureFixtureGeneration,
  eventReader,
  providerStub,
  read,
  resetProviderWindows,
  route,
  settledJob,
  signIn,
  submitIntake,
} from "./support/harness.ts";

const theaterMs = 60_000;
const stub = providerStub();
let stopWorkers: (() => Promise<void>) | undefined;
let ada = "",
  grace = "",
  linus = "";
let firstRequest = "",
  firstCourse = "";

beforeAll(async () => {
  configureFixtureGeneration();
  configureAuth();
  // A floor well above generation time makes "ready but not yet revealed" deterministic.
  vi.stubEnv("THEATER_MIN_MS", String(theaterMs));
  // Mirror articles are deduplicated to whichever copy is ingested first. One web fetch at a
  // time keeps that order FIFO, so two runs can be compared byte for byte.
  vi.stubEnv("FIRECRAWL_GLOBAL_CONCURRENCY", "1");
  stub.server.listen({ onUnhandledRequest: "error" });
  ada = await signIn("ada");
  grace = await signIn("grace");
  linus = await signIn("linus");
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

const snapshot = z.object({
  minRevealAt: z.iso.datetime(),
  status: z.enum(["WAITING", "READY", "FAILED"]),
  stage: z.string().nullable(),
  pct: z.number(),
  error: z.string().nullable(),
  slug: z.string().optional(),
  courseId: z.uuid().optional(),
});
const library = z.object({ items: z.array(z.object({ id: z.uuid() })) });
const dashboard = z.object({
  learning: z.array(z.object({ id: z.uuid() })),
  requests: z.array(snapshot.extend({ id: z.uuid() })),
});

async function progress(cookie: string, id: string) {
  return poll(call("GET", "/api/requests/" + id, { cookie }), route(id));
}
async function stream(cookie: string, id: string) {
  return events(
    call("GET", "/api/requests/" + id + "/events", { cookie }),
    route(id),
  );
}
async function listed(cookie?: string) {
  const response = await browse(
    call("GET", "/api/courses?sort=new&limit=50", cookie ? { cookie } : {}),
  );
  expect(response.status).toBe(200);
  return (await read(response, library)).items.map((c) => c.id);
}
async function learning(cookie: string) {
  return read(await me(call("GET", "/api/me", { cookie })), dashboard);
}

async function fingerprint(courseId: string) {
  const course = await getDatabase().course.findUniqueOrThrow({
    where: { id: courseId },
    include: {
      modules: { orderBy: { position: "asc" } },
      lessons: { include: { chunks: { orderBy: { ordinal: "asc" } } } },
      skillTreeEdges: true,
    },
  });
  const moduleIndex = new Map(course.modules.map((m, i) => [m.id, i]));
  const slug = new Map(course.lessons.map((l) => [l.id, l.slug]));
  return {
    course: {
      title: course.title,
      summary: course.summary,
      topic: course.topic,
      level: course.level,
      steerDirection: course.steerDirection,
      cacheKey: course.cacheKey,
      estimatedMinutes: course.estimatedMinutes,
      kind: course.kind,
      visibility: course.visibility,
      embeddingModel: course.embeddingModel,
    },
    modules: course.modules.map((m) => ({
      title: m.title,
      position: m.position,
    })),
    lessons: course.lessons
      .map((l) => ({
        module: moduleIndex.get(l.moduleId),
        position: l.position,
        slug: l.slug,
        title: l.title,
        summary: l.summary,
        objectives: l.objectives,
        estimatedMinutes: l.estimatedMinutes,
        sourceType: l.sourceType,
        sourceUrl: l.sourceUrl,
        sourceTitle: l.sourceTitle,
        sourceAuthor: l.sourceAuthor,
        sourceLicense: l.sourceLicense,
        youtubeVideoId: l.youtubeVideoId,
        githubRepoFullName: l.githubRepoFullName,
        contentCompleteness: l.contentCompleteness,
        contentHash: l.contentHash,
        contentTokenCount: l.contentTokenCount,
        transcriptOrMarkdown: l.transcriptOrMarkdown,
        quiz: l.cachedQuizJson,
        quizSchemaVersion: l.quizSchemaVersion,
        quizModel: l.quizModel,
        embeddingModel: l.embeddingModel,
        chunks: l.chunks.map((c) => ({
          ordinal: c.ordinal,
          text: c.text,
          tokenCount: c.tokenCount,
          embeddingModel: c.embeddingModel,
        })),
      }))
      .sort(
        (a, b) => (a.module ?? 0) - (b.module ?? 0) || a.position - b.position,
      ),
    edges: course.skillTreeEdges
      .map(
        (e) =>
          String(slug.get(e.fromLessonId)) +
          ">" +
          String(slug.get(e.toLessonId)),
      )
      .sort(),
  };
}

describe("reveal threshold", () => {
  it("publishes the course but withholds it from every requester-facing endpoint until min_reveal_at", async () => {
    const before = Date.now();
    const accepted = await submitIntake(ada, { topic: "Distributed systems" });
    firstRequest = accepted.requestId;
    const db = getDatabase();
    const row = await db.courseRequest.findUniqueOrThrow({
      where: { id: firstRequest },
    });
    // The server sets the timestamp; the client only receives it.
    expect(row.minRevealAt.getTime() - row.createdAt.getTime()).toBe(theaterMs);
    expect(accepted.minRevealAt).toBe(row.minRevealAt.toISOString());
    expect(row.createdAt.getTime()).toBeGreaterThanOrEqual(before - 1000);

    const live = eventReader(await stream(ada, firstRequest));
    const first = await live.next();
    expect(first).toMatchObject({
      event: "stage",
      data: { status: "WAITING" },
    });
    expect(first?.data).not.toHaveProperty("slug");

    const job = await settledJob(firstRequest);
    expect(job.status).toBe("SUCCEEDED");
    firstCourse = job.courseId ?? "";
    expect(
      await db.course.findUniqueOrThrow({ where: { id: firstCourse } }),
    ).toMatchObject({ kind: "CANONICAL", status: "PUBLISHED" });

    const waiting = await read(await progress(ada, firstRequest), snapshot);
    expect(waiting).toMatchObject({ status: "WAITING", pct: 100 });
    expect(waiting).not.toHaveProperty("slug");
    expect(waiting).not.toHaveProperty("courseId");
    // Response time and listings must not reveal the course to its requester early.
    expect(await listed(ada)).not.toContain(firstCourse);
    expect(await listed(grace)).toContain(firstCourse);
    expect(await listed()).toContain(firstCourse);
    const early = await learning(ada);
    expect(early.learning.map((c) => c.id)).not.toContain(firstCourse);
    expect(early.requests).toEqual([
      expect.objectContaining({ id: firstRequest, status: "WAITING" }),
    ]);
    expect(early.requests[0]).not.toHaveProperty("slug");

    // Simulate the remaining theater time passing on the server clock.
    await db.$executeRaw`UPDATE course_requests SET min_reveal_at = now() - interval '1 second' WHERE id = ${firstRequest}::uuid`;
    let ready = await live.next();
    while (ready?.event === "stage") {
      expect(ready.data).not.toHaveProperty("slug");
      ready = await live.next();
    }
    expect(ready).toMatchObject({
      event: "ready",
      data: { status: "READY", courseId: firstCourse },
    });
    expect(await live.closed()).toBe(true);
    const revealed = await read(await progress(ada, firstRequest), snapshot);
    expect(revealed).toMatchObject({ status: "READY", courseId: firstCourse });
    expect(revealed.slug).toMatch(/^distributed-systems-/);
    expect(await listed(ada)).toContain(firstCourse);
    expect((await learning(ada)).learning.map((c) => c.id)).toContain(
      firstCourse,
    );
  }, 90_000);

  it("keeps the floor for cache hits with zero credits", async () => {
    const db = getDatabase();
    const jobs = await db.generationJob.count();
    expect(
      await db.user.findUniqueOrThrow({ where: { id: "ada" } }),
    ).toMatchObject({ courseCredits: 1 });
    await db.user.update({ where: { id: "ada" }, data: { courseCredits: 0 } });
    try {
      const exact = await submitIntake(ada, {
        topic: "  Distributed SYSTEMS  ",
      });
      const semantic = await submitIntake(ada, {
        topic: "Distributed-systems!",
      });
      const rows = await Promise.all(
        [exact.requestId, semantic.requestId].map((id) =>
          db.courseRequest.findUniqueOrThrow({ where: { id } }),
        ),
      );
      expect(
        rows.map((r) => [
          r.resolution,
          r.courseId,
          r.minRevealAt.getTime() - r.createdAt.getTime(),
        ]),
      ).toEqual([
        ["EXACT_CACHE_HIT", firstCourse, theaterMs],
        ["SEMANTIC_CACHE_HIT", firstCourse, theaterMs],
      ]);
      expect(rows[1]?.semanticDistance).toBeLessThan(0.01);
      for (const id of [exact.requestId, semantic.requestId]) {
        const hit = await read(await progress(ada, id), snapshot);
        expect(hit).toMatchObject({ status: "WAITING", pct: 100 });
        expect(hit).not.toHaveProperty("slug");
        const frames = eventReader(await stream(ada, id));
        expect((await frames.next())?.event).toBe("stage");
        await frames.cancel();
      }
      expect(
        await db.user.findUniqueOrThrow({ where: { id: "ada" } }),
      ).toMatchObject({ courseCredits: 0 });
      const exhausted = await generate(
        call("POST", "/api/courses/generate", {
          cookie: ada,
          body: { topic: "Compiler construction" },
        }),
      );
      expect(exhausted.status).toBe(429);
      expect(await exhausted.json()).toEqual({ error: "NO_COURSE_CREDITS" });
      expect(await db.generationJob.count()).toBe(jobs);
    } finally {
      await db.user.update({
        where: { id: "ada" },
        data: { courseCredits: 1 },
      });
    }
  });

  it("refuses to run with a theater floor below 15 seconds and applies exactly 15 seconds by default", async () => {
    const db = getDatabase();
    const count = await db.courseRequest.count();
    vi.stubEnv("THEATER_MIN_MS", "14999");
    try {
      const response = await generate(
        call("POST", "/api/courses/generate", {
          cookie: grace,
          body: { topic: "Distributed systems" },
        }),
      );
      expect(response.status).toBe(503);
      expect(await db.courseRequest.count()).toBe(count);
      vi.stubEnv("THEATER_MIN_MS", undefined);
      const hit = await submitIntake(grace, { topic: "Distributed systems" });
      const row = await db.courseRequest.findUniqueOrThrow({
        where: { id: hit.requestId },
      });
      expect(row.resolution).toBe("EXACT_CACHE_HIT");
      expect(row.minRevealAt.getTime() - row.createdAt.getTime()).toBe(15_000);
    } finally {
      vi.stubEnv("THEATER_MIN_MS", String(theaterMs));
    }
  });

  it("rejects unauthenticated, cross-user and malformed intake and progress requests", async () => {
    const intake = (body: unknown, cookie = ada, contentType?: string) =>
      generate(
        call("POST", "/api/courses/generate", {
          cookie,
          ...(typeof body === "string" ? { rawBody: body } : { body }),
          ...(contentType ? { contentType } : {}),
        }),
      );
    expect((await intake({ topic: "Graphs" }, "")).status).toBe(401);
    expect((await intake({ topic: "Graphs" }, ada, "text/plain")).status).toBe(
      415,
    );
    expect((await intake("{")).status).toBe(400);
    for (const body of [
      { topic: "" },
      { topic: "Graphs", startFromBeginner: false },
      { topic: "Graphs", startFromBeginner: true, priorKnowledge: "BFS" },
      { topic: "Graphs", userId: "grace" },
      { topic: "x".repeat(201) },
    ])
      expect((await intake(body)).status).toBe(422);
    expect(
      (
        await generate(
          call("POST", "/api/courses/generate", {
            cookie: ada,
            body: { topic: "Graphs" },
            origin: "https://attacker.example",
          }),
        )
      ).status,
    ).toBe(403);

    expect((await progress("", firstRequest)).status).toBe(401);
    expect((await stream("", firstRequest)).status).toBe(401);
    // Another learner cannot learn that the request exists.
    expect((await progress(grace, firstRequest)).status).toBe(404);
    expect((await stream(grace, firstRequest)).status).toBe(404);
    expect((await progress(ada, "not-a-uuid")).status).toBe(404);
    expect((await progress(ada, crypto.randomUUID())).status).toBe(404);
  });
});

describe("deterministic generation", () => {
  it("regenerates an identical course from empty caches for the same input", async () => {
    const db = getDatabase();
    const original = await fingerprint(firstCourse);
    expect(original.lessons).toHaveLength(6);
    expect(new Set(original.lessons.map((l) => l.sourceType))).toEqual(
      new Set(["YOUTUBE_VIDEO", "GITHUB_README", "WEB_ARTICLE"]),
    );
    expect(original.edges).toEqual([
      "lesson-0>lesson-1",
      "lesson-1>lesson-2",
      "lesson-2>lesson-3",
      "lesson-3>lesson-4",
      "lesson-4>lesson-5",
    ]);

    // Archive the course and drop every cache layer so nothing can be reused.
    await stopWorkers?.();
    stopWorkers = undefined;
    await db.course.update({
      where: { id: firstCourse },
      data: { status: "ARCHIVED" },
    });
    await db.urlCache.deleteMany();
    await db.searchCache.deleteMany();
    const redis = getRedis();
    for (const pattern of [
      "generation:*",
      "embedding:*",
      "chunk-embedding:*",
      "intake:*",
    ]) {
      let cursor = "0";
      do {
        const [next, keys] = await redis.scan(
          cursor,
          "MATCH",
          pattern,
          "COUNT",
          500,
        );
        cursor = next;
        if (keys.length) await redis.del(...keys);
      } while (cursor !== "0");
    }
    await resetProviderWindows();
    const calls = stub.calls.length;
    stopWorkers = await startGenerationWorkers(vi.fn(), providerTransport);

    const again = await submitIntake(linus, { topic: "Distributed systems" });
    const job = await settledJob(again.requestId);
    expect(job.status).toBe("SUCCEEDED");
    expect(job.courseId).not.toBe(firstCourse);
    // Discovery and ingestion really ran again.
    expect(stub.calls.length - calls).toBeGreaterThanOrEqual(15);
    expect(
      await db.llmUsage.groupBy({
        by: ["operation"],
        where: {
          generationJobId: job.id,
          operation: { not: "PROVIDER_REQUEST" },
        },
        _count: true,
        orderBy: { operation: "asc" },
      }),
    ).toEqual(
      expect.arrayContaining([
        // One design, two module drafts and one review per module (was one critic per module
        // and check: 13 calls).
        { operation: "COURSE_PLAN", _count: 5 },
        // One ranking per topic: the long-course build ranks topic by topic.
        { operation: "SOURCE_RANK", _count: 6 },
        { operation: "LESSON_QUIZ", _count: 6 },
      ]),
    );
    expect(await fingerprint(job.courseId ?? "")).toEqual(original);
  }, 120_000);
});
