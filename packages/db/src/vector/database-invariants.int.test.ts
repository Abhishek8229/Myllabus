import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDatabase } from "../index.ts";
import type { Prisma } from "../index.ts";

let container: StartedPostgreSqlContainer | undefined;
let db: ReturnType<typeof createDatabase>;
let disconnect: (() => Promise<void>) | undefined;
let userId: string;
let courseId: string;
let otherCourseId: string;
let cacheKey: string;
let moduleId: string;
let otherModuleId: string;
let first: string;
let second: string;
let third: string;
let fourth: string;

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function canonical(key: string): Prisma.CourseUncheckedCreateInput {
  return {
    kind: "CANONICAL",
    slug: randomUUID(),
    title: "PostgreSQL",
    topic: "PostgreSQL",
    summary: "Database fundamentals",
    level: "BEGINNER",
    cacheKey: key,
  };
}

function fork(parentCourseId = courseId): Prisma.CourseUncheckedCreateInput {
  return {
    ...canonical(cacheKey),
    kind: "FORK",
    cacheKey: null,
    ownerId: userId,
    forkedAt: new Date(),
    parentCourseId,
    rootCourseId: parentCourseId,
  };
}

function lesson(position = 5120): Prisma.LessonUncheckedCreateInput {
  return {
    courseId,
    moduleId,
    position,
    slug: randomUUID(),
    title: "Indexes",
    summary: "Index fundamentals",
    estimatedMinutes: 5,
    sourceType: "WEB_ARTICLE",
    sourceUrl: "https://example.test/indexes",
    sourceTitle: "Indexes",
    sourceVerifiedAt: new Date(),
    transcriptOrMarkdown: "Index fundamentals",
    contentCompleteness: "FULL_TEXT",
    contentHash: hash("Index fundamentals"),
    contentTokenCount: 2,
  };
}

function edge(fromLessonId: string, toLessonId: string) {
  return { courseId, fromLessonId, toLessonId };
}

function request() {
  const createdAt = new Date();
  return {
    userId,
    topicRaw: "Indexes",
    cacheKey,
    createdAt,
    minRevealAt: new Date(createdAt.getTime() + 15_000),
  };
}

function job(): Prisma.GenerationJobUncheckedCreateInput {
  return { cacheKey, topic: "Indexes", level: "BEGINNER" };
}

const checkViolation = /violat(?:es|ed|ion).*constraint|constraint.*violat/i;

beforeAll(async () => {
  container = await new PostgreSqlContainer("pgvector/pgvector:pg17").start();
  const url = container.getConnectionUri();
  const root = resolve(import.meta.dirname, "../../../..");
  // Pass the disposable URL to Prisma without reading or modifying the local .env.
  execFileSync(
    process.execPath,
    [resolve(root, "node_modules/prisma/build/index.js"), "migrate", "deploy"],
    {
      cwd: root,
      env: { DATABASE_URL: url },
      stdio: "pipe",
    },
  );
  db = createDatabase(url);
  disconnect = () => db.$disconnect();
});

afterAll(async () => {
  try {
    await disconnect?.();
  } finally {
    await container?.stop();
  }
});

beforeEach(async () => {
  userId = randomUUID();
  cacheKey = hash(userId);
  await db.user.create({
    data: { id: userId, name: "Learner", email: `${userId}@example.test` },
  });
  courseId = (await db.course.create({ data: canonical(cacheKey) })).id;
  otherCourseId = (
    await db.course.create({ data: canonical(hash(randomUUID())) })
  ).id;
  moduleId = (
    await db.module.create({
      data: { courseId, title: "Indexes", position: 1024 },
    })
  ).id;
  otherModuleId = (
    await db.module.create({
      data: { courseId: otherCourseId, title: "Other", position: 1024 },
    })
  ).id;
  first = (await db.lesson.create({ data: lesson(1024) })).id;
  second = (await db.lesson.create({ data: lesson(2048) })).id;
  third = (await db.lesson.create({ data: lesson(3072) })).id;
  fourth = (await db.lesson.create({ data: lesson(4096) })).id;
});

