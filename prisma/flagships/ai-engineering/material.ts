import type { SeedLesson, SeedQuestion } from "../../seed/courses.ts";

type Draft = Omit<SeedLesson, "source">;
type Checks = [
  SeedQuestion,
  SeedQuestion,
  SeedQuestion,
  SeedQuestion,
  SeedQuestion,
];

export function lesson(
  key: string,
  title: string,
  minutes: number,
  summary: string,
  objectives: [string, string, ...string[]],
  design: string,
  python: string,
  exercise: string,
  interview: string,
  quiz: Checks,
): Draft {
  return {
    key,
    title,
    minutes,
    summary,
    objectives,
    completeness: "METADATA_ONLY",
    excerpt: [],
    studyNotes: [
      "## Architecture and decisions",
      design.trim(),
      "## Python lab",
      "```python\n" + python.trim() + "\n```",
      exercise.trim(),
      "## Applied AI interview",
      interview.trim(),
      "## Review",
      quiz.map((question) => "- " + question[3]).join("\n"),
    ].join("\n\n"),
    quiz,
  };
}
