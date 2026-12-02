import { generate, boundedText } from "./gateway.ts";
import type { Context } from "./gateway.ts";
import {
  planSchema,
  normalizedSchema,
  rankingSchema,
  lessonArtifactSchema,
  verifyLessonArtifact,
} from "./schemas.ts";
import { fixturePlan, fixtureQuiz } from "./fixtures.ts";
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
