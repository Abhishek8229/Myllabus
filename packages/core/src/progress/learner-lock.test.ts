import { describe, expect, it } from "vitest";
import type { Prisma } from "@myllabus/db";
import { lockLearners } from "./learner-lock.ts";

function recordingTx() {
  const statements: { sql: string; values: unknown[] }[] = [];
  const tx = {
    $executeRaw: (strings: TemplateStringsArray, ...values: unknown[]) => {
      statements.push({ sql: strings.join("$"), values });
      return Promise.resolve(1);
    },
  } as unknown as Prisma.TransactionClient;
  return { tx, statements };
}

describe("learner lock order", () => {
  it("takes each learner's advisory lock once, in ascending order", async () => {
    const { tx, statements } = recordingTx();
    expect(await lockLearners(tx, ["zoe", "amy", "zoe", "bob"])).toEqual([
      "amy",
      "bob",
      "zoe",
    ]);
    expect(statements.map((s) => s.values)).toEqual([
      ["amy"],
      ["bob"],
      ["zoe"],
    ]);
    for (const s of statements)
      expect(s.sql).toBe("SELECT pg_advisory_xact_lock(hashtextextended($,5))");
  });

  it("takes no lock for an empty set", async () => {
    const { tx, statements } = recordingTx();
    expect(await lockLearners(tx, [])).toEqual([]);
    expect(statements).toEqual([]);
  });
});
