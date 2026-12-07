// The /explore library order: Ultimate (platform) courses first, then Deep Mastery, Essentials,
// Crash Course, then Advanced, Intermediate, Beginner, then richer source mixes, with and
// without a search, and each criterion dropping out when its filter is set.
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { closeDatabase, getDatabase } from "@myllabus/db";
import { closeRedis } from "@myllabus/queue";
import { GET as browse } from "../../web/src/app/api/courses/route.ts";
import { call, configureAuth, read, signIn } from "./support/harness.ts";

type Level = "BEGINNER" | "INTERMEDIATE" | "ADVANCED";
type Track = "DEEP_MASTERY" | "ESSENTIALS" | "CRASH_COURSE";
type Kind = "video" | "article" | "repo";
interface Fixture {
  title: string;
  summary?: string;
  level: Level;
  sources: Kind[];
  /** Platform courses are starter-catalog rows without a generation; the rest carry one. */
  platform?: boolean;
  track?: Track;
  upvotes?: number;
}

const ids = new Map<string, string>();
const page = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      platform: z.boolean(),
      track: z.enum(["DEEP_MASTERY", "ESSENTIALS", "CRASH_COURSE"]),
      sourceMix: z.array(z.string()),
    }),
  ),
  nextCursor: z.string().nullable(),
  total: z.number(),
});
let owner = "";
let stranger = "";

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const budgets = {
  CRASH_COURSE: { courseType: "CRASH_COURSE", minMinutes: 60, maxMinutes: 180 },
  ESSENTIALS: { courseType: "ESSENTIALS", minMinutes: 240, maxMinutes: 420 },
} as const;

async function lessons(courseId: string, sources: Kind[]) {
  const db = getDatabase();
  const moduleId = (
    await db.module.create({
      data: { courseId, position: 1024, title: "Basics" },
    })
  ).id;
  for (const [i, kind] of sources.entries()) {
    const n = String(i + 1);
    await db.lesson.create({
      data: {
        courseId,
        moduleId,
        slug: "lesson-" + n,
        title: "Lesson " + n,
        position: 1024 * (i + 1),
        summary: "A lesson.",
        estimatedMinutes: 10,
        sourceVerifiedAt: new Date(),
        transcriptOrMarkdown: "Text.",
        contentCompleteness: "FULL_TEXT",
        contentHash: hash(courseId + n),
        contentTokenCount: 1,
        sourceTitle: "Source " + n,
        ...(kind === "video"
          ? {
              sourceType: "YOUTUBE_VIDEO",
              sourceUrl: "https://www.youtube.com/watch?v=abcdefghij" + n,
              youtubeVideoId: "abcdefghij" + n,
            }
          : kind === "repo"
            ? {
                sourceType: "GITHUB_README",
                sourceUrl: "https://github.com/fixture/repo" + n,
                githubRepoFullName: "fixture/repo" + n,
              }
            : {
                sourceType: "WEB_ARTICLE",
                sourceUrl: "https://fixture.test/" + courseId + "/" + n,
              }),
      },
    });
  }
}

let minute = 0;
async function canonical(f: Fixture) {
  const db = getDatabase();
  const slug =
    (f.platform ? "seed-" : "") + f.title.toLowerCase().replace(/\W+/g, "-");
  const course = await db.course.create({
    data: {
      slug,
      title: f.title,
      summary: f.summary ?? f.title,
      topic: f.title,
      level: f.level,
      kind: "CANONICAL",
      status: "PUBLISHED",
      cacheKey: hash(slug),
      // Later fixtures are newer, so equal ranks fall back to the trending score predictably.
      publishedAt: new Date(Date.UTC(2026, 0, 1, 0, minute++)),
    },
  });
  if (f.upvotes) await upvotes(course.id, f.upvotes);
  if (!f.platform)
    await db.generationJob.create({
      data: {
        cacheKey: hash("job" + slug),
        topic: f.title,
        level: f.level,
        status: "SUCCEEDED",
        finishedAt: new Date(),
        courseId: course.id,
        // Deep Mastery briefs carry no study budget.
        planningBrief:
          f.track && f.track !== "DEEP_MASTERY"
            ? { studyBudget: budgets[f.track] }
            : {},
      },
    });
  await lessons(course.id, f.sources);
  ids.set(f.title, course.id);
  return course.id;
}

async function upvotes(courseId: string, count: number) {
  const db = getDatabase();
  const users = Array.from({ length: count }, (_, i) => ({
    id: `voter-${courseId}-${String(i)}`,
    email: `v${String(i)}-${courseId}@example.test`,
    name: "Voter",
  }));
  await db.user.createMany({ data: users });
  await db.courseUpvote.createMany({
    data: users.map((u) => ({ courseId, userId: u.id })),
  });
}

