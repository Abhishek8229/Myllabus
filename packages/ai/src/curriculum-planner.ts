import { z } from "zod";
import {
  curriculumInputBytes,
  curriculumInputLimitBytes,
  dataBlock,
  generate,
} from "./gateway.ts";
import type { Context } from "./gateway.ts";
import { fixturePlan } from "./fixtures.ts";
import { moduleDraftLessonLimit } from "./schemas.ts";
import {
  blueprintSchema,
  coursePrerequisitesSchema,
  moduleDraftSchema,
  issueSchema,
} from "./syllabus.ts";
import type {
  Brief,
  Blueprint,
  CurriculumIssue,
  EvidenceRecord,
  Syllabus,
  Topic,
} from "./syllabus.ts";
import { auditPrompt } from "./prompts/course-plan.backward-audit.v4.ts";
import { reconcileDesign } from "./prompts/course-plan.backward-repair.v1.ts";
import { reinforceEarlierCapabilities } from "./prompts/course-plan.backward-repair.v2.ts";
import {
  deepDraftPrompt,
  timeBoxedDraftPrompt,
} from "./prompts/course-plan.backward.v7.ts";
import {
  deepDesignPrompt,
  timeBoxedDesignPrompt,
} from "./prompts/course-plan.backward.v8.ts";

const designOutputSchema = blueprintSchema.extend({
  prerequisites: coursePrerequisitesSchema,
});

/**
 * Prompt and ledger version for a planning pass. A time-boxed brief (Crash Course, Essentials)
 * carries a soft study window and uses `backward-design.v7` and `backward-module.v9`. A brief
 * without a study budget (Deep Mastery and every pre-tier brief) has no study window and
 * uses `backward-design.v8` and `backward-module.v10`, which ask for the depth the subject
 * warrants without filler. Every draft prompt keeps module scoping and the integration stage.
 */
