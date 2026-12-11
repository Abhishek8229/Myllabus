// Keeps vendored agent skills to a single copy and compiled Python out of git.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");
const tracked = execFileSync("git", ["ls-files", "-z"], {
  cwd: root,
  maxBuffer: 1 << 26,
})
  .toString("utf8")
  .split("\0")
  .filter(Boolean);

describe("repository hygiene", () => {
  it("tracks no Python bytecode or __pycache__ directories", () => {
    expect(
      tracked.filter((f) => f.endsWith(".pyc") || f.includes("__pycache__/")),
    ).toEqual([]);
  });

  it("keeps .agents/skills as the only vendored skills tree", () => {
    expect(tracked.filter((f) => f.startsWith(".kiro/skills/"))).toEqual([]);
    expect(tracked.some((f) => f.startsWith(".agents/skills/"))).toBe(true);
  });
});
