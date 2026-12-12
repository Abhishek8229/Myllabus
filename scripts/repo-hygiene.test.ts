// Repository hygiene: one copy of the vendored agent skills with their license notices, no
// generated artifacts in git, and GitHub Actions workflows that follow AGENTS.md section 11.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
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
const read = (file: string) =>
  readFileSync(resolve(root, file), "utf8").replace(/\r\n/g, "\n");
const workflows = tracked.filter((f) =>
  /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f),
);

describe("repository hygiene", () => {
  it("tracks no Python bytecode, coverage data or __pycache__ directories", () => {
    expect(
      tracked.filter(
        (f) =>
          f.endsWith(".pyc") ||
          f.includes("__pycache__/") ||
          f.split("/").pop() === ".coverage",
      ),
    ).toEqual([]);
  });

  it("keeps .agents/skills as the only vendored skills tree", () => {
    expect(tracked.filter((f) => f.startsWith(".kiro/skills/"))).toEqual([]);
    expect(tracked.some((f) => f.startsWith(".agents/skills/"))).toBe(true);
  });

  it("keeps a license notice for every vendored skill", () => {
    const notices = read("THIRD_PARTY_NOTICES.md");
    const skills = new Set(
      tracked
        .filter((f) => f.startsWith(".agents/skills/"))
        .map((f) => f.split("/")[2] ?? ""),
    );
    const missing = [...skills].filter(
      (skill) =>
        !notices.includes("`" + skill + "`") &&
        !tracked.some((f) =>
          new RegExp(`^\\.agents/skills/${skill}/LICEN[CS]E`, "i").test(f),
        ),
    );
    expect(missing).toEqual([]);
  });

  it("finds the GitHub Actions workflows", () => {
    expect(workflows).toContain(".github/workflows/ci.yml");
  });

  it("pins every action to a full commit SHA", () => {
    const unpinned = workflows.flatMap((file) =>
      [...read(file).matchAll(/^\s*(?:-\s*)?uses:\s*["']?([^\s"'#]+)/gm)]
        .map((match) => match[1] ?? "")
        .filter(
          (ref) => !ref.startsWith("./") && !/^[^@\s]+@[0-9a-f]{40}$/.test(ref),
        )
        .map((ref) => `${file}: ${ref}`),
    );
    expect(unpinned).toEqual([]);
  });

  it("pins every service and container image by digest", () => {
    const unpinned = workflows.flatMap((file) =>
      [...read(file).matchAll(/^\s*image:\s*["']?([^\s"'#]+)/gm)]
        .map((match) => match[1] ?? "")
        .filter((image) => !/@sha256:[0-9a-f]{64}$/.test(image))
        .map((image) => `${file}: ${image}`),
    );
    expect(unpinned).toEqual([]);
  });

  it("declares top-level token permissions in every workflow", () => {
    expect(
      workflows.filter((file) => !/^permissions:/m.test(read(file))),
    ).toEqual([]);
  });
});