async function list(query: string, cookie = "") {
  const response = await browse(
    call("GET", "/api/courses?" + query, cookie ? { cookie } : {}),
  );
  expect(response.status).toBe(200);
  return read(response, page);
}
const titles = async (query: string, cookie = "") =>
  (await list(query, cookie)).items.map((c) => c.title);

beforeAll(async () => {
  configureAuth();
  vi.stubEnv("LIMIT_READS_PER_IP_PER_DAY", "100000");
  owner = await signIn("ranking-owner");
  stranger = await signIn("ranking-stranger");
  // Lowest on every criterion but the first, so only "platform first" can put it on top.
  await canonical({
    title: "SQL starter",
    level: "BEGINNER",
    sources: ["article"],
    platform: true,
  });
  await canonical({
    title: "Watercolor painting",
    level: "ADVANCED",
    sources: ["article"],
    track: "DEEP_MASTERY",
  });
  const deep = await canonical({
    title: "SQL from first principles",
    level: "BEGINNER",
    sources: ["article"],
    track: "DEEP_MASTERY",
  });
  await canonical({
    title: "SQL internals",
    level: "ADVANCED",
    sources: ["article"],
    track: "ESSENTIALS",
  });
  await canonical({
    title: "SQL joins workshop",
    level: "INTERMEDIATE",
    sources: ["video", "article", "repo"],
    track: "ESSENTIALS",
  });
  await canonical({
    title: "SQL joins notes",
    level: "INTERMEDIATE",
    sources: ["article"],
    track: "ESSENTIALS",
    upvotes: 50,
  });
  // Matches a search for SQL only through its description.
  await canonical({
    title: "Relational data modeling",
    summary: "Design tables for SQL databases.",
    level: "BEGINNER",
    sources: ["article"],
    track: "ESSENTIALS",
  });
  await canonical({
    title: "Knitting for beginners",
    level: "BEGINNER",
    sources: ["article"],
    track: "CRASH_COURSE",
  });
  const crash = await canonical({
    title: "SQL in a weekend",
    level: "ADVANCED",
    sources: ["video", "article", "repo"],
    track: "CRASH_COURSE",
    upvotes: 100,
  });
  // A fork inherits its root's track; the owner built it.
  const db = getDatabase();
  const fork = await db.course.create({
    data: {
      slug: "fork-sql-weekend",
      title: "SQL in a weekend (my notes)",
      summary: "My fork.",
      topic: "SQL in a weekend",
      level: "BEGINNER",
      kind: "FORK",
      status: "PUBLISHED",
      ownerId: "ranking-owner",
      parentCourseId: crash,
      rootCourseId: crash,
      forkedAt: new Date(),
      publishedAt: new Date(Date.UTC(2026, 0, 1, 1)),
    },
  });
  await lessons(fork.id, ["article"]);
  ids.set("SQL in a weekend (my notes)", fork.id);
  // The owner's intake generated the Deep Mastery course.
  await db.courseRequest.create({
    data: {
      userId: "ranking-owner",
      topicRaw: "SQL from first principles",
      cacheKey: hash("SQL from first principles"),
      resolution: "GENERATED",
      courseId: deep,
      createdAt: new Date(Date.UTC(2026, 0, 1)),
      minRevealAt: new Date(Date.UTC(2026, 0, 1, 0, 0, 15)),
      resolvedAt: new Date(Date.UTC(2026, 0, 1, 0, 1)),
    },
  });
}, 120_000);

afterAll(async () => {
  await closeDatabase();
  closeRedis();
  vi.unstubAllEnvs();
});

const everything = [
  "SQL starter",
  // Deep Mastery: Advanced, then Beginner.
  "Watercolor painting",
  "SQL from first principles",
  // Essentials: Advanced; Intermediate with three source kinds before one, despite 50 upvotes.
  "SQL internals",
  "SQL joins workshop",
  "SQL joins notes",
  "Relational data modeling",
  // Crash Course: Advanced, then the two Beginner single-source courses, newest first.
  "SQL in a weekend",
  "SQL in a weekend (my notes)",
  "Knitting for beginners",
];

