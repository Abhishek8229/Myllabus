import { describe, expect, it } from "vitest";
import { trimEndOf } from "./text.ts";

describe("trimEndOf", () => {
  it("removes the trailing run of whitespace and the given characters", () => {
    expect(trimEndOf("Explain joins. . \t", ".")).toBe("Explain joins");
    expect(trimEndOf("Explain joins", ".")).toBe("Explain joins");
    expect(trimEndOf("...", ".")).toBe("");
    expect(trimEndOf("", ".")).toBe("");
    expect(trimEndOf("Complete DSA!!! \t", "!?.,;:")).toBe("Complete DSA");
    expect(trimEndOf("C++?!", "!?.,;:")).toBe("C++");
    expect(trimEndOf("Rust; ,:\u3000", "!?.,;:")).toBe("Rust");
  });

  it("keeps whitespace and characters before the last other character", () => {
    expect(trimEndOf("x\t y", ".")).toBe("x\t y");
    expect(trimEndOf("a-b", "!?.,;:")).toBe("a-b");
    expect(trimEndOf("Node.js", ".")).toBe("Node.js");
  });

  // An unanchored `[.\s]+$` rescans the run from every position when another character ends the
  // text (CodeQL js/polynomial-redos): seconds at this size, against milliseconds here.
  it("stays linear when a long run is not at the end", () => {
    const text = "x" + "\t".repeat(300_000) + "y";
    const start = performance.now();
    expect(trimEndOf(text, ".")).toBe(text);
    expect(trimEndOf(text + ". \t", ".")).toBe(text);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
