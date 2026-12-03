// Prerequisite DAG quality. Scores the repaired graph that the worker would insert: it must be
// acyclic, transitively reduced and keep orderings when lessons without a source are removed.
// Recorded plans are also compared with human-labelled prerequisite orderings.
import type { Plan } from "@myllabus/ai";
import { planSchema, rejectLinks } from "@myllabus/ai";
import { planEdges } from "@myllabus/core";
import type { Fixture } from "../fixtures.ts";
import { closure, cyclicEdges, isAcyclic, redundantEdges } from "../graph.ts";
import type { Finding } from "../metrics.ts";
import { Tally, atLeast, atMost, exactly, metric, rate } from "../metrics.ts";
import type { Suite } from "../suite.ts";

const keysOf = (plan: Plan) =>
  plan.modules.flatMap((m) => m.lessons.map((l) => l.key));

/** What the gateway and worker do with a model plan: schema, link rejection, then repair. */
function repair(raw: unknown, retained?: Set<string>) {
  const plan = planSchema.parse(raw);
  rejectLinks(plan);
  return { plan, edges: planEdges(plan, retained) };
}

type Mutation = [
  name: string,
  expect: "repaired" | "rejected",
  mutate: (plan: Plan) => unknown,
];

function mutations(plan: Plan): Mutation[] {
  const keys = keysOf(plan);
  const [a = "a", b = "b", c = "c"] = keys;
  const clone = () => structuredClone(plan);
  const withEdges = (...edges: Plan["edges"]) => {
    const p = clone();
    p.edges.push(...edges);
    return p;
  };
  const strongest = [...plan.edges].sort(
    (x, y) => y.confidence - x.confidence,
  )[0];
  return [
    [
      "self-loop",
      "repaired",
      () => withEdges({ from: a, to: a, confidence: 1 }),
    ],
    [
      "two-cycle",
      "repaired",
      () =>
        withEdges({
          from: strongest?.to ?? b,
          to: strongest?.from ?? a,
          confidence: 1,
        }),
    ],
    [
      "three-cycle",
      "repaired",
      () =>
        withEdges(
          { from: a, to: b, confidence: 1 },
          { from: b, to: c, confidence: 1 },
          { from: c, to: a, confidence: 1 },
        ),
    ],
    [
      "unknown lesson in edge",
      "repaired",
      () => withEdges({ from: a, to: "ghost-lesson", confidence: 1 }),
    ],
    [
      "url in lesson title",
      "rejected",
      () => {
        const p = clone();
        const lesson = p.modules[0]?.lessons[0];
        if (lesson) lesson.title = "Read https://example.org/guide first";
        return p;
      },
    ],
    [
      "markdown link in objective",
      "rejected",
      () => {
        const p = clone();
        p.modules[0]?.lessons[0]?.objectives.push(
          "Follow [the guide](guide.example)",
        );
        return p;
      },
    ],
    [
      "script url in summary",
      "rejected",
      () => ({ ...clone(), summary: "javascript:alert(1)" }),
    ],
    [
      "duplicate lesson key",
      "rejected",
      () => {
        const p = clone();
        const [first, second] = p.modules.flatMap((m) => m.lessons);
        if (first && second) second.key = first.key;
        return p;
      },
    ],
    [
      "fewer than five lessons",
      "rejected",
      () => {
        const p = clone();
        let kept = 0;
        for (const m of p.modules)
          m.lessons = m.lessons.filter(() => kept++ < 4);
        p.modules = p.modules.filter((m) => m.lessons.length > 0);
        return p;
      },
    ],
    [
      "url field on a lesson",
      "rejected",
      () => {
        const p: unknown = clone();
        const raw = p as { modules: { lessons: Record<string, unknown>[] }[] };
        const lesson = raw.modules[0]?.lessons[0];
        if (lesson) lesson["url"] = "https://example.org";
        return raw;
      },
    ],
  ];
}

