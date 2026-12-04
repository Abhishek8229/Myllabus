import { generate, boundedText } from "./gateway.ts";
import type { Context } from "./gateway.ts";
import { planSchema, normalizedSchema, rankingSchema } from "./schemas.ts";
import { z } from "zod";
import { prompt as revisePrompt } from "./prompts/course-plan.fork-revision.v1.ts";
export async function reviseForkLesson(
  title: string,
  excerpt: string,
  ctx: Context,
) {
  const result = await generate(
    "COURSE_PLAN",
    z.strictObject({
      summary: z.string().min(1).max(800),
      evidence: z.string().min(1).max(300),
    }),
    revisePrompt,
    { title, excerpt: boundedText(excerpt, 2600) },
    () => ({ summary: excerpt.slice(0, 300), evidence: excerpt.slice(0, 100) }),
    ctx,
    "fork-revision.v1",
  );
  if (!excerpt.includes(result.evidence))
    throw new Error("INVALID_LESSON_EVIDENCE");
  return result;
}
import { prompt as tutorPrompt } from "./prompts/tutor-reply.v1.ts";
export async function tutorReply(
  message: string,
  objectives: string[],
  chunks: { id: string; text: string }[],
  history: { role: string; content: string }[],
  actor: string,
) {
  const excerpts = chunks.map((c) => ({
    ...c,
    text: boundedText(c.text, 420),
  }));
  const reply = await generate(
    "TUTOR_REPLY",
    z.strictObject({
      answer: z.string().min(1).max(4000),
      citations: z.array(z.uuid()).max(6),
    }),
    tutorPrompt,
    {
      message,
      objectives,
      excerpts,
      history: history.map((h) => ({
        ...h,
        content: boundedText(h.content, 150),
      })),
    },
    () => ({
      answer: excerpts[0]?.text ?? "The lesson has no supporting excerpt.",
      citations: excerpts.slice(0, 1).map((c) => c.id),
    }),
    { userId: actor },
  );
  if (!reply.citations.every((id) => chunks.some((c) => c.id === id)))
    throw new Error("INVALID_CITATION");
  return reply;
}
import { fixturePlan } from "./fixtures.ts";
export { fixturePlan, fixtureQuiz } from "./fixtures.ts";
import { prompt as intakePrompt } from "./prompts/intake-normalize.v1.ts";
import { prompt as planPrompt } from "./prompts/course-plan.v1.ts";
import { prompt as rankPrompt } from "./prompts/source-rank.v4.ts";
import type { Topic, CourseType } from "./syllabus.ts";
export * from "./gateway.ts";
export * from "./schemas.ts";
/** `courseType` is present only for time-boxed course types (see `normalizationInput` in core). */
export function normalizeIntake(
  data: {
    topic: string;
    startFromBeginner: boolean;
    steerDirection?: string | undefined;
    priorKnowledge?: string | undefined;
    courseType?: CourseType | undefined;
  },
  ctx: Context,
) {
  return generate(
    "INTAKE_NORMALIZE",
    normalizedSchema,
    intakePrompt,
    data,
    () => ({
      topic: data.topic.trim(),
      level: data.startFromBeginner ? "BEGINNER" : "INTERMEDIATE",
      allowed: true,
      focus: data.steerDirection ?? "",
    }),
    ctx,
  );
}
export function planCourse(
  data: { topic: string; level: string; steerDirection: string | null },
  ctx: Context,
) {
  return generate(
    "COURSE_PLAN",
    planSchema,
    planPrompt,
    { topic: data.topic, level: data.level, focus: data.steerDirection },
    () => fixturePlan(data.topic),
    ctx,
  );
}
/**
 * Ranks verified candidates per lesson. Matches for one lesson arrive best first: the first is
 * the primary source and up to two more are alternates (prompt v4).
 */
export function rankSources(
  lessons: {
    key: string;
    title: string;
    objectives?: string[];
    retrieval?: Topic["retrieval"];
  }[],
  candidates: {
    candidateId: string;
    title: string;
    excerpt: string;
    minutes: number;
    sourceType: string;
    completeness: "FULL_TEXT" | "METADATA_ONLY";
  }[],
  ctx: Context,
) {
  return generate(
    "SOURCE_RANK",
    rankingSchema,
    rankPrompt,
    { lessons, candidates },
    () => {
      const used = new Set<string>();
      const matches = lessons.flatMap((lesson, i) => {
        const primary =
          candidates.find((c) =>
            c.title.toLowerCase().includes(lesson.title.toLowerCase()),
          ) ?? candidates[i];
        if (!primary) return [];
        used.add(primary.candidateId);
        // A single-lesson ranking also names up to two alternates.
        const alternates =
          lessons.length === 1
            ? candidates.filter((c) => !used.has(c.candidateId)).slice(0, 2)
            : [];
        for (const a of alternates) used.add(a.candidateId);
        return [primary, ...alternates].map((c) => ({
          lessonKey: lesson.key,
          candidateId: c.candidateId,
        }));
      });
      return { matches: matches.slice(0, 8) };
    },
    ctx,
    "v4",
  );
}
export { generateLessonArtifact } from "./lesson-artifact.ts";
export * from "./syllabus.ts";
export * from "./curriculum-planner.ts";
