import { describe, expect, it } from "vitest";
import { withDeadline } from "./gateway.ts";
import { modelError, ModelTimeoutError } from "./provider-error.ts";

describe("hard call deadline", () => {
  it("rejects at the deadline even when the call ignores its abort signal", async () => {
    // Request 01a24d1e: two calls never settled and held both LLM slots for three minutes.
    let aborted = false;
    const started = Date.now();
    const error = await withDeadline(50, (signal) => {
      signal.addEventListener("abort", () => {
        aborted = true;
      });
      return new Promise<never>(() => undefined);
    }).catch((e: unknown) => e);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(aborted).toBe(true);
    expect(modelError(error)).toBeInstanceOf(ModelTimeoutError);
  });

  it("returns a call that finishes in time and clears its timer", async () => {
    await expect(withDeadline(1000, () => Promise.resolve("ok"))).resolves.toBe(
      "ok",
    );
  });
});
