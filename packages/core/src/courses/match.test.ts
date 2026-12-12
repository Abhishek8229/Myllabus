import { describe, expect, it } from "vitest";
import { titleCoversTopic } from "./match.ts";

describe("titleCoversTopic", () => {
  it("accepts a title that shares most of the topic's meaningful words", () => {
    expect(
      titleCoversTopic(
        "PostgreSQL query tuning",
        "PostgreSQL query performance",
      ),
    ).toBe(true);
    expect(
      titleCoversTopic("Learn Rust ownership", "Rust ownership and borrowing"),
    ).toBe(true);
    expect(titleCoversTopic("web accessibility", "Web Accessibility")).toBe(
      true,
    );
  });

  it("rejects a title that shares only one word of a longer topic", () => {
    expect(
      titleCoversTopic(
        "Rust for embedded systems",
        "Rust ownership and borrowing",
      ),
    ).toBe(false);
    expect(titleCoversTopic("TypeScript generics", "TypeScript basics")).toBe(
      false,
    );
  });

  it("never matches a topic made only of stopwords", () => {
    expect(titleCoversTopic("learn the basics", "Learn the basics")).toBe(
      false,
    );
  });
});
