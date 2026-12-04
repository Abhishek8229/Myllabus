import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { briefSchema, contractVersion } from "@myllabus/ai";
import type { Brief, CourseType } from "@myllabus/ai";
import { studyBudgetFor } from "../build/session.ts";
import {
  compatibilityKeyFor,
  defaultCourseType,
  intakeSchema,
  normalizationInput,
} from "./brief.ts";

function brief(courseType: CourseType): Brief {
  const studyBudget = studyBudgetFor(courseType);
  return briefSchema.parse({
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
  });
}

describe("course type intake", () => {
  it("defaults to Crash Course when the intake names no course type", () => {
    expect(defaultCourseType).toBe("CRASH_COURSE");
    expect(intakeSchema.parse({ topic: "Query engines" }).courseType).toBe(
      "CRASH_COURSE",
    );
    expect(
      intakeSchema.parse({ topic: "Query engines", courseType: "DEEP_MASTERY" })
        .courseType,
    ).toBe("DEEP_MASTERY");
    expect(
      intakeSchema.safeParse({ topic: "Query engines", courseType: "BOOTCAMP" })
        .success,
    ).toBe(false);
  });

  it("keeps the topic budget at the course ceiling for every course type", () => {
    for (const type of ["CRASH_COURSE", "ESSENTIALS", "DEEP_MASTERY"] as const)
      expect(brief(type).maxTopics).toBe(40);
  });

  it("gives each course type its own compatibility key", () => {
    const keys = (["CRASH_COURSE", "ESSENTIALS", "DEEP_MASTERY"] as const).map(
      (t) => compatibilityKeyFor("live", brief(t), undefined),
    );
    expect(new Set(keys).size).toBe(3);
    expect(compatibilityKeyFor("live", brief("CRASH_COURSE"), undefined)).toBe(
      compatibilityKeyFor("live", brief("CRASH_COURSE"), undefined),
    );
  });

  it("keeps the pre-tier key for Deep Mastery so courses built by the same engine stay reachable", () => {
    const b = brief("DEEP_MASTERY");
    const legacy = createHash("sha256")
      .update(
        JSON.stringify([
          contractVersion,
          "live",
          b.language,
          b.jurisdiction?.toLowerCase(),
          b.requestedEdition?.toLowerCase(),
          b.scope.toLowerCase(),
          b.audience.toLowerCase(),
          b.intendedUse.toLowerCase(),
          undefined,
          b.entryCapabilityIds,
          b.maxTopics,
        ]),
      )
      .digest("hex");
    expect(compatibilityKeyFor("live", b, undefined)).toBe(legacy);
  });

  it("normalizes time-boxed course types separately and Deep Mastery like a pre-tier intake", () => {
    const crash = intakeSchema.parse({ topic: "Query engines" });
    expect(normalizationInput(crash)).toEqual({
      topic: "Query engines",
      startFromBeginner: true,
      courseType: "CRASH_COURSE",
    });
    const deep = intakeSchema.parse({
      topic: "Query engines",
      courseType: "DEEP_MASTERY",
    });
    expect(normalizationInput(deep)).toEqual({
      topic: "Query engines",
      startFromBeginner: true,
    });
    expect(JSON.stringify(normalizationInput(deep))).not.toBe(
      JSON.stringify(normalizationInput(crash)),
    );
  });

  it("rejects a study budget on a Deep Mastery brief and accepts briefs stored before course types", () => {
    const legacy: Brief = { ...brief("CRASH_COURSE") };
    delete legacy.studyBudget;
    expect(briefSchema.parse(legacy).studyBudget).toBeUndefined();
    expect(
      briefSchema.safeParse({
        ...legacy,
        studyBudget: {
          courseType: "DEEP_MASTERY",
          minMinutes: 1,
          maxMinutes: 2,
        },
      }).success,
    ).toBe(false);
    expect(
      briefSchema.safeParse({
        ...legacy,
        studyBudget: {
          courseType: "ESSENTIALS",
          minMinutes: 720,
          maxMinutes: 600,
        },
      }).success,
    ).toBe(false);
  });
});
