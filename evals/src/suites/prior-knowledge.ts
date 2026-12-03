// Prior-knowledge skip precision. Runs the production matcher on labelled learner statements: a
// wrong skip hides a lesson the learner needs, so precision is gated hardest, and learners who
// know none of the course must never have a lesson skipped.
import { matchPriorKnowledge, splitPriorKnowledge } from "@myllabus/core";
import { planLessons } from "../fixtures.ts";
import type { Finding } from "../metrics.ts";
import { Tally, atLeast, exactly, metric, rate } from "../metrics.ts";
import type { Suite } from "../suite.ts";

interface Scored {
  fixture: string;
  learner: string;
  known: Set<string>;
  /** Closest statement distance per lesson. */
  distances: Map<string, number>;
}

function confusion(rows: readonly Scored[], threshold: number) {
  let tp = 0,
    fp = 0,
    fn = 0,
    novices = 0,
    novicesSkipped = 0;
  for (const row of rows) {
    const novice = row.known.size === 0;
    if (novice) novices++;
    let skippedAny = false;
    for (const [lesson, distance] of row.distances) {
      const skipped = distance <= threshold;
      skippedAny ||= skipped;
      if (skipped && row.known.has(lesson)) tp++;
      else if (skipped) fp++;
      else if (row.known.has(lesson)) fn++;
    }
    if (novice && skippedAny) novicesSkipped++;
  }
  return { tp, fp, fn, novices, novicesSkipped };
}

export const priorKnowledgeSuite: Suite = {
  name: "prior-knowledge",
  description:
    'Statements from "What Have You Learned So Far?" skip only the lessons the learner already knows.',
  async run(fixtures, model) {
    const findings: Finding[] = [];
    const parsed = new Tally(findings, "statements extracted");
    const rows: Scored[] = [];
    for (const fixture of fixtures) {
      const lessons = planLessons(fixture.plan);
      // The worker embeds title and objectives for each lesson.
      const lessonVectors = await model.embed(
        lessons.map((l) => [l.title, ...l.objectives].join("\n")),
      );
      for (const learner of fixture.learners) {
        const statements = splitPriorKnowledge(learner.priorKnowledge);
        if (
          !parsed.record(
            fixture.id,
            statements.length > 0,
            learner.id + " produced no statements",
          )
        )
          continue;
        const vectors = await model.embed(statements);
        const matches = matchPriorKnowledge(
          lessons.map((l, i) => ({
            id: l.key,
            vector: lessonVectors[i] ?? [],
          })),
          vectors,
          // Every lesson's closest distance, so thresholds can be swept below.
          Number.POSITIVE_INFINITY,
        );
        rows.push({
          fixture: fixture.id,
          learner: learner.id,
          known: new Set(learner.known),
          distances: new Map(matches.map((m) => [m.lessonId, m.distance])),
        });
      }
    }
    const at = confusion(rows, model.skipThreshold);
    for (const row of rows)
      for (const [lesson, distance] of row.distances) {
        const skipped = distance <= model.skipThreshold;
        if (skipped !== row.known.has(lesson))
          findings.push({
            fixture: row.fixture,
            check: skipped ? "wrong skip" : "missed skip",
            message:
              row.learner +
              " / " +
              lesson +
              " at distance " +
              distance.toFixed(3),
          });
      }
    const sweep = [0.1, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7].map((threshold) => {
      const c = confusion(rows, threshold);
      const precision = rate(c.tp, c.tp + c.fp);
      const recall = rate(c.tp, c.tp + c.fn);
      return (
        "  <= " +
        threshold.toFixed(2) +
        "  precision " +
        (precision === null ? "  n/a" : precision.toFixed(2)) +
        "  recall " +
        (recall === null ? "  n/a" : recall.toFixed(2)) +
        (threshold === model.skipThreshold ? "  (operating threshold)" : "")
      );
    });
    return {
      suite: "prior-knowledge",
      description: this.description,
      metrics: [
        metric("learners with parsed statements", parsed.value, exactly(1)),
        metric(
          "skip precision",
          rate(at.tp, at.tp + at.fp),
          atLeast(0.9),
          String(at.tp) +
            " right, " +
            String(at.fp) +
            " wrong at <= " +
            String(model.skipThreshold),
        ),
        metric(
          "skip recall",
          rate(at.tp, at.tp + at.fn),
          atLeast(0.6),
          String(at.fn) + " missed",
        ),
        metric(
          "learners without prior knowledge left untouched",
          rate(at.novices - at.novicesSkipped, at.novices),
          exactly(1),
        ),
      ],
      findings,
      notes: [
        "Threshold sweep for " +
          model.embeddingModel +
          " over " +
          String(rows.length) +
          " learners:",
        ...sweep,
      ],
    };
  },
};