describe("library ranking", () => {
  it("orders platform, track, level and source richness without a search, for every sort", async () => {
    for (const sort of ["trending", "top", "new"])
      expect(await titles(`sort=${sort}&limit=50`)).toEqual(everything);
    const first = await list("limit=50");
    expect(first.total).toBe(everything.length);
    expect(first.items[0]).toMatchObject({
      platform: true,
      track: "DEEP_MASTERY",
    });
    expect(first.items.filter((c) => c.platform)).toHaveLength(1);
    expect(
      first.items.find((c) => c.title === "SQL in a weekend (my notes)")?.track,
    ).toBe("CRASH_COURSE");
  });

  it("applies the same order to a search that matches titles or descriptions", async () => {
    const result = await list("q=SQL&limit=50");
    expect(result.items.map((c) => c.title)).toEqual(
      everything.filter(
        (t) => t !== "Watercolor painting" && t !== "Knitting for beginners",
      ),
    );
    expect(result.total).toBe(8);
    expect(await titles("q=tables%20for%20SQL")).toEqual([
      "Relational data modeling",
    ]);
  });

  it("pages through the ranked order with the cursor without gaps or repeats", async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const next: z.infer<typeof page> = await list(
        "limit=3" + (cursor ? "&cursor=" + cursor : ""),
      );
      expect(next.total).toBe(everything.length);
      seen.push(...next.items.map((c) => c.title));
      cursor = next.nextCursor;
    } while (cursor);
    expect(seen).toEqual(everything);
  });

  it("drops a criterion from the order once its filter is set", async () => {
    // Track filtered: level, then richness.
    expect(await titles("track=ESSENTIALS")).toEqual([
      "SQL internals",
      "SQL joins workshop",
      "SQL joins notes",
      "Relational data modeling",
    ]);
    // Level filtered: track still ranks, with a search too.
    expect(await titles("level=ADVANCED")).toEqual([
      "Watercolor painting",
      "SQL internals",
      "SQL in a weekend",
    ]);
    expect(await titles("q=SQL&level=ADVANCED")).toEqual([
      "SQL internals",
      "SQL in a weekend",
    ]);
    // Source filtered: richness no longer counts, so 50 upvotes win the tie.
    expect(await titles("track=ESSENTIALS&level=INTERMEDIATE")).toEqual([
      "SQL joins workshop",
      "SQL joins notes",
    ]);
    expect(
      await titles("track=ESSENTIALS&level=INTERMEDIATE&source=article"),
    ).toEqual(["SQL joins notes", "SQL joins workshop"]);
    expect(await titles("source=video")).toEqual([
      "SQL joins workshop",
      "SQL in a weekend",
    ]);
  });

  it("filters by who built a course and by topic family", async () => {
    expect(await titles("by=platform")).toEqual(["SQL starter"]);
    expect(await titles("by=community&limit=50")).toEqual(everything.slice(1));
    expect(await titles("by=mine", owner)).toEqual([
      "SQL from first principles",
      "SQL in a weekend (my notes)",
    ]);
    expect(await titles("by=mine", stranger)).toEqual([]);
    expect(await titles("by=mine")).toEqual([]);
    expect(await titles("category=arts-music")).toEqual([
      "Watercolor painting",
    ]);
    expect(await titles("category=databases&q=joins")).toEqual([
      "SQL joins workshop",
      "SQL joins notes",
    ]);
    expect(await titles("category=other")).toEqual(["Knitting for beginners"]);
    const invalid = await browse(call("GET", "/api/courses?track=BOOTCAMP"));
    expect(invalid.status).toBe(422);
  });

  it("filters every source category, including an unmapped lesson type", async () => {
    const db = getDatabase();
    // The current schema covers all named kinds. Add a future value to this test's isolated enum.
    await db.$executeRaw`ALTER TYPE source_type ADD VALUE 'UNCLASSIFIED_FIXTURE'`;
    const examples = [
      ["DEV tutorial", "DEV_ARTICLE"],
      ["OpenAlex paper", "OPENALEX_ABSTRACT"],
      ["arXiv paper", "ARXIV_ABSTRACT"],
      ["Stack Exchange answer", "STACKEXCHANGE_ANSWER"],
      ["Wikipedia overview", "WIKIPEDIA_ARTICLE"],
      ["Unclassified material", "UNCLASSIFIED_FIXTURE"],
    ] as const;
    for (const [title, sourceType] of examples) {
      const id = await canonical({
        title,
        level: "BEGINNER",
        sources: ["article"],
      });
      await db.$executeRaw`
        UPDATE lessons SET source_type=${sourceType}::source_type, updated_at=now()
        WHERE course_id=${id}::uuid
      `;
    }
    await canonical({ title: "Empty course", level: "BEGINNER", sources: [] });

    const matches = {
      video: ["SQL joins workshop", "SQL in a weekend"],
      article: [...everything, "DEV tutorial"],
      paper: ["OpenAlex paper", "arXiv paper"],
      qa: ["Stack Exchange answer"],
      wiki: ["Wikipedia overview"],
      repo: ["SQL joins workshop", "SQL in a weekend"],
      other: ["Unclassified material"],
      readme: ["SQL joins workshop", "SQL in a weekend"],
    };
    for (const [source, expected] of Object.entries(matches)) {
      const result = await list(`source=${source}&limit=50`);
      expect(result.items.map((course) => course.title).sort()).toEqual(
        expected.toSorted(),
      );
      expect(result.total).toBe(expected.length);
    }
    expect((await list("source=other")).items[0]?.sourceMix).toEqual([]);
    expect((await titles("limit=50")).sort()).toEqual(
      [
        ...everything,
        ...examples.map(([title]) => title),
        "Empty course",
      ].sort(),
    );
  });
});
