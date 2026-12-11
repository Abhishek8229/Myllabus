// Stage 4 critical path on a course produced by the real generation pipeline: forking is one
// atomic transaction that deep-copies the curriculum without learner state, private forks are
// invisible to everyone but their owner on every endpoint, canonical courses stay read-only, and
// owner edits use optimistic concurrency.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { quizSchema, vectorModelName } from "@myllabus/ai";
import { closeDatabase, getDatabase, tutorChunks } from "@myllabus/db";
import { request as providerTransport } from "@myllabus/ingest";
import { closeQueues, closeRedis } from "@myllabus/queue";
import {
  GET as readCourse,
  PATCH as editCourse,
  DELETE as deleteCourse,
} from "../../web/src/app/api/courses/[id]/route.ts";
import { POST as fork } from "../../web/src/app/api/courses/[id]/fork/route.ts";
import { GET as browse } from "../../web/src/app/api/courses/route.ts";
import {
  POST as upvote,
  DELETE as unvote,
} from "../../web/src/app/api/courses/[id]/upvote/route.ts";
import { PUT as enroll } from "../../web/src/app/api/courses/[id]/enrollment/route.ts";
import { GET as courseProgress } from "../../web/src/app/api/courses/[id]/progress/route.ts";
import { GET as lessonDetail } from "../../web/src/app/api/lessons/[id]/route.ts";
import { GET as quiz } from "../../web/src/app/api/lessons/[id]/quiz/route.ts";
import { POST as attempt } from "../../web/src/app/api/lessons/[id]/quiz/attempts/route.ts";
import {
  GET as readProgress,
  PUT as saveProgress,
} from "../../web/src/app/api/lessons/[id]/progress/route.ts";
import {
  GET as readNote,
  PUT as saveNote,
  DELETE as removeNote,
} from "../../web/src/app/api/lessons/[id]/notes/route.ts";
import { POST as tutor } from "../../web/src/app/api/tutor/[lessonId]/route.ts";
import { GET as me } from "../../web/src/app/api/me/route.ts";
import { startGenerationWorkers } from "../src/processors/workers.ts";
import {
  call,
  configureAuth,
  configureFixtureGeneration,
  expectLimited,
  providerStub,
  read,
  route,
  settledJob,
  signIn,
  submitIntake,
} from "./support/harness.ts";

// Server Actions read the session from next/headers; resolve it from the web workspace.
const { actionHeaders, headersModule } = await vi.hoisted(async () => {
  const { createRequire } = await import("node:module");
  return {
    actionHeaders: { value: new Headers() },
    headersModule: createRequire(
      new URL("../../web/package.json", import.meta.url),
    ).resolve("next/headers"),
  };
});
vi.mock(headersModule, () => ({
  headers: () => Promise.resolve(actionHeaders.value),
}));
import { forkCourseAction } from "../../web/src/features/forks/actions.ts";

const stub = providerStub();
let alice = "",
  bob = "",
  carol = "";
let canonical = "";
let privateFork = "";

const created = z.object({ id: z.uuid(), version: z.number() });

async function forkAs(cookie: string, id: string, ip?: string) {
  return fork(
    call("POST", "/api/courses/" + id + "/fork", {
      cookie,
      ...(ip ? { ip } : {}),
    }),
    route(id),
  );
}

async function lessonsBySlug(courseId: string) {
  const lessons = await getDatabase().lesson.findMany({
    where: { courseId },
    include: { chunks: { orderBy: { ordinal: "asc" } }, practiceLinks: true },
  });
  return new Map(lessons.map((l) => [l.slug, l]));
}

