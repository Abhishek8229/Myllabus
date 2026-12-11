import { expect, it, vi } from "vitest";
import { compileGraph, planEdges } from "./plan.ts";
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

it("localizes cycles without implicating descendants and preserves reachability after reduction", () => {
  const link = (from: string, to: string) => ({ from, to });
  const graph = [
    link("a", "b"),
    link("b", "c"),
    link("a", "c"),
    link("c", "d"),
  ];
  const full = compileGraph(keys, graph);
  expect(full.reducedHardEdges).not.toContainEqual(link("a", "c"));
  expect(compileGraph(keys, full.reducedHardEdges).closure).toEqual(
    full.closure,
  );
  expect(compileGraph(keys, [...graph, link("c", "b")]).cycles).toEqual([
    ["b", "c"],
  ]);
  expect(
    planEdges({
      ...base,
      modules: [
        {
          ...base.modules[0],
          title: "Short",
          query: "short",
          lessons: [{ key: "one", title: "One", objectives: ["Do one thing"] }],
        },
      ],
      edges: [],
    }),
  ).toEqual([]);
});

it("rebuilds a saved 100-lesson chain and bridges omitted lessons after a lower limit is configured", () => {
  const lessonKeys = Array.from({ length: 100 }, (_, i) => `lesson-${i}`);
  const chain = lessonKeys.slice(1).map((to, index) => ({
    from: `lesson-${index}`,
    to,
    confidence: 1,
  }));
  const plan = {
    ...base,
    modules: [
      {
        title: "Full module",
        query: "full module",
        lessons: lessonKeys.map((key) => ({
          key,
          title: key,
          objectives: [key],
        })),
      },
    ],
    edges: chain,
  };
  vi.stubEnv("MAX_COURSE_LESSONS", "50");
  try {
    expect(planEdges(plan)).toEqual(chain);
    expect(planEdges(plan, new Set(["lesson-0", "lesson-99"]))).toEqual([
      { from: "lesson-0", to: "lesson-99", confidence: 1 },
    ]);
  } finally {
    vi.unstubAllEnvs();
  }
});
