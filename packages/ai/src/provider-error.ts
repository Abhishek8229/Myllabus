import { APICallError } from "ai";
export class ModelRequestError extends Error {
  readonly status: number;
  readonly retryMs: number;
  constructor(status: number, retryMs: number) {
    super("MODEL_REQUEST_FAILED");
    this.status = status;
    this.retryMs = retryMs;
  }
}
export function modelError(error: unknown) {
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
