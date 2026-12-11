import { describe, expect, it } from "vitest";
import { scopeModuleDraft } from "./curriculum-planner.ts";
import type { ModuleDraft } from "./curriculum-planner.ts";
import type { Topic } from "./syllabus.ts";
import {
  contractVersion,
  moduleDraftSchema,
  projectPlan,
  snapshotSchema,
  syllabusSchema,
} from "./syllabus.ts";
import {
  moduleDraftLessonLimit,
  plannedCourseModuleLimit,
  planSchema,
} from "./schemas.ts";

const topic = (key: string, moduleId: string, teaches: string[]): Topic => ({
  key,
  moduleId,
  title: key,
  role: "foundation",
  activities: [{ role: "foundation", performance: "Work through " + key }],
  estimatedMinutes: 60,
  objectives: ["Perform " + key],
  interactingIdeaLoad: 2,
  requiresCapabilityIds: [],
  teachesCapabilityIds: teaches,
  practicesCapabilityIds: teaches,
  assessmentIds: [],
  revisits: [],
  evidenceRefs: [],
  retrieval: {
    canonicalTerms: [key],
    aliases: [],
    targetVersion: null,
    language: "en",
    queryIntents: [key],
    mustCover: [key],
    excludeWhenOnly: [],
    preferredResourceKinds: [],
    desiredEvidence: ["worked example"],
  },
});
const design = {
  modules: ["m-01", "m-02", "m-03"].map((id) => ({
    id,
    title: id,
    query: id,
    outcomeIds: ["co-01"],
  })),
};
// What every draft returned in request 01a24cdb: the whole three-module course.
const wholeCourse: ModuleDraft = {
  topics: [
    topic("read-explain-analyze", "m-01", ["cap-read-plan"]),
    topic("choose-index-types", "m-02", ["cap-btree-fit"]),
    topic("debug-slow-queries-pooling", "m-03", ["cap-diagnose"]),
  ],
  prerequisiteClaims: [
    {
      from: "read-explain-analyze",
      to: "choose-index-types",
      kind: "required",
      capabilityIds: ["cap-read-plan"],
      rationale: "Plans are read before indexes are chosen",
    },
    {
      from: "choose-index-types",
      to: "debug-slow-queries-pooling",
      kind: "required",
      capabilityIds: ["cap-btree-fit"],
      rationale: "Index fit precedes slow-query debugging",
    },
  ],
};

describe("module draft scoping", () => {
  it("drafts and reads a 100-lesson syllabus while rejecting an over-budget approved snapshot", () => {
    const modules = Array.from(
      { length: plannedCourseModuleLimit },
      (_, i) => ({
        id: `module-${i}`,
        title: `Module ${i}`,
        query: `Query ${i}`,
        outcomeIds: ["goal"],
      }),
    );
    const topics = modules.flatMap(
      (module) =>
        moduleDraftSchema.parse({
          topics: Array.from({ length: moduleDraftLessonLimit }, (_, i) =>
            topic(`${module.id}-lesson-${i}`, module.id, ["cap"]),
          ),
          prerequisiteClaims: [],
        }).topics,
    );
    const initial = {
      title: "Boundary course",
      summary: "Boundary course",
      courseOutcomes: [
        {
          id: "goal",
          performance: "Perform the exercise",
          capabilityIds: ["cap"],
        },
      ],
      capabilities: [
        {
          id: "cap",
          performance: "Work from an example",
          cognitiveProcess: "apply",
          knowledgeType: "procedural",
        },
      ],
      assessmentSpecs: [
        {
          id: "exercise",
          task: "Complete the exercise",
          criteria: ["Show the process"],
          outcomeIds: ["goal"],
          capabilityIds: ["cap"],
        },
      ],
      modules,
      schemaVersion: 2,
      contractVersion,
      intent: {
        subject: "Boundary course",
        audience: "Intermediate learners",
        intendedUse: "General study",
        scope: "Survey",
        language: "en",
        jurisdiction: null,
        requestedEdition: null,
        entryCapabilityIds: [],
        asOf: "2026-12-10",
        maxTopics: 100,
      },
      asOf: "2026-12-10",
      validUntil: "2027-01-10T00:00:00.000Z",
      maxTopics: 100,
      entryCapabilityIds: [],
      evidenceRefs: [],
      deferredScope: [],
      prerequisiteClaims: [],
      reducedHardEdges: [],
    };
    const approved = snapshotSchema.parse({
      ...initial,
      topics: topics.slice(0, 100),
    });
    const legacy = planSchema.parse(projectPlan(approved));
    expect(legacy.modules.flatMap((module) => module.lessons)).toHaveLength(
      100,
    );
    expect(
      syllabusSchema.safeParse({ ...initial, topics: topics.slice(0, 101) })
        .success,
    ).toBe(true);
    expect(
      snapshotSchema.safeParse({ ...initial, topics: topics.slice(0, 101) })
        .success,
    ).toBe(false);
  });

  it("turns three whole-course drafts into one distinct set of topics per module", () => {
    // The worker drafts modules in order and passes the earlier topics as the inventory.
    const drafts: ModuleDraft[] = [];
    for (const m of design.modules)
      drafts.push(
        scopeModuleDraft(
          wholeCourse,
          design,
          m.id,
          drafts.flatMap((d) => d.topics),
        ),
      );
    const topics = drafts.flatMap((d) => d.topics);
    expect(topics.map((t) => [t.moduleId, t.key])).toEqual([
      ["m-01", "read-explain-analyze"],
      ["m-02", "choose-index-types"],
      ["m-03", "debug-slow-queries-pooling"],
    ]);
    expect(new Set(topics.map((t) => t.key)).size).toBe(topics.length);
    // Each claim survives once, in the draft of the module that owns its target.
    expect(drafts.map((d) => d.prerequisiteClaims.map((c) => c.to))).toEqual([
      [],
      ["choose-index-types"],
      ["debug-slow-queries-pooling"],
    ]);
  });

  it("drops a key an earlier module or an earlier entry already uses, even under this module", () => {
    const draft: ModuleDraft = {
      topics: [
        topic("read-explain-analyze", "m-02", ["cap-read-plan"]),
        topic("choose-index-types", "m-02", ["cap-btree-fit"]),
        topic("choose-index-types", "m-02", ["cap-btree-fit"]),
      ],
      prerequisiteClaims: [],
    };
    const scoped = scopeModuleDraft(draft, design, "m-02", [
      { key: "read-explain-analyze" },
    ]);
    expect(scoped.topics.map((t) => t.key)).toEqual(["choose-index-types"]);
  });

  it("relabels a module ID the design does not have instead of losing the topic", () => {
    const draft: ModuleDraft = {
      topics: [topic("choose-index-types", "module-2", ["cap-btree-fit"])],
      prerequisiteClaims: [],
    };
    expect(
      scopeModuleDraft(draft, design, "m-02", []).topics.map((t) => t.moduleId),
    ).toEqual(["m-02"]);
  });

  it("fails a draft that holds no topic of its own module, so the job retries it", () => {
    const draft: ModuleDraft = {
      topics: [topic("choose-index-types", "m-02", ["cap-btree-fit"])],
      prerequisiteClaims: [],
    };
    expect(() => scopeModuleDraft(draft, design, "m-01", [])).toThrow();
  });
});
