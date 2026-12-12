import { generate, generateWithLearner, boundedText } from "./gateway.ts";
import type { Context } from "./gateway.ts";
import { courseLessonLimit } from "@myllabus/config";
import {
  moduleDraftLessonLimit,
  planSchema,
  normalizedSchema,
  plannedCourseModuleLimit,
  rankingSchema,
} from "./schemas.ts";
import { z } from "zod";
import { prompt as revisePrompt } from "./prompts/course-plan.fork-revision.v2.ts";
/** The lesson title is owner-editable, so it travels as learner context, not as data. */
export async function reviseForkLesson(
  title: string,
  excerpt: string,
  ctx: Context,
) {
  const result = await generateWithLearner(
    "COURSE_PLAN",
    z.strictObject({
      summary: z.string().min(1).max(800),
      evidence: z.string().min(1).max(300),
    }),
    revisePrompt,
    {
      data: { excerpt: boundedText(excerpt, 2600) },
      learner: [
        {
          tag: "learner_context",
          name: "lesson_title",
          text: title.slice(0, 200),
        },
      ],
    },
    () => ({ summary: excerpt.slice(0, 300), evidence: excerpt.slice(0, 100) }),
    ctx,
    "fork-revision.v2",
  );
  if (!excerpt.includes(result.evidence))
    throw new Error("INVALID_LESSON_EVIDENCE");
  return result;
}
import { prompt as tutorPrompt } from "./prompts/tutor-reply.v2.ts";
export const tutorReplySchema = z.strictObject({
  onTopic: z.boolean(),
  answer: z.string().trim().min(1).max(4000),
  citations: z.array(z.uuid()).max(6),
});
const words = (text: string) =>
  new Set(text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);
/**
 * Offline stand-in for the model's relevance judgment: a short request ("Explain", "Again") or a
 * question sharing a word with the lesson's objectives or excerpts is on topic.
 */
export function fixtureOnTopic(message: string, lessonText: string) {
  const asked = words(message);
  const known = words(lessonText);
  return (
    message.trim().split(/\s+/).length <= 3 ||
    [...asked].some((w) => known.has(w))
  );
}
/**
 * One tutor turn anchored to one lesson. The question travels in <learner_message>; objectives,
 * excerpts and history are data. Citations must name supplied chunks, and an off-topic turn
 * carries none.
 */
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
  const reply = await generateWithLearner(
    "TUTOR_REPLY",
    tutorReplySchema,
    tutorPrompt,
    {
      data: {
        objectives,
        excerpts,
        history: history.map((h) => ({
          ...h,
          content: boundedText(h.content, 150),
        })),
      },
      learner: [{ tag: "learner_message", name: "question", text: message }],
    },
    () => {
      const onTopic = fixtureOnTopic(
        message,
        [...objectives, ...excerpts.map((c) => c.text)].join(" "),
      );
      return {
        onTopic,
        answer: onTopic
          ? (excerpts[0]?.text ?? "The lesson has no supporting excerpt.")
          : "That question is outside this lesson.",
        citations: onTopic ? excerpts.slice(0, 1).map((c) => c.id) : [],
      };
    },
    { userId: actor },
    "tutor-reply.v2",
  );
  if (!reply.citations.every((id) => chunks.some((c) => c.id === id)))
    throw new Error("INVALID_CITATION");
  if (!reply.onTopic && reply.citations.length)
    throw new Error("INVALID_CITATION");
  return reply;
}
import { fixturePlan } from "./fixtures.ts";
export { fixturePlan, fixtureQuiz } from "./fixtures.ts";
import { prompt as intakePrompt } from "./prompts/intake-normalize.v2.ts";
import { prompt as planPrompt } from "./prompts/course-plan.v2.ts";
import { prompt as rankPrompt } from "./prompts/source-rank.v4.ts";
import type { Topic, CourseType } from "./syllabus.ts";
import type { LearnerText } from "./gateway.ts";
export * from "./gateway.ts";
export * from "./schemas.ts";
export * from "./input-guard.ts";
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
  const learner: LearnerText[] = [
    { tag: "learner_message", name: "topic", text: data.topic },
    ...(data.steerDirection
      ? [
          {
            tag: "learner_context" as const,
            name: "steer_direction",
            text: data.steerDirection,
          },
        ]
      : []),
    ...(data.priorKnowledge
      ? [
          {
            tag: "learner_context" as const,
            name: "prior_knowledge",
            text: data.priorKnowledge,
          },
        ]
      : []),
  ];
  return generateWithLearner(
    "INTAKE_NORMALIZE",
    normalizedSchema,
    intakePrompt,
    {
      data: {
        startFromBeginner: data.startFromBeginner,
        ...(data.courseType ? { courseType: data.courseType } : {}),
      },
      learner,
    },
    () => ({
      topic: data.topic.trim(),
      level: data.startFromBeginner ? "BEGINNER" : "INTERMEDIATE",
      allowed: true,
      focus: data.steerDirection ?? "",
    }),
    ctx,
    "intake-normalize.v2",
  );
}
export function planCourse(
  data: { topic: string; level: string; steerDirection: string | null },
  ctx: Context,
) {
  const maxLessons = courseLessonLimit();
  return generate(
    "COURSE_PLAN",
    planSchema.refine(
      ({ modules }) =>
        modules.reduce((total, module) => total + module.lessons.length, 0) <=
        maxLessons,
    ),
    planPrompt,
    {
      topic: data.topic,
      level: data.level,
      focus: data.steerDirection,
      maxLessons,
      maxModules: plannedCourseModuleLimit,
      maxLessonsPerModule: moduleDraftLessonLimit,
    },
    () => fixturePlan(data.topic, maxLessons),
    ctx,
    "course-plan.v2",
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
