import { describe, expect, it } from "vitest";
import { matchLifetimePromo } from "./balances.ts";

const config = {
  PROMO_CODE_DEVELOPER: "test-developer",
  PROMO_CODE_TESTER: "test-starter",
  PROMO_CODE_RECRUITER: "test-builder",
};

describe("lifetime promo matching", () => {
  it.each([
    ["TEST-DEVELOPER", "developer"],
    ["Test-Starter", "starter"],
    ["test-builder", "builder"],
  ])("matches %s to the %s grant", (code, pack) => {
    const match = matchLifetimePromo(code, config);
    expect(match?.pack).toBe(pack);
    expect(match?.codeHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("rejects unknown codes and disabled grants", () => {
    expect(matchLifetimePromo("unknown", config)).toBeNull();
    expect(
      matchLifetimePromo("", { ...config, PROMO_CODE_DEVELOPER: "" }),
    ).toBeNull();
  });
});
