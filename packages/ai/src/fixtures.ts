import type { Plan } from "./schemas.ts";
export const fixtureSubjects = [
  "Index scans",
  "Join order",
  "Window frames",
  "Row locks",
  "Write ahead logging",
  "Table statistics",
];
export function fixturePlan(
  topic: string,
  maxLessons = fixtureSubjects.length,
): Plan {
  const subjects = fixtureSubjects.slice(0, maxLessons);
  const modules = [0, 1].map((n) => ({
    title: topic + " " + (n + 1).toString(),
    query: topic + " module " + (n + 1).toString(),
    lessons: subjects.slice(n * 3, n * 3 + 3).map((title, i) => ({
      key: "lesson-" + (n * 3 + i).toString(),
      title,
      objectives: ["Explain " + title],
    })),
  }));
  return {
    title: topic,
    summary: "Study " + topic,
    modules: modules.filter((module) => module.lessons.length),
    edges: subjects.slice(1).map((_, i) => ({
      from: "lesson-" + i.toString(),
      to: "lesson-" + (i + 1).toString(),
      confidence: 1,
    })),
  };
}
export function fixtureQuiz(source: string) {
  const statements = source
    .split(/[.!?]\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    version: 1,
    questions: Array.from({ length: 5 }, (_, i) => {
      const quote = statements[i % statements.length]?.slice(0, 180) ?? "";
      return {
        id: "q" + i.toString(),
        prompt:
          "Which statement is supported by passage " + (i + 1).toString() + "?",
        choices: [
          quote,
          "The passage reverses this rule.",
          "The passage excludes this case.",
          "The passage specifies the opposite result.",
        ].map((text, n) => ({ id: "c" + n.toString(), text })),
        correctChoiceId: "c0",
        explanation: quote,
        evidence: quote,
        sourceRef: { chunkOrdinal: 0 },
      };
    }),
  };
}
