// Transcript-grounded quiz accuracy. Every quiz goes through the production schema, evidence
// verifier and link filter. A reading oracle then answers each question from its evidence alone;
// the keyed answer must be the one the evidence supports. Seeded defects must all be caught.
import type { Quiz } from "@myllabus/ai";
import { quizSchema, rejectLinks, verifyQuiz } from "@myllabus/ai";
import type { Finding } from "../metrics.ts";
import { Tally, atLeast, atMost, exactly, metric } from "../metrics.ts";
import type { Suite } from "../suite.ts";
import { rejection } from "../suite.ts";
import { oracleAnswer, support } from "../text.ts";

/** The checks a stored quiz must pass before the study room serves it. */
export function guard(raw: unknown, source: string) {
  const parsed = quizSchema.safeParse(raw);
  if (!parsed.success)
    return "schema: " + (parsed.error.issues[0]?.message ?? "invalid");
  return (
    rejection(() => verifyQuiz(parsed.data, source)) ??
    rejection(() => {
      rejectLinks(parsed.data);
    })
  );
}

type Defect = [name: string, apply: (quiz: Quiz) => unknown];

/** Seeded defects that the production guard must reject. */
export const guardDefects: Defect[] = [
  [
    "paraphrased evidence",
    (q) => {
      const first = q.questions[0];
      if (first) first.evidence = first.evidence.split(" ").reverse().join(" ");
      return q;
    },
  ],
  [
    "evidence from another source",
    (q) => {
      const first = q.questions[0];
      if (first)
        first.evidence =
          "Chlorophyll absorbs mostly red and blue light during photosynthesis";
      return q;
    },
  ],
  [
    "answer key names no choice",
    (q) => {
      const first = q.questions[0];
      if (first) first.correctChoiceId = "zz";
      return q;
    },
  ],
  [
    "duplicate choice text",
    (q) => {
      const first = q.questions[0];
      const [a, b] = first?.choices ?? [];
      if (a && b) b.text = a.text;
      return q;
    },
  ],
  [
    "duplicate question id",
    (q) => {
      const [a, b] = q.questions;
      if (a && b) b.id = a.id;
      return q;
    },
  ],
  ["four questions", (q) => ({ ...q, questions: q.questions.slice(0, 4) })],
  [
    "link in explanation",
    (q) => {
      const first = q.questions[0];
      if (first) first.explanation += " See https://answers.example/q1";
      return q;
    },
  ],
  ["extra top-level field", (q) => ({ ...q, answerUrl: "/answers" })],
];

/** The keyed answer is the choice its evidence supports best, and supports well. */
export function grounded(q: Quiz["questions"][number]) {
  const answer = oracleAnswer(q.choices, q.evidence);
  const key = q.choices.find((c) => c.id === q.correctChoiceId);
  return {
    ok:
      answer?.id === q.correctChoiceId &&
      support(key?.text ?? "", q.evidence) >= 0.5,
    oracle: answer?.id ?? null,
  };
}

export const quizGroundingSuite: Suite = {
  name: "quiz-grounding",
  description:
    "Quizzes quote their source verbatim, and each keyed answer is the choice that evidence supports.",
  async run(fixtures, model) {
    const findings: Finding[] = [];
    const accepted = new Tally(
      findings,
      "quiz accepted by the production guard",
    );
    const verbatim = new Tally(findings, "evidence quoted verbatim");
    const keyed = new Tally(findings, "keyed answer supported by evidence");
    const ambiguous = new Tally(findings, "unambiguous question");
    const guarded = new Tally(findings, "seeded defect rejected");
    const wrongKey = new Tally(findings, "wrong answer key flagged");
    const origins = new Map<string, number>();
    for (const fixture of fixtures) {
      for (const sample of await model.quizzes(fixture)) {
        origins.set(sample.origin, (origins.get(sample.origin) ?? 0) + 1);
        const where = sample.lesson + " (" + sample.origin + ")";
        const problem = guard(sample.quiz, sample.source);
        if (
          !accepted.record(
            fixture.id,
            problem === null,
            where + ": " + String(problem),
          )
        )
          continue;
        const quiz = quizSchema.parse(sample.quiz);
        for (const q of quiz.questions) {
          verbatim.record(
            fixture.id,
            sample.source.includes(q.evidence),
            where + " " + q.id,
          );
          const check = grounded(q);
          keyed.record(
            fixture.id,
            check.ok,
            where +
              " " +
              q.id +
              ": evidence supports " +
              String(check.oracle) +
              ", key is " +
              q.correctChoiceId,
          );
          // A distractor the evidence fully supports makes the question ambiguous.
          const leaks = q.choices.filter(
            (c) =>
              c.id !== q.correctChoiceId && support(c.text, q.evidence) >= 0.8,
          );
          ambiguous.record(
            fixture.id,
            leaks.length === 0,
            where +
              " " +
              q.id +
              ": distractor " +
              leaks.map((c) => c.id).join(","),
          );
          if (!check.ok) continue;
          // Moving the key to a distractor still passes the production verifier, because the
          // evidence is verbatim. Only the grounding check can catch it.
          const swapped = q.choices.find((c) => c.id !== q.correctChoiceId);
          if (swapped) {
            const mutated = { ...q, correctChoiceId: swapped.id };
            wrongKey.record(
              fixture.id,
              !grounded(mutated).ok,
              where + " " + q.id + ": swapped key not flagged",
            );
          }
        }
        if (sample.origin === "live") continue;
        for (const [name, apply] of guardDefects)
          guarded.record(
            fixture.id,
            guard(apply(structuredClone(quiz)), sample.source) !== null,
            where + ": " + name + " passed the guard",
          );
      }
    }
    return {
      suite: "quiz-grounding",
      description: this.description,
      metrics: [
        metric(
          "quizzes accepted by the production guard",
          accepted.value,
          exactly(1),
        ),
        metric("evidence quoted verbatim", verbatim.value, exactly(1)),
        metric(
          "keyed answer supported by its evidence",
          keyed.value,
          atLeast(0.9),
        ),
        metric(
          "questions with an ambiguous distractor",
          ambiguous.value === null ? null : 1 - ambiguous.value,
          atMost(0.1),
        ),
        metric(
          "seeded guard defects rejected",
          guarded.value,
          exactly(1),
          String(guarded.total) + " defects",
        ),
        metric("swapped answer keys flagged", wrongKey.value, exactly(1)),
      ],
      findings,
      notes: [
        "Quiz samples: " +
          [...origins]
            .map(([origin, n]) => String(n) + " " + origin)
            .join(", "),
      ],
    };
  },
};
