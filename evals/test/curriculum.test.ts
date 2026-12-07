import { expect, it, vi } from "vitest";
import { approveCurriculum, auditCurriculum, fitScope } from "@myllabus/core";
import type { CurriculumIssue } from "@myllabus/ai";
import { heldOutBriefs, heldOutDraft } from "../src/suites/curriculum.ts";
const broad = heldOutBriefs[0];
if (!broad) throw new Error("Missing broad brief");
const draft = heldOutDraft(broad);
it("repairs a cycle before compression can hide it inside a merged topic", async () => {
  const cyclic = structuredClone(draft);
  const first = cyclic.topics[0];
  if (!first) throw new Error("Missing foundation");
  first.requiresCapabilityIds = ["c1"];
  const repair = vi.fn((_s: typeof draft, issues: CurriculumIssue[]) => {
    expect(
      issues.some(
        (i) =>
          i.code === "EDGE_DIRECTION_CONFLICT" && i.detail.includes("cycle"),
      ),
    ).toBe(true);
    return Promise.resolve(draft);
  });
  const result = await approveCurriculum(
    cyclic,
    () => Promise.resolve([]),
    repair,
  );
  expect(repair).toHaveBeenCalledOnce();
  expect(result.topics).toHaveLength(2);
});
it("preserves prerequisites, practice and the assessed transfer task while deferring an independent elective", () => {
  const s = auditCurriculum(fitScope(draft));
  expect(s.issues).toEqual([]);
  expect(s.syllabus.topics).toHaveLength(2);
  expect(s.syllabus.topics.at(-1)?.assessmentIds).toContain("task");
  expect(s.syllabus.topics.flatMap((t) => t.objectives)).toEqual(broad.steps);
  expect(s.syllabus.deferredScope).toEqual([broad.elective]);
  expect(s.syllabus.reducedHardEdges).toHaveLength(1);
});
it("gives an advisory review finding one repair, reaudits and then approves with it logged", async () => {
  const issue: CurriculumIssue = {
    code: "NO_PLAUSIBLE_PRIMARY",
    target: "t0",
    detail: "Missing a grounded resource intent",
  };
  const repair = vi.fn((s: typeof draft) => Promise.resolve(s));
  const audit = vi.fn(() => Promise.resolve([issue]));
  const onFindings = vi.fn();
  await expect(
    approveCurriculum(draft, audit, repair, onFindings),
  ).resolves.toMatchObject({ schemaVersion: 2 });
  expect(repair).toHaveBeenCalledTimes(1);
  expect(audit).toHaveBeenCalledTimes(2);
  expect(onFindings).toHaveBeenCalledWith([issue]);
  audit.mockResolvedValueOnce([issue]).mockResolvedValueOnce([]);
  await expect(approveCurriculum(draft, audit, repair)).resolves.toMatchObject({
    schemaVersion: 2,
  });
});
it("rejects an unresolved structural issue after two repairs", async () => {
  const broken = structuredClone(draft);
  const first = broken.topics[0];
  if (!first) throw new Error("Missing foundation");
  first.requiresCapabilityIds = ["unknown-capability"];
  const repair = vi.fn((s: typeof draft) => Promise.resolve(s));
  await expect(
    approveCurriculum(broken, () => Promise.resolve([]), repair),
  ).rejects.toThrow("SYLLABUS_MISSING_CAPABILITY");
  expect(repair).toHaveBeenCalledTimes(2);
});
