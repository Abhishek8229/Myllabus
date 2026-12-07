import { describe, expect, it, vi } from "vitest";
import { contractVersion, syllabusSchema } from "@myllabus/ai";
import type { CurriculumIssue, Syllabus } from "@myllabus/ai";
import {
  approveCurriculum,
  auditCurriculum,
  CurriculumRejected,
  placeAssessments,
} from "./curriculum.ts";
import {
  dedupeIssues,
  modulesOf,
  modulesToRedraft,
  repairScope,
} from "./repair-scope.ts";

interface Task {
  id: string;
  capabilityIds: string[];
  on: number[];
}
/**
 * Four chained topics (t0 to t3), each teaching c0 to c3 and requiring the previous one. The
 * exit task assesses c3 on t3; `extra` adds tasks tagged on the given topic positions.
 */
function course(extra: Task[] = [], capabilities = ["c0", "c1", "c2", "c3"]) {
  const tasks: Task[] = [
    { id: "exit-task", capabilityIds: ["c3"], on: [3] },
    ...extra,
  ];
  const roles = ["foundation", "practice", "integration", "transfer"] as const;
  return syllabusSchema.parse({
    schemaVersion: 2,
    contractVersion,
    title: "PostgreSQL tuning",
    summary: "PostgreSQL tuning",
    intent: {
      subject: "PostgreSQL tuning",
      audience: "BEGINNER",
      intendedUse: "general study",
      scope: "survey",
      language: "en",
      jurisdiction: null,
      requestedEdition: null,
      entryCapabilityIds: [],
      asOf: "2026-01-01",
      maxTopics: 40,
    },
    asOf: "2026-01-01",
    validUntil: "2026-02-01T00:00:00.000Z",
    maxTopics: 40,
    entryCapabilityIds: [],
    deferredScope: [],
    courseOutcomes: [
      {
        id: "exit",
        performance: "Tune a slow query",
        capabilityIds: [...new Set(tasks.flatMap((t) => t.capabilityIds))],
      },
    ],
    capabilities: capabilities.map((id) => ({
      id,
      performance: "Perform " + id,
      cognitiveProcess: "apply",
      knowledgeType: "procedural",
    })),
    assessmentSpecs: tasks.map((t) => ({
      id: t.id,
      task: "Task " + t.id,
      criteria: ["Justify the result"],
      outcomeIds: ["exit"],
      capabilityIds: t.capabilityIds,
    })),
    modules: [
      { id: "m0", title: "Plans", query: "plans", outcomeIds: ["exit"] },
      { id: "m1", title: "Indexes", query: "indexes", outcomeIds: ["exit"] },
    ],
    evidenceRefs: [],
    topics: roles.map((role, i) => ({
      key: "t" + String(i),
      moduleId: i < 2 ? "m0" : "m1",
      title: "Step " + String(i),
      role,
      activities: [
        { role, performance: "Step " + String(i) },
        ...(i === 0 ? [{ role: "practice", performance: "Practice" }] : []),
      ],
      estimatedMinutes: 60,
      objectives: ["Perform step " + String(i)],
      interactingIdeaLoad: 2,
      requiresCapabilityIds: i ? ["c" + String(i - 1)] : [],
      teachesCapabilityIds: ["c" + String(i)],
      practicesCapabilityIds: ["c" + String(i)],
      assessmentIds: tasks.filter((t) => t.on.includes(i)).map((t) => t.id),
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
const alignment = (s: Syllabus) =>
  auditCurriculum(s).issues.filter((i) => i.code === "ASSESSMENT_ALIGNMENT");

describe("assessment alignment", () => {
  it("accepts a task whose capabilities were taught by earlier topics, not only its own", () => {
    // Request 01a24cf9: the proposal task named index selection and plan reading, and its topic
    // listed only selection and cost; plan reading was taught two topics earlier.
    expect(
      alignment(
        course([{ id: "propose", capabilityIds: ["c0", "c3"], on: [3] }]),
      ),
    ).toEqual([]);
  });

  it("moves a task tagged before one of its capabilities is taught to the first topic that can run it", () => {
    // Request 01a24cf9: the index task was tagged on the selection topic but also named cost,
    // which the next topic teaches.
    const draft = course([
      { id: "match", capabilityIds: ["c0", "c1", "c2"], on: [0, 1] },
    ]);
    expect(alignment(draft).map((i) => i.target)).toEqual(["match"]);
    const placed = placeAssessments(draft);
    expect(placed.topics.map((t) => t.assessmentIds)).toEqual([
      ["match"],
      ["match"],
      ["match"],
      ["exit-task"],
    ]);
    expect(auditCurriculum(placed).issues).toEqual([]);
    expect(draft.topics[2]?.assessmentIds).toEqual([]);
  });

  it("drops a tag for a task the design no longer has", () => {
    const draft = course();
    draft.topics[0]?.assessmentIds.push("removed-task");
    expect(auditCurriculum(draft).issues.map((i) => i.target)).toEqual(["t0"]);
    expect(auditCurriculum(placeAssessments(draft)).issues).toEqual([]);
  });

  it("still fails a task that names a capability no topic teaches", () => {
    const draft = placeAssessments(
      course(
        [{ id: "pool", capabilityIds: ["c-pool"], on: [3] }],
        ["c0", "c1", "c2", "c3", "c-pool"],
      ),
    );
    expect(alignment(draft).map((i) => i.target)).toEqual(["pool"]);
  });
});

describe("approval after repairs", () => {
  const finding: CurriculumIssue = {
    code: "NO_PLAUSIBLE_PRIMARY",
    target: "t0",
    detail: "The planning evidence holds no EXPLAIN ANALYZE passage",
  };

  it("approves a structurally sound syllabus whose review findings outlive its one advisory repair", async () => {
    const repair = vi.fn((s: Syllabus) => Promise.resolve(s));
    const audit = vi.fn(() => Promise.resolve([finding]));
    const onFindings = vi.fn();
    const draft = course([
      { id: "match", capabilityIds: ["c0", "c2"], on: [1] },
    ]);
    const approved = await approveCurriculum(draft, audit, repair, onFindings);
    expect(repair).toHaveBeenCalledTimes(1);
    expect(audit).toHaveBeenCalledTimes(2);
    expect(onFindings).toHaveBeenCalledWith([finding]);
    expect(approved.topics.find((t) => t.key === "t2")?.assessmentIds).toEqual([
      "match",
    ]);
  });

  it("rejects a syllabus that still has a structural issue after both repairs", async () => {
    const draft = placeAssessments(
      course(
        [{ id: "pool", capabilityIds: ["c-pool"], on: [3] }],
        ["c0", "c1", "c2", "c3", "c-pool"],
      ),
    );
    const onFindings = vi.fn();
    const rejected = approveCurriculum(
      draft,
      () => Promise.resolve([finding]),
      (s) => Promise.resolve(s),
      onFindings,
    );
    await expect(rejected).rejects.toThrow("SYLLABUS_ASSESSMENT_ALIGNMENT");
    await expect(rejected).rejects.toBeInstanceOf(CurriculumRejected);
    expect(onFindings).not.toHaveBeenCalled();
  });
});

describe("learning-path stages", () => {
  // Request 01a24d1e: every topic had foundation, practice and transfer activities but none had
  // the integration role, and the course was rejected after three full redesigns.
  const withoutIntegration = () => {
    const draft = course();
    for (const t of draft.topics)
      t.activities = t.activities.map((a) =>
        a.role === "integration" ? { ...a, role: "practice" } : a,
      );
    const exit = draft.topics[3];
    if (!exit) throw new Error("Missing exit topic");
    exit.requiresCapabilityIds = ["c1", "c2"];
    return draft;
  };

  it("names the missing stage, the topic and the module to repair", () => {
    const { issues, blocking } = auditCurriculum(withoutIntegration());
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      code: "ASSESSMENT_ALIGNMENT",
      target: "m1",
    });
    expect(issues[0]?.detail).toContain("no activity with role integration");
    expect(issues[0]?.detail).toContain("topic t3");
    expect(issues[0]?.detail).toContain("c1, c2");
    expect(blocking).toEqual([]);
  });

  it("approves the course after one advisory repair and reports the open stage", async () => {
    const onFindings = vi.fn();
    const repaired: string[][] = [];
    const repair = vi.fn((s: Syllabus, issues: CurriculumIssue[]) => {
      repaired.push(issues.map((i) => i.target));
      return Promise.resolve(s);
    });
    const approved = await approveCurriculum(
      withoutIntegration(),
      () => Promise.resolve([]),
      repair,
      onFindings,
    );
    expect(repair).toHaveBeenCalledTimes(1);
    // A module target, so the worker redrafts one module instead of redesigning the course.
    expect(repaired[0]).toEqual(["m1"]);
    expect(onFindings.mock.calls[0]?.[0]).toHaveLength(1);
    expect(approved.topics).toHaveLength(4);
  });
});

describe("review findings", () => {
  it("drops findings that repeat a structural issue or each other before repairing", async () => {
    const draft = course(
      [{ id: "pool", capabilityIds: ["c-pool"], on: [3] }],
      ["c0", "c1", "c2", "c3", "c-pool"],
    );
    const repeat: CurriculumIssue = {
      code: "ASSESSMENT_ALIGNMENT",
      target: "pool",
      detail: "The pool task names a capability no topic teaches.",
    };
    const other: CurriculumIssue = {
      code: "COGNITIVE_LOAD",
      target: "t1",
      detail: "Heavy topic.",
    };
    const inputs: { structural: number; findings: CurriculumIssue[] }[] = [];
    await expect(
      approveCurriculum(
        draft,
        () => Promise.resolve([repeat, other, { ...other, detail: "Again." }]),
        (s, issues, input) => {
          expect(issues).toEqual([...input.structural, ...input.findings]);
          inputs.push({
            structural: input.structural.length,
            findings: input.findings,
          });
          return Promise.resolve(s);
        },
      ),
    ).rejects.toThrow("SYLLABUS_ASSESSMENT_ALIGNMENT");
    // A blocking issue keeps both repairs; each sees one copy of each finding.
    expect(inputs).toHaveLength(2);
    expect(inputs[0]?.findings).toEqual([other]);
    expect(inputs[0]?.structural).toBeGreaterThan(0);
  });
});

describe("repair scope", () => {
  const s = course([{ id: "match", capabilityIds: ["c0", "c2"], on: [2] }]);
  const at = (
    target: string,
    code: CurriculumIssue["code"] = "COGNITIVE_LOAD",
  ) => ({
    code,
    target,
    detail: "Fix " + target,
  });

  it("maps topics, modules, assessments and capabilities to the modules that carry them", () => {
    expect(modulesOf(s, "t1")).toEqual(["m0"]);
    expect(modulesOf(s, "m1")).toEqual(["m1"]);
    expect(modulesOf(s, "match")).toEqual(["m1"]);
    expect(modulesOf(s, "c0")).toEqual(["m0"]);
    expect(modulesOf(s, "course")).toEqual([]);
  });

  it("redrafts only the targeted module for topic issues and review findings", () => {
    const scope = repairScope(s, [at("t3")], [at("t1"), at("course")]);
    expect(scope.redesign).toBe(false);
    expect([...scope.modules.keys()].sort()).toEqual(["m0", "m1"]);
    // A review finding that names no module is advisory and changes nothing.
    expect(
      [...scope.modules.values()].flat().map((i) => i.target),
    ).not.toContain("course");
  });

  it("revises the design only for a structural issue on an outcome, a task or the course", () => {
    const scope = repairScope(s, [at("exit", "ASSESSMENT_ALIGNMENT")], []);
    expect(scope.redesign).toBe(true);
    expect(scope.designIssues.map((i) => i.target)).toEqual(["exit"]);
    expect(
      repairScope(s, [], [at("exit", "ASSESSMENT_ALIGNMENT")]).redesign,
    ).toBe(false);
  });

  it("after a design revision redrafts targeted, changed and invalidated modules only", () => {
    const revised = {
      modules: s.modules,
      capabilities: s.capabilities,
      assessmentSpecs: s.assessmentSpecs,
    };
    expect(modulesToRedraft(s, revised, new Set())).toEqual([]);
    expect(modulesToRedraft(s, revised, new Set(["m1"]))).toEqual(["m1"]);
    const dropped = {
      ...revised,
      capabilities: s.capabilities.filter((c) => c.id !== "c1"),
    };
    // t1 teaches c1 and t2 requires it.
    expect(modulesToRedraft(s, dropped, new Set())).toEqual(["m0", "m1"]);
    const renamed = {
      ...revised,
      modules: s.modules.map((m) =>
        m.id === "m0" ? { ...m, title: "Plans, revised" } : m,
      ),
    };
    expect(modulesToRedraft(s, renamed, new Set())).toEqual(["m0"]);
  });

  it("keeps one copy of each code and target", () => {
    expect(dedupeIssues([at("t1"), at("t1"), at("t2")], [at("t2")])).toEqual([
      at("t1"),
    ]);
  });
});
