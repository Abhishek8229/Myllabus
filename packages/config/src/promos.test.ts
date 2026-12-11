import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { promoConfig } from "./promos.ts";

const lifetimeVariables = [
  "PROMO_CODE_DEVELOPER",
  "PROMO_CODE_TESTER",
  "PROMO_CODE_RECRUITER",
] as const;

/** `NAME=value` assignments in the committed template, ignoring comments. */
function templateValues() {
  const template = readFileSync(
    resolve(import.meta.dirname, "../../../.env.example"),
    "utf8",
  );
  const values = new Map<string, string>();
  for (const line of template.split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line);
    if (match?.[1]) values.set(match[1], match[2] ?? "");
  }
  return values;
}

describe(".env.example promo codes", () => {
  it("ships no usable promo code", () => {
    const values = templateValues();
    for (const name of [...lifetimeVariables, "PROMO_CODES"]) {
      expect(values.has(name), name + " is documented").toBe(true);
      expect(values.get(name), name + " is empty").toBe("");
    }
  });
});

describe("runtime lifetime promo codes", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("keeps codes configured in the runtime environment, including production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PROMO_CODE_DEVELOPER", "private-dev-code");
    vi.stubEnv("PROMO_CODE_TESTER", "private-tester-code");
    vi.stubEnv("PROMO_CODE_RECRUITER", "private-recruiter-code");
    expect(promoConfig()).toEqual({
      PROMO_CODE_DEVELOPER: "private-dev-code",
      PROMO_CODE_TESTER: "private-tester-code",
      PROMO_CODE_RECRUITER: "private-recruiter-code",
    });
  });

  it("disables every pack when the variables are empty, as in the template", () => {
    for (const name of lifetimeVariables) vi.stubEnv(name, "");
    expect(promoConfig()).toEqual({
      PROMO_CODE_DEVELOPER: "",
      PROMO_CODE_TESTER: "",
      PROMO_CODE_RECRUITER: "",
    });
  });
});
