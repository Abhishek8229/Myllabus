import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Plan } from "@myllabus/ai";
import type * as Core from "@myllabus/core";
import type * as Db from "@myllabus/db";
import { persistTopicLesson } from "./assembly.ts";
import type { LessonBuild } from "./assembly.ts";
import type { VerifiedSource } from "./sources.ts";

// Every statement the topic transaction runs, in order.
const recorded = vi.hoisted(() => ({
  events: [] as string[],
  responses: new Map<string, unknown>(),
}));

/** A Prisma transaction client stand-in that records calls instead of talking to PostgreSQL. */
function recordingTx() {
  const raw =
    (kind: string) =>
    (strings: TemplateStringsArray, ...values: unknown[]) => {
      const text = strings.join("$").replace(/\s+/g, " ");
      if (text.includes("pg_advisory_xact_lock(hashtextextended($,5))"))
        recorded.events.push("learner-lock:" + String(values[0]));
      else if (
        text.includes("FROM course_builds") &&
        text.includes("FOR UPDATE")
      )
        recorded.events.push("course-build-lock");
      else recorded.events.push(kind + ":" + text);
      return Promise.resolve(kind === "$executeRaw" ? 1 : []);
    };
  return new Proxy(
    {},
    {
      get(_target, model) {
        if (typeof model !== "string") return undefined;
        if (model === "$executeRaw" || model === "$queryRaw") return raw(model);
        return new Proxy(
          {},
          {
            get(_inner, method) {
              if (typeof method !== "string") return undefined;
              return () => {
                const name = model + "." + method;
                recorded.events.push(name);
                return Promise.resolve(recorded.responses.get(name) ?? null);
              };
            },
          },
        );
      },
    },
  );
}

vi.mock("@myllabus/db", async (original) => ({
  ...(await original<typeof Db>()),
  getDatabase: () => ({
    $transaction: (run: (tx: unknown) => Promise<unknown>) =>
      run(recordingTx()),
  }),
  indexLesson: () => {
    recorded.events.push("index-lesson");
    return Promise.resolve();
  },
}));
vi.mock("@myllabus/core", async (original) => ({
  ...(await original<typeof Core>()),
  planEdges: () => [],
  cachedPriorKnowledgeVectors: () => Promise.resolve([[0.1, 0.2]]),
  applyPriorKnowledgeSkips: (_tx: unknown, userId: string) => {
    recorded.events.push("apply-skips:" + userId);
    return Promise.resolve([]);
  },
}));

const courseId = "0190a000-0000-7000-8000-000000000001";
const primary = {
  id: "0190a000-0000-7000-8000-0000000000aa",
  sourceType: "WEB_ARTICLE",
  normalizedUrl: "https://example.com/storage-engines",
  title: "Storage engines",
  author: null,
  fetchedAt: new Date("2026-12-01T00:00:00.000Z"),
  contentMarkdown: "B-trees and LSM trees.",
  contentCompleteness: "FULL_TEXT",
  contentHash: "hash",
  contentTokenCount: 6,
  metadata: {
    minutes: 12,
    license: null,
    externalId: null,
    durationSeconds: null,
  },
} as VerifiedSource;
const built: LessonBuild = {
  primary,
  alternates: [],
  quiz: null,
  summary: "How storage engines lay out data.",
  embedding: [0.1, 0.2],
  chunks: [],
};

function respond(
  requests: { userId: string; priorKnowledge: string }[],
  enrolled: string[],
) {
  recorded.responses.set("courseBuildTopic.findUniqueOrThrow", {
    id: "topic-1",
    courseId,
    moduleId: "module-1",
    lessonIndex: 0,
    key: "storage-engines",
    title: "Storage engines",
    objectives: [],
    status: "BUILDING",
  });
  recorded.responses.set("lesson.findMany", []);
  recorded.responses.set("lessonAlternate.findMany", []);
  recorded.responses.set("lesson.create", { id: "lesson-1" });
  recorded.responses.set("courseBuildTopic.findMany", []);
  recorded.responses.set("skillTreeEdge.findMany", []);
  recorded.responses.set("courseRequest.findMany", requests);
  recorded.responses.set(
    "enrollment.findMany",
    enrolled.map((userId) => ({ userId })),
  );
}

beforeEach(() => {
  recorded.events.length = 0;
  recorded.responses.clear();
});

describe("topic assembly lock order", () => {
  it("takes the learner locks, sorted, before it touches the courses row, as progress and note writes do", async () => {
    respond(
      [
        { userId: "zoe", priorKnowledge: "I know B-trees" },
        { userId: "amy", priorKnowledge: "I know LSM trees" },
        { userId: "bob", priorKnowledge: "I know hashing" },
      ],
      ["zoe", "amy"],
    );
    await persistTopicLesson("topic-1", {} as Plan, built);
    const events = recorded.events;
    const at = (event: string) => {
      const index = events.indexOf(event);
      expect(index, event).toBeGreaterThanOrEqual(0);
      return index;
    };
    const locks = events.filter((e) => e.startsWith("learner-lock:"));
    // Sorted and limited to enrolled requesters; bob never enrolled.
    expect(locks).toEqual(["learner-lock:amy", "learner-lock:zoe"]);
    const lastLock = events.lastIndexOf("learner-lock:zoe");
    expect(at("course-build-lock")).toBeLessThan(at("learner-lock:amy"));
    // The lesson insert (foreign key to courses), the courses UPDATE and the skips all follow.
    expect(lastLock).toBeLessThan(at("lesson.create"));
    expect(lastLock).toBeLessThan(at("course.update"));
    expect(at("course.update")).toBeLessThan(at("apply-skips:zoe"));
    expect(at("course.update")).toBeLessThan(at("apply-skips:amy"));
    expect(events.filter((e) => e.startsWith("apply-skips:"))).toEqual([
      "apply-skips:zoe",
      "apply-skips:amy",
    ]);
  });

  it("takes no learner lock when no enrolled requester shared prior knowledge", async () => {
    respond([], []);
    await persistTopicLesson("topic-1", {} as Plan, built);
    expect(recorded.events.some((e) => e.startsWith("learner-lock:"))).toBe(
      false,
    );
    expect(recorded.events).toContain("course.update");
  });

  it("writes nothing when another attempt already finished the topic", async () => {
    respond([{ userId: "amy", priorKnowledge: "I know LSM trees" }], ["amy"]);
    recorded.responses.set("courseBuildTopic.findUniqueOrThrow", {
      id: "topic-1",
      courseId,
      status: "READY",
    });
    await persistTopicLesson("topic-1", {} as Plan, built);
    expect(recorded.events).toEqual([
      "courseBuildTopic.findUniqueOrThrow",
      "course-build-lock",
      "courseBuildTopic.findUniqueOrThrow",
    ]);
  });
});
