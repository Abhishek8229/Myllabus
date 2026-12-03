import { describe, expect, it } from "vitest";
import { evidencePassages } from "./lesson-artifact.ts";
import { rejectLinks } from "./gateway.ts";
import { fixtureQuiz } from "./fixtures.ts";
import { lessonArtifactSchema, verifyLessonArtifact } from "./schemas.ts";
const source =
  "A row lock coordinates writers. Transactions release locks at commit.";
const base = () =>
  lessonArtifactSchema.parse({
    summary: "Transactions release locks at commit.",
    evidence: "at commit",
    quiz: fixtureQuiz(source),
  });
describe("grounded lesson and quiz", () => {
  it("selects link-free, verbatim passages from Markdown without joining text across links", () => {
    const markdown =
      "[Skip](https://example.test).\nAI training teaches models. A model uses [weights](https://example.test/weights) to produce new predictions.";
    const passages = evidencePassages(markdown);
    expect(passages).toContain("AI training teaches models.");
    expect(passages).toContain("to produce new predictions.");
    for (const passage of passages) {
      expect(markdown).toContain(passage);
      expect(() => {
        rejectLinks(passage);
      }).not.toThrow();
    }
  });
  it("requires verbatim evidence from the verified snapshot for the lesson and every answer", () => {
    const a = base();
    expect(verifyLessonArtifact(a, source)).toBe(a);
    expect(() =>
      verifyLessonArtifact({ ...a, evidence: "made up" }, source),
    ).toThrow();
    const q = a.quiz.questions[0];
    if (!q) throw new Error("Missing fixture question");
    q.evidence = "unsupported claim";
    expect(() => verifyLessonArtifact(a, source)).toThrow();
  });
  it("rejects an invalid answer key and model-generated links", () => {
    const a = base();
    const q = a.quiz.questions[0];
    if (!q) throw new Error("Missing fixture question");
    q.correctChoiceId = "missing";
    expect(() => verifyLessonArtifact(a, source)).toThrow();
    expect(() => {
      rejectLinks({ summary: "Read https://example.org" });
    }).toThrow();
  });
});
