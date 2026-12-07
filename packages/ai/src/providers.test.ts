import { NoOutputGeneratedError } from "ai";
import { describe, expect, it } from "vitest";
import type { GenerationConfig } from "@myllabus/config";
import { structuredAnswer } from "./gateway.ts";
import { ModelOutputTruncated } from "./provider-error.ts";
import { structuredOutputProviderOptions } from "./providers.ts";

const wiro = {
  LLM_PROVIDER: "openai-compatible",
  OPENAI_COMPATIBLE_BASE_URL: "https://llm.wiro.ai/v1",
} as GenerationConfig;

describe("structured output provider options", () => {
  it("disables Wiro DeepSeek reasoning for every call, the SMART planner included", () => {
    // Request 01a24cc7: five COURSE_PLAN design passes each spent the whole 6,000-token cap.
    for (const model of ["deepseek/v4-1-flash", "deepseek/v4-1-flash-economy"])
      expect(structuredOutputProviderOptions(wiro, model)).toEqual({
        compatible: { reasoning: { enabled: false } },
      });
  });

  it("leaves other models and hosts unchanged", () => {
    expect(
      structuredOutputProviderOptions(wiro, "google/gemini-3.5-flash"),
    ).toBeUndefined();
    expect(
      structuredOutputProviderOptions(
        { ...wiro, OPENAI_COMPATIBLE_BASE_URL: "http://localhost:11434/v1" },
        "deepseek/v4-1-flash",
      ),
    ).toBeUndefined();
    expect(
      structuredOutputProviderOptions(
        { ...wiro, LLM_PROVIDER: "openai" },
        "deepseek/v4-1-flash",
      ),
    ).toBeUndefined();
  });
});

describe("structured answer", () => {
  const result = (finishReason: string, output?: unknown) => ({
    finishReason,
    get output(): unknown {
      if (output === undefined) throw new NoOutputGeneratedError();
      return output;
    },
  });

  it("names an empty answer at the output cap as a truncation", () => {
    expect(() => structuredAnswer(result("length"))).toThrow(
      ModelOutputTruncated,
    );
  });

  it("returns a finished answer and keeps other missing-answer errors", () => {
    expect(structuredAnswer(result("stop", { ok: true }))).toEqual({
      ok: true,
    });
    expect(() => structuredAnswer(result("content-filter"))).toThrow(
      NoOutputGeneratedError,
    );
  });
});
