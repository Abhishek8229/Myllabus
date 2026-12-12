// Tests for the eval harness itself: every scorer must fail when the property it measures is
// broken, not only pass on the committed fixtures.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fixtureQuiz, quizSchema, verifyQuiz } from "@myllabus/ai";
import type { Fixture } from "../src/fixtures.ts";
import { fixtureDirectory, loadFixtures } from "../src/fixtures.ts";
import {
  closure,
  cyclicEdges,
  isAcyclic,
  redundantEdges,
} from "../src/graph.ts";
import { suitePassed } from "../src/metrics.ts";
import type { Model } from "../src/models.ts";
import { liveRequirements, offlineModel } from "../src/models.ts";
import { assemble, defects, violations } from "../src/suites/attribution.ts";
import { dagSuite } from "../src/suites/dag.ts";
import { suites } from "../src/suites/index.ts";
import { priorKnowledgeSuite } from "../src/suites/prior-knowledge.ts";
import {
  grounded,
  guard,
  guardDefects,
  quizGroundingSuite,
} from "../src/suites/quiz-grounding.ts";
import { oracleAnswer, support } from "../src/text.ts";

const fixtures = loadFixtures();
const first = fixtures[0];
if (!first) throw new Error("No eval fixtures");
const recordedAssembly = (f: Fixture) =>
  assemble(
    f,
    Object.entries(f.selection).map(([lessonKey, candidateId]) => ({
      lessonKey,
      candidateId,
    })),
  ).lessons;

describe("fixtures", () => {
  it("covers several domains and every source type", () => {
    expect(new Set(fixtures.map((f) => f.domain)).size).toBeGreaterThanOrEqual(
      5,
    );
    expect(
      new Set(fixtures.flatMap((f) => f.candidates.map((c) => c.type))),
    ).toEqual(new Set(["WEB_ARTICLE", "YOUTUBE_VIDEO", "GITHUB_README"]));
    expect(
      fixtures.some((f) => f.learners.some((l) => l.known.length === 0)),
    ).toBe(true);
  });

  it("rejects a fixture that selects a source no provider returned", () => {
    const dir = mkdtempSync(join(tmpdir(), "myllabus-evals-"));
    const raw = JSON.parse(
      readFileSync(resolve(fixtureDirectory, first.id + ".json"), "utf8"),
    ) as { selection: Record<string, string> };
    const [lesson] = Object.keys(raw.selection);
    if (lesson) raw.selection[lesson] = "invented-candidate";
    writeFileSync(join(dir, first.id + ".json"), JSON.stringify(raw));
    expect(() => loadFixtures(undefined, dir)).toThrow(/unknown candidate/);
    expect(() => loadFixtures(["missing-fixture"])).toThrow(/Unknown fixture/);
  });
});

describe("graph helpers", () => {
  const nodes = ["a", "b", "c", "d"];
  it("detects cycles, redundancy and reachability", () => {
    const chain = [
      { from: "a", to: "b" },
      { from: "b", to: "c" },
    ];
    expect(isAcyclic(nodes, chain)).toBe(true);
    expect(isAcyclic(nodes, [...chain, { from: "c", to: "a" }])).toBe(false);
    expect(
      cyclicEdges(nodes, [
        ...chain,
        { from: "c", to: "a" },
        { from: "c", to: "d" },
      ]),
    ).toBe(3);
    expect(redundantEdges(nodes, [...chain, { from: "a", to: "c" }])).toEqual([
      { from: "a", to: "c" },
    ]);
    expect([...closure(nodes, chain)].sort()).toEqual(["a>b", "a>c", "b>c"]);
  });
});

