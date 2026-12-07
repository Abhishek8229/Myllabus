import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { briefSchema, fixtureEmbedding, fixturePlan } from "@myllabus/ai";
import { submitCourse } from "@myllabus/core";
import { getDatabase, closeDatabase } from "@myllabus/db";
import { closeQueues, closeRedis } from "@myllabus/queue";
import { intakeInputFrom } from "../../web/src/lib/course-types.ts";
import { approvedSnapshot } from "../src/processors/curriculum.ts";
import { persistSyllabus } from "../src/processors/assembly.ts";
import {
  configureAuth,
  configureFixtureGeneration,
  signIn,
  submitIntake,
} from "./support/harness.ts";

beforeAll(async () => {
  configureAuth();
  configureFixtureGeneration();
  vi.stubEnv("LIMIT_COURSE_GENERATIONS_PER_DAY", "20");
  await getDatabase().user.createMany({
    data: ["crash", "essentials", "deep", "later"].map((id) => ({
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

async function intake(user: string, courseType?: string) {
  const result = await submitCourse(user, {
    topic: "Query engines",
    ...(courseType ? { courseType } : {}),
  });
  if (!result.ok) throw new Error(result.error);
  return getDatabase().courseRequest.findUniqueOrThrow({
    where: { id: result.requestId },
    include: { generationJob: true },
  });
}
const ids: Record<"crash" | "essentials" | "deep", string | null> = {
  crash: null,
  essentials: null,
  deep: null,
};
const minutes = (topics: { estimatedMinutes: number }[]) =>
  topics.map((t) => t.estimatedMinutes);

it("persists an uncapped Deep Mastery request from the beginner form with blank steer", async () => {
  const cookie = await signIn("deep-mastery-beginner");
  const draft = {
    topic: "System Design and Distributed Systems",
    beginner: true,
    prior: "",
    steer: "",
  };
  const deep = intakeInputFrom({ ...draft, courseType: "DEEP_MASTERY" });
  const crash = await submitIntake(
    cookie,
    intakeInputFrom({ ...draft, courseType: "CRASH_COURSE" }),
  );
  const omittedSteer = await submitIntake(cookie, deep);
  const blankSteer = await submitIntake(cookie, { ...deep, steerDirection: "" });
  const requests = getDatabase().courseRequest;
  const readRequest = (id: string) =>
    requests.findUniqueOrThrow({ where: { id }, include: { generationJob: true } });
  const [crashRequest, masteryRequest, blankRequest] = await Promise.all([
    readRequest(crash.requestId),
    readRequest(omittedSteer.requestId),
    readRequest(blankSteer.requestId),
  ]);

  expect(masteryRequest).toMatchObject({
    startFromBeginner: true,
    priorKnowledge: null,
    steerDirection: null,
  });
  const job = masteryRequest.generationJob;
  if (!job) throw new Error("Expected a Deep Mastery generation job");
  expect(job).toMatchObject({ level: "BEGINNER", steerDirection: null });
  expect(briefSchema.parse(job.planningBrief).studyBudget).toBeUndefined();
  expect(briefSchema.parse(crashRequest.generationJob?.planningBrief).studyBudget).toEqual({
    courseType: "CRASH_COURSE",
    minMinutes: 60,
    maxMinutes: 180,
  });
  expect(job.id).not.toBe(crashRequest.generationJobId);
  expect(blankRequest).toMatchObject({
    generationJobId: job.id,
    resolution: "JOINED_IN_FLIGHT",
    steerDirection: null,
  });
});

it("keeps each course type in its own cache entry while defaulting to Crash Course", async () => {
  const db = getDatabase();
  const crash = await intake("crash", "CRASH_COURSE");
  const essentials = await intake("essentials", "ESSENTIALS");
  const deep = await intake("deep", "DEEP_MASTERY");
  const jobs = [crash, essentials, deep].map((r) => r.generationJob);
  if (!jobs.every(Boolean)) throw new Error("Expected three generations");
  ids.crash = crash.generationJobId;
  ids.essentials = essentials.generationJobId;
  ids.deep = deep.generationJobId;
  expect(new Set(jobs.map((j) => j?.id)).size).toBe(3);
  expect(new Set(jobs.map((j) => j?.cacheKey)).size).toBe(3);
  expect(new Set(jobs.map((j) => j?.compatibilityKey)).size).toBe(3);

  const briefs = jobs.map((j) => briefSchema.parse(j?.planningBrief));
  expect(briefs.map((b) => b.studyBudget)).toEqual([
    { courseType: "CRASH_COURSE", minMinutes: 60, maxMinutes: 180 },
    { courseType: "ESSENTIALS", minMinutes: 240, maxMinutes: 420 },
    undefined,
  ]);
  // No course type caps the topic count.
  expect(briefs.map((b) => b.maxTopics)).toEqual([40, 40, 40]);

  // An intake without a course type is a Crash Course and joins that build, not the others.
  const fallback = await intake("later");
  expect(fallback.resolution).toBe("JOINED_IN_FLIGHT");
  expect(fallback.generationJobId).toBe(crash.generationJobId);

  // Publish the Crash Course; only Crash Course intakes may reuse it.
  const crashId = crash.generationJobId;
  if (!crashId) throw new Error("Expected a Crash Course generation");
  await db.generationJob.update({
    where: { id: crashId },
    data: { status: "RUNNING", startedAt: new Date() },
  });
  const vector = fixtureEmbedding(
    "topic: Query engines; level: BEGINNER; focus: ",
  );
  const build = await persistSyllabus(
    crashId,
    await approvedSnapshot(crashId),
    vector,
  );
  if (!build) throw new Error("Missing published syllabus");
  const reuse = await intake("later", "CRASH_COURSE");
  expect(reuse).toMatchObject({
    resolution: "EXACT_CACHE_HIT",
    courseId: build.courseId,
  });
  for (const [type, job] of [
    ["ESSENTIALS", essentials.generationJobId],
    ["DEEP_MASTERY", deep.generationJobId],
  ] as const) {
    const other = await intake("later", type);
    expect(other.courseId).toBeNull();
    expect(other.resolution).toBe("JOINED_IN_FLIGHT");
    expect(other.generationJobId).toBe(job);
  }
  expect(
    await db.courseRequest.count({
      where: { resolution: "SEMANTIC_CACHE_HIT" },
    }),
  ).toBe(0);
});

it("plans Deep Mastery with the unchanged engine and time-boxed types with the budgeted prompts", async () => {
  const db = getDatabase();
  const { crash, essentials, deep } = ids;
  if (!crash || !essentials || !deep) throw new Error("Expected three jobs");
  await db.generationJob.updateMany({
    where: { id: { in: [essentials, deep] } },
    data: { status: "RUNNING", startedAt: new Date() },
  });
  const deepSyllabus = await approvedSnapshot(deep);
  const essentialsSyllabus = await approvedSnapshot(essentials);
  const fixture = fixturePlan("Query engines").modules.flatMap(
    (m) => m.lessons,
  );

  expect(deepSyllabus.intent.studyBudget).toBeUndefined();
  expect(deepSyllabus.maxTopics).toBe(40);
  expect(deepSyllabus.topics.map((t) => t.key)).toEqual(
    fixture.map((l) => l.key),
  );
  expect(minutes(deepSyllabus.topics)).toEqual(fixture.map(() => 15));
  // The fixture course fits inside both windows, so the time-boxed types keep every topic too.
  expect(essentialsSyllabus.topics.map((t) => t.key)).toEqual(
    deepSyllabus.topics.map((t) => t.key),
  );
  expect(essentialsSyllabus.reducedHardEdges).toEqual(
    deepSyllabus.reducedHardEdges,
  );

  const versions = async (id: string) =>
    (
      await db.llmUsage.findMany({
        where: { generationJobId: id, operation: "COURSE_PLAN" },
        select: { promptVersion: true },
      })
    )
      .map((u) => u.promptVersion)
      .filter((v) => v !== "backward-audit.v4");
  expect(new Set(await versions(deep))).toEqual(
    new Set(["backward-design.v4", "backward-module.v8"]),
  );
  for (const id of [crash, essentials])
    expect(new Set(await versions(id))).toEqual(
      new Set(["backward-design.v3", "backward-module.v7"]),
    );

  // Deep Mastery publishes into the same 20-minute long-course session as before.
  const build = await persistSyllabus(
    deep,
    deepSyllabus,
    fixtureEmbedding("topic: Query engines; level: BEGINNER; focus: "),
  );
  if (!build) throw new Error("Missing Deep Mastery build");
  expect(
    build.sessionDeadlineAt.getTime() - build.sessionStartedAt.getTime(),
  ).toBe(1200000);
  expect(
    await db.courseBuildTopic.count({
      where: { courseId: build.courseId, status: "PENDING" },
    }),
  ).toBe(fixture.length);
});
