import { describe, expect, it } from "vitest";
import { routeSources } from "./source-routing.ts";

describe("subject-aware source routing", () => {
  it.each([
    [
      "JavaScript",
      "Async functions",
      true,
      "javascript",
      "stackoverflow",
      true,
    ],
    ["C++", "Value categories", true, "cpp", "stackoverflow", true],
    ["Databases", "PostgreSQL indexes", true, "postgres", "dba", true],
    [
      "Engineering",
      "Analog circuits",
      true,
      "electronics",
      "electronics",
      true,
    ],
    ["Natural science", "Quantum physics", false, undefined, "physics", true],
    ["Biology of pythons", "Genetics", false, undefined, "biology", true],
    [
      "World history",
      "The history of Java",
      false,
      undefined,
      "history",
      false,
    ],
    ["Music", "Counterpoint", false, undefined, "music", false],
    ["Watercolor", "Washes", false, undefined, undefined, false],
  ])("routes %s / %s", (topic, title, github, devTag, stackSite, arxiv) => {
    expect(routeSources(topic, { title, query: title })).toEqual({
      github,
      devTag,
      stackSite,
      arxiv,
    });
  });
});