describe("quiz oracle", () => {
  it("answers from evidence and refuses to guess on a tie", () => {
    const evidence =
      "A hash join builds an in-memory hash table from the smaller input";
    expect(support("an in-memory hash table", evidence)).toBe(1);
    expect(support("a sorted copy", evidence)).toBe(0);
    expect(
      oracleAnswer(
        [
          { id: "a", text: "A sorted copy of both inputs" },
          { id: "b", text: "An in-memory hash table" },
        ],
        evidence,
      )?.id,
    ).toBe("b");
    expect(
      oracleAnswer(
        [
          { id: "a", text: "hash" },
          { id: "b", text: "table" },
        ],
        evidence,
      ),
    ).toBeNull();
  });

  it("flags a swapped answer key that the production verifier accepts", () => {
    const quiz = first.recordedQuiz.quiz;
    const source =
      first.candidates.find(
        (c) => c.id === first.selection[first.recordedQuiz.lesson],
      )?.text ?? "";
    const question = quiz.questions[0];
    if (!question) throw new Error("Missing question");
    const wrong =
      question.choices.find((c) => c.id !== question.correctChoiceId)?.id ?? "";
    const swapped = {
      ...quiz,
      questions: quiz.questions.map((q, i) =>
        i ? q : { ...q, correctChoiceId: wrong },
      ),
    };
    expect(() => verifyQuiz(quizSchema.parse(swapped), source)).not.toThrow();
    expect(grounded(question).ok).toBe(true);
    expect(grounded({ ...question, correctChoiceId: wrong }).ok).toBe(false);
  });

  it("rejects every seeded guard defect and accepts the fixture generator's quiz", () => {
    const source =
      "Row locks coordinate writers. Conflicting writes wait. Transactions release locks on commit. Deadlocks require a retry. Lock ordering reduces contention.";
    const quiz = quizSchema.parse(fixtureQuiz(source));
    expect(guard(quiz, source)).toBeNull();
    for (const [name, apply] of guardDefects)
      expect(guard(apply(structuredClone(quiz)), source), name).not.toBeNull();
  });
});

describe("attribution checks", () => {
  it("names the violated invariant for each seeded defect", () => {
    const expected: Record<string, string> = {
      "invented link": "verified link",
      "http downgrade": "link validity",
      "private network host": "link validity",
      "cloud metadata host": "link validity",
      "loopback host": "link validity",
      "script URL": "link validity",
      "mismatched video id": "provider shape",
      "malformed repository": "provider shape",
      "source from another module": "provenance",
      "duplicate source": "unique source",
      "link in summary": "generated text has no links",
      "markdown link in summary": "generated text has no links",
      "missing video author": "attribution",
      "article pointing at a video": "provider shape",
    };
    expect(Object.keys(expected).sort()).toEqual(
      defects.map(([name]) => name).sort(),
    );
    for (const fixture of fixtures) {
      const baseline = recordedAssembly(fixture);
      expect(violations(fixture, baseline)).toEqual([]);
      for (const [name, apply] of defects) {
        const mutated = structuredClone(baseline);
        apply(mutated, fixture);
        if (JSON.stringify(mutated) === JSON.stringify(baseline)) continue;
        expect(
          violations(fixture, mutated).map(([check]) => check),
          fixture.id + ": " + name,
        ).toContain(expected[name]);
      }
    }
  });

  it("drops ranking matches outside the module's candidates, as the worker does", () => {
    const other = first.candidates.find((c) => c.module === 1);
    const lesson = first.plan.modules[0]?.lessons[0]?.key ?? "";
    const result = assemble(first, [
      { lessonKey: lesson, candidateId: other?.id ?? "" },
      { lessonKey: lesson, candidateId: "unknown:id" },
    ]);
    expect(result).toMatchObject({ lessons: [], valid: 0, proposed: 2 });
  });
});

describe("suites", () => {
  it("pass every gate offline on the committed fixtures", async () => {
    for (const suite of suites) {
      const result = await suite.run(fixtures, offlineModel);
      expect(
        result.metrics.filter((m) => !m.passed).map((m) => m.name),
        suite.name,
      ).toEqual([]);
    }
  });

  it("fail the DAG suite when a model plan contains a link", async () => {
    const leaky: Model = {
      ...offlineModel,
      plan: (f) =>
        Promise.resolve({ ...f.plan, summary: "Start at https://example.org" }),
    };
    const result = await dagSuite.run([first], leaky);
    expect(suitePassed(result)).toBe(false);
    expect(
      result.metrics.find((m) => m.name.startsWith("plan accepted"))?.value,
    ).toBe(0);
  });

  it("fail the prior-knowledge suite when embeddings cannot separate lessons", async () => {
    const constant: Model = {
      ...offlineModel,
      embed: (texts) => Promise.resolve(texts.map(() => [1, 0, 0])),
    };
    const result = await priorKnowledgeSuite.run(fixtures, constant);
    expect(
      result.metrics.find((m) => m.name === "skip precision")?.passed,
    ).toBe(false);
    expect(
      result.metrics.find((m) => m.name.startsWith("learners without"))?.passed,
    ).toBe(false);
  });

  it("fail the quiz suite when a model returns an ungrounded quiz", async () => {
    const wrong: Model = {
      ...offlineModel,
      quizzes: (f) =>
        Promise.resolve([
          {
            lesson: f.recordedQuiz.lesson,
            origin: "live",
            quiz: { error: "INVALID_QUIZ_EVIDENCE" },
            source: "",
          },
        ]),
    };
    expect(suitePassed(await quizGroundingSuite.run([first], wrong))).toBe(
      false,
    );
  });
});

