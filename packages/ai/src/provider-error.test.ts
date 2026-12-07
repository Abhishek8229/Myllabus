import { APICallError, NoObjectGeneratedError } from "ai";
import { describe, expect, it } from "vitest";
import {
  ModelOutputTruncated,
  ModelRequestError,
  ModelTimeoutError,
  modelError,
  providerNote,
} from "./provider-error.ts";

describe("model error mapping", () => {
  it("turns a per-call timeout into a transient MODEL_TIMEOUT error", () => {
    const failure = modelError(
      new DOMException("signal timed out", "TimeoutError"),
    );
    expect(failure).toBeInstanceOf(ModelTimeoutError);
    expect(failure).toBeInstanceOf(ModelRequestError);
    expect(failure).toMatchObject({ status: 408, message: "MODEL_TIMEOUT" });
  });

  it("maps an HTTP failure to its status and leaves other errors untouched", () => {
    const http = new APICallError({
      message: "upstream",
      url: "https://models.example.test/v1/chat/completions",
      requestBodyValues: {},
      statusCode: 503,
      responseHeaders: { "retry-after": "7" },
    });
    expect(modelError(http)).toMatchObject({ status: 503, retryMs: 7000 });
    const plain = new Error("CURRICULUM_CONTEXT_LIMIT");
    expect(modelError(plain)).toBe(plain);
    const mapped = new ModelTimeoutError();
    expect(modelError(mapped)).toBe(mapped);
  });

  it("names an answer cut off at the output cap as a truncation", () => {
    // The failed request: every design pass stopped at the 6,000-token cap mid-answer.
    const failed = (finishReason: "length" | "stop") =>
      new NoObjectGeneratedError({
        message: "No object generated: could not parse the response.",
        text: '{"title":"Postgre',
        response: { id: "r", timestamp: new Date(0), modelId: "m" },
        usage: {
          inputTokens: 2556,
          inputTokenDetails: {
            noCacheTokens: undefined,
            cacheReadTokens: undefined,
            cacheWriteTokens: undefined,
          },
          outputTokens: 6000,
          outputTokenDetails: {
            textTokens: undefined,
            reasoningTokens: undefined,
          },
          totalTokens: 8556,
        },
        finishReason,
      });
    const truncated = modelError(failed("length"));
    expect(truncated).toBeInstanceOf(ModelOutputTruncated);
    expect(truncated).toMatchObject({ message: "MODEL_OUTPUT_TRUNCATED" });
    // One oversized answer says nothing about the provider's health.
    expect(providerNote(truncated)).toBeNull();
    const offSchema = failed("stop");
    expect(modelError(offSchema)).toBe(offSchema);
  });

  it("marks the provider failing on account and server errors so the banner names it", () => {
    // A billing lockout (402) is an account problem like 401 and 403, not one bad request.
    for (const status of [401, 402, 403, 500, 503])
      expect(providerNote(new ModelRequestError(status, 60000))).toEqual({
        kind: "error",
        status,
      });
    expect(providerNote(new ModelTimeoutError())).toEqual({
      kind: "error",
      status: 504,
    });
    expect(providerNote(new ModelRequestError(429, 7000))).toEqual({
      kind: "backoff",
      retryMs: 7000,
    });
    for (const status of [400, 404, 408, 422])
      expect(providerNote(new ModelRequestError(status, 60000))).toBeNull();
    expect(providerNote(new Error("MODEL_OUTPUT_LINK"))).toBeNull();
  });
});
