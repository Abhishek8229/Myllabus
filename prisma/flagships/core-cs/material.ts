import type { SeedLesson, SeedQuestion } from "../../seed/courses.ts";

interface LessonMaterial {
  key: string;
  title: string;
  minutes: number;
  summary: string;
  objectives: [string, string, ...string[]];
  model: string;
  trace: string;
  tradeoffs: string;
  interview: string;
  quiz: [SeedQuestion, SeedQuestion, SeedQuestion, SeedQuestion, SeedQuestion];
}

export function lesson({
  model,
  trace,
  tradeoffs,
  interview,
  quiz,
  ...outline
}: LessonMaterial): Omit<SeedLesson, "source"> {
  return {
    ...outline,
    completeness: "METADATA_ONLY",
    excerpt: [],
    studyNotes: [
      "## Mental model",
      model.trim(),
      "## Trace and practice",
      trace.trim(),
      "## Trade-offs and failure modes",
      tradeoffs.trim(),
      "## Interview rehearsal",
      interview.trim(),
      "## Review",
      quiz.map(([, , , evidence]) => "- " + evidence).join("\n"),
    ].join("\n\n"),
    quiz,
  };
}
