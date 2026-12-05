// `pnpm db:seed` on a freshly migrated database: the Prisma CLI runs the configured seed command,
// a second run changes nothing, and the catalog is served by the public library API and used as
// a course cache.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { findCourseMatch, learnerHistory, submitCourse } from "@myllabus/core";
import { closeDatabase, getDatabase } from "@myllabus/db";
import { closeRedis } from "@myllabus/queue";
import { GET as browse } from "../../apps/web/src/app/api/courses/route.ts";
import { GET as readCourse } from "../../apps/web/src/app/api/courses/[id]/route.ts";
import { GET as quiz } from "../../apps/web/src/app/api/lessons/[id]/quiz/route.ts";
import { seedCourses } from "./courses.ts";

const root = resolve(import.meta.dirname, "../..");
function seed() {
  // Exactly what `pnpm db:seed` runs; only the variables the seed needs are passed through.
  return execFileSync(
    process.execPath,
    [resolve(root, "node_modules/prisma/build/index.js"), "db", "seed"],
    {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        PATH: process.env["PATH"] ?? "",
        DATABASE_URL: process.env["DATABASE_URL"] ?? "",
        GENERATION_MODE: "fixture",
        COURSE_MAX_TOPICS: "40",
      },
    },
  );
}

async function snapshot() {
  const db = getDatabase();
  return {
    courses: await db.course.findMany({
      orderBy: { slug: "asc" },
      select: {
        id: true,
        slug: true,
        publishedAt: true,
        updatedAt: true,
        cacheKey: true,
      },
    }),
    lessons: await db.lesson.count(),
    quizzes: await db.lesson.count({
      where: { cachedQuizJson: { not: { equals: null } } },
    }),
    chunks: await db.lessonChunk.count(),
    edges: await db.skillTreeEdge.count(),
    modules: await db.module.count(),
  };
}

const page = z.object({
  items: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      lessonCount: z.number(),
      sourceMix: z.array(z.string()),
      platform: z.boolean(),
      track: z.string(),
    }),
  ),
});
const levelRank = { ADVANCED: 3, INTERMEDIATE: 2, BEGINNER: 1 } as const;
const sourceKinds = (course: (typeof seedCourses)[number]) =>
  new Set(course.modules.flatMap((m) => m.lessons.map((l) => l.source.type)))
    .size;
