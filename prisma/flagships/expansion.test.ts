import { describe, expect, it } from "vitest";
import { sourceFilters } from "@myllabus/core";
import { catalog } from "../publish-flagships.ts";
import { appSecDevSecOps } from "./appsec-devsecops/course.ts";
import { validateFlagship } from "./catalog.ts";
import { contextEngineering } from "./context-engineering/course.ts";

// Deep Mastery courses added after the original six.
const expansion = [contextEngineering, appSecDevSecOps];
const original = [
  "seed-flagship-advanced-dsa-cpp",
  "seed-flagship-system-design-distributed-systems",
  "seed-flagship-ai-engineering-rag-agents-mcp",
  "seed-flagship-modern-full-stack-web-development",
  "seed-flagship-core-cs-interview-mastery",
  "seed-flagship-cloud-devops-kubernetes",
];
const sections = [
  "~~~text",
  "## Production failure modes",
  "## Interview drill",
  "**Strong answer.**",
  "**Weak answer.**",
];

describe("flagship catalog", () => {
  it("keeps the original six courses and lists every course once", () => {
    const slugs = catalog.map(({ slug }) => slug);
    expect(slugs.slice(0, original.length)).toEqual(original);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(new Set(catalog.map(({ topic }) => topic)).size).toBe(slugs.length);
    for (const course of expansion) expect(slugs).toContain(course.slug);
  });
});

describe.each(expansion.map((course) => [course.slug, course] as const))(
  "%s",
  (_, course) => {
    const lessons = course.modules.flatMap(({ lessons: nodes }) => nodes);

    it("passes flagship validation within the lesson ceiling", () => {
      expect(() => {
        validateFlagship(course);
      }).not.toThrow();
      expect(course.modules).toHaveLength(10);
      expect(course.modules.at(-1)?.title).toMatch(/^Capstone - /);
      expect(lessons.length).toBeLessThanOrEqual(100);
      expect(course.prerequisites.length).toBeGreaterThan(0);
    });

    it("has a standalone primary lesson for every /explore source filter", () => {
      // The same mapping the library query uses for the Source filter.
      const filter = {
        YOUTUBE_VIDEO: "video",
        WEB_ARTICLE: "article",
        DEV_ARTICLE: "article",
        ARXIV_ABSTRACT: "paper",
        OPENALEX_ABSTRACT: "paper",
        STACKEXCHANGE_ANSWER: "qa",
        WIKIPEDIA_ARTICLE: "wiki",
        GITHUB_README: "repo",
        INTERACTIVE_RESOURCE: "other",
      } as const;
      expect(new Set(lessons.map(({ source }) => filter[source.type]))).toEqual(
        new Set(sourceFilters),
      );
    });

    it("authors interview-grade notes and a capstone rubric", () => {
      for (const lesson of lessons) {
        for (const section of sections)
          expect(lesson.studyNotes, lesson.key).toContain(section);
        expect(lesson.quiz, lesson.key).toHaveLength(5);
      }
      const capstone = course.modules.at(-1)?.lessons ?? [];
      expect(capstone.length).toBeGreaterThanOrEqual(4);
      expect(capstone.at(-1)?.studyNotes).toContain(
        "## Interview evaluation rubric",
      );
    });
  },
);