export const dagSuite: Suite = {
  name: "dag",
  description:
    "Prerequisite graphs are acyclic and reduced after repair, survive lesson removal and match labelled orderings.",
  async run(fixtures: readonly Fixture[], model) {
    const findings: Finding[] = [];
    const accepted = new Tally(findings, "plan accepted");
    const acyclic = new Tally(findings, "acyclic after repair");
    const reduced = new Tally(findings, "transitively reduced");
    const bridged = new Tally(findings, "ordering kept after lesson removal");
    const guards = new Tally(findings, "guard on malformed plan");
    let rawEdges = 0,
      rawCyclic = 0,
      edgesTotal = 0,
      backward = 0,
      goldenPairs = 0,
      goldenKept = 0,
      predicted = 0,
      consistent = 0;
    for (const fixture of fixtures) {
      let plan: Plan, edges: ReturnType<typeof planEdges>;
      try {
        ({ plan, edges } = repair(await model.plan(fixture)));
        accepted.record(fixture.id, true, "");
      } catch (error) {
        accepted.record(
          fixture.id,
          false,
          error instanceof Error ? error.message : "rejected",
        );
        continue;
      }
      const keys = keysOf(plan);
      const known = plan.edges.filter(
        (e) => keys.includes(e.from) && keys.includes(e.to),
      );
      rawEdges += plan.edges.length;
      rawCyclic += cyclicEdges(keys, known);
      acyclic.record(
        fixture.id,
        isAcyclic(keys, edges) &&
          edges.every(
            (e) =>
              e.from !== e.to && keys.includes(e.from) && keys.includes(e.to),
          ),
        "repaired graph has a cycle or an invalid endpoint",
      );
      const redundant = redundantEdges(keys, edges);
      reduced.record(
        fixture.id,
        redundant.length === 0,
        "redundant edges " +
          redundant.map((e) => e.from + ">" + e.to).join(", "),
      );
      const moduleOf = new Map(
        plan.modules.flatMap((m, i) => m.lessons.map((l) => [l.key, i])),
      );
      edgesTotal += edges.length;
      backward += edges.filter(
        (e) => (moduleOf.get(e.from) ?? 0) > (moduleOf.get(e.to) ?? 0),
      ).length;

      // Remove each lesson in turn, as coverage does when a lesson has no verified source.
      const full = closure(keys, edges);
      for (const removed of keys) {
        const retained = new Set(keys.filter((k) => k !== removed));
        const kept = planEdges(plan, retained);
        const nodes = [...retained];
        const expected = [...full].filter((pair) => {
          const [from = "", to = ""] = pair.split(">");
          return retained.has(from) && retained.has(to);
        });
        const after = closure(nodes, kept);
        bridged.record(
          fixture.id,
          isAcyclic(nodes, kept) &&
            expected.every((pair) => after.has(pair)) &&
            after.size === expected.length,
          "removing " + removed + " changed the remaining orderings",
        );
      }

      // Labelled orderings only apply to the recorded plan, whose lesson keys match.
      if (
        fixture.prerequisites.every(
          ([x, y]) => keys.includes(x) && keys.includes(y),
        )
      ) {
        const golden = closure(
          keys,
          fixture.prerequisites.map(([from, to]) => ({ from, to })),
        );
        for (const [from, to] of fixture.prerequisites) {
          goldenPairs++;
          if (full.has(from + ">" + to)) goldenKept++;
          else
            findings.push({
              fixture: fixture.id,
              check: "ordering recall",
              message: "lost " + from + ">" + to,
            });
        }
        for (const e of edges) {
          predicted++;
          if (golden.has(e.from + ">" + e.to)) consistent++;
          else
            findings.push({
              fixture: fixture.id,
              check: "ordering precision",
              message: "unlabelled " + e.from + ">" + e.to,
            });
        }
      }

      for (const [name, expectation, mutate] of mutations(fixture.plan)) {
        let outcome: "repaired" | "rejected" | "accepted with a defect";
        try {
          const repaired = repair(mutate(fixture.plan));
          const nodes = keysOf(repaired.plan);
          const clean =
            isAcyclic(nodes, repaired.edges) &&
            repaired.edges.every(
              (e) =>
                e.from !== e.to &&
                nodes.includes(e.from) &&
                nodes.includes(e.to),
            );
          outcome = clean ? "repaired" : "accepted with a defect";
        } catch {
          outcome = "rejected";
        }
        guards.record(
          fixture.id,
          outcome === expectation,
          name + ": expected " + expectation + ", got " + outcome,
        );
      }
    }
    return {
      suite: "dag",
      description: this.description,
      metrics: [
        metric(
          "plan accepted by schema and repair",
          accepted.value,
          exactly(1),
        ),
        metric("acyclic after repair", acyclic.value, exactly(1)),
        metric("transitively reduced", reduced.value, exactly(1)),
        metric(
          "orderings kept after lesson removal",
          bridged.value,
          exactly(1),
        ),
        metric(
          "malformed plans repaired or rejected",
          guards.value,
          exactly(1),
        ),
        metric(
          "labelled ordering recall",
          rate(goldenKept, goldenPairs),
          atLeast(0.9),
        ),
        metric(
          "labelled ordering precision",
          rate(consistent, predicted),
          atLeast(0.75),
        ),
        metric(
          "edges pointing to an earlier module",
          rate(backward, edgesTotal),
          atMost(0.1),
        ),
        metric(
          "raw model edges on a cycle (repaired)",
          rate(rawCyclic, rawEdges),
          undefined,
          String(rawCyclic) + " of " + String(rawEdges),
        ),
      ],
      findings,
      notes: [],
    };
  },
};
