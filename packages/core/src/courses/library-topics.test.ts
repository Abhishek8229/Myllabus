import { describe, expect, it } from "vitest";
import {
  keywordPattern,
  libraryTopicKeys,
  libraryTopics,
  topicPattern,
} from "./library-topics.ts";

describe("library topic families", () => {
  it("lists every family once and ends with the Other catch-all", () => {
    expect(new Set(libraryTopicKeys).size).toBe(libraryTopicKeys.length);
    expect(libraryTopicKeys.at(-1)).toBe("other");
    expect(libraryTopicKeys).toEqual(
      expect.arrayContaining([
        "programming",
        "data-ai",
        "mathematics",
        "physics",
        "biology-health",
        "business-finance",
        "design",
        "humanities",
      ]),
    );
    for (const topic of libraryTopics)
      expect(topic.keywords.length).toBeGreaterThan(0);
  });

  it("builds a whole-word PostgreSQL pattern with regex symbols escaped", () => {
    expect(keywordPattern(["sql", "c++", "next.js"])).toBe(
      "\\m(sql\\M|c\\+\\+(?![a-z0-9])|next\\.js\\M)",
    );
  });

  it("gives Other every family's keywords, so it can match what no family claims", () => {
    const other = topicPattern("other");
    for (const topic of libraryTopics)
      for (const word of topic.keywords)
        expect(other).toContain(word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    expect(topicPattern("databases")).toContain("postgresql\\M");
    expect(topicPattern("databases")).not.toContain("python");
  });
});
