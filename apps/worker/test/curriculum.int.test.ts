import { fixtureTransport } from "@myllabus/ingest";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import {
  fixtureEmbedding,
  fixturePlan,
  projectPlan,
  snapshotSchema,
} from "@myllabus/ai";
import { submitCourse } from "@myllabus/core";
import { getDatabase, closeDatabase } from "@myllabus/db";
import { closeQueues, closeRedis } from "@myllabus/queue";
import { approvedSnapshot } from "../src/processors/curriculum.ts";
import { persistSyllabus } from "../src/processors/assembly.ts";
import { configureFixtureGeneration } from "./support/harness.ts";

beforeAll(async () => {
  configureFixtureGeneration();
  vi.stubEnv("COURSE_MAX_TOPICS", "2");
  vi.stubEnv("LIMIT_COURSE_GENERATIONS_PER_DAY", "12");
  await getDatabase().user.createMany({
    data: ["original", "new"].map((id) => ({
      id,
      name: id,
      email: id + "@fixture.test",
    })),
  });
});
afterAll(async () => {
  await closeQueues();
  closeRedis();
  await closeDatabase();
  vi.unstubAllEnvs();
});
async function intake(user: string, overrides: Record<string, string> = {}) {
  const result = await submitCourse(user, {
    topic: "Query engines",
    ...overrides,
  });
  if (!result.ok) throw new Error(result.error);
  return getDatabase().courseRequest.findUniqueOrThrow({
    where: { id: result.requestId },
  });
}
it("starts the full session at commit after slow planning, rolls stale versions forward and keeps existing enrollments pinned", async () => {
  const db = getDatabase();
  const first = await intake("original");
  const id = first.generationJobId;
  if (!id) throw new Error("Expected generation");
  await db.generationJob.update({
    where: { id },
    data: { status: "RUNNING", startedAt: new Date(Date.now() - 3600000) },
  });
  vi.stubEnv("COURSE_MAX_TOPICS", "4");
  const syllabus = await approvedSnapshot(id);
  expect(syllabus.maxTopics).toBe(2);
  expect(syllabus.evidenceRefs[0]?.sourceUrl).toMatch(/^https:/);
  expect(syllabus.reducedHardEdges).toHaveLength(1);
  expect(await db.course.count()).toBe(0);
  const vector = fixtureEmbedding(
    "topic: Query engines; level: BEGINNER; focus: ",
  );
  let publishing: ReturnType<typeof persistSyllabus> | undefined;
  const releaseTime = await db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM course_requests WHERE id=${first.id}::uuid FOR UPDATE`;
      publishing = persistSyllabus(id, syllabus, vector);
      await vi.waitFor(async () => {
        const [row] = await db.$queryRaw<
          { blocked: boolean }[]
        >`SELECT exists(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND cardinality(pg_blocking_pids(pid))>0) AS blocked`;
        expect(row?.blocked).toBe(true);
      });
      expect(await db.courseBuild.count()).toBe(0);
      const [stamp] = await tx.$queryRaw<
        { now: Date }[]
      >`SELECT clock_timestamp() AS now`;
      if (!stamp) throw new Error("Missing DB time");
      return stamp.now;
    },
    { timeout: 15000 },
  );
  const build = await publishing;
  if (!build) throw new Error("Missing published syllabus");
  expect(build.sessionStartedAt.getTime()).toBeGreaterThanOrEqual(
    releaseTime.getTime(),
  );
  expect(
    build.sessionDeadlineAt.getTime() - build.sessionStartedAt.getTime(),
  ).toBe(1200000);
  expect(
    (await persistSyllabus(id, syllabus, vector))?.sessionStartedAt,
  ).toEqual(build.sessionStartedAt);
  expect(
    await db.courseBuildTopic.count({
      where: { courseId: build.courseId, status: "PENDING" },
    }),
  ).toBe(2);
  vi.stubEnv("COURSE_MAX_TOPICS", "2");
  expect((await intake("original")).courseId).toBe(build.courseId);
  for (const mismatch of [
    { language: "fr" },
    { jurisdiction: "CA" },
    { requestedEdition: "17" },
    { scope: "practicum" },
  ] as const)
    expect((await intake("new", mismatch)).courseId).toBeNull();
  await db.course.update({
    where: { id: build.courseId },
    data: { validUntil: new Date(0) },
  });
  const next = await intake("new");
  expect(next.courseId).toBeNull();
  expect(next.cacheKey).not.toBe(first.cacheKey);
  const revisionId = next.generationJobId;
  if (!revisionId) throw new Error("Expected revision");
  await db.generationJob.update({
    where: { id: revisionId },
    data: { status: "RUNNING" },
  });
  const revision = await persistSyllabus(
    revisionId,
    await approvedSnapshot(revisionId),
    vector,
  );
  expect(revision?.courseId).not.toBe(build.courseId);
  expect((await intake("new")).courseId).toBe(revision?.courseId);
  expect(
    await db.enrollment.findMany({
      where: { userId: "original" },
      select: { courseId: true },
    }),
  ).toEqual([{ courseId: build.courseId }]);
  const legacy = fixturePlan("Old snapshot");
  expect(projectPlan(snapshotSchema.parse(legacy))).toEqual(legacy);
});

it("grounds a pinned point release in the matching official passage and rejects a neighboring edition", async () => {
  const sourceURL = "https://www.postgresql.org/docs/release/17.2/";
  const transport: typeof fixtureTransport = (url, init, text) => {
    const path = new URL(url).pathname;
    if (path.endsWith("/search"))
      return Promise.resolve({
        success: true,
        data: {
          web: [{ url: sourceURL, title: "PostgreSQL 17.2 release notes" }],
        },
      });
    if (path.endsWith("/scrape"))
      return Promise.resolve({
        success: true,
        data: {
          metadata: {
            title: "PostgreSQL 17.2 release notes",
            sourceURL,
            statusCode: 200,
          },
          markdown:
            "PostgreSQL 17.2 release notes describe fixes to index scan estimation and query execution. Published on 2024-11-14.",
        },
      });
    return fixtureTransport(url, init, text);
  };
  const match = await intake("new", { topic: "PostgreSQL v17.2" });
  if (!match.generationJobId) throw new Error("Expected a new edition");
  const approved = await approvedSnapshot(match.generationJobId, transport);
  expect(approved.evidenceRefs[0]).toMatchObject({
    edition: "17.2",
    authorityClass: "official",
    effectiveDates: { from: "2024-11-14" },
    sourceUrl: sourceURL,
  });
  const mismatch = await intake("new", { topic: "PostgreSQL v17.20" });
  if (!mismatch.generationJobId)
    throw new Error("Unexpected edition cache hit");
  await expect(
    approvedSnapshot(mismatch.generationJobId, transport),
  ).rejects.toThrow("SYLLABUS_UNSUPPORTED_VERSION");
  expect(
    await getDatabase().courseBuild.count({
      where: { generationJobId: mismatch.generationJobId },
    }),
  ).toBe(0);
});
