import { expect, it } from "vitest";
import { planEdges } from "./plan.ts";
const keys = ["a", "b", "c", "d", "e"];
const base = {
  title: "Course",
  summary: "Course",
  modules: [
    {
      title: "Module",
      query: "query",
      lessons: keys.map((key) => ({ key, title: key, objectives: [key] })),
    },
  ],
};
it("keeps strong prerequisites, bridges omitted lessons and removes redundant edges", () => {
  const edges = [
    { from: "a", to: "b", confidence: 1 },
    { from: "b", to: "c", confidence: 1 },
    { from: "c", to: "d", confidence: 1 },
    { from: "a", to: "d", confidence: 0.9 },
    { from: "d", to: "b", confidence: 0.1 },
  ];
  expect(planEdges({ ...base, edges }, new Set(["a", "c", "d", "e"]))).toEqual([
    { from: "a", to: "c", confidence: 1 },
    { from: "c", to: "d", confidence: 1 },
  ]);
});
