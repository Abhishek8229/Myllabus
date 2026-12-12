import { describe, expect, it } from "vitest";
import { rejectLinks } from "./gateway.ts";

/** Wall time of `fn` in milliseconds. */
function elapsedMs(fn: () => unknown) {
  const start = performance.now();
  fn();
  return performance.now() - start;
}
const rejects = (value: unknown) => {
  try {
    rejectLinks(value);
    return false;
  } catch {
    return true;
  }
};

describe("rejectLinks", () => {
  it("rejects every kind of link syntax", () => {
    for (const text of [
      "https://x",
      "HTTP:",
      "svn+ssh://host",
      "x-1://y",
      "C4.2://z",
      "mailto:a@b",
      "JavaScript:void(0)",
      "data:text/html",
      "www.example.org",
      "see [docs](x)",
      "[docs]( x)",
      '<a href="x">',
      "<A class='c' HREF = 'x'",
      "<a  title=t href=x",
    ])
      expect(rejects(text), text).toBe(true);
    expect(rejects({ notes: ["ok", { more: "visit www.x.test" }] })).toBe(true);
  });

  it("accepts text that only resembles a link", () => {
    for (const text of [
      "plain text",
      "1://",
      "-+.://",
      "<a> href=",
      "<ab href=x",
      "href=x",
      "[docs] (x)",
      "[docs]( )",
    ])
      expect(rejects(text), text).toBe(false);
    expect(rejects({ summary: "Joins combine rows." })).toBe(false);
    expect(rejects(undefined)).toBe(false);
  });

  // The previous single expression backtracked quadratically on these inputs (CodeQL
  // js/polynomial-redos): seconds at this size, against milliseconds for the linear checks.
  it("stays linear on long letter runs and repeated anchor openings", () => {
    const letters = "a".repeat(300_000);
    const anchors = "<a ".repeat(100_000);
    expect(elapsedMs(() => rejects(letters))).toBeLessThan(1000);
    expect(elapsedMs(() => rejects(anchors))).toBeLessThan(1000);
    expect(rejects(letters)).toBe(false);
    expect(rejects(anchors)).toBe(false);
    expect(rejects(letters + "://")).toBe(true);
    expect(rejects(anchors + "href=")).toBe(true);
  });
});
