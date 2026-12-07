import { HttpResponse } from "msw";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { closeDatabase, getDatabase } from "@myllabus/db";
import { request as providerTransport } from "@myllabus/ingest";
import { closeRedis, queueFor, queueNames } from "@myllabus/queue";
import { readDependencyFailures } from "../src/processors/failure.ts";
import { startGenerationWorkers } from "../src/processors/workers.ts";
import {
  configureAuth,
  configureFixtureGeneration,
  providerStub,
  settledJob,
  signIn,
  submitIntake,
} from "./support/harness.ts";

const stub = providerStub();
let stopWorkers: (() => Promise<void>) | undefined;

beforeAll(async () => {
  configureFixtureGeneration();
  configureAuth();
  stub.server.listen({ onUnhandledRequest: "error" });
  stopWorkers = await startGenerationWorkers(vi.fn(), providerTransport);
});

afterAll(async () => {
  try {
    await stopWorkers?.();
    await closeDatabase();
    closeRedis();
  } finally {
    stub.server.close();
    vi.unstubAllEnvs();
  }
});

it("builds a course with verified sources from other providers after Firecrawl search times out twice", async () => {
  const firstModule = stub.inject(
    "first module Firecrawl search 408",
    (url, body) => url.pathname === "/v2/search" && body.includes(" module 1"),
    () => new HttpResponse(null, { status: 408 }),
    10,
  );
  stub.inject(
    "other Firecrawl searches 408",
    (url) => url.pathname === "/v2/search",
    () => new HttpResponse(null, { status: 408 }),
    100,
  );

  const cookie = await signIn("firecrawl-fallback");
  const { requestId } = await submitIntake(cookie, {
    topic: "Docker and Docker Compose for Web Apps",
  });
  const job = await settledJob(requestId);
  expect(job).toMatchObject({ status: "SUCCEEDED", errorCode: null });
  expect(firstModule.hits).toBe(2);

  const lookup = await queueFor(queueNames.sourceDiscover).getJob(
    job.id + "-s1-msearch-0-0-FIRECRAWL_SEARCH",
  );
  if (!lookup) throw new Error("Missing Firecrawl module search job");
  expect(await lookup.isCompleted()).toBe(true);
  expect(lookup.attemptsMade).toBe(1);
  expect(lookup.returnvalue).toBeNull();
  expect(await readDependencyFailures(job.id)).toContainEqual({
    service: "firecrawl",
    code: "HTTP 408",
  });

  const db = getDatabase();
  expect(
    await db.searchCache.count({ where: { provider: "FIRECRAWL_SEARCH" } }),
  ).toBe(0);
  const lessons = await db.lesson.findMany({
    where: { courseId: job.courseId ?? "" },
    select: { sourceType: true, sourceUrl: true, urlCacheId: true },
  });
  expect(lessons.length).toBeGreaterThan(0);
  for (const lesson of lessons) {
    expect(lesson.sourceType).not.toBe("WEB_ARTICLE");
    expect(
      await db.urlCache.findUnique({ where: { id: lesson.urlCacheId ?? "" } }),
    ).toMatchObject({
      status: "OK",
      normalizedUrl: lesson.sourceUrl,
    });
  }
}, 120_000);
