export interface Gate {
  op: ">=" | "<=" | "==";
  threshold: number;
}

export interface Metric {
  name: string;
  /** Null when the metric does not apply, for example precision with no predictions. */
  value: number | null;
  gate?: Gate;
  passed: boolean;
  detail?: string;
}

export interface Finding {
  fixture: string;
  check: string;
  message: string;
}

export interface SuiteResult {
  suite: string;
  description: string;
  metrics: Metric[];
  /** Individual failures behind any metric below 100%, for debugging. */
  findings: Finding[];
  /** Extra tables, such as a threshold sweep. */
  notes: string[];
}

export function metric(
  name: string,
  value: number | null,
  gate?: Gate,
  detail?: string,
): Metric {
  const passed =
    !gate ||
    (value !== null &&
      (gate.op === ">="
        ? value >= gate.threshold - 1e-9
        : gate.op === "<="
          ? value <= gate.threshold + 1e-9
          : Math.abs(value - gate.threshold) < 1e-9));
  return {
    name,
    value,
    ...(gate ? { gate } : {}),
    passed,
    ...(detail ? { detail } : {}),
  };
}

export const atLeast = (threshold: number): Gate => ({ op: ">=", threshold });
export const atMost = (threshold: number): Gate => ({ op: "<=", threshold });
export const exactly = (threshold: number): Gate => ({ op: "==", threshold });

/** Successes over total; null when nothing was measured. */
export function rate(successes: number, total: number) {
  return total === 0 ? null : successes / total;
}

/** A counter that records each failed check as a finding. */
export class Tally {
  passed = 0;
  total = 0;
  private readonly findings: Finding[];
  private readonly check: string;
  constructor(findings: Finding[], check: string) {
    this.findings = findings;
    this.check = check;
  }
  record(fixture: string, ok: boolean, message: string) {
    this.total++;
    if (ok) this.passed++;
    else this.findings.push({ fixture, check: this.check, message });
    return ok;
  }
  get value() {
    return rate(this.passed, this.total);
  }
}

export function suitePassed(result: SuiteResult) {
  return result.metrics.every((m) => m.passed);
}
