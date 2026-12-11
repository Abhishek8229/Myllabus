import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { courseCacheKey } from "@myllabus/core";
import { closeDatabase, getDatabase } from "@myllabus/db";
import { closeQueues, closeRedis, getRedis } from "@myllabus/queue";
import { POST as generate } from "../../web/src/app/api/courses/generate/route.ts";
import { GET as course } from "../../web/src/app/api/courses/[id]/route.ts";
import { GET as limits } from "../../web/src/app/api/me/limits/route.ts";
import { POST as promo } from "../../web/src/app/api/me/promo/route.ts";
import { POST as tutor } from "../../web/src/app/api/tutor/[lessonId]/route.ts";
import {
  accepted,
  call,
  configureAuth,
  configureFixtureGeneration,
  read,
  route,
  signIn,
  submitIntake,
} from "./support/harness.ts";

const db = getDatabase;
const codes = {
  developer: "test-developer",
  starter: "test-starter",
  builder: "test-builder",
};
let courseId: string;
let lessonId: string;

beforeAll(async () => {
  configureAuth();
  configureFixtureGeneration();
  vi.stubEnv("PROMO_CODE_DEVELOPER", codes.developer);
  vi.stubEnv("PROMO_CODE_TESTER", codes.starter);
  vi.stubEnv("PROMO_CODE_RECRUITER", codes.builder);
  vi.stubEnv("MAX_COURSE_LESSONS", "8");
  const seed = await db().course.create({
    data: {
      slug: "seed-sql-joins",
      title: "SQL joins",
      kind: "CANONICAL",
      status: "PUBLISHED",
      publishedAt: new Date(),
      topic: "SQL joins",
      level: "BEGINNER",
      summary: "Join SQL tables.",
      cacheKey: courseCacheKey("fixture", "SQL joins", "BEGINNER", ""),
    },
  });
  courseId = seed.id;
  const module = await db().module.create({
    data: { courseId, position: 1024, title: "Joins" },
  });
  const lesson = await db().lesson.create({
    data: {
      courseId,
      moduleId: module.id,
      position: 1024,
      slug: "joins",
      title: "SQL joins",
      objectives: ["Explain SQL joins"],
      summary: "Joins match rows between tables.",
      sourceType: "WEB_ARTICLE",
      sourceTitle: "Joins",
      sourceUrl: "https://fixture.test/joins",
      sourceVerifiedAt: new Date(),
      contentCompleteness: "METADATA_ONLY",
      transcriptOrMarkdown: "Joins match rows between tables.",
      contentHash: "a".repeat(64),
      contentTokenCount: 7,
      estimatedMinutes: 5,
    },
  });
  lessonId = lesson.id;
});

afterAll(async () => {
  await closeQueues();
  closeRedis();
  await closeDatabase();
  vi.unstubAllEnvs();
});

const balanceResponse = (cookie: string) =>
  limits(call("GET", "/api/me/limits", { cookie }));
const redeem = (cookie: string, code: string) =>
  promo(call("POST", "/api/me/promo", { cookie, body: { code } }));
const build = (cookie: string, topic: string) =>
  generate(call("POST", "/api/courses/generate", { cookie, body: { topic } }));
const ask = (cookie: string) =>
  tutor(
    call("POST", "/api/tutor/" + lessonId, {
      cookie,
      body: { message: "How do SQL joins match rows?" },
    }),
    { params: Promise.resolve({ lessonId }) },
  );

it("spends a credit only for a new job, even across simultaneous requests and after a day", async () => {
  const cookie = await signIn("builder");
  expect(await (await balanceResponse(cookie)).json()).toEqual({
    courseCredits: 2,
    tutorMessages: 3,
    unlimited: false,
  });
  await submitIntake(cookie, { topic: "Color theory for painters" });

  const starts = await Promise.all([
    build(cookie, "Compiler construction"),
    build(cookie, "Linux permissions"),
  ]);
  expect(starts.map((response) => response.status).sort()).toEqual([202, 429]);
  const admitted = starts.find((response) => response.ok);
  if (!admitted) throw new Error("Expected a new build");
  const queued = await read(admitted, accepted);
  const first = await db().courseRequest.findUniqueOrThrow({
    where: { id: queued.requestId },
  });
  expect(first.chargedCourseCredit).toBe(true);
  expect(await db().generationJob.count()).toBe(2);

  const joined = await submitIntake(cookie, { topic: first.topicRaw });
  expect(
    await db().courseRequest.findUniqueOrThrow({
      where: { id: joined.requestId },
    }),
  ).toMatchObject({
    generationJobId: first.generationJobId,
    resolution: "JOINED_IN_FLIGHT",
    chargedCourseCredit: false,
  });
  try {
    vi.setSystemTime(Date.now() + 25 * 3600_000);
    const refused = await build(cookie, "Calculating compound interest");
    expect(refused.status).toBe(429);
    expect(refused.headers.has("Retry-After")).toBe(false);
    expect(await refused.json()).toEqual({ error: "NO_COURSE_CREDITS" });
    for (let attempt = 0; attempt < 3; attempt++) {
      const hit = await submitIntake(cookie, { topic: "SQL joins" });
      expect(
        await db().courseRequest.findUniqueOrThrow({
          where: { id: hit.requestId },
        }),
      ).toMatchObject({
        courseId,
        resolution: "EXACT_CACHE_HIT",
        chargedCourseCredit: false,
      });
      expect(
        (
          await course(
            call("GET", "/api/courses/" + courseId, { cookie }),
            route(courseId),
          )
        ).status,
      ).toBe(200);
    }
    expect(await (await balanceResponse(cookie)).json()).toMatchObject({
      courseCredits: 0,
    });
  } finally {
    vi.useRealTimers();
  }
});

