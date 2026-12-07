// How a processor error is handled: skipped, rate limited, retried or failed for good. Pure, so
// the rules are unit tested. Reasons are fixed codes and HTTP statuses only, never SDK messages,
// which may contain credentials.
import { UnrecoverableError } from "bullmq";
import { z } from "zod";
import {
  buildDiagnosticSchema,
  dependencyOrigin,
  dependencyServiceSchema,
  infrastructureFailure,
} from "@myllabus/config";
import type { BuildDiagnostic, DependencyService } from "@myllabus/config";
import { getRedis } from "@myllabus/queue";
import {
  BudgetExceeded,
  CurriculumContextLimit,
  ModelOutputTruncated,
  ModelRequestError,
  ModelTimeoutError,
  ProviderCapExceeded,
} from "@myllabus/ai";
import {
  ProviderBusy,
  ProviderError,
  ProviderExhausted,
  ReferenceUnavailable,
} from "@myllabus/ingest";

export function dependencyDiagnostic(
  error: unknown,
  fallback?: DependencyService,
): BuildDiagnostic | undefined {
  const cause: unknown =
    error instanceof ReferenceUnavailable ? error.cause : undefined;
  const infrastructure =
    infrastructureFailure(cause) ?? infrastructureFailure(error);
  if (infrastructure) return infrastructure;
  const service =
    error instanceof ProviderCapExceeded || error instanceof ProviderExhausted
      ? dependencyServiceSchema.safeParse(error.provider).data
      : (dependencyOrigin(error) ??
        fallback ??
        (error instanceof ModelRequestError ||
        error instanceof ModelOutputTruncated ||
        error instanceof BudgetExceeded
          ? "llm"
          : undefined));
  if (!service) return undefined;
  if (
    cause instanceof Error &&
    (cause.name === "TimeoutError" || cause.name === "AbortError")
  )
    return { service, code: "HTTP 408" };
  const providerError = cause instanceof ProviderError ? cause : error;
  if (
    providerError instanceof ProviderError ||
    providerError instanceof ModelRequestError ||
    providerError instanceof ReferenceUnavailable
  ) {
    const status =
      providerError instanceof ProviderError
        ? providerError.httpStatus
        : providerError.status;
    return (
      buildDiagnosticSchema.safeParse({
        service,
        code:
          status >= 300
            ? "HTTP " + String(status)
            : "INVALID_PROVIDER_RESPONSE",
      }).data ?? { service, code: "PROVIDER_REQUEST_FAILED" }
    );
  }
  if (
    error instanceof ProviderCapExceeded ||
    error instanceof ProviderExhausted
  )
    return { service, code: "PROVIDER_CAP_EXCEEDED" };
  if (error instanceof ProviderBusy) return { service, code: "PROVIDER_BUSY" };
  if (error instanceof BudgetExceeded)
    return { service, code: "BUDGET_EXCEEDED_" + error.scope.toUpperCase() };
  if (
    error instanceof Error &&
    (error.name === "TimeoutError" || error.name === "AbortError")
  )
    return { service, code: "HTTP 408" };
  if (error instanceof ModelOutputTruncated)
    return { service, code: "MODEL_OUTPUT_TRUNCATED" };
  if (error instanceof z.ZodError || isOutputError(error))
    return { service, code: "INVALID_PROVIDER_RESPONSE" };
  if (error instanceof Error && knownMessages.has(error.message))
    return { service, code: error.message };
  if (error instanceof Error && error.message === "MODEL_PRICE_REQUIRED")
    return { service, code: "MODEL_PRICE_REQUIRED" };
  return { service, code: "PROVIDER_REQUEST_FAILED" };
}

const diagnosticsKey = (id: string) =>
  "generation:" + id + ":dependency-failures";

/** Keep the latest diagnostic per service, including failures whose source was skipped. */
export async function rememberDependencyFailure(
  id: string,
  failure: BuildDiagnostic | undefined,
) {
  if (!failure) return;
  const key = diagnosticsKey(id);
  try {
    await getRedis()
      .multi()
      .hset(key, failure.service, failure.code)
      .expire(key, 7 * 86400)
      .exec();
  } catch {
    // Diagnostics must never replace the processor's original failure.
  }
}