async function curriculum(courseId: string) {
  const db = getDatabase();
  const course = await db.course.findUniqueOrThrow({
    where: { id: courseId },
    include: {
      modules: { orderBy: { position: "asc" } },
      skillTreeEdges: true,
    },
  });
  const lessons = await lessonsBySlug(courseId);
  const slug = new Map([...lessons.values()].map((l) => [l.id, l.slug]));
  const moduleTitle = new Map(course.modules.map((m) => [m.id, m.title]));
  return {
    title: course.title,
    summary: course.summary,
    prerequisites: course.prerequisites,
    topic: course.topic,
    level: course.level,
    estimatedMinutes: course.estimatedMinutes,
    embeddingModel: course.embeddingModel,
    modules: course.modules.map((m) => [m.title, m.position]),
    lessons: [...lessons.values()]
      .map((l) => ({
        slug: l.slug,
        module: moduleTitle.get(l.moduleId),
        position: l.position,
        title: l.title,
        summary: l.summary,
        sourceUrl: l.sourceUrl,
        sourceType: l.sourceType,
        contentHash: l.contentHash,
        transcriptOrMarkdown: l.transcriptOrMarkdown,
        quiz: l.cachedQuizJson,
        embeddingModel: l.embeddingModel,
        chunks: l.chunks.map((c) => [c.ordinal, c.text, c.embeddingModel]),
      }))
      .sort((a, b) => a.slug.localeCompare(b.slug)),
    edges: course.skillTreeEdges
      .map(
        (e) =>
          String(slug.get(e.fromLessonId)) +
          ">" +
          String(slug.get(e.toLessonId)),
      )
      .sort(),
  };
}

function answersFor(cachedQuiz: unknown) {
  return quizSchema.parse(cachedQuiz).questions.map((q) => ({
    questionId: q.id,
    choiceId: q.correctChoiceId,
  }));
}

beforeAll(async () => {
  configureFixtureGeneration();
  configureAuth();
  stub.server.listen({ onUnhandledRequest: "error" });
  alice = await signIn("alice");
  bob = await signIn("bob");
  carol = await signIn("carol");
  const stop = await startGenerationWorkers(vi.fn(), providerTransport);
  try {
    const { requestId } = await submitIntake(carol, {
      topic: "Database internals",
    });
    const job = await settledJob(requestId);
    expect(job.status).toBe("SUCCEEDED");
    canonical = job.courseId ?? "";
  } finally {
    await stop();
  }
}, 120_000);

afterAll(async () => {
  try {
    await closeQueues();
    await closeDatabase();
    closeRedis();
    stub.server.close();
  } finally {
    vi.unstubAllEnvs();
  }
});

