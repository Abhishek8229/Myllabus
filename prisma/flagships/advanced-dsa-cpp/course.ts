import type {
  SeedCourse,
  SeedLesson,
  SeedQuestion,
} from "../../seed/courses.ts";
import { sourceSnapshotSchema } from "../catalog.ts";
import { advanced } from "./advanced.ts";
import { capstone } from "./capstone.ts";
import type { LessonDraft } from "./draft.ts";
import { foundations } from "./foundations.ts";
import { graphs } from "./graphs.ts";
import { linear } from "./linear.ts";
import { optimization } from "./optimization.ts";
import { readings } from "./readings.ts";
import rawSources from "./sources.json" with { type: "json" };
import { syllabus } from "./syllabus.ts";

const sources = sourceSnapshotSchema.parse(rawSources);
const drafts: Record<string, LessonDraft> = {
  ...foundations,
  ...linear,
  ...graphs,
  ...optimization,
  ...advanced,
  ...capstone,
};
const syllabusKeys = syllabus.flatMap(([, lessons]) =>
  lessons.map(([key]) => key),
);
if (
  [...Object.keys(drafts), ...Object.keys(sources)].some(
    (key) => !syllabusKeys.some((syllabusKey) => syllabusKey === key),
  )
)
  throw new Error("Unmapped DSA lesson draft or source");

function studyMaterial(draft: LessonDraft) {
  const quiz = draft.checks.map(
    ([prompt, correct, a, b, c, evidence]): SeedQuestion => [
      prompt,
      correct,
      [a, b, c],
      evidence,
    ],
  );
  const studyNotes = [
    "## Concepts",
    ...draft.explanation,
    "## C++ implementation",
    ["```cpp", draft.code, "```"].join("\n"),
    "## Practice",
    draft.lab,
    "## Review",
    draft.checks.map((check) => `- ${check[5]}`).join("\n"),
  ].join("\n\n");
  return {
    summary: draft.summary,
    objectives: draft.objectives,
    completeness: "METADATA_ONLY" as const,
    excerpt: [],
    studyNotes,
    quiz,
  };
}

const standaloneReadings = readings.map(
  (reading): { anchor: string; lesson: SeedLesson } => {
    const resource = sources[reading.anchor]?.alternates.find(
      (source) => source.type === reading.sourceType,
    );
    if (!resource)
      throw new Error(`Missing verified resource for ${reading.key}`);
    const { externalId, ...source } = resource;
    return {
      anchor: reading.anchor,
      lesson: {
        key: reading.key,
        title: reading.title,
        minutes: reading.minutes,
        source: {
          ...source,
          ...(externalId === undefined ? {} : { externalId }),
        },
        ...studyMaterial(reading),
      },
    };
  },
);
const promotedUrls = new Map(
  standaloneReadings.map(({ anchor, lesson }) => [anchor, lesson.source.url]),
);

export const advancedDsaCpp: SeedCourse = {
  slug: "seed-flagship-advanced-dsa-cpp",
  title: "Advanced DSA A–Z (C++)",
  topic: "Advanced DSA A–Z (C++)",
  summary:
    "Learn data structures and algorithms from first principles in modern C++. Progress from the STL, arrays, and complexity to dynamic programming, graph analysis, and text indexes. Build and benchmark a transit planning engine in the final project.",
  prerequisites: ["Basic arithmetic", "A C++20-capable compiler"],
  level: "ADVANCED",
  tags: [
    "C++",
    "data structures",
    "algorithms",
    "STL",
    "competitive programming",
  ],
  edges: syllabusKeys.slice(1).map((to, i) => [syllabusKeys[i] ?? "", to]),
  readings: standaloneReadings,
  modules: syllabus.map(([title, lessons]) => ({
    title,
    lessons: lessons.map(([key, title, minutes]) => {
      const draft = drafts[key];
      const snapshot = sources[key];
      if (!draft || !snapshot)
        throw new Error(`Missing DSA lesson or source for ${key}`);
      return {
        key,
        title,
        minutes,
        ...studyMaterial(draft),
        source: snapshot.primary,
        alternates: snapshot.alternates
          .filter(({ url }) => url !== promotedUrls.get(key))
          .map(({ externalId, ...alternate }) => ({
            ...alternate,
            ...(externalId === undefined ? {} : { externalId }),
          })),
      };
    }),
  })),
};
