// Regression: a Deep Mastery build whose critics returned 442 issues sent them all to the repair
// pass, exceeded the 65,000-byte curriculum bound and failed every retry after ~8 minutes of
// planning. Review findings are now deduplicated by code and target and routed to the modules
// they name. Fixture mode keeps the gateway's input check but makes no provider calls.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { CurriculumIssue } from "@myllabus/ai";
import type * as Ai from "@myllabus/ai";
import { curriculumInputLimitBytes } from "@myllabus/ai";
import { submitCourse } from "@myllabus/core";
import { closeDatabase, getDatabase } from "@myllabus/db";
import { closeQueues, closeRedis } from "@myllabus/queue";
import { approvedSnapshot } from "../src/processors/curriculum.ts";
import type { PlanningStep } from "../src/processors/curriculum.ts";
import { configureFixtureGeneration } from "./support/harness.ts";

const flood = vi.hoisted(() => ({
  calls: 0,
  issues: 0,
  bytes: 0,
  redesigns: 0,
  redrafts: [] as { moduleId: string; issues: number; bytes: number }[],
}));
vi.mock("@myllabus/ai", async (importOriginal) => {
  const actual = await importOriginal<typeof Ai>();
  return {
    ...actual,
    designCurriculum: async (
      ...args: Parameters<typeof actual.designCurriculum>
    ) => {
      if (args[3]) flood.redesigns += 1;
      return actual.designCurriculum(...args);
    },
    // Records what each module repair receives.
    draftModule: async (...args: Parameters<typeof actual.draftModule>) => {
      const repair = args[6];
      if (repair)
        flood.redrafts.push({
          moduleId: args[2],
          issues: repair.issues.length,
          bytes: Buffer.byteLength(JSON.stringify(repair.issues)),
        });
      const draft = await actual.draftModule(...args);
      // A real redraft changes the module, so the re-review misses the cache.
      return repair
        ? {
            ...draft,
            topics: draft.topics.map((t) => ({
              ...t,
              title: t.title + " (revised)",
            })),
          }
        : draft;
    },
    // The first review round floods every module with 200 findings, as a model repeating
    // itself would: each module's defects many times over, plus findings that name nothing in
    // the course. Later rounds use the fixture reviewer, which finds none.
    critiqueModule: (...args: Parameters<typeof actual.critiqueModule>) => {
      const [s, moduleId] = args;
      if (flood.calls++ >= s.modules.length)
        return actual.critiqueModule(...args);
      const codes = ["MISSING_CAPABILITY", "COGNITIVE_LOAD"] as const;
      const issues: CurriculumIssue[] = Array.from({ length: 200 }, (_, n) => ({
        code: codes[n % 2] ?? "COGNITIVE_LOAD",
        target: n % 4 < 2 ? moduleId : "cap-unknown-" + String(n),
        detail: "d".repeat(300),
      }));
      flood.issues += issues.length;
      flood.bytes += Buffer.byteLength(JSON.stringify(issues));
      return Promise.resolve({ issues });
    },
  };
});
beforeAll(async () => {
  configureFixtureGeneration();
  await getDatabase().user.create({
    data: { id: "deep", name: "deep", email: "deep@fixture.test" },
  });
});
afterAll(async () => {
  await closeQueues();
  closeRedis();
  await closeDatabase();
  vi.unstubAllEnvs();
});

it("deduplicates a flooded review, repairs only the flagged modules and stays inside the input bound", async () => {
  const result = await submitCourse("deep", {
    topic: "Query engines",
    courseType: "DEEP_MASTERY",
  });
  if (!result.ok) throw new Error(result.error);
  const request = await getDatabase().courseRequest.findUniqueOrThrow({
    where: { id: result.requestId },
  });
  const id = request.generationJobId;
  if (!id) throw new Error("Expected a generation");
  await getDatabase().generationJob.update({
    where: { id },
    data: { status: "RUNNING" },
  });
  const steps: PlanningStep[] = [];
  const syllabus = await approvedSnapshot(id, undefined, (step) => {
    steps.push(step);
    return Promise.resolve();
  });

  // Sending every finding would have crossed the bound.
  expect(flood.bytes).toBeGreaterThan(curriculumInputLimitBytes);
  // One review call per module, not one per module and check.
  expect(flood.calls).toBe(syllabus.modules.length * 2);
  // Advisory findings never redesign the course; each module is redrafted once with one copy
  // of each of its defects, and findings that name nothing in the course are dropped.
  expect(flood.redesigns).toBe(0);
  expect(flood.redrafts.map((r) => r.moduleId).sort()).toEqual(
    syllabus.modules.map((m) => m.id).sort(),
  );
  for (const r of flood.redrafts) {
    expect(r.issues).toBe(2);
    expect(r.bytes).toBeLessThan(curriculumInputLimitBytes);
  }
  expect(syllabus.topics.length).toBeGreaterThan(0);
  expect(syllabus.topics.every((t) => t.title.endsWith("(revised)"))).toBe(
    true,
  );
  expect(steps.map((s) => s.step)).toEqual([
    "evidence",
    "design",
    ...steps.filter((s) => s.step === "module").map(() => "module"),
    "audit",
    "repair",
    "audit",
  ]);
  expect(steps.find((s) => s.step === "repair")?.issues).toBeLessThan(
    flood.issues,
  );
  // Progress only moves forward and stays inside PLANNING, below VALIDATING_DAG's 12%.
  const pcts = steps.map((s) => s.pct);
  expect(pcts).toEqual([...pcts].sort((a, b) => a - b));
  expect(Math.max(...pcts)).toBeLessThan(12);
});
