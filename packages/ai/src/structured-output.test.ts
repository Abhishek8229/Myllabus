import { NoObjectGeneratedError } from "ai";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  clipLine,
  clipOverlongProse,
  maxAuditIssues,
  salvageAudit,
} from "./curriculum-planner.ts";
import { jsonFromText, recoveredAnswer } from "./gateway.ts";
import { issueSchema } from "./syllabus.ts";

const auditSchema = z.strictObject({
  issues: z.array(issueSchema).max(maxAuditIssues),
});
const rejected = (text: string) =>
  new NoObjectGeneratedError({
    message: "No object generated: response did not match schema.",
    text,
    response: { id: "r", timestamp: new Date(0), modelId: "m" },
    usage: {
      inputTokens: 4557,
      inputTokenDetails: {
        noCacheTokens: undefined,
        cacheReadTokens: undefined,
        cacheWriteTokens: undefined,
      },
      outputTokens: 446,
      outputTokenDetails: { textTokens: undefined, reasoningTokens: undefined },
      totalTokens: 5003,
    },
    finishReason: "stop",
  });
const issue = {
  code: "COGNITIVE_LOAD",
  target: "read-explain-analyze",
  detail: "Load of 4 interacting ideas for a beginner.",
};

describe("JSON in a model answer", () => {
  it("reads bare, fenced and prose-wrapped JSON", () => {
    const body = JSON.stringify({ issues: [issue] });
    expect(jsonFromText(body)).toEqual({ issues: [issue] });
    expect(jsonFromText("```json\n" + body + "\n```")).toEqual({
      issues: [issue],
    });
    expect(jsonFromText("Here is the audit:\n" + body + "\nDone.")).toEqual({
      issues: [issue],
    });
    expect(jsonFromText("No issues found.")).toBeUndefined();
    expect(jsonFromText("")).toBeUndefined();
  });

  it("reads the first fence, without its json tag or leading whitespace", () => {
    // Text after the fence holds a stray "}", so only the fence itself parses.
    expect(jsonFromText('Answer:\n```json\n{"a":1}\n```\nThen {oops}')).toEqual(
      { a: 1 },
    );
    expect(jsonFromText("```JSON\n[3]\n```")).toEqual([3]);
    expect(jsonFromText("```json\n1\n``` then ```json\n2\n```")).toBe(1);
    // A no-break space is whitespace to the fence, though not to JSON.parse.
    expect(jsonFromText("```\u00a0[1, 2]``` and {")).toEqual([1, 2]);
    expect(jsonFromText('```json\n{"a":1}')).toEqual({ a: 1 });
  });

  // The previous expression backtracked quadratically on a long unclosed fence (CodeQL
  // js/polynomial-redos): seconds at this size, against milliseconds for the indexOf scan.
  it("stays linear on a long unclosed fence", () => {
    const text = "```" + " ".repeat(300_000);
    const start = performance.now();
    expect(jsonFromText(text)).toBeUndefined();
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe("recovering a rejected structured answer", () => {
  it("accepts a fenced answer that is otherwise valid", () => {
    const answer = rejected(
      "```json\n" + JSON.stringify({ issues: [] }) + "\n```",
    );
    expect(recoveredAnswer(answer, auditSchema)).toEqual({ issues: [] });
  });

  it("throws a ZodError naming the path when JSON breaks the schema", () => {
    const answer = rejected(
      JSON.stringify({ issues: [{ ...issue, severity: "high" }] }),
    );
    expect(() => recoveredAnswer(answer, auditSchema)).toThrow(z.ZodError);
  });

  it("rethrows the SDK error when the answer has no JSON at all", () => {
    const answer = rejected("I could not complete the audit.");
    expect(() => recoveredAnswer(answer, auditSchema)).toThrow(answer);
  });
});

describe("salvaging a review answer", () => {
  const salvage = salvageAudit();
  const recover = (value: unknown) =>
    recoveredAnswer(rejected(JSON.stringify(value)), auditSchema, salvage);

  it("clips an over-long detail at a word boundary instead of failing the build", () => {
    const detail = "Topic load is high for a beginner crash course. ".repeat(8);
    const [kept] = recover({ issues: [{ ...issue, detail }] }).issues;
    expect(detail.length).toBeGreaterThan(300);
    expect(kept?.detail.length).toBeLessThanOrEqual(300);
    expect(kept?.detail.endsWith("…")).toBe(true);
    expect(detail.startsWith(kept?.detail.slice(0, -1) ?? "")).toBe(true);
  });

  it("matches codes in any style, drops unknown codes, extra fields and repeated findings", () => {
    expect(
      recover({
        issues: [
          { ...issue, code: "BLOOM_PROGRESSION", severity: "high" },
          { ...issue, code: "duplicate performance", severity: "low" },
          { ...issue, code: "cognitive-load" },
          // The same defect again, as five per-dimension critics used to report it.
          { ...issue, detail: "Same load problem, worded differently." },
        ],
      }).issues,
    ).toEqual([
      { ...issue, code: "DUPLICATE_PERFORMANCE" },
      { ...issue, code: "COGNITIVE_LOAD" },
    ]);
  });

  it("keeps the first issues up to the cap, wraps a bare array and drops unusable items", () => {
    const many = Array.from({ length: 20 }, (_, n) => ({
      ...issue,
      target: "topic-" + String(n),
    }));
    const kept = recover([
      ...many.slice(0, 2),
      { code: "COGNITIVE_LOAD" },
      7,
      ...many.slice(2),
    ]);
    expect(kept.issues).toHaveLength(maxAuditIssues);
    expect(kept.issues.map((i) => i.target)).toEqual(
      many.slice(0, maxAuditIssues).map((i) => i.target),
    );
  });

  it("leaves an answer without an issue list for the strict schema to reject", () => {
    expect(salvage({ result: "pass" })).toEqual({ result: "pass" });
    expect(() => recover({ result: "pass" })).toThrow(z.ZodError);
  });
});

describe("clipping a line", () => {
  it("keeps short text and collapses whitespace", () => {
    expect(clipLine("  a \n b  ")).toBe("a b");
    expect(clipLine("x".repeat(400))).toHaveLength(300);
  });
});

describe("over-long planner prose", () => {
  const schema = z.strictObject({
    id: z.string().regex(/^[a-z0-9-]{1,50}$/),
    summary: z.string().min(1).max(800),
    objectives: z.array(z.string().trim().min(1).max(200)),
  });
  const salvage = clipOverlongProse(schema);

  it("cuts a design summary over its limit instead of failing the pass", () => {
    // Request 01a24d1e lost a job attempt to a summary over 800 characters.
    const summary = "Cache-aside reads populate Redis on a miss. ".repeat(25);
    const fixed = schema.parse(
      salvage({
        id: "design",
        summary,
        objectives: ["Read a plan " + "x ".repeat(120)],
      }),
    );
    expect(summary.length).toBeGreaterThan(800);
    expect(fixed.summary.length).toBeLessThanOrEqual(800);
    expect(fixed.objectives[0]?.length).toBeLessThanOrEqual(200);
  });

  it("leaves an over-long identifier for the schema to reject", () => {
    const value = { id: "x".repeat(60), summary: "ok", objectives: [] };
    expect(schema.safeParse(salvage(value)).success).toBe(false);
    expect(salvage({ id: "ok", summary: "ok", objectives: [] })).toEqual({
      id: "ok",
      summary: "ok",
      objectives: [],
    });
  });
});
