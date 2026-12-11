import * as ai from "@myllabus/ai";
// Stage 3 failure modes: transient provider errors and timeouts retry with backoff, provider 429s
// wait without spending an attempt, permanent 4xx failures drop one source without failing the
// course, and a course with no verifiable sources fails openly and refunds the learner's quota.
import { setTimeout as delay } from "node:timers/promises";
import { HttpResponse } from "msw";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { z } from "zod";
import { closeDatabase, getDatabase } from "@myllabus/db";
import { digest, request as providerTransport } from "@myllabus/ingest";
import { closeRedis, getRedis, queueFor, queueNames } from "@myllabus/queue";
import type { QueueName } from "@myllabus/queue";
import { GET as poll } from "../../web/src/app/api/requests/[id]/route.ts";
import { GET as events } from "../../web/src/app/api/requests/[id]/events/route.ts";
import { GET as fallback } from "../../web/src/app/api/requests/[id]/fallback/route.ts";
import { fallbackSchema, progressSchema } from "../../web/src/lib/api.ts";
import { POST as generate } from "../../web/src/app/api/courses/generate/route.ts";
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

const stub = providerStub();
let stopWorkers: (() => Promise<void>) | undefined;
const cookies = new Map<string, string>();

beforeAll(async () => {
  configureFixtureGeneration();
  configureAuth();
  stub.server.listen({ onUnhandledRequest: "error" });
  for (const id of ["alpha", "beta", "gamma"])
    cookies.set(id, await signIn(id));
  await getDatabase().user.update({
    where: { id: "beta" },
    data: { courseCredits: 3 },
  });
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

// Provider rolling windows have dedicated tests; reset them so scenarios do not wait on each other.
beforeEach(resetProviderWindows);

function cookie(id: string) {
  const value = cookies.get(id);
  if (!value) throw new Error("Unknown learner " + id);
  return value;
}

/** The fetch child for a URL, whichever topic of the first build session verified it. */
async function childJob(queue: QueueName, generationId: string, url: string) {
  for (let position = 0; position < 40; position++)
    for (const phase of ["fetch", "rfetch"]) {
      const job = await queueFor(queue).getJob(
        generationId +
          "-s1-" +
          phase +
          "-" +
          String(position) +
          "-" +
          digest(url),
      );
      if (job) return job;
    }
  throw new Error("Missing child job for " + url);
}

async function courseShape(courseId: string | null) {
  const db = getDatabase();
  const course = await db.course.findUniqueOrThrow({
    where: { id: courseId ?? "" },
    include: { lessons: true, skillTreeEdges: true },
  });
  const slug = new Map(course.lessons.map((l) => [l.id, l.slug]));
  return {
    lessons: course.lessons.map((l) => l.slug).sort(),
    edges: course.skillTreeEdges
      .map(
        (e) =>
          String(slug.get(e.fromLessonId)) +
          ">" +
          String(slug.get(e.toLessonId)),
      )
      .sort(),
    sources: course.lessons.map((l) => l.sourceUrl),
  };
}

describe("worker retry, timeout and failure paths", () => {
  it("retries a 503 and a timed-out scrape, waits out a 429 without an attempt, and drops a permanently failing source", async () => {
    const unavailable = stub.inject(
      "github metadata 503",
      (u) => u.pathname === "/repos/myllabus-fixtures/unit-1",
      () => new HttpResponse(null, { status: 503 }),
    );
    const missing = stub.inject(
      "github metadata 404",
      (u) => u.pathname === "/repos/myllabus-fixtures/unit-4",
      () => new HttpResponse(null, { status: 404 }),
      10,
    );
    const throttled = stub.inject(
      "videos.list 429",
      // The bulk videos.list check of the first module's single search.list call.
      (u) =>
        u.pathname === "/youtube/v3/videos" &&
        u.searchParams.get("id") === "fixture0000",
      () =>
        new HttpResponse(null, {
          status: 429,
          headers: { "Retry-After": "1" },
        }),
    );
    // The adapter aborts each provider request after 10 seconds.
    const slow = stub.inject(
      "firecrawl scrape timeout",
      (u, body) =>
        u.pathname === "/v2/scrape" &&
        body.includes('"https://docs.example.test/unit-2"'),
      async () => {
        await delay(12_000);
        return HttpResponse.json({ success: false });
      },
    );
    const { requestId } = await submitIntake(cookie("alpha"), {
      topic: "Resilient storage",
    });
    const job = await settledJob(requestId).finally(() => {
      stub.clear();
    });
    expect(job).toMatchObject({ status: "SUCCEEDED", errorCode: null });
    expect(
      [unavailable, missing, throttled, slow].map((f) => [f.name, f.hits]),
    ).toEqual([
      ["github metadata 503", 1],
      ["github metadata 404", 1],
      ["videos.list 429", 1],
      ["firecrawl scrape timeout", 1],
    ]);

    const retried = await childJob(
      queueNames.ingestGithub,
      job.id,
      "https://github.com/myllabus-fixtures/unit-1",
    );
    // attemptsMade includes the successful attempt; the stack trace records the failed one.
    expect([retried.attemptsMade, (retried.stacktrace ?? []).length]).toEqual([
      2, 1,
    ]);
    expect(await retried.isCompleted()).toBe(true);
    const timedOut = await childJob(
      queueNames.ingestWeb,
      job.id,
      "https://docs.example.test/unit-2",
    );
    expect([timedOut.attemptsMade, (timedOut.stacktrace ?? []).length]).toEqual(
      [1, 0],
    );
    expect(await timedOut.isCompleted()).toBe(true);
    const waited = await queueFor(queueNames.sourceDiscover).getJob(
      job.id + "-s1-msearch-0-0-YOUTUBE_SEARCH",
    );
    if (!waited) throw new Error("Missing module search job");
    // The rate-limited start went back to waiting without spending one of the 5 attempts.
    expect(waited.attemptsStarted - waited.attemptsMade).toBe(1);
    expect([waited.attemptsMade, (waited.stacktrace ?? []).length]).toEqual([
      1, 0,
    ]);
    expect(await waited.isCompleted()).toBe(true);
    const dropped = await childJob(
      queueNames.ingestGithub,
      job.id,
      "https://github.com/myllabus-fixtures/unit-4",
    );
    expect(await dropped.isFailed()).toBe(true);
    expect(dropped.failedReason).toBe("PERMANENT_FAILURE");
    expect(dropped.attemptsMade).toBe(1);

    // Losing the only source of one topic marks that topic unavailable; the other five lessons
    // are built and the prerequisite chain stays connected around the gap.
    const shape = await courseShape(job.courseId);
    expect(shape.lessons).toEqual([
      "lesson-0",
      "lesson-1",
      "lesson-2",
      "lesson-3",
      "lesson-5",
    ]);
    expect(shape.edges).toEqual([
      "lesson-0>lesson-1",
      "lesson-1>lesson-2",
      "lesson-2>lesson-3",
      "lesson-3>lesson-5",
    ]);
    expect(
      await getDatabase().courseBuildTopic.findFirstOrThrow({
        where: { courseId: job.courseId ?? "", key: "lesson-4" },
      }),
    ).toMatchObject({ status: "UNAVAILABLE", lessonId: null });
    expect(shape.sources).not.toContain(
      "https://github.com/myllabus-fixtures/unit-4",
    );
    expect(
      await getDatabase().courseRequest.findUniqueOrThrow({
        where: { id: requestId },
      }),
    ).toMatchObject({ resolution: "GENERATED", courseId: job.courseId });
  }, 90_000);

  it("fetches a previously failed source again on the next generation instead of caching the failure", async () => {
    // Distinct words, so the fixture embedder does not resolve it as a semantic cache hit.
    const { requestId } = await submitIntake(cookie("beta"), {
      topic: "Durable message queues",
    });
    const job = await settledJob(requestId);
    expect(job.status).toBe("SUCCEEDED");
    const shape = await courseShape(job.courseId);
    expect(shape.lessons).toHaveLength(6);
    expect(shape.sources).toContain(
      "https://github.com/myllabus-fixtures/unit-4",
    );
    expect(shape.edges).toHaveLength(5);
  }, 60_000);

  it("recovers omitted rankings with lesson searches and isolates an unavailable quiz", async () => {
    const topic = "Cryptographic certificates";
    const db = getDatabase();
    // Omit the first verified rankings, as an under-matching live ranker can.
    const originalRank = ai.rankSources;
    const omitted = new Set(["lesson-0", "lesson-1", "lesson-2"]);
    const rankStub = vi
      .spyOn(ai, "rankSources")
      .mockImplementation((lessons, ...rest) => {
        const key = lessons[0]?.key;
        return key && omitted.delete(key)
          ? Promise.resolve({ matches: [] })
          : originalRank(lessons, ...rest);
      });
    const recovery = stub.inject(
      "lesson search",
      (url, body) => url.pathname === "/v2/search" && body.includes("Explain "),
      async (request) => {
        const body = await request.text();
        const n = body.includes("Index scans")
          ? 0
          : body.includes("Join order")
            ? 1
            : 2;
        return HttpResponse.json({
          success: true,
          data: {
            web: [
              {
                url: "https://docs.example.test/recovery-" + n.toString(),
                title: ["Index scans", "Join order", "Window frames"][n],
              },
            ],
          },
        });
      },
      3,
    );
    stub.inject(
      "verified recovery articles",
      (url, body) =>
        url.pathname === "/v2/scrape" && body.includes("/recovery-"),
      async (request) => {
        const { url } = z
          .object({ url: z.string() })
          .parse(await request.json());
        const n = url.slice(-1);
        return HttpResponse.json({
          success: true,
          data: {
            markdown:
              n === "0"
                ? "Index."
                : "A distinct verified source for lesson " +
                  n +
                  ". Indexes speed up matching.",
            metadata: {
              title: "Recovered source " + n,
              url,
              sourceURL: url,
              statusCode: 200,
            },
          },
        });
      },
      3,
    );
    try {
      const { requestId } = await submitIntake(cookie("beta"), { topic });
      const job = await settledJob(requestId);
      expect(job.status).toBe("SUCCEEDED");
      expect(recovery.hits).toBe(3);
      const lessons = await db.lesson.findMany({
        where: { courseId: job.courseId ?? "" },
      });
      expect(lessons).toHaveLength(6);
      expect(
        lessons.find((l) => l.sourceUrl.endsWith("/recovery-0")),
      ).toMatchObject({ cachedQuizJson: null });
      expect(lessons.some((l) => l.cachedQuizJson !== null)).toBe(true);
    } finally {
      rankStub.mockRestore();
      stub.clear();
    }
  }, 120_000);

  it("fails a course with no verifiable sources openly, streams the failure and refunds the quota", async () => {
    const db = getDatabase();
    await db.user.update({
      where: { id: "gamma" },
      data: { courseCredits: 1 },
    });
    // Fixture courses share topic titles, so earlier tests' cached searches would still find
    // verified sources. Planning evidence is optional, so only the topic build can fail here.
    await db.searchCache.deleteMany({});
    const courses = await db.course.count();
    const timeout = stub.inject(
      "Firecrawl search 408",
      (url, body) =>
        url.pathname === "/v2/search" &&
        body.includes("Unfindable subject module 1"),
      () => new HttpResponse(null, { status: 408 }),
      2,
    );
    stub.inject(
      "all providers 404",
      () => true,
      () => new HttpResponse(null, { status: 404 }),
      1000,
    );
    try {
      const { requestId } = await submitIntake(cookie("gamma"), {
        topic: "Unfindable subject",
      });
      expect(
        await db.user.findUniqueOrThrow({ where: { id: "gamma" } }),
      ).toMatchObject({ courseCredits: 0 });
      // Admission reserved one slot in the shared IP window and recorded that window for refunds.
      const admitted = await db.courseRequest.findUniqueOrThrow({
        where: { id: requestId },
        select: { generationJobId: true },
      });
      const jobId = admitted.generationJobId ?? "";
      const ipWindow = await getRedis().get("gen:refund:" + jobId);
      expect(ipWindow).toMatch(/^gen:ip:[a-f0-9]{64}$/);
      expect(await getRedis().zscore(ipWindow ?? "", jobId)).not.toBeNull();
      const job = await settledJob(requestId);
      expect(job).toMatchObject({
        status: "FAILED",
        errorCode: "NO_VERIFIED_SOURCES",
      });
      expect(timeout.hits).toBe(2);
      await vi.waitFor(async () => {
        expect(
          (
            await db.courseRequest.findUniqueOrThrow({
              where: { id: requestId },
            })
          ).resolution,
        ).toBe("FAILED");
      });
      const status = await poll(
        call("GET", "/api/requests/" + requestId, { cookie: cookie("gamma") }),
        route(requestId),
      );
      const progress = await read(status, progressSchema);
      expect(progress).toMatchObject({
        status: "FAILED",
        error: "NO_VERIFIED_SOURCES",
      });
      expect(progress.diagnostics).toContainEqual({
        service: "wikipedia",
        label: "Wikipedia",
        code: "HTTP 404",
      });
      const stream = await events(
        call("GET", "/api/requests/" + requestId + "/events", {
          cookie: cookie("gamma"),
        }),
        route(requestId),
      );
      const frames = eventReader(stream);
      expect(await frames.next()).toEqual({
        event: "failed",
        data: progress,
      });
      expect(await frames.closed()).toBe(true);
      const fallbackUrl = "/api/requests/" + requestId + "/fallback";
      expect(
        await read(
          await fallback(
            call("GET", fallbackUrl, { cookie: cookie("gamma") }),
            route(requestId),
          ),
          fallbackSchema,
        ),
      ).toMatchObject({
        active: true,
        diagnostics: progress.diagnostics,
      });
      expect(await db.course.count()).toBe(courses);
      expect(
        await db.user.findUniqueOrThrow({ where: { id: "gamma" } }),
      ).toMatchObject({ courseCredits: 1 });
      // The refund released the IP slot and its record; no per-user generation window exists.
      expect(job.id).toBe(jobId);
      expect(await getRedis().exists("gen:refund:" + jobId)).toBe(0);
      expect(await getRedis().zscore(ipWindow ?? "", jobId)).toBeNull();
      expect(await getRedis().keys("gen:user:*")).toEqual([]);
      await resetProviderWindows();
      const retry = await generate(
        call("POST", "/api/courses/generate", {
          cookie: cookie("gamma"),
          body: { topic: "Another unfindable subject" },
        }),
      );
      expect(retry.status).toBe(202);
      const again = await read(retry, z.object({ requestId: z.uuid() }));
      expect((await settledJob(again.requestId)).status).toBe("FAILED");
    } finally {
      stub.clear();
    }
  }, 60_000);

  it("redelivers a committed generation whose queue message was lost before a worker took it", async () => {
    await stopWorkers?.();
    stopWorkers = undefined;
    const { requestId } = await submitIntake(cookie("alpha"), {
      topic: "Quantum error correction",
    });
    const row = await getDatabase().courseRequest.findUniqueOrThrow({
      where: { id: requestId },
      include: { generationJob: true },
    });
    const jobId = "course-generate-" + String(row.generationJobId);
    const queue = queueFor(queueNames.courseGenerate);
    expect(await queue.getJob(jobId)).toBeDefined();
    // Simulates a Redis failover that dropped the message after the database commit.
    await queue.remove(jobId);
    expect(await queue.getJob(jobId)).toBeUndefined();
    expect(row.generationJob).toMatchObject({
      status: "QUEUED",
      bullmqJobId: jobId,
    });
    stopWorkers = await startGenerationWorkers(vi.fn(), providerTransport);
    expect(await settledJob(requestId)).toMatchObject({ status: "SUCCEEDED" });
  }, 60_000);

  it("resumes a generation flow after the worker shuts down in the middle of it", async () => {
    const db = getDatabase();
    // Hold one discovery request open so the shutdown lands while the flow is mid-discovery.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const gate = stub.inject(
      "held Wikipedia search",
      (u) =>
        u.hostname === "en.wikipedia.org" &&
        u.searchParams.get("gsrsearch") === "Volcanic soil chemistry module 2",
      async () => {
        await held;
        return undefined;
      },
    );
    const { requestId } = await submitIntake(cookie("beta"), {
      topic: "Volcanic soil chemistry",
    });
    const { generationJobId } = await db.courseRequest.findUniqueOrThrow({
      where: { id: requestId },
    });
    await vi.waitFor(
      () => {
        expect(gate.hits).toBe(1);
      },
      { timeout: 30_000, interval: 20 },
    );
    // SIGTERM path: worker.close() lets the active job finish and stops taking new ones.
    const closing = stopWorkers?.();
    stopWorkers = undefined;
    release();
    await closing;
    const paused = await db.generationJob.findUniqueOrThrow({
      where: { id: generationJobId ?? "" },
    });
    // The second module's discovery runs while its first topic builds.
    expect(paused.status).toBe("RUNNING");
    expect(["DISCOVERING", "INGESTING"]).toContain(paused.stage);
    stopWorkers = await startGenerationWorkers(vi.fn(), providerTransport);
    const finished = await settledJob(requestId);
    expect(finished.status).toBe("SUCCEEDED");
    const course = await db.course.findUniqueOrThrow({
      where: { id: finished.courseId ?? "" },
      include: { lessons: true, skillTreeEdges: true },
    });
    expect(course.lessons).toHaveLength(6);
    expect(course.skillTreeEdges).toHaveLength(5);
    expect(
      await db.course.count({ where: { cacheKey: course.cacheKey } }),
    ).toBe(1);
  }, 90_000);
});
