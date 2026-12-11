import { z } from "zod";
import { supportedCourseLessonLimit } from "@myllabus/config";
const text = z.string().trim().min(1);
export const plannedCourseModuleLimit = 8;
export const moduleDraftLessonLimit = Math.ceil(
  supportedCourseLessonLimit / plannedCourseModuleLimit,
);
export const levelSchema = z.enum(["BEGINNER", "INTERMEDIATE", "ADVANCED"]);
export const normalizedSchema = z.strictObject({
  allowed: z.boolean(),
  topic: text.max(160),
  level: levelSchema,
  focus: z.string().max(300),
});
const key = z.string().regex(/^[a-z0-9-]{1,50}$/);
export const planSchema = z
  .strictObject({
    title: text.max(180),
    summary: text.max(800),
    modules: z
      .array(
        z.strictObject({
          title: text.max(180),
          query: text.max(180),
          lessons: z
            .array(
              z.strictObject({
                key,
                title: text.max(180),
                objectives: z.array(text.max(200)).min(1).max(4),
              }),
            )
            .min(1)
            .max(moduleDraftLessonLimit),
        }),
      )
      .min(1)
      .max(plannedCourseModuleLimit),
    edges: z
      .array(
        z.strictObject({
          from: key,
          to: key,
          confidence: z.number().min(0).max(1),
        }),
      )
      .max(supportedCourseLessonLimit * 4),
  })
  .refine(
    ({ modules }) =>
      modules.reduce((total, module) => total + module.lessons.length, 0) <=
      supportedCourseLessonLimit,
    { path: ["modules"], error: "Plan exceeds the supported lesson ceiling" },
  );
export type Plan = z.infer<typeof planSchema>;
export const rankingSchema = z.strictObject({
  matches: z
    .array(z.strictObject({ lessonKey: key, candidateId: z.uuid() }))
    .max(8),
});
const question = z.strictObject({
  id: key,
  prompt: text.max(500),
  choices: z.array(z.strictObject({ id: key, text: text.max(300) })).length(4),
  correctChoiceId: key,
  explanation: text.max(500),
  evidence: text.max(500),
  sourceRef: z.strictObject({ chunkOrdinal: z.literal(0) }),
});
export const quizSchema = z.strictObject({
  version: z.literal(1),
  questions: z.array(question).length(5),
});
export const lessonArtifactSchema = z.strictObject({
  summary: text.max(800),
  evidence: text.max(500),
  quiz: quizSchema,
});
export function verifyLessonArtifact(
  artifact: z.infer<typeof lessonArtifactSchema>,
  source: string,
) {
  if (!source.includes(artifact.evidence))
    throw new Error("INVALID_LESSON_EVIDENCE");
  verifyQuiz(artifact.quiz, source);
  return artifact;
}
export type Quiz = z.infer<typeof quizSchema>;
export function verifyQuiz(quiz: Quiz, source: string) {
  if (
    new Set(quiz.questions.map((q) => q.id)).size !== 5 ||
    quiz.questions.some(
      (q) =>
        !source.includes(q.evidence) ||
        new Set(q.choices.map((c) => c.id)).size !== 4 ||
        new Set(q.choices.map((c) => c.text)).size !== 4 ||
        !q.choices.some((c) => c.id === q.correctChoiceId),
    )
  )
    throw new Error("INVALID_QUIZ_EVIDENCE");
  return quiz;
}
