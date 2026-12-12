import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as Ai from "@myllabus/ai";
import type * as Db from "@myllabus/db";
import type * as Queue from "@myllabus/queue";
import { offTopicReply, prepareTutor, refundTutorOnFailure } from "./tutor.ts";

interface Learner {
  tutorMessages: number;
  unlimited: boolean;
}
interface Where {
  id: string;
  unlimited?: boolean;
  tutorMessages?: { gt: number };
}
interface Data {
  tutorMessages: { decrement?: number; increment?: number };
}

const fake = vi.hoisted(() => {
  const learner: Learner = { tutorMessages: 3, unlimited: false };
  return {
    learner,
    updates: [] as string[],
    embedding: (): Promise<number[]> => Promise.resolve([0.1, 0.2]),
    reply: (): Promise<{
      onTopic: boolean;
      answer: string;
      citations: string[];
    }> =>
      Promise.resolve({
        onTopic: true,
        answer: "B-trees keep keys sorted.",
        citations: [],
      }),
    store: (): Promise<{ count: number }> => Promise.resolve({ count: 2 }),
  };
});

function fakeDatabase() {
  const db = {
    lesson: {
      findFirst: () =>
        Promise.resolve({
          id: lesson,
          objectives: ["Explain B-trees"],
          courseId: "0190a000-0000-7000-8000-0000000000c0",
          aiNotesModel: null,
        }),
    },
    user: {
      updateMany: ({ where, data }: { where: Where; data: Data }) => {
        const l = fake.learner;
        const matches =
          (where.unlimited === undefined || where.unlimited === l.unlimited) &&
          (where.tutorMessages === undefined ||
            l.tutorMessages > where.tutorMessages.gt);
        if (!matches) return Promise.resolve({ count: 0 });
        const change =
          (data.tutorMessages.increment ?? 0) -
          (data.tutorMessages.decrement ?? 0);
        l.tutorMessages += change;
        fake.updates.push(change > 0 ? "refund" : "spend");
        return Promise.resolve({ count: 1 });
      },
      findUnique: () => Promise.resolve({ unlimited: fake.learner.unlimited }),
    },
    tutorMessage: {
      findMany: () => Promise.resolve([]),
      createMany: () => fake.store(),
    },
    tutorThread: { upsert: () => Promise.resolve({ id: "thread-1" }) },
    $queryRaw: () => Promise.resolve([]),
    $transaction: (run: (tx: unknown) => Promise<unknown>) => run(db),
  };
  return db;
}

vi.mock("@myllabus/db", async (original) => ({
  ...(await original<typeof Db>()),
  getDatabase: () => fakeDatabase(),
  tutorChunks: () =>
    Promise.resolve([{ id: "chunk-1", text: "B-trees keep keys sorted." }]),
}));
vi.mock("@myllabus/ai", async (original) => ({
  ...(await original<typeof Ai>()),
  vectorModelName: () => "test-embedding",
  tutorReply: () => fake.reply(),
}));
vi.mock("@myllabus/queue", async (original) => ({
  ...(await original<typeof Queue>()),
  admit: () => Promise.resolve("ip-key"),
}));
vi.mock("../intake/generate.ts", () => ({
  cachedEmbedding: () => fake.embedding(),
}));
vi.mock("../guard/screen.ts", () => ({
  assertNoAbuseCooldown: () => Promise.resolve(),
  guardField: () => Promise.resolve(),
}));

const lesson = "0190a000-0000-7000-8000-000000000101";
const turn = () =>
  prepareTutor(
    "ada",
    lesson,
    { message: "How do B-trees stay balanced?" },
    "203.0.113.5",
  );

beforeEach(() => {
  fake.learner = { tutorMessages: 3, unlimited: false };
  fake.updates = [];
  fake.embedding = () => Promise.resolve([0.1, 0.2]);
  fake.reply = () =>
    Promise.resolve({
      onTopic: true,
      answer: "B-trees keep keys sorted.",
      citations: [],
    });
  fake.store = () => Promise.resolve({ count: 2 });
});

