import { describe, expect, it } from "vitest";
import { describeError } from "../../lib/errors.ts";
import { bannerCopy } from "./banner-copy.ts";

describe("fallback banner heading", () => {
  it("says high traffic only when a quota or budget is spent", () => {
    expect(bannerCopy(true, "exhausted")).toEqual({
      eyebrow: "High traffic",
      title: "Your build hit a limit",
    });
  });

  it("names a failed build and a failing service without blaming traffic", () => {
    for (const reason of ["failed", "error"] as const) {
      const copy = bannerCopy(true, reason);
      expect(copy.eyebrow).not.toMatch(/traffic/i);
      expect(copy.title).not.toMatch(/limit/i);
    }
    expect(bannerCopy(true, "failed")).toEqual({
      eyebrow: "Build failed",
      title: "Your build stopped",
    });
    expect(bannerCopy(true, "error").eyebrow).toBe("Service problem");
  });

  it("stays on standby while the build is healthy", () => {
    expect(bannerCopy(false, "healthy")).toEqual({
      eyebrow: "Standby",
      title: "If your build hits a limit",
    });
    expect(bannerCopy(false, "failed").eyebrow).toBe("Standby");
  });

  it("explains planning failures instead of reporting an unreachable service", () => {
    expect(describeError("SYLLABUS_CONTEXT_LIMIT", 503).title).toBe(
      "The syllabus got too large to review",
    );
    expect(describeError("SYLLABUS_DUPLICATE_PERFORMANCE", 503).title).toBe(
      "We couldn't finish planning this course",
    );
    expect(describeError("SOMETHING_ELSE", 503).title).toBe(
      "Something on our side failed",
    );
  });
});
