import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { GenericContainer, Wait } from "testcontainers";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { z } from "zod";
import { POST } from "../../web/src/app/api/courses/generate/route.ts";
import { GET as events } from "../../web/src/app/api/requests/[id]/events/route.ts";
import { GET as poll } from "../../web/src/app/api/requests/[id]/route.ts";
import { submitCourse, readProgress } from "@myllabus/core";
import { closeDatabase, getDatabase } from "@myllabus/db";
import { generationConfig } from "@myllabus/config";
import {
  getRedis,
  closeRedis,
  acquireFirecrawl,
  releaseFirecrawl,
} from "@myllabus/queue";
import {
  fixtureTransport,
  request as providerTransport,
} from "@myllabus/ingest";
import {
  quizSchema,
  verifyQuiz,
  normalizeIntake,
  embedText,
} from "@myllabus/ai";
import { startGenerationWorkers } from "../src/processors/workers.ts";

// This harness runs both apps. Only the OAuth session lookup and external HTTP are substituted.
vi.mock("@myllabus/core/auth", () => ({
  getAuth: () => ({
    api: {
      getSession: ({ headers }: { headers: Headers }) => {
        const id = headers.get("x-test-learner");
        return Promise.resolve(id ? { user: { id } } : null);
      },
    },
  }),
}));
const endpoint = "http://localhost/api/courses/generate";
async function postIntake(user: string, input: unknown) {
  const response = await POST(
    new Request(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", "x-test-learner": user },
      body: JSON.stringify(input),
    }),
  );
  expect(response.status).toBe(202);
  return z
    .object({ ok: z.literal(true), requestId: z.uuid() })
    .parse(await response.json());
}
const mock = setupServer(
  http.all(/^https:\/\//, async ({ request }) => {
    const data = await fixtureTransport(request.url, {
      body: await request.text(),
    });
    return typeof data === "string"
      ? HttpResponse.text(data)
      : new HttpResponse(JSON.stringify(data), {
          headers: { "Content-Type": "application/json" },
        });
  }),
);
let pg: Awaited<ReturnType<PostgreSqlContainer["start"]>> | undefined;
let redis: Awaited<ReturnType<GenericContainer["start"]>> | undefined;
let stop: (() => Promise<void>) | undefined;
beforeAll(async () => {
  [pg, redis] = await Promise.all([
    new PostgreSqlContainer("pgvector/pgvector:pg17").start(),
    new GenericContainer("valkey/valkey:8")
      .withCommand(["valkey-server", "--maxmemory-policy", "noeviction"])
      .withExposedPorts(6379)
      .withWaitStrategy(Wait.forLogMessage(/Ready to accept connections/))
      .start(),
  ]);
  vi.stubEnv("DATABASE_URL", pg.getConnectionUri());
  vi.stubEnv(
    "REDIS_URL",
    "redis://" + redis.getHost() + ":" + redis.getMappedPort(6379).toString(),
  );
  vi.stubEnv("GENERATION_MODE", "fixture");
  vi.stubEnv("FIRECRAWL_API_KEYS", "fixture-a,fixture-b");
  const root = resolve(import.meta.dirname, "../../..");
  execFileSync(
    process.execPath,
    [resolve(root, "node_modules/prisma/build/index.js"), "migrate", "deploy"],
    { cwd: root, env: { DATABASE_URL: pg.getConnectionUri() } },
  );
  mock.listen({ onUnhandledRequest: "error" });
});
afterAll(async () => {
  try {
    await stop?.();
    await closeDatabase();
    closeRedis();
    mock.close();
  } finally {
    await Promise.all([pg?.stop(), redis?.stop()]);
    vi.unstubAllEnvs();
  }
});
it("requires a session, same-origin browser requests and a bounded JSON intake", async () => {
  expect((await POST(new Request(endpoint, { method: "POST" }))).status).toBe(
    401,
  );
  const make = (body: string, origin: string) =>
    new Request(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-test-learner": "tester",
        origin,
      },
      body,
    });
  expect((await POST(make("{}", "http://other.test"))).status).toBe(403);
  expect((await POST(make("{", "http://localhost"))).status).toBe(400);
  expect((await POST(make("{}", "http://localhost"))).status).toBe(422);
  expect((await POST(make("x".repeat(16385), "http://localhost"))).status).toBe(
    413,
  );
});
it("enforces a rolling 16-call ceiling across two keys even when leases are released", async () => {
  const cfg = generationConfig(),
    fps = ["aa", "bb"];
  const counts = new Map<string, number>();
  for (let i = 0; i < 16; i++) {
    const slot = await acquireFirecrawl(fps, cfg, 1);
    if (typeof slot === "string") throw new Error(slot);
    counts.set(slot.fp, (counts.get(slot.fp) ?? 0) + 1);
    await releaseFirecrawl(slot.fp, slot.lease, 200, 0);
  }
  expect([...counts.values()]).toEqual([8, 8]);
  await expect(acquireFirecrawl(fps, cfg, 1)).resolves.toBe("busy");
  // This Valkey belongs only to this test file.
  await getRedis().flushdb();
});
it("joins simultaneous intakes, ingests all three source types, deduplicates and publishes one complete course", async () => {
  const db = getDatabase();
  for (const id of ["learner", "peer"])
    await db.user.create({
      data: { id, name: id, email: id + "@fixture.test" },
    });
  const input = { topic: "PostgreSQL", startFromBeginner: true };
  const [a, b] = await Promise.all([
    postIntake("learner", input),
    postIntake("peer", input),
  ]);
  expect(a.requestId).not.toBe(b.requestId);
  const ctx = { params: Promise.resolve({ id: a.requestId }) };
  expect(
    (
      await poll(
        new Request(endpoint, { headers: { "x-test-learner": "peer" } }),
        ctx,
      )
    ).status,
  ).toBe(404);
  const stream = await events(
    new Request(endpoint, { headers: { "x-test-learner": "learner" } }),
    ctx,
  );
  const reader = stream.body?.getReader();
  const event = await reader?.read();
  const bytes: unknown = event?.value;
  if (!(bytes instanceof Uint8Array)) throw new Error("Missing SSE frame");
  expect(new TextDecoder().decode(bytes)).toContain("event: stage");
  await reader?.cancel();
  expect(await db.generationJob.count()).toBe(1);
  expect(await db.course.count()).toBe(0);
  stop = await startGenerationWorkers(vi.fn(), providerTransport);
  await vi.waitFor(
    async () => {
      const job = await db.generationJob.findFirstOrThrow();
      expect({
        status: job.status,
        stage: job.stage,
        error: job.errorCode,
      }).toMatchObject({ status: "SUCCEEDED" });
    },
    { timeout: 90000, interval: 250 },
  );
  const course = await db.course.findFirstOrThrow({
    include: {
      modules: true,
      lessons: { include: { chunks: true } },
      enrollments: true,
    },
  });
  expect(course.modules).toHaveLength(2);
  expect(course.lessons).toHaveLength(6);
  expect(course.enrollments).toHaveLength(2);
  expect(new Set(course.lessons.map((l) => l.sourceType)).size).toBe(3);
  expect(new Set(course.lessons.map((l) => l.urlCacheId)).size).toBe(6);
  expect(
    await db.urlCache.count({ where: { duplicateOfId: { not: null } } }),
  ).toBeGreaterThanOrEqual(2);
  const documents = await db.urlCache.findMany({
    select: { id: true, contentHash: true, duplicateOfId: true },
  });
  expect(new Set(documents.map((d) => d.contentHash)).size).toBeLessThan(
    documents.length,
  );
  expect(
    documents.some(
      (d) =>
        d.duplicateOfId &&
        documents.find((root) => root.id === d.duplicateOfId)?.contentHash !==
          d.contentHash,
    ),
  ).toBe(true);
  expect(await db.skillTreeEdge.count()).toBe(5);
  for (const l of course.lessons) {
    const quiz = verifyQuiz(
      quizSchema.parse(l.cachedQuizJson),
      l.transcriptOrMarkdown,
    );
    expect(quiz.questions).toHaveLength(5);
    expect(l.embeddingModel).toBe("fixture/hash-v1");
    expect(l.chunks).toHaveLength(1);
    expect(l.chunks[0]?.embeddingModel).toBe("fixture/hash-v1");
    expect(l.sourceUrl).toMatch(/^https:\/\//);
  }
  expect(
    await db.llmUsage.count({
      where: { operation: "LESSON_QUIZ", succeeded: true },
    }),
  ).toBe(6);
  expect(await readProgress("peer", a.requestId)).toBeNull();
  const hit = await submitCourse("learner", input);
  if (!hit.ok) throw new Error("cache miss");
  const persisted = await db.courseRequest.findUniqueOrThrow({
    where: { id: hit.requestId },
  });
  expect(persisted.resolution).toBe("EXACT_CACHE_HIT");
  expect(
    persisted.minRevealAt.getTime() - persisted.createdAt.getTime(),
  ).toBeGreaterThanOrEqual(15000);
  expect(await readProgress("learner", hit.requestId)).not.toHaveProperty(
    "slug",
  );
  expect(await db.generationJob.count()).toBe(1);
}, 120000);
it("uses the live OpenAI-compatible adapter with metered structured output and 1024-dimensional embeddings", async () => {
  vi.stubEnv("GENERATION_MODE", "live");
  vi.stubEnv("OPENAI_COMPATIBLE_BASE_URL", "https://models.example.test/v1");
  vi.stubEnv("LLM_PROVIDER", "openai-compatible");
  vi.stubEnv("EMBEDDING_PROVIDER", "openai-compatible");
  vi.stubEnv("LLM_MODEL_FAST", "test-model");
  vi.stubEnv("EMBEDDING_MODEL", "test-model");
  vi.stubEnv(
    "MODEL_PRICES_JSON",
    '{"openai-compatible/test-model":{"input":1,"output":2}}',
  );
  const result = {
    allowed: true,
    topic: "PostgreSQL",
    focus: "",
    level: "BEGINNER",
  };
  mock.use(
    http.post("https://models.example.test/v1/chat/completions", () =>
      HttpResponse.json({
        id: "test",
        object: "chat.completion",
        created: 1,
        model: "test-model",
        choices: [
          {
            index: 0,
            message: { role: "assistant", content: JSON.stringify(result) },
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 30, completion_tokens: 20, total_tokens: 50 },
      }),
    ),
    http.post("https://models.example.test/v1/embeddings", () =>
      HttpResponse.json({
        object: "list",
        model: "test-model",
        data: [
          {
            index: 0,
            object: "embedding",
            embedding: Array<number>(1024).fill(1),
          },
        ],
        usage: { prompt_tokens: 3, total_tokens: 3 },
      }),
    ),
  );
  try {
    expect(
      await normalizeIntake(
        { topic: "PostgreSQL", startFromBeginner: true },
        {},
      ),
    ).toEqual(result);
    expect(await embedText("PostgreSQL", {})).toHaveLength(1024);
    const charges = await getDatabase().llmUsage.findMany({
      where: { provider: "openai-compatible" },
      orderBy: { createdAt: "asc" },
    });
    expect(charges.map((c) => c.costMicroUsd)).toEqual([70, 3]);
    expect(await getDatabase().usageReservation.count()).toBe(0);
    vi.stubEnv("LLM_DAILY_BUDGET_USD", "0");
    await expect(embedText("another topic", {})).rejects.toThrow(
      "BUDGET_DAILY",
    );
  } finally {
    mock.resetHandlers();
    vi.stubEnv("LLM_DAILY_BUDGET_USD", "5");
    vi.stubEnv("GENERATION_MODE", "fixture");
  }
});
it("fails uncovered plans atomically and refunds the generation quota", async () => {
  const db = getDatabase();
  await db.user.create({
    data: { id: "empty", name: "Empty", email: "empty@fixture.test" },
  });
  mock.use(
    http.all(/^https:\/\//, () => new HttpResponse(null, { status: 404 })),
  );
  const result = await submitCourse("empty", {
    topic: "unrelated martian pottery",
    startFromBeginner: false,
    priorKnowledge: "glazing",
  });
  if (!result.ok) throw new Error("intake failed");
  await vi.waitFor(
    async () => {
      expect((await readProgress("empty", result.requestId))?.status).toBe(
        "FAILED",
      );
    },
    { timeout: 30000 },
  );
  await delay(50);
  expect(await db.course.count()).toBe(1);
  expect(await getRedis().zcard("gen:user:empty")).toBe(0);
}, 40000);