it("deducts three lifetime tutor messages and keeps the balance spent after the rate window", async () => {
  const cookie = await signIn("tutor-learner");
  for (const remaining of [2, 1, 0]) {
    const reply = await ask(cookie);
    expect(reply.status).toBe(200);
    expect(await reply.text()).toContain("event: reply");
    expect(await (await balanceResponse(cookie)).json()).toMatchObject({
      courseCredits: 2,
      tutorMessages: remaining,
    });
  }
  await getRedis().del("tutor:minute:tutor-learner");
  try {
    vi.setSystemTime(Date.now() + 25 * 3600_000);
    const refused = await ask(cookie);
    expect(refused.status).toBe(429);
    expect(refused.headers.has("Retry-After")).toBe(false);
    expect(await refused.json()).toEqual({ error: "NO_TUTOR_MESSAGES" });
    expect(
      await db().tutorMessage.count({
        where: { role: "USER", thread: { userId: "tutor-learner" } },
      }),
    ).toBe(3);
  } finally {
    vi.useRealTimers();
  }
});

it("redeems each pack once per account, including simultaneous requests and a rotated code", async () => {
  expect((await redeem("", codes.starter)).status).toBe(401);
  const cookie = await signIn("pack-learner");
  expect(
    (
      await promo(
        call("POST", "/api/me/promo", {
          cookie,
          body: { code: codes.starter },
          origin: "https://fixture.test",
        }),
      )
    ).status,
  ).toBe(403);
  expect((await redeem(cookie, "not-a-code")).status).toBe(422);

  for (const [pack, code, credits, messages] of [
    ["starter", codes.starter, 7, 43],
    ["builder", codes.builder, 17, 143],
  ] as const) {
    const responses = await Promise.all([
      redeem(cookie, code),
      redeem(cookie, code.toUpperCase()),
    ]);
    const applied = [];
    for (const response of responses) {
      expect(response.status).toBe(200);
      const data: unknown = await response.json();
      expect(data).toMatchObject({
        pack,
        courseCredits: credits,
        tutorMessages: messages,
        unlimited: false,
      });
      applied.push(data);
    }
    expect(applied).toContainEqual(expect.objectContaining({ applied: true }));
    expect(applied).toContainEqual(expect.objectContaining({ applied: false }));
  }
  vi.stubEnv("PROMO_CODE_TESTER", "test-rotated");
  try {
    expect(await (await redeem(cookie, "test-rotated")).json()).toMatchObject({
      pack: "starter",
      applied: false,
      courseCredits: 17,
      tutorMessages: 143,
    });
  } finally {
    vi.stubEnv("PROMO_CODE_TESTER", codes.starter);
  }
  expect(
    await db().promoRedemption.count({ where: { userId: "pack-learner" } }),
  ).toBe(2);
  expect(
    await (await redeem(await signIn("another-learner"), codes.starter)).json(),
  ).toMatchObject({ applied: true, courseCredits: 7, tutorMessages: 43 });
});

it("persists Unlimited and bypasses learner balances and rate limits without charging", async () => {
  const cookie = await signIn("developer");
  await db().user.update({
    where: { id: "developer" },
    data: { courseCredits: 0, tutorMessages: 0 },
  });
  const redeemed = await redeem(cookie, codes.developer);
  expect(redeemed.status).toBe(200);
  expect(await redeemed.json()).toEqual({
    pack: "developer",
    applied: true,
    courseCredits: 0,
    tutorMessages: 0,
    unlimited: true,
  });
  expect(await (await redeem(cookie, codes.developer)).json()).toMatchObject({
    applied: false,
    unlimited: true,
  });

  vi.stubEnv("LIMIT_GENERATIONS_PER_IP_PER_DAY", "1");
  vi.stubEnv("LIMIT_TUTOR_BURST_PER_MINUTE", "1");
  vi.stubEnv("LIMIT_EDITS_PER_DAY", "1");
  try {
    expect((await redeem(cookie, "invalid-after-activation")).status).toBe(422);
    // Earlier builds from this same IP already filled the generation IP window.
    await getRedis().set("abuse:user:developer", "5", "EX", 86400);
    const fresh = await submitIntake(cookie, {
      topic: "Finite state machines",
    });
    expect(
      await db().courseRequest.findUniqueOrThrow({
        where: { id: fresh.requestId },
      }),
    ).toMatchObject({ chargedCourseCredit: false });
    for (let attempt = 0; attempt < 2; attempt++) {
      const reply = await ask(cookie);
      expect(reply.status).toBe(200);
      expect(await reply.text()).toContain("event: reply");
    }
    expect(await (await balanceResponse(cookie)).json()).toEqual({
      courseCredits: 0,
      tutorMessages: 0,
      unlimited: true,
    });
  } finally {
    vi.stubEnv("LIMIT_GENERATIONS_PER_IP_PER_DAY", undefined);
    vi.stubEnv("LIMIT_TUTOR_BURST_PER_MINUTE", undefined);
    vi.stubEnv("LIMIT_EDITS_PER_DAY", undefined);
  }
});
