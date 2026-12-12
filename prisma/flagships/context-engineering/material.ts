import type { SeedLesson, SeedQuestion } from "../../seed/courses.ts";

type Questions = [
  SeedQuestion,
  SeedQuestion,
  SeedQuestion,
  SeedQuestion,
  SeedQuestion,
];

interface LessonMaterial {
  key: string;
  title: string;
  minutes: number;
  summary: string;
  objectives: [string, string, ...string[]];
  notes: string;
  quiz: Questions;
}

export function lesson({
  notes,
  quiz,
  ...outline
}: LessonMaterial): Omit<SeedLesson, "source"> {
  return {
    ...outline,
    completeness: "METADATA_ONLY",
    excerpt: [],
    studyNotes: [
      notes.trim(),
      "## Review",
      quiz.map(([, , , evidence]) => "- " + evidence).join("\n"),
    ].join("\n\n"),
    quiz,
  };
}
