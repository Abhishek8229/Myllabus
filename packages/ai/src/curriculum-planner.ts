import { z } from "zod";
import { generate } from "./gateway.ts";
import type { Context } from "./gateway.ts";
import { fixturePlan } from "./fixtures.ts";
import { blueprintSchema, moduleDraftSchema, issueSchema } from "./syllabus.ts";
import type {
  Brief,
  Blueprint,
  CurriculumIssue,
  EvidenceRecord,
  Syllabus,
  Topic,
} from "./syllabus.ts";
import {
  auditPrompt,
  designPrompt,
  draftPrompt,
} from "./prompts/course-plan.backward.v1.ts";
import {
  designPrompt as budgetedDesignPrompt,
  draftPrompt as budgetedDraftPrompt,
} from "./prompts/course-plan.backward.v2.ts";

/**
 * Prompt and ledger version for a planning pass. A brief without a study budget (Deep Mastery and
 * every pre-tier brief) keeps the v1 prompts, so its planner input is unchanged.
 */
export function planningPrompt(pass: "design" | "module", brief: Brief) {
  const budgeted = Boolean(brief.studyBudget);
  if (pass === "design")
    return budgeted
      ? { system: budgetedDesignPrompt, version: "backward-design.v2" }
      : { system: designPrompt, version: "backward-design.v1" };
  return budgeted
    ? { system: budgetedDraftPrompt, version: "backward-module.v2" }
    : { system: draftPrompt, version: "backward-module.v1" };
}

function fixtureDesign(subject: string): Blueprint {
  const plan = fixturePlan(subject);
  const lessons = plan.modules.flatMap((m) => m.lessons);
  return {
    title: plan.title,
    summary: plan.summary,
    capabilities: lessons.map((l) => ({
      id: l.key,
      performance: l.title,
      cognitiveProcess: "apply",
      knowledgeType: "procedural",
    })),
    courseOutcomes: [
      {
        id: "exit",
        performance: "Interpret table statistics to choose a query plan",
        capabilityIds: ["lesson-5"],
      },
    ],
    assessmentSpecs: [
      {
        id: "case",
        task: "Choose a query plan for an unfamiliar workload",
        criteria: ["Justify the estimate from table statistics"],
        outcomeIds: ["exit"],
        capabilityIds: ["lesson-5"],
      },
    ],
    modules: plan.modules.map((m, i) => ({
      id: "m" + String(i),
      title: m.title,
      query: m.query,
      outcomeIds: ["exit"],
    })),
  };
}
function passages(records: EvidenceRecord[]) {
  return records.map((e) => ({
    id: e.evidenceId,
    issuer: e.issuer,
    section: e.sectionLocator,
    edition: e.edition,
    passage: e.passage,
  }));
}
export function designCurriculum(
  brief: Brief,
  evidence: EvidenceRecord[],
  ctx: Context,
  repair?: { previous: Blueprint; issues: CurriculumIssue[] },
) {
  const { system, version } = planningPrompt("design", brief);
  return generate(
    "COURSE_PLAN",
    blueprintSchema,
    system,
    { brief, evidence: passages(evidence), repair },
    () => fixtureDesign(brief.subject),
    ctx,
    version,
  );
}
export function draftModule(
  brief: Brief,
  design: Blueprint,
  moduleId: string,
  evidence: EvidenceRecord[],
  ctx: Context,
  earlierTopics: Pick<Topic, "key" | "moduleId" | "teachesCapabilityIds">[],
  repair?: { issues: CurriculumIssue[]; topics: Topic[] },
) {
  const { system, version } = planningPrompt("module", brief);
  return generate(
    "COURSE_PLAN",
    moduleDraftSchema,
    system,
    {
      brief,
      design,
      moduleId,
      earlierTopics,
      evidence: passages(evidence),
      repair,
    },
    () => {
      const index = design.modules.findIndex((m) => m.id === moduleId);
      const lessons = fixturePlan(brief.subject).modules[index]?.lessons ?? [];
      return {
        topics: lessons.map((l, i) => {
          const n = index * 3 + i;
          const role =
            n === 0
              ? "foundation"
              : n === 5
                ? "transfer"
                : n === 4
                  ? "integration"
                  : "practice";
          return {
            ...l,
            moduleId,
            role,
            activities: [{ role, performance: l.objectives[0] }],
            estimatedMinutes: 15,
            interactingIdeaLoad: 2,
            requiresCapabilityIds: n ? ["lesson-" + String(n - 1)] : [],
            teachesCapabilityIds: [l.key],
            practicesCapabilityIds: [l.key],
            assessmentIds: n === 5 ? ["case"] : [],
            revisits: [],
            evidenceRefs: evidence.slice(0, 1).map((e) => e.evidenceId),
            retrieval: {
              canonicalTerms: [l.title],
              aliases: [],
              targetVersion: brief.requestedEdition,
              language: brief.language,
              queryIntents: [l.title],
              mustCover: [l.title],
              excludeWhenOnly: [],
              preferredResourceKinds: [],
              desiredEvidence: ["worked example"],
            },
          };
        }),
        prerequisiteClaims: [],
      };
    },
    ctx,
    version,
  );
}
export const auditDimensions = [
  "assessment alignment",
  "Bloom progression and cognitive load",
  "prerequisite necessity and direction",
  "edition support and plausible primary resources",
  "duplicate performances and spiral revisits",
] as const;
export function critiqueModule(
  s: Syllabus,
  moduleId: string,
  dimension: (typeof auditDimensions)[number],
  ctx: Context,
) {
  const topics = s.topics.filter((t) => t.moduleId === moduleId);
  return generate(
    "COURSE_PLAN",
    z.strictObject({ issues: z.array(issueSchema).max(12) }),
    auditPrompt,
    {
      dimension,
      brief: s.intent,
      outcomes: s.courseOutcomes,
      assessments: s.assessmentSpecs,
      capabilities: s.capabilities,
      moduleId,
      topics,
      otherPerformances: s.topics
        .filter((t) => t.moduleId !== moduleId)
        .map((t) => [t.key, ...t.objectives]),
      claims: s.prerequisiteClaims.filter((c) =>
        topics.some((t) => t.key === c.to),
      ),
      evidence: passages(s.evidenceRefs),
    },
    () => ({ issues: [] }),
    ctx,
    "backward-audit.v1",
  );
}
