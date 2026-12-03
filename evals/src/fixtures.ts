import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { levelSchema, planSchema, quizSchema } from "@myllabus/ai";

const key = z.string().regex(/^[a-z0-9-]{1,50}$/);

/** One provider search result with the content the ingestion adapter fetched for it. */
export const candidateSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]{1,60}$/),
  /** Index of the plan module whose discovery query returned this candidate. */
  module: z.number().int().min(0),
  type: z.enum(["WEB_ARTICLE", "YOUTUBE_VIDEO", "GITHUB_README"]),
  url: z.string(),
  externalId: z.string().optional(),
  title: z.string().min(1),
  author: z.string().nullable(),
  license: z.string().nullable(),
  completeness: z.enum(["FULL_TEXT", "METADATA_ONLY"]),
  minutes: z.number().int().positive(),
  text: z.string().min(1),
});
export type FixtureCandidate = z.infer<typeof candidateSchema>;

export const fixtureSchema = z
  .strictObject({
    id: z.string().regex(/^[a-z0-9-]+$/),
    domain: z.string().min(1),
    topic: z.string().min(1),
    level: levelSchema,
    steerDirection: z.string().optional(),
    /** A recorded COURSE_PLAN response. It must satisfy the production schema. */
    plan: planSchema,
    /** Recorded lesson summaries, as LESSON_QUIZ returns them. */
    summaries: z.record(key, z.string()),
    /** Human-labelled ordering constraints: [prerequisite, dependent]. */
    prerequisites: z.array(z.tuple([key, key])),
    candidates: z.array(candidateSchema).min(1),
    /** A recorded SOURCE_RANK result: lesson key to candidate id. Missing lessons had no source. */
    selection: z.record(key, z.string()),
    /** A recorded LESSON_QUIZ quiz for one lesson, graded against that lesson's source text. */
    recordedQuiz: z.strictObject({ lesson: key, quiz: quizSchema }),
    learners: z
      .array(
        z.strictObject({
          id: z.string().min(1),
          priorKnowledge: z.string().min(1),
          /** Lessons this learner already knows and should skip. */
          known: z.array(key),
        }),
      )
      .min(1),
  })
  .superRefine((f, ctx) => {
    const lessons = new Set(
      f.plan.modules.flatMap((m) => m.lessons.map((l) => l.key)),
    );
    const candidates = new Map(f.candidates.map((c) => [c.id, c]));
    const issue = (message: string) => {
      ctx.addIssue({ code: "custom", message: f.id + ": " + message });
    };
    if (candidates.size !== f.candidates.length)
      issue("duplicate candidate id");
    for (const [a, b] of f.prerequisites)
      if (!lessons.has(a) || !lessons.has(b))
        issue("unknown prerequisite " + a + ">" + b);
    for (const [lesson, id] of Object.entries(f.selection)) {
      if (!lessons.has(lesson)) issue("selection for unknown lesson " + lesson);
      if (!candidates.has(id)) issue("selection of unknown candidate " + id);
    }
    for (const lesson of Object.keys(f.summaries))
      if (!lessons.has(lesson)) issue("summary for unknown lesson " + lesson);
    const quizSource = candidates.get(f.selection[f.recordedQuiz.lesson] ?? "");
    if (quizSource?.completeness !== "FULL_TEXT")
      issue("recorded quiz lesson needs a full-text source");
    for (const learner of f.learners)
      for (const lesson of learner.known)
        if (!lessons.has(lesson))
          issue(learner.id + " knows unknown lesson " + lesson);
    for (const c of f.candidates)
      if (c.module >= f.plan.modules.length)
        issue(c.id + " has no module " + String(c.module));
  });
export type Fixture = z.infer<typeof fixtureSchema>;

export const fixtureDirectory = resolve(import.meta.dirname, "../fixtures");

/** Loads and validates every fixture, optionally filtered by id. */
export function loadFixtures(
  only?: readonly string[],
  directory = fixtureDirectory,
) {
  const files = readdirSync(directory)
    .filter((name) => name.endsWith(".json"))
    .sort();
  const fixtures = files.map((name) => {
    const parsed = fixtureSchema.safeParse(
      JSON.parse(readFileSync(resolve(directory, name), "utf8")),
    );
    if (!parsed.success)
      throw new Error(
        "Invalid fixture " + name + ": " + z.prettifyError(parsed.error),
      );
    if (parsed.data.id + ".json" !== name)
      throw new Error(
        "Fixture " + name + " must declare id " + name.slice(0, -5),
      );
    return parsed.data;
  });
  if (!only?.length) return fixtures;
  const unknown = only.filter((id) => !fixtures.some((f) => f.id === id));
  if (unknown.length) throw new Error("Unknown fixture: " + unknown.join(", "));
  return fixtures.filter((f) => only.includes(f.id));
}

export function lessonKeys(fixture: Fixture) {
  return fixture.plan.modules.flatMap((m) => m.lessons.map((l) => l.key));
}

export function planLessons(plan: Fixture["plan"]) {
  return plan.modules.flatMap((m, module) =>
    m.lessons.map((l) => ({ ...l, module })),
  );
}