describe("course and source invariants", () => {
  it("runs PostgreSQL 17 with pgvector 0.8 or newer", async () => {
    const result = await db.$queryRaw<{ version: string; vector: string }[]>`
      SELECT current_setting('server_version') AS version, extversion AS vector
      FROM pg_extension WHERE extname = 'vector'
    `;
    expect(result).toHaveLength(1);
    expect(result[0]?.version).toMatch(/^17\./);
    expect(result[0]?.vector).toMatch(/^(?:0\.(?:[89]|\d{2,})|[1-9]\d*\.)/);
  });

  it.each([
    { label: "an owner", fields: () => ({ ownerId: userId }) },
    { label: "no cache key", fields: () => ({ cacheKey: null }) },
    {
      label: "private visibility",
      fields: () => ({ visibility: "PRIVATE" as const }),
    },
  ])("rejects a canonical course with $label", async ({ fields }) => {
    await expect(
      db.course.create({
        data: { ...canonical(hash(randomUUID())), ...fields() },
      }),
    ).rejects.toThrow(checkViolation);
  });

  it.each([
    { label: "no owner", fields: { ownerId: null } },
    { label: "no fork timestamp", fields: { forkedAt: null } },
    { label: "a cache key", fields: { cacheKey: hash("invalid fork") } },
  ])("rejects a fork with $label", async ({ fields }) => {
    await expect(
      db.course.create({ data: { ...fork(), ...fields } }),
    ).rejects.toThrow(checkViolation);
  });

  it("rejects a duplicate live cache key", async () => {
    await expect(
      db.course.create({ data: canonical(cacheKey) }),
    ).rejects.toMatchObject({ code: "P2002" });
  });

  it("allows reuse of an archived cache key", async () => {
    await db.course.update({
      where: { id: courseId },
      data: { status: "ARCHIVED" },
    });
    await expect(
      db.course.create({ data: canonical(cacheKey) }),
    ).resolves.toMatchObject({ cacheKey });
  });

  it("rejects a module from a different course", async () => {
    await expect(
      db.lesson.create({ data: { ...lesson(), moduleId: otherModuleId } }),
    ).rejects.toMatchObject({ code: "P2003" });
  });

  it("rejects non-HTTPS lesson URLs", async () => {
    await expect(
      db.lesson.create({
        data: { ...lesson(), sourceUrl: "http://example.test/indexes" },
      }),
    ).rejects.toThrow(checkViolation);
  });

  it("rejects a YouTube lesson with no video ID", async () => {
    await expect(
      db.lesson.create({ data: { ...lesson(), sourceType: "YOUTUBE_VIDEO" } }),
    ).rejects.toThrow(checkViolation);
  });

  it("accepts an 11-character YouTube video ID", async () => {
    const data = {
      ...lesson(),
      sourceType: "YOUTUBE_VIDEO" as const,
      youtubeVideoId: "abcdefghijk",
    };
    await expect(db.lesson.create({ data })).resolves.toMatchObject({
      youtubeVideoId: data.youtubeVideoId,
    });
  });

  it("rejects a GitHub lesson with an invalid repository name", async () => {
    const data = {
      ...lesson(),
      sourceType: "GITHUB_README" as const,
      githubRepoFullName: "bad-name",
    };
    await expect(db.lesson.create({ data })).rejects.toThrow(checkViolation);
  });
});