export async function readDependencyFailures(id: string) {
  const values = await Promise.resolve()
    .then(() => getRedis().hgetall(diagnosticsKey(id)))
    .catch(() => ({}));
  return Object.entries(values)
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([service, code]) => {
      const parsed = buildDiagnosticSchema.safeParse({ service, code });
      return parsed.success ? [parsed.data] : [];
    });
}

/** The AI SDK's errors for an answer that is missing, unparseable or off-schema. */
function isOutputError(error: unknown) {
  return (
    error instanceof Error &&
    (error.name === "AI_NoObjectGeneratedError" ||
      error.name === "AI_NoOutputGeneratedError")
  );
}

const knownMessages = new Set([
  "NO_QUIZ_EVIDENCE",
  "INVALID_QUIZ_EVIDENCE",
  "INVALID_LESSON_EVIDENCE",
  "MODEL_OUTPUT_LINK",
]);

export type FailureAction =
  /** A child met a spent 24-hour cap: its source is skipped. */
  | { action: "skip"; reason: "PROVIDER_EXHAUSTED" }
  /** A short window is full: the job waits without using an attempt. */
  | { action: "rate-limit"; reason: string; retryMs: number }
  /** Retried while attempts remain, unless permanent. `courseCode` is shown to the learner. */
  | {
      action: "fail";
      reason: string;
      permanent: boolean;
      courseCode: string;
    };

function reasonOf(error: unknown) {
  if (error instanceof ModelTimeoutError) return "MODEL_TIMEOUT";
  if (error instanceof ProviderError || error instanceof ModelRequestError)
    return "HTTP " + error.status.toString();
  if (
    error instanceof CurriculumContextLimit ||
    error instanceof ModelOutputTruncated
  )
    return error.message;
  if (error instanceof BudgetExceeded)
    return "BUDGET_EXCEEDED_" + error.scope.toUpperCase();
  // Our own codes, for example SYLLABUS_NO_EVIDENCE or INVALID_MODULE.
  if (error instanceof UnrecoverableError) return error.message;
  if (error instanceof z.ZodError || isOutputError(error))
    return "MODEL_OUTPUT_INVALID";
  if (error instanceof Error && knownMessages.has(error.message))
    return error.message;
  return "Provider, validation or storage failure";
}

/** Where and how model output broke its schema: paths and Zod codes only, never the text. */
export function outputIssues(error: unknown) {
  // Recovery found no JSON in the answer at all (prose, or an empty reply).
  if (error instanceof Error && error.name === "AI_NoObjectGeneratedError")
    return [":invalid_json"];
  if (!(error instanceof z.ZodError)) return undefined;
  return error.issues
    .slice(0, 5)
    .map((i) => i.path.map(String).join(".") + ":" + i.code);
}

export function classifyFailure(
  error: unknown,
  isParent: boolean,
): FailureAction {
  // A spent 24-hour cap: children skip their source, the parent waits for the reset.
  const daily =
    (error instanceof ProviderCapExceeded && error.daily) ||
    error instanceof ProviderExhausted;
  if (daily && !isParent)
    return { action: "skip", reason: "PROVIDER_EXHAUSTED" };
  const providerError =
    error instanceof ProviderError || error instanceof ModelRequestError;
  if (
    error instanceof ProviderBusy ||
    error instanceof ProviderCapExceeded ||
    (providerError && error.status === 429) ||
    (error instanceof BudgetExceeded && error.scope === "daily")
  )
    return {
      action: "rate-limit",
      reason: reasonOf(error),
      retryMs:
        error instanceof BudgetExceeded
          ? 60000
          : Math.min(error.retryMs, 300000),
    };
  const reason = reasonOf(error);
  const permanent =
    error instanceof UnrecoverableError ||
    reason === "NO_QUIZ_EVIDENCE" ||
    error instanceof BudgetExceeded ||
    // The same input always exceeds the bound, so retrying cannot help.
    error instanceof CurriculumContextLimit ||
    (providerError &&
      error.status >= 400 &&
      error.status < 500 &&
      error.status !== 408);
  return {
    action: "fail",
    reason,
    permanent,
    courseCode:
      error instanceof UnrecoverableError
        ? error.message
        : error instanceof CurriculumContextLimit
          ? "SYLLABUS_CONTEXT_LIMIT"
          : "GENERATION_FAILED",
  };
}
