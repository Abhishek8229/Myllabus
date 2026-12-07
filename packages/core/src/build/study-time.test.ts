import { describe, expect, it } from "vitest";
import { contractVersion, syllabusSchema } from "@myllabus/ai";
import type { StudyBudget, Syllabus } from "@myllabus/ai";
import { approveCurriculum, auditCurriculum } from "./curriculum.ts";
import {
  deepMasteryShortMinutes,
  fitStudyTime,
  isShortDeepMastery,
  studyBudgetFor,
  studyWindows,
} from "./session.ts";

/** A prerequisite chain of `minutes.length` topics that passes the deterministic audit. */
function chain(minutes: number[], studyBudget?: StudyBudget): Syllabus {
  const exit = minutes.length - 1;
  const role = (i: number) =>
    i === 0
      ? "foundation"
      : i === exit
        ? "transfer"
        : i === 2
          ? "integration"
          : "practice";
  return syllabusSchema.parse({
    schemaVersion: 2,
    contractVersion,
    title: "Query engines",
    summary: "Query engines",
    intent: {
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
      ...(studyBudget ? { studyBudget } : {}),
    },
    asOf: "2026-01-01",
    validUntil: "2026-02-01T00:00:00.000Z",
    maxTopics: 40,
    entryCapabilityIds: [],
    deferredScope: [],
    courseOutcomes: [
      {
        id: "exit",
        performance: "Step " + String(exit),
        capabilityIds: ["c" + String(exit)],
      },
    ],
    capabilities: minutes.map((_, i) => ({
      id: "c" + String(i),
      performance: "Step " + String(i),
      cognitiveProcess: "apply",
      knowledgeType: "procedural",
    })),
    assessmentSpecs: [
      {
        id: "task",
        task: "Step " + String(exit),
        criteria: ["Justify the result"],
        outcomeIds: ["exit"],
        capabilityIds: ["c" + String(exit)],
      },
    ],
    modules: [
      {
        id: "m0",
        title: "Query engines",
        query: "query engines",
        outcomeIds: ["exit"],
      },
    ],
    evidenceRefs: [],
    topics: minutes.map((estimatedMinutes, i) => ({
      key: "t" + String(i),
      moduleId: "m0",
      title: "Step " + String(i),
      role: role(i),
      activities: [
        { role: role(i), performance: "Step " + String(i) },
        ...(i === 0
          ? [{ role: "practice", performance: "Practice step 0" }]
          : []),
      ],
      estimatedMinutes,
      objectives: ["Perform step " + String(i)],
      interactingIdeaLoad: 2,
      requiresCapabilityIds: i ? ["c" + String(i - 1)] : [],
      teachesCapabilityIds: ["c" + String(i)],
      practicesCapabilityIds: ["c" + String(i)],
      assessmentIds: i === exit ? ["task"] : [],
      revisits: [],
      evidenceRefs: [],
      retrieval: {
        canonicalTerms: ["step " + String(i)],
        aliases: [],
        targetVersion: null,
        language: "en",
        queryIntents: ["step " + String(i)],
        mustCover: ["step " + String(i)],
        excludeWhenOnly: [],
        preferredResourceKinds: [],
        desiredEvidence: ["worked example"],
      },
    })),
    prerequisiteClaims: [],
    reducedHardEdges: [],
  });
}
const total = (s: Syllabus) =>
  s.topics.reduce((sum, t) => sum + t.estimatedMinutes, 0);
const crash = studyBudgetFor("CRASH_COURSE");
const essentials = studyBudgetFor("ESSENTIALS");