const request = (path: string) =>
  new Request("http://localhost:3000" + path, {
    headers: { "x-forwarded-for": "192.0.2.50" },
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

let first: Awaited<ReturnType<typeof snapshot>>;

beforeAll(() => {
  vi.stubEnv("GENERATION_MODE", "fixture");
});
afterAll(async () => {
  try {
    await closeDatabase();
    closeRedis();
  } finally {
    vi.unstubAllEnvs();
  }
});

describe("pnpm db:seed", () => {
  it("creates the catalog once and changes nothing on a second run", async () => {
    const output = seed();
    for (const course of seedCourses)
      expect(output).toContain("created   " + course.slug);
    first = await snapshot();
    const lessons = seedCourses.flatMap((c) =>
      c.modules.flatMap((m) => m.lessons),
    );
    expect(first).toMatchObject({
      lessons: lessons.length,
      quizzes: lessons.filter((l) => l.quiz).length,
      chunks: lessons.length,
      edges: seedCourses.reduce((n, c) => n + c.edges.length, 0),
    });
    const again = seed();
    for (const course of seedCourses)
      expect(again).toContain("unchanged " + course.slug);
    expect(await snapshot()).toEqual(first);
  }, 120_000);

  it("serves the catalog as trending public courses with every source type", async () => {
    const response = await browse(
      request("/api/courses?sort=trending&limit=6"),
    );
    expect(response.status).toBe(200);
    const { items } = page.parse(await response.json());
    // Every starter course is an Ultimate (platform) Deep Mastery course, so the library ranks
    // them by level, then by source variety, then newest first (the seed's listed order).
    expect(items.every((c) => c.platform && c.track === "DEEP_MASTERY")).toBe(
      true,
    );
    const ranked = seedCourses.toSorted(
      (a, b) =>
        levelRank[b.level] - levelRank[a.level] ||
        sourceKinds(b) - sourceKinds(a),
    );
    expect(items.map((c) => c.title)).toEqual(ranked.map((c) => c.title));
    expect(items.every((c) => c.lessonCount === 5)).toBe(true);
    expect(new Set(items.flatMap((c) => c.sourceMix))).toEqual(
      new Set(["article", "video", "repo"]),
    );
    const videos = page.parse(
      await (await browse(request("/api/courses?source=video"))).json(),
    );
    expect(videos.items.map((c) => c.title)).toEqual([
      "Machine learning foundations",
    ]);
    // "readme" is the earlier name of the repository filter and still works.
    const [repos, readmes] = await Promise.all(
      ["repo", "readme"].map(async (source) =>
        page.parse(
          await (await browse(request("/api/courses?source=" + source))).json(),
        ),
      ),
    );
    expect(readmes?.items).toEqual(repos?.items);
    expect(repos?.items.length).toBeGreaterThan(0);
  });

  it("shows attribution and serves quizzes without answer keys", async () => {
    const db = getDatabase();
    const course = await db.course.findUniqueOrThrow({
      where: { slug: "seed-machine-learning-foundations" },
    });
    const detail = z
      .object({
        modules: z.array(
          z.object({
            lessons: z.array(
              z.object({
                id: z.uuid(),
                sourceUrl: z.string(),
                sourceAuthor: z.string().nullable(),
                sourceType: z.string(),
                contentCompleteness: z.string(),
              }),
            ),
          }),
        ),
        edges: z.array(z.object({ from: z.uuid(), to: z.uuid() })),
      })
      .parse(
        await (
          await readCourse(request("/api/courses/x"), ctx(course.id))
        ).json(),
      );
    const lessons = detail.modules.flatMap((m) => m.lessons);
    expect(
      lessons.every(
        (l) => l.sourceUrl.startsWith("https://") && l.sourceAuthor,
      ),
    ).toBe(true);
    expect(detail.edges).toHaveLength(4);
    for (const lesson of lessons) {
      const response = await quiz(
        request("/api/lessons/x/quiz"),
        ctx(lesson.id),
      );
      if (lesson.contentCompleteness === "FULL_TEXT") {
        expect(response.status).toBe(200);
        expect(await response.text()).not.toContain("correctChoiceId");
      } else {
        expect(lesson.sourceType).toBe("YOUTUBE_VIDEO");
        expect(response.status).toBe(404);
      }
    }
  });

  it("answers matching intakes from the seeded catalog by exact and semantic lookup", async () => {
    const db = getDatabase();
    await db.user.create({
      data: {
        id: "seed-learner",
        name: "Learner",
        email: "seed-learner@example.test",
      },
    });
    const rust = await db.course.findUniqueOrThrow({
      where: { slug: "seed-rust-ownership-and-borrowing" },
    });
    const outcomes = [];
    for (const topic of [
      "Rust ownership and borrowing",
      "Rust ownership & borrowing",
    ]) {
      const result = await submitCourse("seed-learner", { topic });
      if (!result.ok) throw new Error(result.error);
      outcomes.push(
        await db.courseRequest.findUniqueOrThrow({
          where: { id: result.requestId },
          select: { resolution: true, courseId: true },
        }),
      );
    }
    expect(outcomes).toEqual([
      { resolution: "EXACT_CACHE_HIT", courseId: rust.id },
      { resolution: "SEMANTIC_CACHE_HIT", courseId: rust.id },
    ]);
    expect(await db.generationJob.count()).toBe(0);
  });

  it("matches searched topics to the seeded catalog and tells brand-new learners from returning ones", async () => {
    const db = getDatabase();
    await db.user.create({
      data: { id: "fresh-learner", name: "Fresh", email: "fresh@example.test" },
    });
    const [postgres, rust] = await Promise.all(
      [
        "seed-postgresql-query-performance",
        "seed-rust-ownership-and-borrowing",
      ].map((slug) =>
        db.course.findUniqueOrThrow({ where: { slug }, select: { id: true } }),
      ),
    );
    const match = async (topic: string) => {
      const result = await findCourseMatch(
        "fresh-learner",
        "203.0.113.9",
        topic,
      );
      if (!result.ok) throw new Error(result.error);
      return result.value?.id ?? null;
    };
    expect(await match("PostgreSQL query performance")).toBe(postgres?.id);
    expect(await match("PostgreSQL query tuning")).toBe(postgres?.id);
    expect(await match("Rust ownership & borrowing")).toBe(rust?.id);
    expect(await match("Rust for embedded systems")).toBeNull();
    expect(await match("Watercolor landscapes")).toBeNull();
    // Matching only reads: no request, enrollment or generation is created.
    expect(await learnerHistory("fresh-learner")).toEqual({
      enrolled: 0,
      built: 0,
    });
    const returning = await learnerHistory("seed-learner");
    expect(returning.enrolled).toBeGreaterThan(0);
    expect(returning.built).toBeGreaterThan(0);
  });
});
