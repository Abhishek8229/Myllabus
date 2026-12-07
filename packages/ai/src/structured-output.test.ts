import { NoObjectGeneratedError } from "ai";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { jsonFromText, recoveredAnswer } from "./gateway.ts";
import { issueSchema } from "./syllabus.ts";

const auditSchema = z.strictObject({
  issues: z.array(issueSchema).max(12),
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
