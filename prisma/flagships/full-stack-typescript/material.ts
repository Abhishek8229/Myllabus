import type { SeedLesson, SeedQuestion } from "../../seed/courses.ts";

export function lesson(
  key: string,
  title: string,
  minutes: number,
  summary: string,
  objectives: [string, string, ...string[]],
  walkthrough: string,
  lab: string,
  exercise: string,
  interview: string,
  quiz: [SeedQuestion, SeedQuestion, SeedQuestion, SeedQuestion, SeedQuestion],
): Omit<SeedLesson, "source"> {
  return {
    key,
    title,
    minutes,
    summary,
    objectives,
    completeness: "METADATA_ONLY",
    excerpt: [],
    studyNotes: [
      "## Architecture walkthrough",
      walkthrough.trim(),
      "## TypeScript lab",
      lab.trim(),
      "## Build and verify",
      exercise.trim(),
      "## Full-stack interview",
      interview.trim(),
      "## Review",
      quiz.map(([, , , evidence]) => "- " + evidence).join("\n"),
    ].join("\n\n"),
    quiz,
  };
}
