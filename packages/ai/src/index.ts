import { generate, boundedText } from "./gateway.ts";
import type { Context } from "./gateway.ts";
import {
  planSchema,
  normalizedSchema,
  rankingSchema,
  lessonArtifactSchema,
  verifyLessonArtifact,
} from "./schemas.ts";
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
import { fixturePlan, fixtureQuiz } from "./fixtures.ts";
export { fixturePlan, fixtureQuiz } from "./fixtures.ts";
import { prompt as intakePrompt } from "./prompts/intake-normalize.v1.ts";
import { prompt as planPrompt } from "./prompts/course-plan.v1.ts";
import { prompt as rankPrompt } from "./prompts/source-rank.v1.ts";
import { prompt as quizPrompt } from "./prompts/lesson-quiz.v1.ts";
export * from "./gateway.ts";
export * from "./schemas.ts";
export function normalizeIntake(
  data: {
    topic: string;
    startFromBeginner: boolean;
    steerDirection?: string | undefined;
    priorKnowledge?: string | undefined;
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
export function rankSources(
  lessons: { key: string; title: string }[],
  candidates: {
    candidateId: string;
    title: string;
    excerpt: string;
    minutes: number;
  }[],
  ctx: Context,
) {
  return generate(
    "SOURCE_RANK",
    rankingSchema,
    rankPrompt,
    { lessons, candidates },
    () => ({
      matches: lessons.flatMap((lesson, i) => {
        const candidate =
          candidates.find((c) =>
            c.title.toLowerCase().includes(lesson.title.toLowerCase()),
          ) ?? candidates[i];
        return candidate
          ? [{ lessonKey: lesson.key, candidateId: candidate.candidateId }]
          : [];
      }),
    }),
    ctx,
  );
}
export async function generateLessonArtifact(
  title: string,
  source: string,
  ctx: Context,
) {
  const excerpt = boundedText(source, 8500);
  return verifyLessonArtifact(
    await generate(
      "LESSON_QUIZ",
      lessonArtifactSchema,
      quizPrompt,
      { title, excerpt },
      () => ({
        summary: excerpt.slice(0, 300),
        evidence: excerpt.slice(0, 150),
        quiz: fixtureQuiz(excerpt),
      }),
      ctx,
    ),
    excerpt,
  );
}
