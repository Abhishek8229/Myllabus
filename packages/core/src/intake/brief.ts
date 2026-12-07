// Pure intake parsing and cache-key helpers (ARCHITECTURE.md section 5.1). No I/O.
import { createHash } from "node:crypto";
import { z } from "zod";
import { briefSchema, contractVersion, courseTypeSchema } from "@myllabus/ai";
import type { Brief, CourseType } from "@myllabus/ai";

/** The course type /new selects by default, and the one an intake without `courseType` gets. */
export const defaultCourseType: CourseType = "CRASH_COURSE";

export const intakeSchema = z
  .strictObject({
    audience: briefSchema.shape.audience.optional(),
    language: z
      .string()
      .trim()
      .toLowerCase()
      .pipe(briefSchema.shape.language)
      .optional(),
    jurisdiction: briefSchema.shape.jurisdiction.optional(),
    requestedEdition: briefSchema.shape.requestedEdition.optional(),
    scope: briefSchema.shape.scope.optional(),
    intendedUse: briefSchema.shape.intendedUse.optional(),
    asOf: briefSchema.shape.asOf
      .refine(
        (day) => day <= new Date().toISOString().slice(0, 10),
        "The as-of date must be today or earlier",
      )
      .optional(),
    entryCapabilityIds: briefSchema.shape.entryCapabilityIds.optional(),
    topic: z.string().trim().min(1).max(200),
    startFromBeginner: z.boolean().default(true),
    priorKnowledge: z.string().trim().min(1).max(2000).optional(),
    steerDirection: z
      .string()
      .trim()
      .max(500)
      .transform((steer) => steer || undefined)
      .optional(),
    courseType: courseTypeSchema.default(defaultCourseType),
  })
  .refine((i) => i.startFromBeginner === !i.priorKnowledge, {
    error: "Supply prior knowledge when starting above beginner.",
  });
export type Intake = z.infer<typeof intakeSchema>;

const hash = (v: string) => createHash("sha256").update(v).digest("hex");

/**
 * What INTAKE_NORMALIZE sees and what its 30-day cache is keyed on. Time-boxed course types are
 * part of it; Deep Mastery drops the field, so its normalization matches pre-tier intakes.
 */
export function normalizationInput(data: Intake) {
  const { courseType, ...rest } = data;
  return courseType === "DEEP_MASTERY" ? rest : data;
}

/**
 * The exact and semantic cache compatibility key. Time-boxed course types append their type and
 * study window, so a Crash Course, an Essentials course and a Deep Mastery course on one subject
 * never share a cache entry or replace one another. A Deep Mastery brief has no study budget, so
 * it keeps the pre-tier key and still finds the canonical courses the same engine built before.
 */
export function compatibilityKeyFor(
  mode: "live" | "fixture",
  brief: Brief,
  asOf: string | undefined,
) {
  const budget = brief.studyBudget;
  return hash(
    JSON.stringify([
      contractVersion,
      mode,
      brief.language,
      brief.jurisdiction?.toLowerCase(),
      brief.requestedEdition?.toLowerCase(),
      brief.scope.toLowerCase(),
      brief.audience.toLowerCase(),
      brief.intendedUse.toLowerCase(),
      asOf,
      brief.entryCapabilityIds,
      brief.maxTopics,
      ...(budget
        ? [budget.courseType, budget.minMinutes, budget.maxMinutes]
        : []),
    ]),
  );
}