describe("atomic fork cloning", () => {
  it("deep-copies the curriculum with remapped ids and leaves learner state behind", async () => {
    const db = getDatabase();
    const source = await lessonsBySlug(canonical);
    const first = source.get("lesson-0");
    if (!first) throw new Error("Missing generated lesson");
    // Alice studies the canonical course first. None of this may follow her into the fork.
    const ctx = route(first.id);
    expect(
      (
        await saveProgress(
          call("PUT", "/api/lessons/x/progress", {
            cookie: alice,
            body: { status: "COMPLETED" },
          }),
          ctx,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await saveNote(
          call("PUT", "/api/lessons/x/notes", {
            cookie: alice,
            body: { markdown: "mine" },
          }),
          ctx,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await attempt(
          call("POST", "/api/lessons/x/quiz/attempts", {
            cookie: alice,
            body: { answers: answersFor(first.cachedQuizJson) },
          }),
          ctx,
        )
      ).status,
    ).toBe(200);
    const before = await curriculum(canonical);

    const response = await forkAs(alice, canonical);
    expect(response.status).toBe(201);
    const copy = await read(response, created);
    privateFork = copy.id;
    expect(copy.version).toBe(1);

    const row = await db.course.findUniqueOrThrow({
      where: { id: privateFork },
    });
    expect(row).toMatchObject({
      kind: "FORK",
      ownerId: "alice",
      parentCourseId: canonical,
      rootCourseId: canonical,
      visibility: "PRIVATE",
      status: "DRAFT",
      cacheKey: null,
    });
    expect(row.forkedAt).toBeInstanceOf(Date);
    expect(
      (await db.course.findUniqueOrThrow({ where: { id: canonical } }))
        .forkCount,
    ).toBe(1);
    // Same content, edges and vectors; the canonical course is unchanged.
    expect(await curriculum(privateFork)).toEqual(before);
    expect(await curriculum(canonical)).toEqual(before);

    const copied = await lessonsBySlug(privateFork);
    const modules = new Set(
      (await db.module.findMany({ where: { courseId: privateFork } })).map(
        (m) => m.id,
      ),
    );
    for (const [slug, lesson] of copied) {
      const original = source.get(slug);
      expect(lesson.id).not.toBe(original?.id);
      expect(modules.has(lesson.moduleId)).toBe(true);
      expect(lesson.urlCacheId).toBe(original?.urlCacheId);
      // Chunk vectors are copied, so the fork's tutor search needs no embedding call.
      const probe = await tutorChunks(
        lesson.id,
        Array<number>(1024).fill(1),
        vectorModelName(),
      );
      expect(probe.map((c) => c.id).sort()).toEqual(
        lesson.chunks.map((c) => c.id).sort(),
      );
      expect(lesson.chunks.map((c) => c.id)).not.toEqual(
        original?.chunks.map((c) => c.id),
      );
    }
    const ids = new Set([...copied.values()].map((l) => l.id));
    for (const edge of await db.skillTreeEdge.findMany({
      where: { courseId: privateFork },
    })) {
      expect(ids.has(edge.fromLessonId) && ids.has(edge.toLessonId)).toBe(true);
    }
    expect(
      await db.lessonProgress.count({ where: { courseId: privateFork } }),
    ).toBe(0);
    expect(
      await db.quizAttempt.count({ where: { lessonId: { in: [...ids] } } }),
    ).toBe(0);
    expect(
      await db.enrollment.count({ where: { courseId: privateFork } }),
    ).toBe(0);
    const forkedFirst = copied.get("lesson-0");
    const note = await readNote(
      call("GET", "/api/lessons/x/notes", { cookie: alice }),
      route(forkedFirst?.id ?? ""),
    );
    expect(await note.json()).toEqual({ markdown: "", updatedAt: null });
  });

  it("rolls back a fork that fails part-way, leaving no partial copy", async () => {
    const db = getDatabase();
    const counts = async () => ({
      courses: await db.course.count(),
      modules: await db.module.count(),
      lessons: await db.lesson.count(),
      chunks: await db.lessonChunk.count(),
      edges: await db.skillTreeEdge.count(),
      forkCount: (
        await db.course.findUniqueOrThrow({ where: { id: canonical } })
      ).forkCount,
    });
    const before = await counts();
    // Modules and lessons are copied before chunks; failing the chunk copy proves the rollback.
    await db.$executeRaw`CREATE FUNCTION it_reject_chunk_copy() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected fork failure'; END $$`;
    await db.$executeRaw`CREATE TRIGGER it_reject_chunk_copy BEFORE INSERT ON lesson_chunks FOR EACH ROW EXECUTE FUNCTION it_reject_chunk_copy()`;
    try {
      const failed = await forkAs(bob, canonical);
      expect(failed.status).toBe(503);
      expect(await failed.json()).toEqual({ error: "UNAVAILABLE" });
      expect(await counts()).toEqual(before);
      expect(await db.course.count({ where: { ownerId: "bob" } })).toBe(0);
    } finally {
      await db.$executeRaw`DROP TRIGGER IF EXISTS it_reject_chunk_copy ON lesson_chunks`;
      await db.$executeRaw`DROP FUNCTION IF EXISTS it_reject_chunk_copy()`;
    }
    const retried = await forkAs(bob, canonical);
    expect(retried.status).toBe(201);
    const { id } = await read(retried, created);
    expect(await curriculum(id)).toEqual(await curriculum(canonical));
  });

  it("creates independent complete copies under concurrent forks and keeps lineage across forks of forks", async () => {
    const db = getDatabase();
    const { forkCount } = await db.course.findUniqueOrThrow({
      where: { id: canonical },
    });
    const results = await Promise.all(
      [carol, carol, bob].map((cookie, i) =>
        forkAs(cookie, canonical, "192.0.2." + String(40 + i)),
      ),
    );
    expect(results.map((r) => r.status)).toEqual([201, 201, 201]);
    const copies = await Promise.all(results.map((r) => read(r, created)));
    expect(new Set(copies.map((c) => c.id)).size).toBe(3);
    const expected = await curriculum(canonical);
    for (const c of copies) expect(await curriculum(c.id)).toEqual(expected);
    expect(
      (await db.course.findUniqueOrThrow({ where: { id: canonical } }))
        .forkCount,
    ).toBe(forkCount + 3);

    // Alice publishes her fork; Bob forks it. The root stays the canonical course.
    const published = await editCourse(
      call("PATCH", "/api/courses/" + privateFork, {
        cookie: alice,
        body: {
          action: "update",
          version: 1,
          status: "PUBLISHED",
          visibility: "PUBLIC",
        },
      }),
      route(privateFork),
    );
    expect(published.status).toBe(200);
    const nested = await forkAs(bob, privateFork);
    expect(nested.status).toBe(201);
    const { id } = await read(nested, created);
    expect(await db.course.findUniqueOrThrow({ where: { id } })).toMatchObject({
      ownerId: "bob",
      parentCourseId: privateFork,
      rootCourseId: canonical,
    });
    expect(
      (await db.course.findUniqueOrThrow({ where: { id: privateFork } }))
        .forkCount,
    ).toBe(1);
    expect(await curriculum(id)).toEqual(expected);
    // Return Alice's fork to a private draft for the isolation checks below.
    expect(
      (
        await editCourse(
          call("PATCH", "/api/courses/" + privateFork, {
            cookie: alice,
            body: {
              action: "update",
              version: 2,
              status: "DRAFT",
              visibility: "PRIVATE",
            },
          }),
          route(privateFork),
        )
      ).status,
    ).toBe(200);
  });
});

describe("ownership isolation", () => {
  it("hides a private fork from other learners and anonymous visitors on every endpoint", async () => {
    const lessons = await lessonsBySlug(privateFork);
    const lesson = lessons.get("lesson-1");
    if (!lesson) throw new Error("Missing forked lesson");
    const c = route(privateFork);
    const l = route(lesson.id);
    const answers = { answers: answersFor(lesson.cachedQuizJson) };
    const endpoints: [
      string,
      (cookie: string) => Promise<Response>,
      number,
      number,
    ][] = [
      // [name, request, status for another learner, status when signed out]
      [
        "read course",
        (k) => readCourse(call("GET", "/api/courses/x", { cookie: k }), c),
        404,
        404,
      ],
      ["fork", (k) => forkAs(k, privateFork), 404, 401],
      [
        "upvote",
        (k) => upvote(call("POST", "/api/courses/x/upvote", { cookie: k }), c),
        404,
        401,
      ],
      [
        "remove upvote",
        (k) =>
          unvote(call("DELETE", "/api/courses/x/upvote", { cookie: k }), c),
        404,
        401,
      ],
      [
        "enroll",
        (k) =>
          enroll(call("PUT", "/api/courses/x/enrollment", { cookie: k }), c),
        404,
        401,
      ],
      [
        "course progress",
        (k) =>
          courseProgress(
            call("GET", "/api/courses/x/progress", { cookie: k }),
            c,
          ),
        404,
        401,
      ],
      [
        "edit",
        (k) =>
          editCourse(
            call("PATCH", "/api/courses/x", {
              cookie: k,
              body: {
                action: "rename",
                version: 3,
                target: "lesson",
                id: lesson.id,
                title: "Mine",
              },
            }),
            c,
          ),
        403,
        401,
      ],
      [
        "delete",
        (k) =>
          deleteCourse(
            call("DELETE", "/api/courses/x", {
              cookie: k,
              body: { version: 3 },
            }),
            c,
          ),
        403,
        401,
      ],
      [
        "lesson detail",
        (k) => lessonDetail(call("GET", "/api/lessons/x", { cookie: k }), l),
        404,
        404,
      ],
      [
        "quiz",
        (k) => quiz(call("GET", "/api/lessons/x/quiz", { cookie: k }), l),
        404,
        404,
      ],
      [
        "quiz attempt",
        (k) =>
          attempt(
            call("POST", "/api/lessons/x/quiz/attempts", {
              cookie: k,
              body: answers,
            }),
            l,
          ),
        404,
        401,
      ],
      [
        "read progress",
        (k) =>
          readProgress(
            call("GET", "/api/lessons/x/progress", { cookie: k }),
            l,
          ),
        404,
        401,
      ],
      [
        "save progress",
        (k) =>
          saveProgress(
            call("PUT", "/api/lessons/x/progress", {
              cookie: k,
              body: { status: "COMPLETED" },
            }),
            l,
          ),
        404,
        401,
      ],
      [
        "read note",
        (k) => readNote(call("GET", "/api/lessons/x/notes", { cookie: k }), l),
        404,
        401,
      ],
      [
        "save note",
        (k) =>
          saveNote(
            call("PUT", "/api/lessons/x/notes", {
              cookie: k,
              body: { markdown: "x" },
            }),
            l,
          ),
        404,
        401,
      ],
      [
        "remove note",
        (k) =>
          removeNote(call("DELETE", "/api/lessons/x/notes", { cookie: k }), l),
        404,
        401,
      ],
      [
        "tutor",
        (k) =>
          tutor(
            call("POST", "/api/tutor/x", {
              cookie: k,
              body: { message: "Explain" },
            }),
            { params: Promise.resolve({ lessonId: lesson.id }) },
          ),
        404,
        401,
      ],
    ];
    const observed = [];
    for (const [name, send, peerStatus, anonymousStatus] of endpoints)
      observed.push({
        name,
        peer: (await send(bob)).status,
        anonymous: (await send("")).status,
        expected: [peerStatus, anonymousStatus],
      });
    expect(observed.map((o) => [o.name, o.peer, o.anonymous])).toEqual(
      observed.map((o) => [o.name, ...o.expected]),
    );

    const db = getDatabase();
    expect(
      await db.lessonProgress.count({
        where: { userId: "bob", courseId: privateFork },
      }),
    ).toBe(0);
    expect(
      await db.enrollment.count({
        where: { userId: "bob", courseId: privateFork },
      }),
    ).toBe(0);
    expect(
      await db.courseUpvote.count({ where: { courseId: privateFork } }),
    ).toBe(0);
    expect(await db.tutorThread.count({ where: { lessonId: lesson.id } })).toBe(
      0,
    );
    expect(
      await db.course.findUniqueOrThrow({ where: { id: privateFork } }),
    ).toMatchObject({
      version: 3,
      deletedAt: null,
    });
    expect(lesson.title).toBe(
      (await db.lesson.findUniqueOrThrow({ where: { id: lesson.id } })).title,
    );

    // The owner reaches the same endpoints. A private draft cannot collect upvotes.
    expect(
      (await readCourse(call("GET", "/api/courses/x", { cookie: alice }), c))
        .status,
    ).toBe(200);
    expect(
      (await lessonDetail(call("GET", "/api/lessons/x", { cookie: alice }), l))
        .status,
    ).toBe(200);
    expect(
      (await quiz(call("GET", "/api/lessons/x/quiz", { cookie: alice }), l))
        .status,
    ).toBe(200);
    expect(
      (
        await attempt(
          call("POST", "/api/lessons/x/quiz/attempts", {
            cookie: alice,
            body: answers,
          }),
          l,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await upvote(
          call("POST", "/api/courses/x/upvote", { cookie: alice }),
          c,
        )
      ).status,
    ).toBe(403);

    for (const cookie of ["", alice, bob]) {
      const listing = await browse(
        call("GET", "/api/courses?limit=50", cookie ? { cookie } : {}),
      );
      const items = await read(
        listing,
        z.object({ items: z.array(z.object({ id: z.string() })) }),
      );
      expect(items.items.map((i) => i.id)).not.toContain(privateFork);
    }
    const forksOf = async (cookie: string) =>
      (
        await read(
          await me(call("GET", "/api/me", { cookie })),
          z.object({ forks: z.array(z.object({ id: z.string() })) }),
        )
      ).forks.map((f) => f.id);
    expect(await forksOf(alice)).toEqual([privateFork]);
    expect(await forksOf(bob)).not.toContain(privateFork);
  });

  it("applies the same rules to the fork Server Action", async () => {
    actionHeaders.value = new Headers();
    await expect(forkCourseAction(privateFork)).resolves.toMatchObject({
      ok: false,
      status: 401,
    });
    actionHeaders.value = new Headers({ cookie: bob });
    await expect(forkCourseAction(privateFork)).resolves.toMatchObject({
      ok: false,
      status: 404,
    });
    await expect(forkCourseAction("not-a-uuid")).resolves.toMatchObject({
      ok: false,
      status: 404,
    });
    actionHeaders.value = new Headers({ cookie: alice });
    const own = await forkCourseAction(privateFork);
    expect(own).toMatchObject({ ok: true });
    if (own.ok)
      expect(
        await getDatabase().course.findUniqueOrThrow({
          where: { id: own.value.id },
        }),
      ).toMatchObject({
        ownerId: "alice",
        parentCourseId: privateFork,
        rootCourseId: canonical,
      });
  });

  it("keeps canonical courses read-only and serializes owner edits by version", async () => {
    const db = getDatabase();
    const original = await curriculum(canonical);
    const lessons = await lessonsBySlug(privateFork);
    const target = lessons.get("lesson-2");
    const canonicalLesson = (await lessonsBySlug(canonical)).get("lesson-2");
    if (!target || !canonicalLesson) throw new Error("Missing lesson");
    const patch = (cookie: string, id: string, body: unknown) =>
      editCourse(call("PATCH", "/api/courses/x", { cookie, body }), route(id));
    for (const cookie of [alice, bob, carol])
      expect(
        (
          await patch(cookie, canonical, {
            action: "rename",
            version: 1,
            target: "lesson",
            id: canonicalLesson.id,
            title: "Edited",
          })
        ).status,
      ).toBe(403);
    expect(
      (
        await deleteCourse(
          call("DELETE", "/api/courses/x", {
            cookie: carol,
            body: { version: 1 },
          }),
          route(canonical),
        )
      ).status,
    ).toBe(403);
    const version = (
      await db.course.findUniqueOrThrow({ where: { id: privateFork } })
    ).version;
    // A canonical lesson id is not part of the fork.
    expect(
      (
        await patch(alice, privateFork, {
          action: "rename",
          version,
          target: "lesson",
          id: canonicalLesson.id,
          title: "x",
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await patch(alice, privateFork, {
          action: "rename",
          version: version - 1,
          target: "lesson",
          id: target.id,
          title: "x",
        })
      ).status,
    ).toBe(409);
    for (const body of [
      { action: "rename", version, target: "lesson", id: target.id, title: "" },
      { action: "publish", version },
      { action: "delete", version },
      {
        action: "reorder",
        version,
        target: "lesson",
        ids: [target.id],
        moduleId: target.moduleId,
      },
      { action: "update", version, ownerId: "bob" },
      [],
    ])
      expect((await patch(alice, privateFork, body)).status).toBe(422);
    const rename = (title: string) =>
      patch(alice, privateFork, {
        action: "rename",
        version,
        target: "lesson",
        id: target.id,
        title,
      });
    const raced = await Promise.all([rename("First"), rename("Second")]);
    expect(raced.map((r) => r.status).sort()).toEqual([200, 409]);
    const winner = raced.findIndex((r) => r.status === 200);
    expect(
      (await db.lesson.findUniqueOrThrow({ where: { id: target.id } })).title,
    ).toBe(winner === 0 ? "First" : "Second");
    expect(
      (await db.course.findUniqueOrThrow({ where: { id: privateFork } }))
        .version,
    ).toBe(version + 1);
    expect(await curriculum(canonical)).toEqual(original);
  });

  it("limits forks per learner and per shared IP before copying anything", async () => {
    const db = getDatabase();
    vi.stubEnv("LIMIT_FORKS_PER_IP_PER_DAY", "1");
    try {
      const courses = await db.course.count();
      expect((await forkAs(carol, canonical, "198.51.100.7")).status).toBe(201);
      expectLimited(await forkAs(bob, canonical, "198.51.100.7"));
      expect(await db.course.count()).toBe(courses + 1);
    } finally {
      vi.stubEnv("LIMIT_FORKS_PER_IP_PER_DAY", "100");
    }
    vi.stubEnv("LIMIT_FORKS_PER_DAY", "1");
    try {
      const dave = await signIn("dave");
      expect((await forkAs(dave, canonical, "198.51.100.8")).status).toBe(201);
      expectLimited(await forkAs(dave, canonical, "198.51.100.9"));
    } finally {
      vi.stubEnv("LIMIT_FORKS_PER_DAY", "20");
    }
  });
});