describe("tutor message refunds", () => {
  it("keeps the spent message when the reply is delivered", async () => {
    const run = await turn();
    expect(fake.learner.tutorMessages).toBe(2);
    expect(await run()).toMatchObject({
      onTopic: true,
      answer: "B-trees keep keys sorted.",
    });
    expect(fake.learner.tutorMessages).toBe(2);
    expect(fake.updates).toEqual(["spend"]);
  });

  it.each([
    [
      "the context embedding lookup",
      () => {
        fake.embedding = () => Promise.reject(new Error("EMBEDDING_CAP"));
      },
      "EMBEDDING_CAP",
    ],
    [
      "the model call",
      () => {
        fake.reply = () => Promise.reject(new Error("MODEL_TIMEOUT"));
      },
      "MODEL_TIMEOUT",
    ],
    [
      "the transaction that stores the reply",
      () => {
        fake.store = () => Promise.reject(new Error("DATABASE_DOWN"));
      },
      "DATABASE_DOWN",
    ],
  ])(
    "returns the message when %s fails and rethrows the error",
    async (_stage, fail, message) => {
      fail();
      const run = await turn();
      expect(fake.learner.tutorMessages).toBe(2);
      await expect(run()).rejects.toThrow(message);
      expect(fake.learner.tutorMessages).toBe(3);
      expect(fake.updates).toEqual(["spend", "refund"]);
    },
  );

  it("never credits an Unlimited learner, who spent nothing", async () => {
    fake.learner = { tutorMessages: 0, unlimited: true };
    fake.reply = () => Promise.reject(new Error("MODEL_TIMEOUT"));
    const run = await turn();
    await expect(run()).rejects.toThrow("MODEL_TIMEOUT");
    expect(fake.learner.tutorMessages).toBe(0);
    expect(fake.updates).toEqual([]);
  });

  it("refuses a learner with no messages left before anything is spent", async () => {
    fake.learner = { tutorMessages: 0, unlimited: false };
    await expect(turn()).rejects.toMatchObject({
      status: 429,
      message: "NO_TUTOR_MESSAGES",
    });
    expect(fake.updates).toEqual([]);
  });
});

describe("refundTutorOnFailure", () => {
  const db = () => {
    const calls: unknown[] = [];
    return {
      calls,
      db: {
        user: {
          updateMany: (args: unknown) => {
            calls.push(args);
            return Promise.resolve({ count: 1 });
          },
        },
      } as unknown as Parameters<typeof refundTutorOnFailure>[0],
    };
  };

  it("refunds once, only for a charged learner who is still on a finite balance", async () => {
    const { db: charged, calls } = db();
    const run = refundTutorOnFailure(charged, "ada", true, () =>
      Promise.reject(new Error("boom")),
    );
    await expect(run()).rejects.toThrow("boom");
    expect(calls).toEqual([
      {
        where: { id: "ada", unlimited: false },
        data: { tutorMessages: { increment: 1 } },
      },
    ]);
    // A second call cannot refund the same message again.
    await expect(run()).rejects.toThrow("A tutor turn runs once");
    expect(calls).toHaveLength(1);
  });

  it("does nothing for an uncharged turn or a successful one", async () => {
    const { db: free, calls } = db();
    await expect(
      refundTutorOnFailure(free, "ada", false, () =>
        Promise.reject(new Error("boom")),
      )(),
    ).rejects.toThrow("boom");
    expect(
      await refundTutorOnFailure(free, "ada", true, () =>
        Promise.resolve("ok"),
      )(),
    ).toBe("ok");
    expect(calls).toEqual([]);
  });
});

describe("offTopicReply", () => {
  const tail = ". Ask about its ideas, examples or source.";
  it("names the lesson's first objective without its trailing dots and whitespace", () => {
    expect(offTopicReply(["Explain joins. . \t", "Ignored"])).toBe(
      "I can only help with this lesson: Explain joins" + tail,
    );
    expect(offTopicReply(["Use Node.js streams"])).toBe(
      "I can only help with this lesson: Use Node.js streams" + tail,
    );
    expect(offTopicReply([])).toBe("I can only help with this lesson" + tail);
  });

  // `[.\s]+$` used to rescan a long whitespace run from each of its positions when another
  // character ended the objective (CodeQL js/polynomial-redos).
  it("stays linear when a long whitespace run is not at the end", () => {
    const objective = "x" + "\t".repeat(300_000) + "y";
    const started = performance.now();
    expect(offTopicReply([objective])).toBe(
      "I can only help with this lesson: " + objective + tail,
    );
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
