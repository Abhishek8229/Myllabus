// Stage 5 critical path on a generated course: quizzes are graded on the server and their answer
// keys never leave it, progress and completion persist per learner and enrollment, and streaks
// follow the learner's local calendar day under concurrent writes.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { quizSchema } from "@myllabus/ai";
import { closeDatabase, getDatabase } from "@myllabus/db";
import { request as providerTransport } from "@myllabus/ingest";
import { closeQueues, closeRedis } from "@myllabus/queue";
import { GET as quiz } from "../../web/src/app/api/lessons/[id]/quiz/route.ts";
import { POST as attempt } from "../../web/src/app/api/lessons/[id]/quiz/attempts/route.ts";
import {
  GET as readProgress,
  PUT as saveProgress,
} from "../../web/src/app/api/lessons/[id]/progress/route.ts";
import {
  GET as readNote,
  PUT as saveNote,
} from "../../web/src/app/api/lessons/[id]/notes/route.ts";
import { GET as courseProgress } from "../../web/src/app/api/courses/[id]/progress/route.ts";
import {
  GET as me,
  PATCH as timezone,
} from "../../web/src/app/api/me/route.ts";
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

const stub = providerStub();
const dayMs = 86_400_000;
let courseId = "";
const lessons = new Map<
  string,
  {
    id: string;
    estimatedMinutes: number;
    contentCompleteness: string;
    quiz: z.infer<typeof quizSchema> | null;
  }
>();

