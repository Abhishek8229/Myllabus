import type { SourceType } from "@myllabus/db";
/** [prompt, correct answer, three wrong answers, verbatim evidence from the excerpt] */
export type SeedQuestion = [
  prompt: string,
  answer: string,
  distractors: [string, string, string],
  evidence: string,
];

export interface SeedSource {
  type: SourceType;
  url: string;
  title: string;
  author: string;
  license: string | null;
  externalId?: string;
  verifiedAt: string;
}

export type SeedAlternate = SeedSource & { minutes: number };

export interface SeedLesson {
  key: string;
  title: string;
  summary: string;
  objectives: string[];
  /** Estimated study time for the whole source, not only the excerpt. */
  minutes: number;
  source: SeedSource;
  alternates?: SeedAlternate[];
  completeness: "FULL_TEXT" | "METADATA_ONLY";
  excerpt: string[];
  studyNotes?: string;
  quiz?: SeedQuestion[];
}

export interface SeedCourse {
  slug: string;
  title: string;
  summary: string;
  prerequisites: string[];
  topic: string;
  level: "BEGINNER" | "INTERMEDIATE" | "ADVANCED";
  tags: string[];
  modules: { title: string; lessons: SeedLesson[] }[];
  /** [prerequisite, dependent] lesson keys. */
  edges: [string, string][];
  /** Ordered reading lessons inserted after their video anchors in offline flagships. */
  readings?: { anchor: string; lesson: SeedLesson }[];
}