export function planningPrompt(pass: "design" | "module", brief: Brief) {
  const budgeted = Boolean(brief.studyBudget);
  if (pass === "design")
    return budgeted
      ? { system: timeBoxedDesignPrompt, version: "backward-design.v7" }
      : { system: deepDesignPrompt, version: "backward-design.v8" };
  return budgeted
    ? { system: timeBoxedDraftPrompt, version: "backward-module.v9" }
    : { system: deepDraftPrompt, version: "backward-module.v10" };
}
function fixtureDesign(subject: string): z.infer<typeof designOutputSchema> {
  const plan = fixturePlan(subject);
  const lessons = plan.modules.flatMap((m) => m.lessons);
  return {
    title: plan.title,
    summary: plan.summary,
    prerequisites: ["Basic SQL"],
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
/** Issues one repair pass acts on. The re-audit that follows reports anything left over. */
export const maxRepairIssues = 60;
/**
 * The repair issues to send, in the caller's priority order: exact duplicates removed, at most
 * `maxRepairIssues`, and only as many as keep the whole input inside
 * `curriculumInputLimitBytes`. The critics return up to 12 issues per module and dimension, so
 * a 40-topic course can produce hundreds (442, about 98 KB, in one Deep Mastery build); sending
 * them all exceeded the bound and failed the build.
 */
export function fitRepairIssues(
  system: string,
  data: (issues: CurriculumIssue[]) => unknown,
  issues: readonly CurriculumIssue[],
) {
  const seen = new Set<string>();
  const kept: CurriculumIssue[] = [];
  // The input grows by each issue's escaped JSON plus a comma, so the sum is exact.
  let used = curriculumInputBytes(system, data([]));
  for (const issue of issues) {
    if (kept.length >= maxRepairIssues) break;
    const key = JSON.stringify([issue.code, issue.target, issue.detail]);
    if (seen.has(key)) continue;
    const size = Buffer.byteLength(dataBlock(issue)) + (kept.length ? 1 : 0);
    if (used + size > curriculumInputLimitBytes) continue;
    seen.add(key);
    kept.push(issue);
    used += size;
  }
  return kept;
}
/**
 * A salvage step for planner answers: prose that runs past its schema's length limit (a
 * summary, a title, an objective) is cut at a word boundary instead of failing the pass.
 * Request 01a24d1e lost a whole job attempt to a design summary over 800 characters. Only
 * strings containing whitespace are cut, so an over-long identifier still fails validation
 * rather than silently becoming a different identifier.
 */
export function clipOverlongProse(schema: z.ZodType) {
  return (value: unknown) => {
    const result = schema.safeParse(value);
    if (result.success) return value;
    const copy: unknown = structuredClone(value);
    for (const issue of result.error.issues) {
      if (issue.code !== "too_big" || issue.origin !== "string") continue;
      const key = issue.path.at(-1);
      let parent: unknown = copy;
      for (const step of issue.path.slice(0, -1))
        parent =
          typeof parent === "object" && parent !== null
            ? (parent as Record<PropertyKey, unknown>)[step]
            : undefined;
      if (key === undefined || typeof parent !== "object" || parent === null)
        continue;
      const holder = parent as Record<PropertyKey, unknown>;
      const text = holder[key];
      if (typeof text === "string" && /\s/.test(text.trim()))
        holder[key] = clipLine(text, Number(issue.maximum));
    }
    return copy;
  };
}
export function designCurriculum(
  brief: Brief,
  evidence: EvidenceRecord[],
  ctx: Context,
  repair?: {
    previous: Blueprint;
    issues: CurriculumIssue[];
    taughtByModule: { moduleId: string; capabilityIds: string[] }[];
  },
) {
  const prompt = planningPrompt("design", brief);
  const system = repair ? prompt.system + reconcileDesign : prompt.system;
  const data = (issues: CurriculumIssue[]) => ({
    brief,
    moduleLessonLimit: Math.min(brief.maxTopics, moduleDraftLessonLimit),
    evidence: passages(evidence),
    repair: repair && { ...repair, issues },
  });
  return generate(
    "COURSE_PLAN",
    {
      schema: designOutputSchema,
      salvage: clipOverlongProse(designOutputSchema),
    },
    system,
    data(repair ? fitRepairIssues(system, data, repair.issues) : []),
    () => fixtureDesign(brief.subject),
    ctx,
    repair ? prompt.version + "-repair.v1" : prompt.version,
  );
}
export type ModuleDraft = z.infer<typeof moduleDraftSchema>;
/**
 * Keeps a module draft to its own module. A draft may also return topics for the design's other
 * modules (request 01a24cdb: each of three drafts returned all three topics, so the syllabus
 * held every key three times). Those are dropped, since each module's own call drafts them, as
 * are topics whose key an earlier module or an earlier entry of this draft already uses. A
 * topic labelled with a module ID the design does not have is a labelling slip inside this
 * call and is relabelled. Citations of evidence the planner was not given are dropped, since
 * planning evidence is optional and an invented reference would fail the audit. Only claims into
 * a kept topic remain. A draft left without topics
 * fails the strict schema, and the job retries it.
 */
export function scopeModuleDraft(
  draft: ModuleDraft,
  design: Pick<Blueprint, "modules">,
  moduleId: string,
  earlierTopics: readonly Pick<Topic, "key">[],
  /** Evidence IDs the planner was given. Citations of anything else are dropped. */
  evidenceIds?: ReadonlySet<string>,
): ModuleDraft {
  const otherModules = new Set(
    design.modules.map((m) => m.id).filter((id) => id !== moduleId),
  );
  const taken = new Set(earlierTopics.map((t) => t.key));
  const topics = draft.topics.flatMap((t) => {
    if (otherModules.has(t.moduleId) || taken.has(t.key)) return [];
    taken.add(t.key);
    return [
      {
        ...t,
        moduleId,
        evidenceRefs: evidenceIds
          ? t.evidenceRefs.filter((id) => evidenceIds.has(id))
          : t.evidenceRefs,
      },
    ];
  });
  const kept = new Set(topics.map((t) => t.key));
  return moduleDraftSchema.parse({
    topics,
    prerequisiteClaims: draft.prerequisiteClaims.filter((c) => kept.has(c.to)),
  });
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
  const prompt = planningPrompt("module", brief);
  const system = repair
    ? prompt.system + reinforceEarlierCapabilities
    : prompt.system;
  const data = (issues: CurriculumIssue[]) => ({
    brief,
    moduleLessonLimit: Math.min(brief.maxTopics, moduleDraftLessonLimit),
    design,
    moduleId,
    earlierTopics,
    evidence: passages(evidence),
    repair: repair && { issues, topics: repair.topics },
  });
  return generate(
    "COURSE_PLAN",
    {
      schema: moduleDraftSchema,
      salvage: clipOverlongProse(moduleDraftSchema),
    },
    system,
    data(repair ? fitRepairIssues(system, data, repair.issues) : []),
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
    repair ? prompt.version + "-repair.v2" : prompt.version,
    (draft) =>
      scopeModuleDraft(
        draft,
        design,
        moduleId,
        earlierTopics,
        new Set(evidence.map((e) => e.evidenceId)),
      ),
  );
}
/** The checks the module reviewer covers in one pass (each used to be its own critic call). */
export const auditDimensions = [
  "assessment alignment",
  "Bloom progression and cognitive load",
  "prerequisite necessity and direction",
  "edition support and plausible primary resources",
  "duplicate performances and spiral revisits",
] as const;
export type AuditDimension = (typeof auditDimensions)[number];
/** Issues one review call may return. */
export const maxAuditIssues = 12;
const auditSchema = z.strictObject({
  issues: z.array(issueSchema).max(maxAuditIssues),
});
const auditCodes: readonly string[] = issueSchema.shape.code.options;
/** Collapsed whitespace, cut at a word boundary with an ellipsis to fit `max` characters. */
export function clipLine(value: string, max = 300) {
  const text = value.trim().replace(/\s+/g, " ");
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return (space > max / 2 ? cut.slice(0, space) : cut).trimEnd() + "…";
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
/**
 * Reshapes a review answer that broke the issue schema. Review findings are advisory and are
 * re-checked after every repair, so near misses are kept rather than failing the build: a bare
 * issue array is wrapped, extra fields are dropped, a code is matched in any case or separator
 * style, an over-long target or detail is clipped, findings repeating an earlier code and
 * target are dropped, and only the first `maxAuditIssues` are kept. Items with a code outside
 * the list, or without a target and a detail, are dropped. Anything else is returned unchanged
 * for the strict schema to reject.
 */
export function salvageAudit() {
  return (value: unknown) => {
    const items = Array.isArray(value)
      ? value
      : isRecord(value)
        ? value["issues"]
        : undefined;
    if (!Array.isArray(items)) return value;
    const seen = new Set<string>();
    const issues = items.flatMap((item) => {
      if (!isRecord(item)) return [];
      const { code, target, detail } = item;
      if (typeof target !== "string" || typeof detail !== "string") return [];
      if (!target.trim() || !detail.trim()) return [];
      const named =
        typeof code === "string"
          ? code
              .trim()
              .toUpperCase()
              .replace(/[\s-]+/g, "_")
          : "";
      const key = named + " " + target.trim();
      if (!auditCodes.includes(named) || seen.has(key)) return [];
      seen.add(key);
      return [
        { code: named, target: clipLine(target), detail: clipLine(detail) },
      ];
    });
    return { issues: issues.slice(0, maxAuditIssues) };
  };
}
/**
 * One lenient review of one module covering every check in `auditDimensions`. Five critic calls
 * per module, one per dimension, made a five-module course spend 25 calls per audit round and
 * reported each defect up to five times (request 01a24d1e). The reviewer reports only defects
 * that would make the course wrong or unlearnable, never wording, length or label preferences.
 */
export function critiqueModule(s: Syllabus, moduleId: string, ctx: Context) {
  const topics = s.topics.filter((t) => t.moduleId === moduleId);
  return generate(
    "COURSE_PLAN",
    { schema: auditSchema, salvage: salvageAudit() },
    auditPrompt,
    {
      checks: auditDimensions,
      brief: s.intent,
      outcomes: s.courseOutcomes,
      assessments: s.assessmentSpecs,
      capabilities: s.capabilities,
      moduleId,
      topics,
      otherTopics: s.topics
        .filter((t) => t.moduleId !== moduleId)
        .map((t) => ({
          key: t.key,
          moduleId: t.moduleId,
          objectives: t.objectives,
          teachesCapabilityIds: t.teachesCapabilityIds,
          practicesCapabilityIds: t.practicesCapabilityIds,
          requiresCapabilityIds: t.requiresCapabilityIds,
          assessmentIds: t.assessmentIds,
        })),
      claims: s.prerequisiteClaims.filter((c) =>
        topics.some((t) => t.key === c.to),
      ),
      evidence: passages(s.evidenceRefs),
    },
    () => ({ issues: [] }),
    ctx,
    "backward-audit.v4",
  );
}