describe("skills, lineage, and counters", () => {
  it("rejects an edge across courses", async () => {
    const foreign = await db.lesson.create({
      data: { ...lesson(), courseId: otherCourseId, moduleId: otherModuleId },
    });
    await expect(
      db.skillTreeEdge.create({ data: edge(first, foreign.id) }),
    ).rejects.toMatchObject({ code: "P2003" });
  });

  it("rejects self-loops", async () => {
    await expect(
      db.skillTreeEdge.create({ data: edge(first, first) }),
    ).rejects.toThrow(checkViolation);
  });

  it("rejects an edge that closes an existing path", async () => {
    await db.skillTreeEdge.createMany({
      data: [edge(first, second), edge(second, third)],
    });
    await expect(
      db.skillTreeEdge.create({ data: edge(third, first) }),
    ).rejects.toThrow(/would create a cycle/);
  });

  it("rejects cycles in a bulk insert and keeps the statement atomic", async () => {
    const data = [edge(first, second), edge(second, third), edge(third, first)];
    await expect(db.skillTreeEdge.createMany({ data })).rejects.toThrow(
      /would create a cycle/,
    );
    await expect(db.skillTreeEdge.count({ where: { courseId } })).resolves.toBe(
      0,
    );
  });

  it("accepts a diamond-shaped DAG", async () => {
    const data = [
      edge(first, second),
      edge(first, third),
      edge(second, fourth),
      edge(third, fourth),
    ];
    await expect(db.skillTreeEdge.createMany({ data })).resolves.toEqual({
      count: 4,
    });
  });

  it("updates the upvote count on insertion and deletion", async () => {
    await db.courseUpvote.create({ data: { userId, courseId } });
    await expect(
      db.course.findUnique({ where: { id: courseId } }),
    ).resolves.toMatchObject({ upvoteCount: 1 });
    await db.courseUpvote.deleteMany({ where: { userId, courseId } });
    await expect(
      db.course.findUnique({ where: { id: courseId } }),
    ).resolves.toMatchObject({ upvoteCount: 0 });
  });

  it("updates the enrollment count on insertion and deletion", async () => {
    await db.enrollment.create({ data: { userId, courseId } });
    await expect(
      db.course.findUnique({ where: { id: courseId } }),
    ).resolves.toMatchObject({ enrollmentCount: 1 });
    await db.enrollment.deleteMany({ where: { userId, courseId } });
    await expect(
      db.course.findUnique({ where: { id: courseId } }),
    ).resolves.toMatchObject({ enrollmentCount: 0 });
  });

  it("updates both parents when a fork moves and its new parent when it is deleted", async () => {
    const { id } = await db.course.create({ data: fork() });
    await expect(
      db.course.findUnique({ where: { id: courseId } }),
    ).resolves.toMatchObject({ forkCount: 1 });
    await db.course.update({
      where: { id },
      data: { parentCourseId: otherCourseId },
    });
    await expect(
      db.course.findUnique({ where: { id: courseId } }),
    ).resolves.toMatchObject({ forkCount: 0 });
    await expect(
      db.course.findUnique({ where: { id: otherCourseId } }),
    ).resolves.toMatchObject({ forkCount: 1 });
    await db.course.delete({ where: { id } });
    await expect(
      db.course.findUnique({ where: { id: otherCourseId } }),
    ).resolves.toMatchObject({ forkCount: 0 });
  });

  it("clears a fork's lineage when the parent is deleted", async () => {
    const { id } = await db.course.create({ data: fork() });
    await db.course.delete({ where: { id: courseId } });
    await expect(
      db.course.findUnique({ where: { id } }),
    ).resolves.toMatchObject({ rootCourseId: null, parentCourseId: null });
  });
});

