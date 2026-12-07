import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type * as Ai from "@myllabus/ai";
import { auditCurriculum, submitCourse } from "@myllabus/core";
import { closeDatabase, getDatabase } from "@myllabus/db";
import { closeQueues, closeRedis } from "@myllabus/queue";
import { approvedSnapshot } from "../src/processors/curriculum.ts";
import type { PlanningStep } from "../src/processors/curriculum.ts";
import { configureFixtureGeneration } from "./support/harness.ts";

const calls = vi.hoisted(() => ({
  designRepairs: [] as NonNullable<Parameters<typeof Ai.designCurriculum>[3]>[],
  moduleRepairs: [] as {
    moduleId: string;
    issues: Ai.CurriculumIssue[];
  }[],
  firstReview: true,
}));

vi.mock("@myllabus/ai", async (importOriginal) => {
  const actual = await importOriginal<typeof Ai>();
  return {
    ...actual,
    designCurriculum: async (
      ...args: Parameters<typeof actual.designCurriculum>
    ) => {
      const repair = args[3];
      if (repair) calls.designRepairs.push(repair);
      const design = await actual.designCurriculum(...args);
      // The exit task depends on a capability introduced in the first module.
      design.courseOutcomes[0]?.capabilityIds.push("lesson-2");
      design.assessmentSpecs[0]?.capabilityIds.push("lesson-2");
      return design;
    },
    draftModule: async (...args: Parameters<typeof actual.draftModule>) => {
      const draft = await actual.draftModule(...args);
      const moduleId = args[2];
      const repair = args[6];
      if (repair) {
        calls.moduleRepairs.push({ moduleId, issues: repair.issues });
        if (
          moduleId === "m0" &&
          repair.issues.some((i) => i.code === "COGNITIVE_LOAD")
        ) {
          // The first, advisory redraft drops the introduction without updating the exit
          // task or the later module, which still assumes this is taught.
          const topic = draft.topics.find((t) => t.key === "lesson-2");
          if (!topic)
            throw new Error("Expected the lesson introducing the capability");
          topic.teachesCapabilityIds = [];
          topic.practicesCapabilityIds = [];
        }
      }
      return draft;
    },
    critiqueModule: (...args: Parameters<typeof actual.critiqueModule>) => {
      if (args[1] === "m0" && calls.firstReview) {
        calls.firstReview = false;
        return Promise.resolve({
          issues: [
            {
              code: "COGNITIVE_LOAD" as const,
              target: "m0",
              detail: "Scaffold the independent exercise",
            },
          ],
        });
      }
      return actual.critiqueModule(...args);
    },
  };
});

beforeAll(async () => {
  configureFixtureGeneration();
  await getDatabase().user.create({
    data: { id: "coverage", name: "Coverage", email: "coverage@fixture.test" },
  });
});
afterAll(async () => {
  await closeQueues();
  closeRedis();
  await closeDatabase();
  vi.unstubAllEnvs();
});

it("restores a capability dropped by a module repair in a multi-module Deep Mastery plan", async () => {
  const request = await submitCourse("coverage", {
    topic: "System Design and Distributed Systems",
    courseType: "DEEP_MASTERY",
    startFromBeginner: true,
  });
  if (!request.ok) throw new Error(request.error);
  const row = await getDatabase().courseRequest.findUniqueOrThrow({
    where: { id: request.requestId },
  });
  if (!row.generationJobId) throw new Error("Expected a generation");
  const steps: PlanningStep[] = [];
  const result = await approvedSnapshot(
    row.generationJobId,
    undefined,
    (step) => {
      steps.push(step);
      return Promise.resolve();
    },
  );

  expect(result.modules.length).toBeGreaterThan(1);
  expect(result.intent.studyBudget).toBeUndefined();
  expect(steps.filter((s) => s.step === "repair")).toHaveLength(2);
  expect(calls.designRepairs).toHaveLength(1);
  expect(calls.designRepairs[0]?.taughtByModule).toContainEqual({
    moduleId: "m0",
    capabilityIds: ["lesson-0", "lesson-1"],
  });
  expect(
    calls.moduleRepairs.find(
      (m) =>
        m.moduleId === "m0" &&
        m.issues.some((i) => i.code === "MISSING_CAPABILITY"),
    )?.issues,
  ).toContainEqual({
    code: "MISSING_CAPABILITY",
    target: "lesson-2",
    detail:
      "No topic introduces lesson-2 before it is needed by lesson-3. Introduce it in module m0 if retained.",
  });
  expect(
    result.topics
      .filter((t) => t.teachesCapabilityIds.includes("lesson-2"))
      .map((t) => t.moduleId),
  ).toEqual(["m0"]);
  expect(result.courseOutcomes[0]?.capabilityIds).toContain("lesson-2");
  expect(result.assessmentSpecs[0]?.capabilityIds).toContain("lesson-2");
  expect(result.topics.at(-1)?.assessmentIds).toContain("case");
  expect(auditCurriculum(result).blocking).toEqual([]);
});