describe("live mode", () => {
  // The variables the manual live-evals CI job provides (.github/workflows/ci.yml).
  const liveEnv = {
    GENERATION_MODE: "live",
    DATABASE_URL: "postgresql://myllabus:myllabus@localhost:5432/myllabus",
    REDIS_URL: "redis://localhost:6379",
    LLM_PROVIDER: "openai",
    EMBEDDING_PROVIDER: "openai",
    LLM_MODEL_FAST: "fast-model",
    LLM_MODEL_SMART: "smart-model",
    EMBEDDING_MODEL: "text-embedding-3-small",
    OPENAI_API_KEY: "sk-test",
    MODEL_PRICES_JSON: JSON.stringify({
      "openai/fast-model": { input: 0.1, output: 0.4 },
      "openai/smart-model": { input: 1, output: 4 },
      "openai/text-embedding-3-small": { input: 0.02, output: 0 },
    }),
  } as const;
  const stubLive = () => {
    for (const [name, value] of Object.entries(liveEnv))
      vi.stubEnv(name, value);
  };

  it("lists missing prerequisites instead of calling providers", () => {
    vi.stubEnv("GENERATION_MODE", "fixture");
    vi.stubEnv("LLM_MODEL_FAST", "");
    vi.stubEnv("DATABASE_URL", undefined);
    try {
      expect(liveRequirements()).toEqual(
        expect.arrayContaining(["GENERATION_MODE=live", "LLM_MODEL_FAST"]),
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("is ready to run with the database, Redis, models and prices the CI job supplies", () => {
    stubLive();
    try {
      expect(liveRequirements()).toEqual([]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("requires REDIS_URL, because live calls pass the shared provider caps", () => {
    stubLive();
    vi.stubEnv("REDIS_URL", undefined);
    try {
      expect(liveRequirements()).toEqual([
        "REDIS_URL (live model calls pass the shared provider caps)",
      ]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("provisions Valkey and REDIS_URL in the manual live-evals CI job", () => {
    const workflow = readFileSync(
      resolve(import.meta.dirname, "../../.github/workflows/ci.yml"),
      "utf8",
    ).replace(/\r\n/g, "\n");
    const job = /\n {2}live-evals:\n([\s\S]*?)(?=\n {2}[a-z][\w-]*:\n|$)/.exec(
      workflow,
    )?.[1];
    expect(job).toBeDefined();
    const services = /\n {4}services:\n([\s\S]*?)\n {4}env:\n/.exec(
      job ?? "",
    )?.[1];
    // The image may carry a pinned digest (valkey/valkey:8@sha256:...).
    expect(services).toMatch(
      /\n {6}valkey:\n {8}image: valkey\/valkey:8(@sha256:[0-9a-f]{64})?\n/,
    );
    expect(services).toMatch(/- 6379:6379/);
    expect(job).toMatch(/\n {6}REDIS_URL: redis:\/\/localhost:6379\n/);
    expect(job).toMatch(/pnpm evals --live/);
  });
});

describe("command line", () => {
  const cli = resolve(import.meta.dirname, "../src/run.ts");
  const run = (args: string[]) => {
    try {
      return {
        code: 0,
        out: execFileSync(process.execPath, [cli, ...args], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
        }),
      };
    } catch (error) {
      const failed = error as {
        status: number;
        stdout: string;
        stderr: string;
      };
      return { code: failed.status, out: failed.stdout + failed.stderr };
    }
  };

  it("runs a filtered offline suite and rejects unknown options", () => {
    const ok = run(["--suite", "dag", "--fixture", "music-theory"]);
    expect(ok.code).toBe(0);
    expect(ok.out).toContain("PASS dag");
    expect(ok.out).not.toContain("attribution");
    expect(run(["--suite", "unknown"]).code).toBe(2);
    expect(run(["--quizzes", "0"]).code).toBe(2);
  }, 60_000);
});
