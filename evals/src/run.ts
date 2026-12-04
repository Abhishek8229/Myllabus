// Myllabus quality evals.
//
//   pnpm evals                       offline: recorded fixtures, no network, keys or database
//   pnpm evals --live                live: the configured model and embedding providers
//   pnpm evals --suite dag,quiz-grounding --fixture rust-ownership --json evals-report.json
//
// Exit codes: 0 all gates passed, 1 a gate failed, 2 invalid usage or live prerequisites missing.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { loadFixtures } from "./fixtures.ts";
import type { SuiteResult } from "./metrics.ts";
import type { Model } from "./models.ts";
import { liveModel, liveRequirements, offlineModel } from "./models.ts";
import { buildReport, formatReport } from "./report.ts";
import { suites } from "./suites/index.ts";

const usage = `Usage: pnpm evals [options]

  --live              Call the configured providers instead of replaying recorded outputs.
                      Needs GENERATION_MODE=live, model ids, keys, MODEL_PRICES_JSON, a
                      migrated DATABASE_URL (the usage ledger enforces LLM_DAILY_BUDGET_USD)
                      and REDIS_URL (live model calls pass the shared provider caps).
  --suite <names>     Comma-separated: ${suites.map((s) => s.name).join(", ")}
  --fixture <ids>     Comma-separated fixture ids (default: all files in evals/fixtures)
  --quizzes <n>       Live quizzes generated per fixture (default 2)
  --json <path>       Also write the full report, including every finding, as JSON
  --help              Show this message
`;

function list(value: string | undefined) {
  return value
    ?.split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

async function main() {
  const { values } = parseArgs({
    options: {
      live: { type: "boolean", default: false },
      suite: { type: "string" },
      fixture: { type: "string" },
      quizzes: { type: "string", default: "2" },
      json: { type: "string" },
      help: { type: "boolean", default: false },
    },
    strict: true,
  });
  if (values.help) {
    process.stdout.write(usage);
    return 0;
  }
  const chosen = list(values.suite);
  const unknown =
    chosen?.filter((name) => !suites.some((s) => s.name === name)) ?? [];
  const quizzes = Number(values.quizzes);
  if (
    unknown.length ||
    !Number.isInteger(quizzes) ||
    quizzes < 1 ||
    quizzes > 10
  ) {
    process.stderr.write(
      (unknown.length
        ? "Unknown suite: " + unknown.join(", ") + "\n"
        : "--quizzes must be 1 to 10\n") + usage,
    );
    return 2;
  }
  const fixtures = loadFixtures(list(values.fixture));
  let model: Model = offlineModel;
  let close = () => Promise.resolve();
  if (values.live) {
    // Live runs use the same root .env as the apps. Offline runs ignore it.
    await import("@myllabus/config/local-env");
    const missing = liveRequirements();
    if (missing.length) {
      process.stderr.write(
        "Live evals need:\n" + missing.map((m) => "  - " + m).join("\n") + "\n",
      );
      return 2;
    }
    model = liveModel(quizzes);
    const { closeDatabase } = await import("@myllabus/db");
    const { closeRedis } = await import("@myllabus/core");
    close = async () => {
      await closeDatabase();
      closeRedis();
    };
  }
  const started = new Date();
  const results: SuiteResult[] = [];
  try {
    for (const suite of suites.filter(
      (s) => !chosen || chosen.includes(s.name),
    ))
      results.push(await suite.run(fixtures, model));
  } finally {
    await close();
  }
  const report = buildReport(
    model.mode,
    model.embeddingModel,
    fixtures.map((f) => f.id),
    results,
    started,
  );
  process.stdout.write(formatReport(report));
  if (values.json) {
    const path = resolve(values.json);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(report, null, 2) + "\n");
    process.stdout.write("Report written to " + path + "\n");
  }
  return report.passed ? 0 : 1;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    process.stderr.write(
      (error instanceof Error
        ? (error.stack ?? error.message)
        : String(error)) + "\n",
    );
    process.exitCode = 2;
  },
);
