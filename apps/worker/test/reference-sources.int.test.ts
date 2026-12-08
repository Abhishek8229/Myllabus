import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { HttpResponse } from "msw";
import { z } from "zod";
import { closeDatabase, getDatabase } from "@myllabus/db";
import { request } from "@myllabus/ingest";
import { closeRedis } from "@myllabus/queue";
import { GET as browse } from "../../web/src/app/api/courses/route.ts";
import { startGenerationWorkers } from "../src/processors/workers.ts";
import {
  call,
  configureAuth,
  configureFixtureGeneration,
  providerStub,
  read,
  settledJob,
  signIn,
  submitIntake,
} from "./support/harness.ts";

const stub = providerStub();
let stop: (() => Promise<void>) | undefined;
let cookie = "";

beforeAll(async () => {
  configureAuth();
  configureFixtureGeneration();
  vi.stubEnv("OPENALEX_API_KEY", "");
  vi.stubEnv("STACKEXCHANGE_KEY", "");
  stub.server.listen({ onUnhandledRequest: "error" });
  cookie = await signIn("source-fixture-learner");
  await getDatabase().user.update({
    where: { id: "source-fixture-learner" },
    data: { courseCredits: 3 },
  });
  stop = await startGenerationWorkers(vi.fn(), request);
});

afterAll(async () => {
  try {
    await stop?.();
    await closeDatabase();
    closeRedis();
    stub.server.close();
  } finally {
    vi.unstubAllEnvs();
  }
});

async function generate(topic: string) {
  const { requestId } = await submitIntake(cookie, { topic });
  const job = await settledJob(requestId);
  expect(job).toMatchObject({ status: "SUCCEEDED", errorCode: null });
  if (!job.courseId) throw new Error("Course was not assembled");
  return getDatabase().course.findUniqueOrThrow({
    where: { id: job.courseId },
    include: {
      lessons: {
        orderBy: { slug: "asc" },
        include: { urlCache: true, chunks: true },
      },
      modules: true,
    },
  });
}

it("assembles lessons verified by all five native APIs with attribution and vectors", async () => {
  stub.inject(
    "no repositories match",
    (url) => url.pathname === "/search/repositories",
    () => HttpResponse.json({ items: [] }),
    2,
  );
  stub.inject(
    "no second module video matches",
    (url) =>
      url.pathname === "/youtube/v3/search" &&
      url.searchParams.get("q") === "JavaScript source coverage module 2",
    () => HttpResponse.json({ items: [] }),
  );
  stub.inject(
    "web search also links to native sources",
    (url, body) =>
      url.pathname === "/v2/search" && body.includes("source coverage module"),
    () =>
      HttpResponse.json({
        success: true,
        data: {
          web: [
            { title: "DEV fixture", url: "https://dev.to/fixture/join-order" },
            {
              title: "Wikipedia fixture",
              url: "https://en.wikipedia.org/wiki/Row_locks",
            },
          ],
        },
      }),
    2,
  );

  const course = await generate("JavaScript source coverage");
  expect(course.modules).toHaveLength(2);
  expect(
    course.lessons.map((lesson) => [
      lesson.sourceType,
      lesson.sourceAuthor,
      lesson.sourceLicense,
    ]),
  ).toEqual([
    ["YOUTUBE_VIDEO", "Fixture channel", null],
    ["DEV_ARTICLE", "DEV fixture author", null],
    ["STACKEXCHANGE_ANSWER", "Fixture & Answerer", "CC BY-SA 4.0"],
    ["WIKIPEDIA_ARTICLE", "Wikipedia contributors", "CC BY-SA 4.0"],
    ["OPENALEX_ABSTRACT", "OpenAlex fixture author", "cc-by"],
    ["ARXIV_ABSTRACT", "arXiv fixture author", "CC0-1.0"],
  ]);
  for (const lesson of course.lessons) {
    expect(lesson.urlCache).toMatchObject({
      status: "OK",
      normalizedUrl: lesson.sourceUrl,
      fetchedAt: lesson.sourceVerifiedAt,
    });
    expect(lesson.urlCache?.embeddingModel).toEqual(expect.any(String));
    expect(
      lesson.chunks.some(
        (chunk) =>
          chunk.embeddingModel !== null &&
          lesson.transcriptOrMarkdown.includes(chunk.text),
      ),
    ).toBe(true);
  }
  expect(
    course.lessons
      .slice(-2)
      .map((lesson) => [lesson.contentCompleteness, lesson.cachedQuizJson]),
  ).toEqual([
    ["METADATA_ONLY", null],
    ["METADATA_ONLY", null],
  ]);
  expect(stub.calls.some((url) => url.pathname === "/v2/scrape")).toBe(false);
  expect(
    stub.calls.some((url) => url.pathname === "/search/repositories"),
  ).toBe(true);
  expect(
    stub.calls
      .filter((url) => url.hostname === "api.stackexchange.com")
      .every((url) => url.searchParams.get("site") === "stackoverflow"),
  ).toBe(true);

  const response = await browse(call("GET", "/api/courses?source=article"));
  expect(response.status).toBe(200);
  const result = await read(
    response,
    z.object({ items: z.array(z.object({ id: z.string() })) }),
  );
  expect(result.items.map(({ id }) => id)).toContain(course.id);
}, 90_000);

it("routes general and academic courses by subject and continues after provider throttling", async () => {
  stub.clear();
  let start = stub.calls.length;
  expect((await generate("Renaissance source coverage")).lessons).toHaveLength(
    6,
  );
  const general = stub.calls.slice(start);
  expect(general.some((url) => url.hostname === "api.openalex.org")).toBe(true);
  expect(general.some((url) => url.hostname === "en.wikipedia.org")).toBe(true);
  expect(
    general.some((url) => url.searchParams.get("site") === "history"),
  ).toBe(true);
  expect(general.some((url) => url.hostname === "export.arxiv.org")).toBe(
    false,
  );

  const throttled = stub.inject(
    "OpenAlex quota",
    (url) => url.hostname === "api.openalex.org",
    () =>
      new HttpResponse(null, { status: 429, headers: { "Retry-After": "60" } }),
    2,
  );
  start = stub.calls.length;
  expect((await generate("Physics source coverage")).lessons).toHaveLength(6);
  const academic = stub.calls.slice(start);
  expect(throttled.hits).toBeGreaterThan(0);
  expect(
    academic.some((url) => url.searchParams.get("site") === "physics"),
  ).toBe(true);
  expect(academic.some((url) => url.hostname === "export.arxiv.org")).toBe(
    true,
  );
  expect(
    [...general, ...academic].some(
      (url) => url.hostname === "dev.to" || url.hostname === "api.github.com",
    ),
  ).toBe(false);
}, 90_000);
