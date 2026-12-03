import { describe, expect, it } from "vitest";
import { verifyQuiz } from "@myllabus/ai";
import type { SeedCourse } from "./courses.ts";
import { seedCourses } from "./courses.ts";
import { buildQuiz, lessonText, validateSeedCourse } from "./seed.ts";

const lessons = seedCourses.flatMap((c) => c.modules.flatMap((m) => m.lessons));

describe("seed catalog", () => {
  it("passes the invariants every generated course meets", () => {
    for (const course of seedCourses)
      expect(() => {
        validateSeedCourse(course);
      }).not.toThrow();
  });

  it("spans several domains, levels and all three source types", () => {
    expect(seedCourses.length).toBeGreaterThanOrEqual(4);
    expect(new Set(seedCourses.map((c) => c.slug)).size).toBe(
      seedCourses.length,
    );
    expect(new Set(seedCourses.map((c) => c.level)).size).toBeGreaterThan(1);
    expect(new Set(lessons.map((l) => l.source.type))).toEqual(
      new Set(["WEB_ARTICLE", "YOUTUBE_VIDEO", "GITHUB_README"]),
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
    const base = seedCourses[0];
    if (!base) throw new Error("No seed courses");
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
