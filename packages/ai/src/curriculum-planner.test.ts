import { describe, expect, it } from "vitest";
import {
  fitRepairIssues,
  maxRepairIssues,
  planningPrompt,
} from "./curriculum-planner.ts";
import { curriculumInputBytes, curriculumInputLimitBytes } from "./gateway.ts";
import * as v1 from "./prompts/course-plan.backward.v1.ts";
import { moduleScope } from "./prompts/course-plan.backward.v3.ts";
import { integrationStage } from "./prompts/course-plan.backward.v5.ts";
import type { Brief, CurriculumIssue } from "./syllabus.ts";

const brief: Brief = {
  subject: "Query engines",
  audience: "BEGINNER",
  intendedUse: "general study",
  scope: "survey",
  language: "en",
  jurisdiction: null,
  requestedEdition: null,
  entryCapabilityIds: [],
  asOf: "2026-01-01",
  maxTopics: 40,
};

describe("planning prompts by course type", () => {
  it("plans a brief without a study budget (Deep Mastery) for full depth without filler", () => {
    const design = planningPrompt("design", brief);
    const module = planningPrompt("module", brief);
    expect(design.version).toBe("backward-design.v8");
    expect(module.version).toBe("backward-module.v10");
    expect(design.system.startsWith(v1.designPrompt)).toBe(true);
    expect(design.system).toContain(
      "Use an empty list when no background is needed.",
    );
    expect(
      module.system.startsWith(v1.draftPrompt + moduleScope + integrationStage),
    ).toBe(true);
    for (const system of [design.system, module.system]) {
      expect(system).toContain("no study window");
      expect(system).toContain("only to make the course longer");
      expect(system).not.toContain("studyBudget");
    }
  });

  it("plans a time-boxed brief with a soft study window, module scoping and the integration stage", () => {
    const budgeted = {
      ...brief,
      studyBudget: {
        courseType: "CRASH_COURSE",
        minMinutes: 60,
        maxMinutes: 180,
      },
    } as const;
    const design = planningPrompt("design", budgeted);
    const module = planningPrompt("module", budgeted);
    expect(design.version).toBe("backward-design.v7");
    expect(module.version).toBe("backward-module.v9");
    expect(design.system.startsWith(v1.designPrompt)).toBe(true);
    expect(design.system).toContain("List in prerequisites");
    expect(module.system.startsWith(v1.draftPrompt)).toBe(true);
    expect(module.system).toContain(moduleScope);
    expect(module.system).toContain(integrationStage);
    expect(module.system).toContain("studyBudget.maxMinutes");
    expect(module.system).toContain("soft target");
    expect(module.system).toContain("topic budget is unchanged");
  });
});
const issue = (n: number, detail = "x".repeat(200)): CurriculumIssue => ({
  code: "MISSING_CAPABILITY",
  target: "cap-" + String(n),
  detail,
});
// The failed Deep Mastery build: a 10 KB previous design and 442 critic issues (about 98 KB).
const previous = { title: "Complete DSA", notes: "y".repeat(10000) };
const repairData = (issues: CurriculumIssue[]) => ({
  brief,
  evidence: [],
  repair: { previous, issues },
});

describe("repair issues stay inside the curriculum input bound", () => {
  const issues = Array.from({ length: 442 }, (_, n) => issue(n));
  const system = planningPrompt("design", brief).system;

  it("would exceed the bound if every critic issue were sent (the planning failure)", () => {
    expect(curriculumInputBytes(system, repairData(issues))).toBeGreaterThan(
      curriculumInputLimitBytes,
    );
  });

  it("keeps the first issues in priority order, at most maxRepairIssues, inside the bound", () => {
    const kept = fitRepairIssues(system, repairData, issues);
    expect(kept).toEqual(issues.slice(0, maxRepairIssues));
    expect(curriculumInputBytes(system, repairData(kept))).toBeLessThanOrEqual(
      curriculumInputLimitBytes,
    );
  });

  it("fills the byte budget exactly when issues are large, escaping included", () => {
    const big = Array.from({ length: 200 }, (_, n) =>
      issue(n, "<".repeat(300)),
    );
    const kept = fitRepairIssues(system, repairData, big);
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.length).toBeLessThan(maxRepairIssues);
    expect(curriculumInputBytes(system, repairData(kept))).toBeLessThanOrEqual(
      curriculumInputLimitBytes,
    );
    // One more issue would cross the bound, so nothing that fits was dropped.
    expect(
      curriculumInputBytes(system, repairData(big.slice(0, kept.length + 1))),
    ).toBeGreaterThan(curriculumInputLimitBytes);
  });

  it("drops exact duplicates and sends nothing when the base input alone is too large", () => {
    expect(
      fitRepairIssues(system, repairData, [issue(1), issue(1), issue(2)]),
    ).toEqual([issue(1), issue(2)]);
    const huge = (list: CurriculumIssue[]) => ({
      ...repairData(list),
      pad: "z".repeat(curriculumInputLimitBytes),
    });
    expect(fitRepairIssues(system, huge, issues)).toEqual([]);
  });
});