describe("learner state and job deduplication", () => {
  it("rejects progress before enrollment", async () => {
    await expect(
      db.lessonProgress.create({ data: { userId, courseId, lessonId: first } }),
    ).rejects.toMatchObject({ code: "P2003" });
  });

  it("requires a reason for skipped progress", async () => {
    await db.enrollment.create({ data: { userId, courseId } });
    const data = {
      userId,
      courseId,
      lessonId: first,
      status: "SKIPPED" as const,
    };
    await expect(db.lessonProgress.create({ data })).rejects.toThrow(
      checkViolation,
    );
    await expect(
      db.lessonProgress.create({
        data: { ...data, skipReason: "USER_MARKED_KNOWN" },
      }),
    ).resolves.toMatchObject({ status: "SKIPPED" });
  });

  it.each([
    { dailyMinutes: 4 },
    { studyDays: [] },
    { studyDays: [7] },
    { studyTime: "24:00" },
  ])("rejects an invalid schedule %j", async (fields) => {
    await expect(
      db.enrollment.create({ data: { userId, courseId, ...fields } }),
    ).rejects.toThrow(checkViolation);
  });

  it("accepts beginner intake without prior knowledge", async () => {
    await expect(
      db.courseRequest.create({ data: request() }),
    ).resolves.toMatchObject({ startFromBeginner: true, priorKnowledge: null });
  });

  it("accepts non-beginner intake with prior knowledge", async () => {
    const data = {
      ...request(),
      startFromBeginner: false,
      priorKnowledge: "SQL joins",
    };
    await expect(db.courseRequest.create({ data })).resolves.toMatchObject({
      startFromBeginner: false,
    });
  });

  it.each([
    { startFromBeginner: true, priorKnowledge: "SQL joins" },
    { startFromBeginner: false, priorKnowledge: null },
    { startFromBeginner: false, priorKnowledge: " " },
  ])("rejects an inconsistent intake %j", async (fields) => {
    await expect(
      db.courseRequest.create({ data: { ...request(), ...fields } }),
    ).rejects.toThrow(checkViolation);
  });

  it("deduplicates concurrent queued and running jobs", async () => {
    const results = await Promise.allSettled([
      db.generationJob.create({ data: job() }),
      db.generationJob.create({ data: { ...job(), status: "RUNNING" } }),
    ]);
    const rejected = results.find((result) => result.status === "rejected");
    const error: unknown = rejected?.reason;
    expect(error).toMatchObject({ code: "P2002" });
    await expect(db.generationJob.count({ where: { cacheKey } })).resolves.toBe(
      1,
    );
  });

  it("accepts a new job for a finished cache key", async () => {
    await db.generationJob.create({
      data: { ...job(), status: "FAILED", finishedAt: new Date() },
    });
    await expect(
      db.generationJob.create({ data: job() }),
    ).resolves.toMatchObject({ status: "QUEUED" });
  });
});

describe("vector invariants", () => {
  const vector = `[1,${"0,".repeat(1022)}0]`;

  it("rejects a vector without model provenance", async () => {
    await expect(db.$executeRaw`
      UPDATE courses SET topic_embedding = ${vector}::vector, updated_at = now() WHERE id = ${courseId}::uuid
    `).rejects.toThrow(/x_courses_embedding_model_chk/);
  });

  it("supports cosine lookup using the filtered HNSW index", async () => {
    const embeddingModel = "test-model";
    await db.$executeRaw`
      UPDATE courses
      SET topic_embedding = ${vector}::vector, embedding_model = ${embeddingModel},
          status = 'PUBLISHED', published_at = now(), updated_at = now()
      WHERE id = ${courseId}::uuid
    `;
    const result = await db.$transaction(
      async (transaction) => {
        await transaction.$executeRaw`SET LOCAL hnsw.ef_search = 100`;
        await transaction.$executeRaw`SET LOCAL hnsw.iterative_scan = relaxed_order`;
        // Tiny fixtures would normally make a sequential scan cheaper.
        await transaction.$executeRaw`SET LOCAL enable_seqscan = off`;
        const plan = await transaction.$queryRaw<{ "QUERY PLAN": string }[]>`
        EXPLAIN SELECT id FROM courses
        WHERE kind = 'CANONICAL' AND status = 'PUBLISHED' AND deleted_at IS NULL
          AND embedding_model = ${embeddingModel}
        ORDER BY topic_embedding <=> ${vector}::vector LIMIT 1
      `;
        const matches = await transaction.$queryRaw<{ id: string }[]>`
        SELECT id FROM courses
        WHERE kind = 'CANONICAL' AND status = 'PUBLISHED' AND deleted_at IS NULL
          AND embedding_model = ${embeddingModel}
        ORDER BY topic_embedding <=> ${vector}::vector LIMIT 1
      `;
        return {
          plan: plan.map((row) => row["QUERY PLAN"]).join("\n"),
          matches,
        };
      },
      { isolationLevel: "ReadCommitted" },
    );
    expect(result.plan).toContain("x_courses_topic_embedding_hnsw");
    expect(result.matches).toEqual([{ id: courseId }]);
  });
});
