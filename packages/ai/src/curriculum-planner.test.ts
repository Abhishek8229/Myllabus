import { describe, expect, it } from "vitest";
import { planningPrompt } from "./curriculum-planner.ts";
import * as v1 from "./prompts/course-plan.backward.v1.ts";
import type { Brief } from "./syllabus.ts";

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
  it("plans a brief without a study budget (Deep Mastery) with the unchanged v1 prompts", () => {
    expect(planningPrompt("design", brief)).toEqual({
      system: v1.designPrompt,
      version: "backward-design.v1",
    });
    expect(planningPrompt("module", brief)).toEqual({
      system: v1.draftPrompt,
      version: "backward-module.v1",
    });
  });

  it("plans a time-boxed brief with the study-budget prompts and records the new version", () => {
    const budgeted = {
      ...brief,
      studyBudget: {
        courseType: "CRASH_COURSE",
        minMinutes: 240,
        maxMinutes: 360,
      },
    } as const;
    const design = planningPrompt("design", budgeted);
    const module = planningPrompt("module", budgeted);
    expect(design.version).toBe("backward-design.v2");
    expect(module.version).toBe("backward-module.v2");
    expect(design.system.startsWith(v1.designPrompt)).toBe(true);
    expect(module.system.startsWith(v1.draftPrompt)).toBe(true);
    expect(module.system).toContain("studyBudget.maxMinutes");
    expect(module.system).toContain("topic budget is unchanged");
  });
});
