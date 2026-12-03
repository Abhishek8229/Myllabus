import type { Fixture } from "./fixtures.ts";
import type { SuiteResult } from "./metrics.ts";
import type { Model } from "./models.ts";

export interface Suite {
  name: string;
  description: string;
  run(fixtures: readonly Fixture[], model: Model): Promise<SuiteResult>;
}

/** Runs `check`, returning the thrown message or null when it passes. */
export function rejection(check: () => unknown) {
  try {
    check();
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : "rejected";
  }
}
