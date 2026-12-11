import { z } from "zod";
import { supportedCourseLessonLimit } from "@myllabus/config";
import {
  moduleDraftLessonLimit,
  planSchema,
  plannedCourseModuleLimit,
} from "./schemas.ts";
import type { Plan } from "./schemas.ts";

export const contractVersion = "backward-design.v1";
const id = z.string().regex(/^[a-z0-9-]{1,50}$/);
const line = z.string().trim().min(1).max(300);
const ids = z.array(id).max(supportedCourseLessonLimit);
const phrases = z.array(line).max(12);
const lessonBudget = z.int().min(1).max(supportedCourseLessonLimit);
const maxDraftTopics = plannedCourseModuleLimit * moduleDraftLessonLimit;
/** Course types offered on /new. Crash Course is the default. */
export const courseTypes = [
  "CRASH_COURSE",
  "ESSENTIALS",
  "DEEP_MASTERY",
] as const;
export const courseTypeSchema = z.enum(courseTypes);
export type CourseType = z.infer<typeof courseTypeSchema>;
/**
 * The learner's whole study window for a time-boxed course type. Deep Mastery has no window, so
 * its brief carries no study budget and plans exactly like the uncapped long-course engine.
 */
export const studyBudgetSchema = z
  .strictObject({
    courseType: courseTypeSchema.exclude(["DEEP_MASTERY"]),
    minMinutes: z.int().min(1).max(10080),
    maxMinutes: z.int().min(1).max(10080),
  })
  .refine((b) => b.minMinutes <= b.maxMinutes, {
    error: "minMinutes must not exceed maxMinutes",
  });
export type StudyBudget = z.infer<typeof studyBudgetSchema>;
export const briefSchema = z.strictObject({
  subject: line,
  audience: line,
  intendedUse: line,
  scope: line,
  language: z
    .string()
    .regex(/^[a-z]{2,3}(?:-[a-z0-9]{2,6})?$/)
    .max(10),
  jurisdiction: line.nullable(),
  requestedEdition: line.nullable(),
  entryCapabilityIds: ids,
  asOf: z.iso.date(),
  maxTopics: lessonBudget,
  studyBudget: studyBudgetSchema.optional(),
});
export type Brief = z.infer<typeof briefSchema>;
export const evidenceSchema = z.strictObject({
  evidenceId: id,
  canonicalSourceId: z.uuid(),
  sourceUrl: z.url(),
  issuer: line,
  authorityClass: z.enum(["official", "standard", "academic", "reference"]),
  sectionLocator: line,
  edition: line.nullable(),
  applicabilityScope: line,
  effectiveDates: z.strictObject({
    from: z.iso.date().nullable(),
    until: z.iso.date().nullable(),
  }),
  retrievedAt: z.iso.datetime(),
  contentHash: z.string().length(64),
  passage: z.string().min(1).max(1500),
});
export type EvidenceRecord = z.infer<typeof evidenceSchema>;
const outcome = z.strictObject({
  id,
  performance: line,
  capabilityIds: ids.min(1),
});
const capability = z.strictObject({
  id,
  performance: line,
  cognitiveProcess: z.enum([
    "remember",
    "understand",
    "apply",
    "analyze",
    "evaluate",
    "create",
  ]),
  knowledgeType: z.enum([
    "factual",
    "conceptual",
    "procedural",
    "metacognitive",
  ]),
});
export const assessmentSchema = z.strictObject({
  id,
  task: line,
  criteria: phrases.min(1),
  outcomeIds: ids.min(1),
  capabilityIds: ids.min(1),
});
export const moduleSchema = z.strictObject({
  id,
  title: line.max(180),
  query: line.max(180),
  outcomeIds: ids.min(1),
});
export const coursePrerequisitesSchema = z
  .array(z.string().trim().min(1).max(48))
  .max(4);