beforeAll(async () => {
  configureFixtureGeneration();
  configureAuth();
  // Without transcripts, video lessons keep verified metadata only and get no quiz.
  vi.stubEnv("TRANSCRIPT_PROVIDER", "none");
  stub.server.listen({ onUnhandledRequest: "error" });
  const author = await signIn("author");
  const stop = await startGenerationWorkers(vi.fn(), providerTransport);
  try {
    const { requestId } = await submitIntake(author, {
      topic: "Query planning",
    });
    const job = await settledJob(requestId);
    expect(job.status).toBe("SUCCEEDED");
    courseId = job.courseId ?? "";
  } finally {
    await stop();
  }
  for (const l of await getDatabase().lesson.findMany({ where: { courseId } }))
    lessons.set(l.slug, {
      id: l.id,
      estimatedMinutes: l.estimatedMinutes,
      contentCompleteness: l.contentCompleteness,
      quiz:
        l.cachedQuizJson === null ? null : quizSchema.parse(l.cachedQuizJson),
    });
  // Both transcript-less videos stay, although they share one channel description.
  expect(
    [...lessons.values()]
      .map((l) => [l.contentCompleteness, l.quiz !== null])
      .sort(),
  ).toEqual([
    ["FULL_TEXT", true],
    ["FULL_TEXT", true],
    ["FULL_TEXT", true],
    ["FULL_TEXT", true],
    ["METADATA_ONLY", false],
    ["METADATA_ONLY", false],
  ]);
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

function lesson(
  predicate: (l: NonNullable<ReturnType<typeof lessons.get>>) => boolean,
  skip = 0,
) {
  const found = [...lessons.values()].filter(predicate)[skip];
  if (!found) throw new Error("No matching lesson");
  return found;
}
const withQuiz = (skip = 0) => {
  const found = lesson((l) => l.quiz !== null, skip);
  if (!found.quiz) throw new Error("Lesson has no quiz");
  return { ...found, quiz: found.quiz };
};

/** Answers with exactly `correct` right choices, the rest wrong. */
function answers(q: z.infer<typeof quizSchema>, correct: number) {
  return q.questions.map((question, i) => ({
    questionId: question.id,
    choiceId:
      i < correct
        ? question.correctChoiceId
        : (question.choices.find((c) => c.id !== question.correctChoiceId)
            ?.id ?? ""),
  }));
}

const graded = z.object({
  score: z.number(),
  bestScore: z.number(),
  totalCount: z.number(),
  correctCount: z.number(),
  results: z.array(
    z.strictObject({
      questionId: z.string(),
      correct: z.boolean(),
      explanation: z.string(),
      evidence: z.string(),
    }),
  ),
});
const progressView = z.object({
  status: z.string(),
  reason: z.string().nullable(),
  bestQuizScore: z.number().nullable(),
});

const submit = (cookie: string, id: string, body: unknown, ip?: string) =>
  attempt(
    call("POST", "/api/lessons/x/quiz/attempts", {
      cookie,
      body,
      ...(ip ? { ip } : {}),
    }),
    route(id),
  );
const progressOf = async (cookie: string, id: string) =>
  read(
    await readProgress(
      call("GET", "/api/lessons/x/progress", { cookie }),
      route(id),
    ),
    progressView,
  );
const setProgress = (cookie: string, id: string, body: unknown) =>
  saveProgress(
    call("PUT", "/api/lessons/x/progress", { cookie, body }),
    route(id),
  );
async function activity(userId: string) {
  return getDatabase().userActivityDay.findMany({
    where: { userId },
    orderBy: { day: "asc" },
  });
}

describe("server-side quiz grading", () => {
  it("serves quizzes without answer keys, grades each attempt and keeps the best score", async () => {
    const maya = await signIn("maya");
    const target = withQuiz();
    const served = await quiz(
      call("GET", "/api/lessons/x/quiz"),
      route(target.id),
    );
    expect(served.status).toBe(200);
    const text = await served.text();
    for (const secret of [
      "correctChoiceId",
      "evidence",
      "explanation",
      "sourceRef",
    ])
      expect(text).not.toContain(secret);
    expect(
      z
        .strictObject({
          version: z.literal(1),
          questions: z
            .array(
              z.strictObject({
                id: z.string(),
                prompt: z.string(),
                choices: z
                  .array(z.strictObject({ id: z.string(), text: z.string() }))
                  .length(4),
              }),
            )
            .length(5),
        })
        .parse(JSON.parse(text))
        .questions.map((q) => q.id),
    ).toEqual(target.quiz.questions.map((q) => q.id));

    const outcomes = [];
    for (const correct of [3, 5, 0]) {
      const response = await submit(maya, target.id, {
        answers: answers(target.quiz, correct),
      });
      expect(response.status).toBe(200);
      const body = await response.text();
      expect(body).not.toContain("correctChoiceId");
      const result = graded.parse(JSON.parse(body));
      expect(result.results.map((r) => r.correct)).toEqual(
        Array.from({ length: 5 }, (_, i) => i < correct),
      );
      outcomes.push(result);
      const state = await progressOf(maya, target.id);
      outcomes.push(state);
    }
    expect(outcomes).toMatchObject([
      { score: 60, bestScore: 60, correctCount: 3, totalCount: 5 },
      // 60 is below the pass mark, so the lesson is not completed.
      { status: "NOT_STARTED", bestQuizScore: 60 },
      { score: 100, bestScore: 100, correctCount: 5 },
      { status: "COMPLETED", bestQuizScore: 100 },
      // A later failing attempt never lowers the best score or un-completes the lesson.
      { score: 0, bestScore: 100, correctCount: 0 },
      { status: "COMPLETED", bestQuizScore: 100 },
    ]);
    const db = getDatabase();
    const rows = await db.quizAttempt.findMany({
      where: { userId: "maya" },
      orderBy: { createdAt: "asc" },
    });
    expect(
      rows.map((r) => [
        r.score,
        r.correctCount,
        r.totalCount,
        r.quizSchemaVersion,
      ]),
    ).toEqual([
      [60, 3, 5, 1],
      [100, 5, 5, 1],
      [0, 0, 5, 1],
    ]);
    expect(rows[0]?.answers).toEqual(answers(target.quiz, 3));
    expect(await activity("maya")).toMatchObject([
      {
        lessonsCompleted: 1,
        quizzesTaken: 3,
        minutesStudied: target.estimatedMinutes,
      },
    ]);

    // Exactly 80 (4 of 5) is a pass.
    const second = withQuiz(1);
    const boundary = graded.parse(
      await (
        await submit(maya, second.id, { answers: answers(second.quiz, 4) })
      ).json(),
    );
    expect(boundary.score).toBe(80);
    expect((await progressOf(maya, second.id)).status).toBe("COMPLETED");
  });

  it("rejects malformed, unauthenticated and unavailable submissions without recording them", async () => {
    const noor = await signIn("noor");
    const target = withQuiz();
    const db = getDatabase();
    const before = await db.quizAttempt.count();
    const good = answers(target.quiz, 5);
    const first = good[0];
    if (!first) throw new Error("Missing answer");
    const cases: [string, Request, number][] = [
      ["signed out", call("POST", "/x", { body: { answers: good } }), 401],
      [
        "wrong content type",
        call("POST", "/x", {
          cookie: noor,
          rawBody: "{}",
          contentType: "text/plain",
        }),
        415,
      ],
      ["invalid JSON", call("POST", "/x", { cookie: noor, rawBody: "{" }), 400],
      [
        "four answers",
        call("POST", "/x", {
          cookie: noor,
          body: { answers: good.slice(0, 4) },
        }),
        422,
      ],
      [
        "six answers",
        call("POST", "/x", {
          cookie: noor,
          body: { answers: [...good, first] },
        }),
        422,
      ],
      [
        "duplicate question",
        call("POST", "/x", {
          cookie: noor,
          body: { answers: [first, ...good.slice(0, 4)] },
        }),
        422,
      ],
      [
        "unknown choice",
        call("POST", "/x", {
          cookie: noor,
          body: {
            answers: good.map((a, i) => (i ? a : { ...a, choiceId: "c9" })),
          },
        }),
        422,
      ],
      [
        "unknown question",
        call("POST", "/x", {
          cookie: noor,
          body: {
            answers: good.map((a, i) => (i ? a : { ...a, questionId: "q9" })),
          },
        }),
        422,
      ],
      [
        "extra field",
        call("POST", "/x", {
          cookie: noor,
          body: { answers: good, score: 100 },
        }),
        422,
      ],
      [
        "oversized id",
        call("POST", "/x", {
          cookie: noor,
          body: {
            answers: good.map((a, i) =>
              i ? a : { ...a, choiceId: "c".repeat(81) },
            ),
          },
        }),
        422,
      ],
    ];
    const observed = [];
    for (const [name, request] of cases)
      observed.push([name, (await attempt(request, route(target.id))).status]);
    expect(observed).toEqual(cases.map(([name, , status]) => [name, status]));

    const metadataOnly = lesson(
      (l) => l.contentCompleteness === "METADATA_ONLY",
    );
    expect(metadataOnly.quiz).toBeNull();
    expect((await quiz(call("GET", "/x"), route(metadataOnly.id))).status).toBe(
      404,
    );
    expect(
      (await submit(noor, metadataOnly.id, { answers: good })).status,
    ).toBe(404);
    for (const id of [crypto.randomUUID(), "not-a-uuid"]) {
      expect((await quiz(call("GET", "/x"), route(id))).status).toBe(404);
      expect((await submit(noor, id, { answers: good })).status).toBe(404);
    }

    // A stored quiz that no longer matches its transcript, or its schema version, is withheld.
    const stored = await db.lesson.findUniqueOrThrow({
      where: { id: target.id },
    });
    const tampered = quizSchema.parse(stored.cachedQuizJson);
    const question = tampered.questions[0];
    if (!question) throw new Error("Missing question");
    question.evidence = "This sentence does not appear in the source.";
    try {
      await db.lesson.update({
        where: { id: target.id },
        data: { cachedQuizJson: tampered },
      });
      expect((await quiz(call("GET", "/x"), route(target.id))).status).toBe(
        404,
      );
      expect((await submit(noor, target.id, { answers: good })).status).toBe(
        404,
      );
      await db.lesson.update({
        where: { id: target.id },
        data: {
          cachedQuizJson: quizSchema.parse(stored.cachedQuizJson),
          quizSchemaVersion: 2,
        },
      });
      expect((await quiz(call("GET", "/x"), route(target.id))).status).toBe(
        404,
      );
    } finally {
      await db.lesson.update({
        where: { id: target.id },
        data: {
          cachedQuizJson: quizSchema.parse(stored.cachedQuizJson),
          quizSchemaVersion: 1,
        },
      });
    }
    expect((await quiz(call("GET", "/x"), route(target.id))).status).toBe(200);
    expect(await db.quizAttempt.count()).toBe(before);
    expect(await db.lessonProgress.count({ where: { userId: "noor" } })).toBe(
      0,
    );
  });

  it("rate-limits attempts with Retry-After before grading", async () => {
    const otto = await signIn("otto");
    const target = withQuiz();
    vi.stubEnv("LIMIT_EDITS_PER_DAY", "1");
    try {
      expect(
        (
          await submit(
            otto,
            target.id,
            { answers: answers(target.quiz, 5) },
            "198.51.100.20",
          )
        ).status,
      ).toBe(200);
      expectLimited(
        await submit(
          otto,
          target.id,
          { answers: answers(target.quiz, 5) },
          "198.51.100.21",
        ),
      );
    } finally {
      vi.stubEnv("LIMIT_EDITS_PER_DAY", "300");
    }
    expect(
      await getDatabase().quizAttempt.count({ where: { userId: "otto" } }),
    ).toBe(1);
  });
});

describe("progress persistence", () => {
  it("records completion, skips and course completion on the learner's enrollment only", async () => {
    const ivan = await signIn("ivan");
    const zoe = await signIn("zoe");
    const ids = [...lessons.values()].map((l) => l.id);
    const [first, second] = ids;
    if (!first || !second) throw new Error("Missing lessons");
    for (const body of [
      { status: "SKIPPED", reason: "PRIOR_KNOWLEDGE_MATCH" },
      { status: "COMPLETED", reason: "USER_MARKED_KNOWN" },
      { status: "COMPLETED", viewed: true },
      { status: "IN_PROGRESS", videoPositionSeconds: 86_401 },
      { status: "DONE" },
      { status: "COMPLETED", userId: "zoe" },
    ])
      expect((await setProgress(ivan, first, body)).status).toBe(422);
    expect((await setProgress("", first, { status: "COMPLETED" })).status).toBe(
      401,
    );

    expect(
      (
        await setProgress(ivan, first, {
          status: "IN_PROGRESS",
          viewed: true,
          videoPositionSeconds: 30,
        })
      ).status,
    ).toBe(200);
    expect(await progressOf(ivan, first)).toMatchObject({
      status: "IN_PROGRESS",
    });
    expect(
      (await setProgress(ivan, first, { status: "COMPLETED" })).status,
    ).toBe(200);
    // Revisiting a completed lesson keeps it completed.
    expect(
      (await setProgress(ivan, first, { status: "IN_PROGRESS", viewed: true }))
        .status,
    ).toBe(200);
    expect(await progressOf(ivan, first)).toMatchObject({
      status: "COMPLETED",
    });
    expect(
      (
        await setProgress(ivan, second, {
          status: "SKIPPED",
          reason: "USER_MARKED_KNOWN",
        })
      ).status,
    ).toBe(200);
    expect(await progressOf(ivan, second)).toMatchObject({
      status: "SKIPPED",
      reason: "USER_MARKED_KNOWN",
    });

    const db = getDatabase();
    const enrollment = () =>
      db.enrollment.findUniqueOrThrow({
        where: { userId_courseId: { userId: "ivan", courseId } },
      });
    expect((await enrollment()).completedAt).toBeNull();
    for (const id of ids.slice(2))
      expect(
        (await setProgress(ivan, id, { status: "COMPLETED" })).status,
      ).toBe(200);
    expect((await enrollment()).completedAt).toBeInstanceOf(Date);
    expect(
      (await setProgress(ivan, second, { status: "NOT_STARTED" })).status,
    ).toBe(200);
    expect((await enrollment()).completedAt).toBeNull();

    const map = await read(
      await courseProgress(
        call("GET", "/x", { cookie: ivan }),
        route(courseId),
      ),
      z.record(z.string(), progressView),
    );
    expect(Object.keys(map).sort()).toEqual([...ids].sort());
    expect(map[second]?.status).toBe("NOT_STARTED");
    // Skips are not completions; every other lesson was completed exactly once.
    expect(await activity("ivan")).toMatchObject([
      { lessonsCompleted: ids.length - 1, quizzesTaken: 0 },
    ]);

    expect(
      await read(
        await courseProgress(
          call("GET", "/x", { cookie: zoe }),
          route(courseId),
        ),
        z.record(z.string(), progressView),
      ),
    ).toEqual({});
    expect(await progressOf(zoe, first)).toMatchObject({
      status: "NOT_STARTED",
      bestQuizScore: null,
    });
    expect(
      (
        await saveNote(
          call("PUT", "/x", { cookie: ivan, body: { markdown: "ivan only" } }),
          route(first),
        )
      ).status,
    ).toBe(200);
    expect(
      await (
        await readNote(call("GET", "/x", { cookie: zoe }), route(first))
      ).json(),
    ).toEqual({
      markdown: "",
      updatedAt: null,
    });
    expect(
      await read(
        await me(call("GET", "/api/me", { cookie: zoe })),
        z.object({ totalCompleted: z.number() }),
      ),
    ).toEqual(expect.objectContaining({ totalCompleted: 0 }));
  });

  it("counts a completion once under concurrent writes and serializes concurrent attempts", async () => {
    const kai = await signIn("kai");
    const target = withQuiz();
    const other = lesson((l) => l.id !== target.id && l.quiz === null);
    const completions = await Promise.all(
      Array.from({ length: 5 }, () =>
        setProgress(kai, other.id, { status: "COMPLETED" }),
      ),
    );
    expect(completions.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    const attempts = await Promise.all(
      Array.from({ length: 4 }, () =>
        submit(kai, target.id, { answers: answers(target.quiz, 5) }),
      ),
    );
    expect(attempts.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect(
      await getDatabase().quizAttempt.count({ where: { userId: "kai" } }),
    ).toBe(4);
    expect(await activity("kai")).toMatchObject([
      { lessonsCompleted: 2, quizzesTaken: 4 },
    ]);
    expect(
      await getDatabase().userStreak.findUniqueOrThrow({
        where: { userId: "kai" },
      }),
    ).toMatchObject({
      currentDays: 1,
      longestDays: 1,
    });
  });
});

describe("streaks", () => {
  // A fixed-offset zone where it is about noon now, so no step crosses local midnight.
  const offset = 12 - new Date().getUTCHours();
  const zone =
    offset === 0
      ? "Etc/GMT"
      : offset > 0
        ? "Etc/GMT-" + String(offset)
        : "Etc/GMT+" + String(-offset);

  it("advances on consecutive local days, holds within a day and resets after a gap", async () => {
    const stella = await signIn("stella");
    const db = getDatabase();
    expect(
      (
        await timezone(
          call("PATCH", "/api/me", {
            cookie: stella,
            body: { timezone: "Mars/Olympus" },
          }),
        )
      ).status,
    ).toBe(422);
    expect(
      (
        await timezone(
          call("PATCH", "/api/me", {
            cookie: stella,
            body: { timezone: zone },
          }),
        )
      ).status,
    ).toBe(200);
    const today = new Date(
      new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(new Date()) +
        "T00:00:00.000Z",
    );
    const ids = [...lessons.values()].map((l) => l.id);
    const target = withQuiz();
    const streak = () =>
      db.userStreak.findUniqueOrThrow({ where: { userId: "stella" } });
    const view = async () =>
      await read(
        await me(call("GET", "/api/me", { cookie: stella })),
        z.object({
          streak: z.object({
            today: z.string(),
            current: z.number(),
            longest: z.number(),
          }),
          activity: z.record(z.string(), z.number()),
        }),
      );
    const setStreak = (
      currentDays: number,
      longestDays: number,
      daysAgo: number,
    ) =>
      db.userStreak.update({
        where: { userId: "stella" },
        data: {
          currentDays,
          longestDays,
          lastActiveDate: new Date(today.getTime() - daysAgo * dayMs),
        },
      });

    expect(
      (await setProgress(stella, ids[0] ?? "", { status: "COMPLETED" })).status,
    ).toBe(200);
    expect(await streak()).toMatchObject({
      currentDays: 1,
      longestDays: 1,
      lastActiveDate: today,
    });
    expect((await activity("stella")).map((d) => d.day)).toEqual([today]);
    // A second qualifying activity on the same day changes nothing.
    expect(
      (await submit(stella, target.id, { answers: answers(target.quiz, 0) }))
        .status,
    ).toBe(200);
    expect(await streak()).toMatchObject({ currentDays: 1, longestDays: 1 });

    await setStreak(4, 4, 1);
    expect(
      (await setProgress(stella, ids[1] ?? "", { status: "COMPLETED" })).status,
    ).toBe(200);
    expect(await streak()).toMatchObject({
      currentDays: 5,
      longestDays: 5,
      lastActiveDate: today,
    });

    await setStreak(5, 9, 3);
    expect(
      (await submit(stella, target.id, { answers: answers(target.quiz, 1) }))
        .status,
    ).toBe(200);
    expect(await streak()).toMatchObject({
      currentDays: 1,
      longestDays: 9,
      lastActiveDate: today,
    });

    // Reads decay a streak whose last day is older than yesterday, without a write.
    await setStreak(6, 9, 1);
    expect((await view()).streak).toMatchObject({
      today: today.toISOString().slice(0, 10),
      current: 6,
      longest: 9,
    });
    await setStreak(6, 9, 2);
    expect((await view()).streak).toMatchObject({ current: 0, longest: 9 });
    expect((await streak()).currentDays).toBe(6);
    expect((await view()).activity).toEqual({
      [today.toISOString().slice(0, 10)]: 4,
    });
  });
});
