import type { SeedLesson, SeedQuestion } from "../../seed/courses.ts";
import type { LessonKey } from "./syllabus.ts";

type Check = [
  prompt: string,
  answer: string,
  distractorA: string,
  distractorB: string,
  distractorC: string,
  explanation: string,
];

type Material = Pick<
  SeedLesson,
  "summary" | "objectives" | "studyNotes" | "quiz" | "completeness" | "excerpt"
>;

export type ModuleMaterial = Partial<Record<LessonKey, Material>>;

export function study(
  summary: string,
  objectives: [string, string, ...string[]],
  notes: string,
  checks: [Check, Check, Check, Check, Check],
): Material {
  const quiz = checks.map(
    ([prompt, answer, a, b, c, explanation]): SeedQuestion => [
      prompt,
      answer,
      [a, b, c],
      explanation,
    ],
  );
  return {
    summary,
    objectives,
    completeness: "METADATA_ONLY",
    excerpt: [],
    studyNotes: [
      notes.trim(),
      "## Review",
      checks.map((check) => `- ${check[5]}`).join("\n"),
    ].join("\n\n"),
    quiz,
  };
}
