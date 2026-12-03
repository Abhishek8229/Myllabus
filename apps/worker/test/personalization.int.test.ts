// Stage 7 backend gaps: "What Have You Learned So Far?" skips lessons at enrollment, both when a
// course is generated and when an intake is a cache hit, and distinct videos without a
// transcript are kept as separate sources even though they share a generic description.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { closeDatabase, getDatabase } from "@myllabus/db";
import { request as providerTransport } from "@myllabus/ingest";
import { closeRedis } from "@myllabus/queue";
import { GET as courseProgress } from "../../web/src/app/api/courses/[id]/progress/route.ts";
import { PUT as saveProgress } from "../../web/src/app/api/lessons/[id]/progress/route.ts";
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
const cookies = new Map<string, string>();
const cookie = (id: string) => {
  const value = cookies.get(id);
  if (!value) throw new Error("Unknown learner " + id);
  return value;
};

// Fixture lessons: lesson-0 "Index scans", lesson-1 "Join order", lesson-2 "Window frames",
// lesson-3 "Row locks", lesson-4 "Write ahead logging", lesson-5 "Table statistics".
const topic = "Storage engines";

beforeAll(async () => {
  configureFixtureGeneration();
  configureAuth();
  // Without transcripts, both fixture videos fall back to the same channel description.
  vi.stubEnv("TRANSCRIPT_PROVIDER", "none");
  stub.server.listen({ onUnhandledRequest: "error" });
  for (const id of [
    "dba",
    "analyst",
    "baker",
    "newcomer",
    "expert",
    "strict",
    "viewer",
  ])
    cookies.set(id, await signIn(id));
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

async function skips(userId: string, courseId: string) {
  const rows = await getDatabase().lessonProgress.findMany({
    where: { userId, courseId },
    include: { lesson: { select: { slug: true } } },
  });
  return rows
    .map((r) => [r.lesson.slug, r.status, r.skipReason])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
}
const skipped = (...slugs: string[]) =>
  slugs.map((slug) => [slug, "SKIPPED", "PRIOR_KNOWLEDGE_MATCH"]);

let courseId = "";

describe("transcript-less video deduplication", () => {
  it("keeps distinct videos that share a generic description as separate lessons", async () => {
    stopWorkers = await startGenerationWorkers(vi.fn(), providerTransport);
    const { requestId } = await submitIntake(cookie("viewer"), {
      topic: "Query engines",
    });
    const job = await settledJob(requestId);
    expect(job.status).toBe("SUCCEEDED");
    const db = getDatabase();
    const lessons = await db.lesson.findMany({
      where: { courseId: job.courseId ?? "" },
    });
    expect(lessons).toHaveLength(6);
    const videos = lessons.filter((l) => l.sourceType === "YOUTUBE_VIDEO");
    expect(videos.map((v) => v.youtubeVideoId).sort()).toEqual([
      "fixture0000",
      "fixture0003",
    ]);
    expect(videos.map((v) => v.contentCompleteness)).toEqual([
      "METADATA_ONLY",
      "METADATA_ONLY",
    ]);
    // Identical content hashes, yet neither source is a duplicate of the other.
    expect(new Set(videos.map((v) => v.contentHash)).size).toBe(1);
    const rows = await db.urlCache.findMany({
      where: { sourceType: "YOUTUBE_VIDEO" },
    });
    expect(rows.map((r) => r.duplicateOfId)).toEqual([null, null]);
    // Full-text mirrors are still merged.
    expect(
      await db.urlCache.count({
        where: { sourceType: "WEB_ARTICLE", duplicateOfId: { not: null } },
      }),
    ).toBeGreaterThanOrEqual(2);
  }, 60_000);

  it("repairs a video that the earlier logic had merged into another", async () => {
    const db = getDatabase();
    const [first, second] = await db.urlCache.findMany({
      where: { sourceType: "YOUTUBE_VIDEO" },
      orderBy: { normalizedUrl: "asc" },
    });
    if (!first || !second) throw new Error("Missing video rows");
    await db.urlCache.update({
      where: { id: second.id },
      data: { duplicateOfId: first.id },
    });
    await resetProviderWindows();
    const { requestId } = await submitIntake(cookie("viewer"), {
      topic: "Columnar formats",
    });
    const job = await settledJob(requestId);
    expect(job.status).toBe("SUCCEEDED");
    expect(
      (await db.urlCache.findUniqueOrThrow({ where: { id: second.id } }))
        .duplicateOfId,
    ).toBeNull();
    expect(
      await db.lesson.count({
        where: { courseId: job.courseId ?? "", sourceType: "YOUTUBE_VIDEO" },
      }),
    ).toBe(2);
  }, 60_000);
});

describe("prior-knowledge skips", () => {
  it("skips matching lessons for every requester when the course is generated", async () => {
    await stopWorkers?.();
    stopWorkers = undefined;
    await resetProviderWindows();
    // Both intakes land before a worker runs, so the second joins the first generation.
    const [dba, analyst] = await Promise.all([
      submitIntake(cookie("dba"), {
        topic,
        startFromBeginner: false,
        priorKnowledge: "Index scans\nRow locks",
      }),
      submitIntake(cookie("analyst"), {
        topic,
        startFromBeginner: false,
        // The offline embedder is a bag of words, so filler words would add distance.
        priorKnowledge: "Window frames",
      }),
    ]);
    stopWorkers = await startGenerationWorkers(vi.fn(), providerTransport);
    const job = await settledJob(dba.requestId);
    expect(job.status).toBe("SUCCEEDED");
    courseId = job.courseId ?? "";
    const db = getDatabase();
    // Either intake may win the cache-key lock; the other joins its generation.
    const resolutions = await Promise.all(
      [dba.requestId, analyst.requestId].map(
        async (id) =>
          (await db.courseRequest.findUniqueOrThrow({ where: { id } }))
            .resolution,
      ),
    );
    expect(resolutions.sort()).toEqual(["GENERATED", "JOINED_IN_FLIGHT"]);
    expect(await skips("dba", courseId)).toEqual(
      skipped("lesson-0", "lesson-3"),
    );
    expect(await skips("analyst", courseId)).toEqual(skipped("lesson-2"));

    // The roadmap reads the reason through the course progress endpoint.
    const progress = await read(
      await courseProgress(
        call("GET", "/api/courses/x/progress", { cookie: cookie("dba") }),
        route(courseId),
      ),
      z.record(
        z.string(),
        z.object({ status: z.string(), reason: z.string().nullable() }),
      ),
    );
    expect(Object.values(progress)).toEqual([
      expect.objectContaining({
        status: "SKIPPED",
        reason: "PRIOR_KNOWLEDGE_MATCH",
      }),
      expect.objectContaining({
        status: "SKIPPED",
        reason: "PRIOR_KNOWLEDGE_MATCH",
      }),
    ]);
    // Skips are not study activity and do not complete the course.
    expect(await db.userActivityDay.count({ where: { userId: "dba" } })).toBe(
      0,
    );
    expect(
      (
        await db.enrollment.findUniqueOrThrow({
          where: { userId_courseId: { userId: "dba", courseId } },
        })
      ).completedAt,
    ).toBeNull();
  }, 90_000);

  it("skips matching lessons immediately on a cache hit and leaves unrelated answers alone", async () => {
    const db = getDatabase();
    const hit = await submitIntake(cookie("baker"), {
      topic,
      startFromBeginner: false,
      priorKnowledge: "I bake sourdough bread on weekends",
    });
    expect(
      await db.courseRequest.findUniqueOrThrow({
        where: { id: hit.requestId },
      }),
    ).toMatchObject({ resolution: "EXACT_CACHE_HIT", courseId });
    expect(await skips("baker", courseId)).toEqual([]);

    await submitIntake(cookie("newcomer"), {
      topic,
      startFromBeginner: false,
      priorKnowledge: "Write ahead logging and table statistics",
    });
    expect(await skips("newcomer", courseId)).toEqual(
      skipped("lesson-4", "lesson-5"),
    );
  });

  it("completes the enrollment when every lesson is already known", async () => {
    await submitIntake(cookie("expert"), {
      topic,
      startFromBeginner: false,
      priorKnowledge:
        "Index scans; Join order; Window frames; Row locks; Write ahead logging; Table statistics",
    });
    expect(await skips("expert", courseId)).toEqual(
      skipped(
        "lesson-0",
        "lesson-1",
        "lesson-2",
        "lesson-3",
        "lesson-4",
        "lesson-5",
      ),
    );
    expect(
      (
        await getDatabase().enrollment.findUniqueOrThrow({
          where: { userId_courseId: { userId: "expert", courseId } },
        })
      ).completedAt,
    ).toBeInstanceOf(Date);
  });

  it("respects an undo and never overwrites lessons the learner already touched", async () => {
    const db = getDatabase();
    const lesson = await db.lesson.findFirstOrThrow({
      where: { courseId, slug: "lesson-0" },
    });
    const done = await db.lesson.findFirstOrThrow({
      where: { courseId, slug: "lesson-3" },
    });
    expect(
      (
        await saveProgress(
          call("PUT", "/api/lessons/x/progress", {
            cookie: cookie("dba"),
            body: { status: "NOT_STARTED" },
          }),
          route(lesson.id),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await saveProgress(
          call("PUT", "/api/lessons/x/progress", {
            cookie: cookie("dba"),
            body: { status: "COMPLETED" },
          }),
          route(done.id),
        )
      ).status,
    ).toBe(200);
    // Asking again with more knowledge adds new skips only.
    await submitIntake(cookie("dba"), {
      topic,
      startFromBeginner: false,
      priorKnowledge: "Index scans\nRow locks\nJoin order",
    });
    expect(await skips("dba", courseId)).toEqual([
      ["lesson-0", "NOT_STARTED", null],
      ["lesson-1", "SKIPPED", "PRIOR_KNOWLEDGE_MATCH"],
      ["lesson-3", "COMPLETED", null],
    ]);
  });

  it("uses PRIOR_KNOWLEDGE_SKIP_MAX_DISTANCE and never skips for beginners", async () => {
    vi.stubEnv("PRIOR_KNOWLEDGE_SKIP_MAX_DISTANCE", "0.01");
    try {
      await submitIntake(cookie("strict"), {
        topic,
        startFromBeginner: false,
        priorKnowledge: "Index scans",
      });
    } finally {
      vi.stubEnv("PRIOR_KNOWLEDGE_SKIP_MAX_DISTANCE", "0.25");
    }
    const db = getDatabase();
    expect(
      await db.enrollment.count({ where: { userId: "strict", courseId } }),
    ).toBe(1);
    expect(await skips("strict", courseId)).toEqual([]);
    expect(await db.lessonProgress.count({ where: { userId: "viewer" } })).toBe(
      0,
    );
  });
});