describe("course type study budgets", () => {
  it("gives Crash Course 1 to 3 hours, Essentials 4 to 7 hours and leaves Deep Mastery open-ended", () => {
    expect(crash).toEqual({
      courseType: "CRASH_COURSE",
      minMinutes: 60,
      maxMinutes: 180,
    });
    expect(essentials).toEqual({
      courseType: "ESSENTIALS",
      minMinutes: 240,
      maxMinutes: 420,
    });
    expect(studyBudgetFor("DEEP_MASTERY")).toBeUndefined();
    expect(studyWindows.DEEP_MASTERY).toBeNull();
  });

  it("treats both bounds as soft: a little over is kept, under is never padded", () => {
    // 200 minutes is past 3 hours but inside the 20% tolerance (216).
    const over = chain([50, 50, 50, 50], crash);
    expect(fitStudyTime(over)).toBe(over);
    const under = chain([10, 10, 10, 10], essentials);
    expect(fitStudyTime(under)).toBe(under);
    expect(total(fitStudyTime(under))).toBe(40);
  });

  it("flags a finished Deep Mastery course as short only below the Essentials floor", () => {
    expect(deepMasteryShortMinutes).toBe(240);
    expect(isShortDeepMastery("DEEP_MASTERY", 150)).toBe(true);
    expect(isShortDeepMastery("DEEP_MASTERY", 240)).toBe(false);
    expect(isShortDeepMastery("DEEP_MASTERY", 0)).toBe(false);
    expect(isShortDeepMastery("CRASH_COURSE", 90)).toBe(false);
  });

  it("scales a 40-topic Crash Course far over the window to its soft ceiling without dropping, merging or reordering topics", () => {
    const draft = chain(
      Array.from({ length: 40 }, () => 30),
      crash,
    );
    const fitted = fitStudyTime(draft);
    expect(fitted.topics.map((t) => t.key)).toEqual(
      draft.topics.map((t) => t.key),
    );
    expect(fitted.topics.map((t) => t.objectives)).toEqual(
      draft.topics.map((t) => t.objectives),
    );
    expect(fitted.modules).toEqual(draft.modules);
    expect(fitted.maxTopics).toBe(40);
    expect(total(draft)).toBe(1200);
    expect(total(fitted)).toBeLessThanOrEqual(216);
    expect(total(fitted)).toBeGreaterThan(180);
    expect(fitted.topics.every((t) => t.estimatedMinutes === 5)).toBe(true);
    expect(syllabusSchema.parse(fitted)).toEqual(fitted);
  });

  it("scales uneven topics proportionally, keeps at least a minute each and never exceeds the soft ceiling", () => {
    const minutes = [240, 240, 240, 120, 60, 5, 1, 1, 90, 200];
    const fitted = fitStudyTime(chain(minutes, crash));
    const scaled = fitted.topics.map((t) => t.estimatedMinutes);
    expect(scaled).toHaveLength(minutes.length);
    expect(total(fitted)).toBeLessThanOrEqual(216);
    expect(scaled.every((m) => m >= 1)).toBe(true);
    // Longer planned topics stay at least as long as shorter ones.
    for (let i = 0; i < minutes.length; i++)
      for (let j = 0; j < minutes.length; j++)
        if ((minutes[i] ?? 0) > (minutes[j] ?? 0))
          expect(scaled[i]).toBeGreaterThanOrEqual(scaled[j] ?? 0);
  });

  it("leaves a syllabus already inside its window untouched", () => {
    const within = chain([60, 60, 60, 60, 60, 60], essentials);
    expect(fitStudyTime(within)).toBe(within);
  });

  it("applies the window when the curriculum is approved, with the full topic sequence kept", async () => {
    const approved = await approveCurriculum(
      chain(
        Array.from({ length: 40 }, () => 45),
        essentials,
      ),
      () => Promise.resolve([]),
      (s) => Promise.resolve(s),
    );
    expect(approved.topics).toHaveLength(40);
    expect(total(approved)).toBeLessThanOrEqual(504);
    expect(approved.reducedHardEdges).toHaveLength(39);
  });

  it("approves a Deep Mastery syllabus exactly as the uncapped engine did", async () => {
    const draft = chain(Array.from({ length: 40 }, () => 45));
    const approved = await approveCurriculum(
      draft,
      () => Promise.resolve([]),
      (s) => Promise.resolve(s),
    );
    expect(approved).toEqual(
      syllabusSchema.parse(auditCurriculum(draft).syllabus),
    );
    expect(approved.intent.studyBudget).toBeUndefined();
    expect(total(approved)).toBe(1800);
    expect(fitStudyTime(draft)).toBe(draft);
  });
});
