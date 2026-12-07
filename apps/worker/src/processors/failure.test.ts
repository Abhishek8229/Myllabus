import { UnrecoverableError } from "bullmq";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { withDependency } from "@myllabus/config";
import {
  BudgetExceeded,
  CurriculumContextLimit,
  ModelOutputTruncated,
  ModelRequestError,
  ModelTimeoutError,
  ProviderCapExceeded,
} from "@myllabus/ai";
import {
  ProviderError,
  ProviderExhausted,
  ReferenceUnavailable,
} from "@myllabus/ingest";
import {
  classifyFailure,
  dependencyDiagnostic,
  outputIssues,
} from "./failure.ts";

describe("worker failure handling", () => {
  it("keeps the same HTTP status distinct for model and embedding failures", async () => {
    const llm = new ModelRequestError(402, 60000);
    const embedding = new ModelRequestError(402, 60000);
    await expect(
      withDependency("embeddings", () => {
        throw embedding;
      }),
    ).rejects.toBe(embedding);
    expect(dependencyDiagnostic(llm)).toEqual({
      service: "llm",
      code: "HTTP 402",
    });
    expect(dependencyDiagnostic(embedding)).toEqual({
      service: "embeddings",
      code: "HTTP 402",
    });
    expect(dependencyDiagnostic(new ModelTimeoutError())).toEqual({
      service: "llm",
      code: "HTTP 408",
    });
  });

  it("keeps the underlying fetcher, HTTP status and timeout through fallbacks", async () => {
    const jina = new ProviderError(429, 5000, 403);
    await expect(
      withDependency("firecrawl", () =>
        withDependency("jina", () => {
          throw jina;
        }),
      ),
    ).rejects.toBe(jina);
    const skipped = new ReferenceUnavailable(429, { cause: jina });
    expect(dependencyDiagnostic(skipped)).toEqual({
      service: "jina",
      code: "HTTP 403",
    });
    expect(
      dependencyDiagnostic(
        new ReferenceUnavailable(502, {
          cause: new DOMException("secret", "TimeoutError"),
        }),
        "arxiv",
      ),
    ).toEqual({ service: "arxiv", code: "HTTP 408" });
  });

  it("reports database and queue error codes without copying exception messages", async () => {
    const db = Object.assign(new Error("postgres://secret@database"), {
      name: "PrismaClientKnownRequestError",
      code: "P1001",
    });
    const queue = new Error("redis://secret@queue");
    await expect(
      withDependency("queue", () => {
        throw queue;
      }),
    ).rejects.toBe(queue);
    const redis = Object.assign(new Error("NOAUTH secret"), {
      name: "ReplyError",
    });
    expect(dependencyDiagnostic(db)).toEqual({
      service: "postgres",
      code: "P1001",
    });
    expect(dependencyDiagnostic(queue)).toEqual({
      service: "queue",
      code: "QUEUE_ERROR",
    });
    expect(dependencyDiagnostic(redis)).toEqual({
      service: "redis",
      code: "NOAUTH",
    });
  });

  it("fails an oversized curriculum pass at once instead of retrying it five times", () => {
    // The stalled Deep Mastery build: each retry replayed the cached passes and hit the same bound.
    expect(classifyFailure(new CurriculumContextLimit(109718), true)).toEqual({
      action: "fail",
      reason: "CURRICULUM_CONTEXT_LIMIT",
      permanent: true,
      courseCode: "SYLLABUS_CONTEXT_LIMIT",
    });
  });

  it("names an answer cut off at the output cap in the log and on the failure card", () => {
    // Request 01a24cc7 failed five times as "Provider, validation or storage failure" with no
    // diagnostic, because the SDK's missing-answer error was not recognized.
    expect(classifyFailure(new ModelOutputTruncated(), true)).toEqual({
      action: "fail",
      reason: "MODEL_OUTPUT_TRUNCATED",
      permanent: false,
      courseCode: "GENERATION_FAILED",
    });
    expect(dependencyDiagnostic(new ModelOutputTruncated())).toEqual({
      service: "llm",
      code: "MODEL_OUTPUT_TRUNCATED",
    });
    const missing = Object.assign(new Error("No output generated."), {
      name: "AI_NoOutputGeneratedError",
    });
    expect(classifyFailure(missing, true)).toMatchObject({
      reason: "MODEL_OUTPUT_INVALID",
      permanent: false,
    });
    expect(dependencyDiagnostic(missing, "llm")).toEqual({
      service: "llm",
      code: "INVALID_PROVIDER_RESPONSE",
    });
  });

  it("retries a model timeout and names it in the log", () => {
    expect(classifyFailure(new ModelTimeoutError(), true)).toMatchObject({
      action: "fail",
      reason: "MODEL_TIMEOUT",
      permanent: false,
      courseCode: "GENERATION_FAILED",
    });
  });

  it("retries off-schema model output and unknown errors without leaking their messages", () => {
    const zod = z.object({ a: z.string() }).safeParse({}).error;
    expect(classifyFailure(zod, true)).toMatchObject({
      reason: "MODEL_OUTPUT_INVALID",
      permanent: false,
    });
    const sdk = Object.assign(new Error("model said: sk-secret"), {
      name: "AI_NoObjectGeneratedError",
    });
    expect(classifyFailure(sdk, true)).toMatchObject({
      reason: "MODEL_OUTPUT_INVALID",
      permanent: false,
    });
    expect(classifyFailure(new Error("token=sk-secret"), true)).toMatchObject({
      reason: "Provider, validation or storage failure",
      permanent: false,
    });
  });

  it("keeps our own unrecoverable codes as the learner-facing code", () => {
    expect(
      classifyFailure(new UnrecoverableError("SYLLABUS_NO_EVIDENCE"), true),
    ).toEqual({
      action: "fail",
      reason: "SYLLABUS_NO_EVIDENCE",
      permanent: true,
      courseCode: "SYLLABUS_NO_EVIDENCE",
    });
  });

  it("treats 4xx as permanent except 408, and waits out 429s and full windows", () => {
    expect(classifyFailure(new ModelRequestError(400, 0), false)).toMatchObject(
      { action: "fail", reason: "HTTP 400", permanent: true },
    );
    expect(classifyFailure(new ProviderError(408), false)).toMatchObject({
      action: "fail",
      permanent: false,
    });
    expect(classifyFailure(new ModelRequestError(429, 900000), true)).toEqual({
      action: "rate-limit",
      reason: "HTTP 429",
      retryMs: 300000,
    });
    expect(
      classifyFailure(new ProviderCapExceeded("llm", "minute", 4000), true),
    ).toMatchObject({ action: "rate-limit", retryMs: 4000 });
    expect(classifyFailure(new BudgetExceeded("daily"), true)).toMatchObject({
      action: "rate-limit",
      retryMs: 60000,
    });
    expect(classifyFailure(new BudgetExceeded("job"), true)).toMatchObject({
      action: "fail",
      permanent: true,
    });
  });

  it("skips a child's source on a spent daily cap but lets the parent wait", () => {
    const daily = new ProviderCapExceeded("youtube", "pacific-day", 3600000);
    expect(classifyFailure(daily, false)).toEqual({
      action: "skip",
      reason: "PROVIDER_EXHAUSTED",
    });
    expect(
      classifyFailure(new ProviderExhausted("github", 1000), false).action,
    ).toBe("skip");
    expect(classifyFailure(daily, true).action).toBe("rate-limit");
  });

  it("logs where model output broke its schema without the output text", () => {
    const parsed = z
      .strictObject({
        issues: z.array(z.strictObject({ target: z.string().min(1) })),
      })
      .safeParse({ issues: [{ target: "" }], secret: "learner text" });
    expect(parsed.success).toBe(false);
    const issues = outputIssues(parsed.error);
    expect(issues).toEqual(
      expect.arrayContaining([
        "issues.0.target:too_small",
        ":unrecognized_keys",
      ]),
    );
    expect(JSON.stringify(issues)).not.toContain("learner text");
    expect(outputIssues(new Error("MODEL_OUTPUT_LINK"))).toBeUndefined();
    // An answer with no JSON at all is reported without its text.
    const prose = Object.assign(new Error("model said: learner text"), {
      name: "AI_NoObjectGeneratedError",
    });
    expect(outputIssues(prose)).toEqual([":invalid_json"]);
  });
});
