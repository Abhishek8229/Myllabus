import { describe, expect, it } from "vitest";
import {
  cosineDistance,
  matchPriorKnowledge,
  maxPriorKnowledgeStatements,
  splitPriorKnowledge,
  splitPriorKnowledgeText,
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

  it("splits on 'and' or '&' only between whitespace, in any case", () => {
    expect(splitPriorKnowledgeText("SQL  and  Python")).toEqual([
      "SQL",
      "Python",
    ]);
    expect(splitPriorKnowledgeText("Go &\tRust")).toEqual(["Go", "Rust"]);
    expect(splitPriorKnowledgeText("React AND Vue")).toEqual(["React", "Vue"]);
    expect(splitPriorKnowledgeText("Pandas and\nNumPy")).toEqual([
      "Pandas",
      "NumPy",
    ]);
    // The line break is a list break first; the conjunction after it still splits.
    expect(splitPriorKnowledgeText("Git\n and Docker")).toEqual([
      "Git",
      "",
      "Docker",
    ]);
    expect(splitPriorKnowledgeText("salt andpepper")).toEqual([
      "salt andpepper",
    ]);
    expect(splitPriorKnowledgeText("C and")).toEqual(["C and"]);
  });

  // The conjunction's leading `\s+` used to rescan a whitespace run from each of its positions
  // (CodeQL js/polynomial-redos): seconds at this size, against milliseconds now.
  it("stays linear on long whitespace runs", () => {
    const spaces = "a" + " ".repeat(300_000) + "b";
    const lines = "x" + "\n ".repeat(150_000) + "y";
    const started = performance.now();
    expect(splitPriorKnowledge(spaces)).toEqual(["a b"]);
    expect(splitPriorKnowledgeText(lines)).toHaveLength(150_001);
    expect(performance.now() - started).toBeLessThan(1000);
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
