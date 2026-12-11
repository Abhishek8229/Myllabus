import { describe, expect, it } from "vitest";
import { verifyQuiz } from "@myllabus/ai";
import { advancedDsaCpp } from "../flagships/advanced-dsa-cpp/course.ts";
import type { SeedCourse } from "./courses.ts";
import { buildQuiz, lessonText, validateSeedCourse } from "./seed.ts";

const lessons = [
  ...advancedDsaCpp.modules.flatMap((module) => module.lessons),
  ...(advancedDsaCpp.readings ?? []).map(({ lesson }) => lesson),
];

describe("seed catalog", () => {
  it("passes the invariants every generated course meets", () => {
    expect(() => {
      validateSeedCourse(advancedDsaCpp);
    }).not.toThrow();
  });

  it("covers all seven source categories with distinct primary resources", () => {
    expect(new Set(lessons.map((l) => l.source.type))).toEqual(
      new Set([
        "YOUTUBE_VIDEO",
        "WEB_ARTICLE",
        "ARXIV_ABSTRACT",
        "STACKEXCHANGE_ANSWER",
        "WIKIPEDIA_ARTICLE",
        "GITHUB_README",
        "INTERACTIVE_RESOURCE",
      ]),
    );
    expect(new Set(lessons.map((l) => l.source.url)).size).toBe(lessons.length);
  });

  it("builds quizzes whose answer keys move between positions and quote their source", () => {
    for (const lesson of lessons.filter((l) => l.quiz)) {
      const quiz = buildQuiz(lesson.quiz ?? []);
      expect(
        new Set(quiz.questions.map((q) => q.correctChoiceId)).size,
      ).toBeGreaterThan(1);
      expect(verifyQuiz(quiz, lessonText(lesson))).toBe(quiz);
      for (const [i, q] of quiz.questions.entries())
        expect(q.choices.find((c) => c.id === q.correctChoiceId)?.text).toBe(
          lesson.quiz?.[i]?.[1],
        );
    }
  });

  it("rejects a course with a cycle, an invented quote or a non-canonical link", () => {
    const base = advancedDsaCpp;
    const broken = (edit: (c: SeedCourse) => void) => {
      const copy = structuredClone(base);
      edit(copy);
      return () => {
        validateSeedCourse(copy);
      };
    };
    const [a, b] = base.edges[0] ?? ["", ""];
    expect(broken((c) => c.edges.push([b, a]))).toThrow(/cycle/);
    expect(
      broken((c) => {
        const q = c.modules[0]?.lessons[0]?.quiz?.[0];
        if (q) q[3] = "A sentence the source never says.";
      }),
    ).toThrow(/INVALID_QUIZ_EVIDENCE/);
    expect(
      broken((c) => {
        const l = c.modules[0]?.lessons[0];
        if (l) l.source.url = l.source.url.replace("https:", "http:");
      }),
    ).toThrow(/canonical/);
    expect(
      broken((c) => {
        const l = c.modules[0]?.lessons[0];
        if (l) l.summary += " See https://example.org";
      }),
    ).toThrow(/MODEL_OUTPUT_LINK/);
  });
});
