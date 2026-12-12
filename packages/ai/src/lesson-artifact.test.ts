import { describe, expect, it } from "vitest";
import { evidencePassages, splitPassages } from "./lesson-artifact.ts";

/** Wall time of `fn` in milliseconds. */
function elapsedMs(fn: () => unknown) {
  const start = performance.now();
  fn();
  return performance.now() - start;
}

describe("splitPassages", () => {
  it("splits at line breaks and at whitespace after a sentence end", () => {
    expect(splitPassages("One. Two!\tThree?  Four\r\nFive\nSix")).toEqual([
      "One.",
      "Two!",
      "Three?",
      "Four",
      "Five",
      "Six",
    ]);
    expect(splitPassages("Node.js runs JavaScript")).toEqual([
      "Node.js runs JavaScript",
    ]);
    expect(splitPassages("")).toEqual([""]);
  });

  it("cuts out Markdown links, from the first [ to the first ] and )", () => {
    expect(splitPassages("Read [the docs](https://x.test/a) first.")).toEqual([
      "Read ",
      " first.",
    ]);
    // A README badge: the image link is cut out from its outer "[".
    expect(
      splitPassages(
        "Build [![CI](https://ci.test/badge.svg)](https://ci.test) passing.",
      ),
    ).toEqual(["Build ", "](https://ci.test) passing."]);
    expect(splitPassages("An [unclosed [link] stays (whole)")).toEqual([
      "An [unclosed [link] stays (whole)",
    ]);
    expect(splitPassages("[a](b\nc)")).toEqual(["[a](b", "c)"]);
  });

  // The previous split expression rescanned the text from every "[" (CodeQL
  // js/polynomial-redos): seconds at this size, against milliseconds for the shared scans.
  it("stays linear on unclosed brackets and link openings", () => {
    const brackets = "[".repeat(300_000);
    const openings = "[](".repeat(100_000);
    expect(elapsedMs(() => splitPassages(brackets))).toBeLessThan(1000);
    expect(elapsedMs(() => splitPassages(openings))).toBeLessThan(1000);
    expect(splitPassages(brackets)).toEqual([brackets]);
    expect(splitPassages(openings)).toEqual([openings]);
  });
});

describe("evidencePassages", () => {
  it("keeps link-free passages of three or more words, verbatim", () => {
    const source =
      "Build [![CI](https://ci.test/badge.svg)](https://ci.test) passing.\nRow locks coordinate concurrent writers. See [docs](https://x.test).";
    const passages = evidencePassages(source);
    expect(passages).toEqual(["Row locks coordinate concurrent writers."]);
    for (const passage of passages) expect(source).toContain(passage);
  });
});
