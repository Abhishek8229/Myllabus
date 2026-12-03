import { describe, expect, it } from "vitest";
import {
  cosineDistance,
  matchPriorKnowledge,
  maxPriorKnowledgeStatements,
  splitPriorKnowledge,
} from "./prior-knowledge.ts";

describe("prior-knowledge statements", () => {
  it("splits lists, sentences and conjunctions while keeping dotted names whole", () => {
    expect(
      splitPriorKnowledge(
        "- SQL joins\n2) Window functions; I deployed Node.js apps. Indexes and vacuum!\n3D modeling",
      ),
    ).toEqual([
      "SQL joins",
      "Window functions",
      "I deployed Node.js apps",
      "Indexes",
      "vacuum",
      "3D modeling",
    ]);
  });

  it("drops fragments and duplicates and caps the batch at 20 statements", () => {
    expect(splitPriorKnowledge("ok, SQL, sql, a")).toEqual(["SQL"]);
    const many = Array.from({ length: 30 }, (_, i) => "topic " + String(i));
    expect(splitPriorKnowledge(many.join("\n"))).toHaveLength(
      maxPriorKnowledgeStatements,
    );
  });
});

describe("matching", () => {
  it("computes cosine distance and treats zero vectors as unrelated", () => {
    expect(cosineDistance([1, 0], [1, 0])).toBe(0);
    expect(cosineDistance([1, 0], [0, 1])).toBe(1);
    expect(cosineDistance([0, 0], [1, 0])).toBe(1);
    expect(() => cosineDistance([1], [1, 0])).toThrow();
  });

  it("skips only lessons within the threshold of their closest statement", () => {
    const lessons = [
      { id: "near", vector: [1, 0.1, 0] },
      { id: "far", vector: [0, 0, 1] },
      { id: "second", vector: [0, 1, 0] },
    ];
    const matches = matchPriorKnowledge(
      lessons,
      [
        [1, 0, 0],
        [0, 1, 0.05],
      ],
      0.05,
    );
    expect(matches.map((m) => [m.lessonId, m.statement])).toEqual([
      ["near", 0],
      ["second", 1],
    ]);
    expect(matchPriorKnowledge(lessons, [], 1)).toEqual([]);
  });
});
