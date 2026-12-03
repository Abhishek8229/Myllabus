import type { Metric, SuiteResult } from "./metrics.ts";
import { suitePassed } from "./metrics.ts";

export interface Report {
  mode: "offline" | "live";
  embeddingModel: string;
  startedAt: string;
  durationMs: number;
  fixtures: string[];
  passed: boolean;
  suites: (SuiteResult & { passed: boolean })[];
}

function percent(value: number | null) {
  return value === null ? "n/a" : (value * 100).toFixed(1) + "%";
}

function gate(m: Metric) {
  if (!m.gate) return "info";
  return m.gate.op + " " + (m.gate.threshold * 100).toFixed(0) + "%";
}

/** Plain-text report for terminals and CI logs. */
export function formatReport(report: Report, findingsPerSuite = 10) {
  const lines = [
    "Myllabus evals: " +
      report.mode +
      " mode, " +
      String(report.fixtures.length) +
      " fixtures (" +
      report.fixtures.join(", ") +
      "), embeddings " +
      report.embeddingModel,
    "",
  ];
  for (const suite of report.suites) {
    lines.push(
      (suite.passed ? "PASS " : "FAIL ") +
        suite.suite +
        ": " +
        suite.description,
    );
    const width = Math.max(...suite.metrics.map((m) => m.name.length));
    for (const m of suite.metrics)
      lines.push(
        "  " +
          (m.gate ? (m.passed ? "ok  " : "FAIL") : "    ") +
          " " +
          m.name.padEnd(width) +
          "  " +
          percent(m.value).padStart(6) +
          "  " +
          gate(m).padEnd(7) +
          (m.detail ? "  " + m.detail : ""),
      );
    for (const note of suite.notes) lines.push("  " + note);
    const failed = suite.metrics.some((m) => !m.passed);
    if (failed && suite.findings.length) {
      lines.push("  Findings:");
      for (const f of suite.findings.slice(0, findingsPerSuite))
        lines.push("    [" + f.fixture + "] " + f.check + ": " + f.message);
      if (suite.findings.length > findingsPerSuite)
        lines.push(
          "    ... " +
            String(suite.findings.length - findingsPerSuite) +
            " more in the JSON report",
        );
    }
    lines.push("");
  }
  lines.push(
    (report.passed ? "All gates passed" : "Gates failed") +
      " in " +
      (report.durationMs / 1000).toFixed(1) +
      "s.",
  );
  return lines.join("\n") + "\n";
}

export function buildReport(
  mode: Report["mode"],
  embeddingModel: string,
  fixtures: string[],
  results: SuiteResult[],
  started: Date,
): Report {
  const suites = results.map((r) => ({ ...r, passed: suitePassed(r) }));
  return {
    mode,
    embeddingModel,
    startedAt: started.toISOString(),
    durationMs: Date.now() - started.getTime(),
    fixtures,
    passed: suites.every((s) => s.passed),
    suites,
  };
}
