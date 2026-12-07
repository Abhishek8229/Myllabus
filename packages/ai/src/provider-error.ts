import { APICallError, NoObjectGeneratedError } from "ai";
export class ModelRequestError extends Error {
  readonly status: number;
  readonly retryMs: number;
  constructor(status: number, retryMs: number) {
    super("MODEL_REQUEST_FAILED");
    this.status = status;
    this.retryMs = retryMs;
  }
}
/** A model call that ran past its per-call timeout. Transient: the job retries it. */
export class ModelTimeoutError extends ModelRequestError {
  constructor() {
    super(408, 1000);
    this.message = "MODEL_TIMEOUT";
  }
}
/**
 * A model that stopped at its output-token cap before finishing the structured answer
 * (finish reason "length"). Named apart from off-schema output so logs and the failure card say
 * the budget ran out, not that the provider misbehaved.
 */
export class ModelOutputTruncated extends Error {
  constructor() {
    super("MODEL_OUTPUT_TRUNCATED");
    this.name = "ModelOutputTruncated";
  }
}
/**
 * What a failed model call records for the shared caps and the status banner: a 429 backs every
 * process off; a timeout, a 5xx, or an account problem (401, 402 billing, 403) marks the
 * provider as failing. Other 4xx answers concern one request, so they record nothing.
 */
export function providerNote(
  failure: unknown,
):
  | { kind: "backoff"; retryMs: number }
  | { kind: "error"; status: number }
  | null {
  if (failure instanceof ModelTimeoutError)
    return { kind: "error", status: 504 };
  if (!(failure instanceof ModelRequestError)) return null;
  if (failure.status === 429)
    return { kind: "backoff", retryMs: failure.retryMs };
  if (failure.status >= 500 || [401, 402, 403].includes(failure.status))
    return { kind: "error", status: failure.status };
  return null;
}
export function modelError(error: unknown) {
  if (
    error instanceof ModelRequestError ||
    error instanceof ModelOutputTruncated
  )
    return error;
  // AbortSignal.timeout rejects with a DOMException named TimeoutError; the AI SDK rethrows it.
  if (error instanceof Error && error.name === "TimeoutError")
    return new ModelTimeoutError();
  // The answer was cut off at the output cap, so its JSON could not be parsed or validated.
  if (
    NoObjectGeneratedError.isInstance(error) &&
    error.finishReason === "length"
  )
    return new ModelOutputTruncated();
  if (!APICallError.isInstance(error) || !error.statusCode) return error;
  const retry = error.responseHeaders?.["retry-after"];
  const ms = retry
    ? Number.isFinite(Number(retry))
      ? Number(retry) * 1000
      : Date.parse(retry) - Date.now()
    : 60000;
  return new ModelRequestError(
    error.statusCode,
    Number.isFinite(ms) ? Math.max(ms, 1000) : 60000,
  );
}