export const blueprintSchema = z.strictObject({
  title: line.max(180),
  summary: z.string().min(1).max(800),
  // Older approved snapshots and cached designs predate this course metadata.
  prerequisites: coursePrerequisitesSchema.optional(),
  courseOutcomes: z.array(outcome).min(1).max(12),
  capabilities: z.array(capability).min(1).max(supportedCourseLessonLimit),
  assessmentSpecs: z
    .array(assessmentSchema)
    .min(1)
    .max(supportedCourseLessonLimit),
  modules: z.array(moduleSchema).min(1).max(plannedCourseModuleLimit),
});
export const retrievalSchema = z.strictObject({
  canonicalTerms: phrases.min(1),
  aliases: phrases,
  targetVersion: line.nullable(),
  language: line,
  queryIntents: phrases.min(1),
  mustCover: phrases.min(1),
  excludeWhenOnly: phrases,
  preferredResourceKinds: phrases,
  desiredEvidence: phrases.min(1),
});
const role = z.enum(["foundation", "practice", "integration", "transfer"]);
export const topicSchema = z.strictObject({
  key: id,
  moduleId: id,
  title: line.max(180),
  role,
  activities: z
    .array(z.strictObject({ role, performance: line }))
    .min(1)
    .max(24),
  estimatedMinutes: z.int().min(1).max(240),
  objectives: z.array(line.max(200)).min(1).max(8),
  interactingIdeaLoad: z.int().min(1).max(12),
  requiresCapabilityIds: ids,
  teachesCapabilityIds: ids,
  practicesCapabilityIds: ids,
  assessmentIds: ids,
  revisits: ids,
  evidenceRefs: ids,
  retrieval: retrievalSchema,
});
export type Topic = z.infer<typeof topicSchema>;
export const claimSchema = z.strictObject({
  from: id,
  to: id,
  kind: z.enum(["required", "recommended"]),
  capabilityIds: ids.min(1),
  rationale: line,
});
export const moduleDraftSchema = z.strictObject({
  topics: z.array(topicSchema).min(1).max(moduleDraftLessonLimit),
  prerequisiteClaims: z.array(claimSchema).max(60),
});
export const syllabusSchema = blueprintSchema.extend({
  schemaVersion: z.literal(2),
  contractVersion: z.literal(contractVersion),
  intent: briefSchema,
  asOf: z.iso.date(),
  validUntil: z.iso.datetime(),
  // A draft may exceed its frozen brief while scope fitting drops or merges topics.
  maxTopics: lessonBudget,
  entryCapabilityIds: ids,
  evidenceRefs: z.array(evidenceSchema).max(12),
  deferredScope: z.array(line).max(maxDraftTopics),
  topics: z.array(topicSchema).min(1).max(maxDraftTopics),
  prerequisiteClaims: z.array(claimSchema).max(480),
  reducedHardEdges: z
    .array(z.strictObject({ from: id, to: id }))
    .max((maxDraftTopics * (maxDraftTopics - 1)) / 2),
});
export type Syllabus = z.infer<typeof syllabusSchema>;
export type Blueprint = z.infer<typeof blueprintSchema>;
export const issueSchema = z.strictObject({
  code: z.enum([
    "MISSING_CAPABILITY",
    "UNSUPPORTED_VERSION",
    "EDGE_DIRECTION_CONFLICT",
    "DUPLICATE_PERFORMANCE",
    "NO_PLAUSIBLE_PRIMARY",
    "SCOPE_EXCEEDED",
    "ASSESSMENT_ALIGNMENT",
    "COGNITIVE_LOAD",
  ]),
  target: line,
  detail: line,
});
export type CurriculumIssue = z.infer<typeof issueSchema>;
// Saved snapshots use their original budget so lowering the environment limit can keep resumes readable.
export const approvedSyllabusSchema = syllabusSchema.refine(
  ({ topics, maxTopics }) => topics.length <= maxTopics,
  { path: ["topics"], error: "Approved syllabus exceeds its lesson budget" },
);
export const snapshotSchema = z.union([approvedSyllabusSchema, planSchema]);
export function projectPlan(snapshot: Syllabus | Plan): Plan {
  if (!("schemaVersion" in snapshot)) return snapshot;
  return {
    title: snapshot.title,
    summary: snapshot.summary,
    modules: snapshot.modules.map((m) => ({
      title: m.title,
      query: m.query,
      lessons: snapshot.topics
        .filter((t) => t.moduleId === m.id)
        .map(({ key, title, objectives }) => ({ key, title, objectives })),
    })),
    edges: snapshot.reducedHardEdges.map((e) => ({ ...e, confidence: 1 })),
  };
}
