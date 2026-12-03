import { getAuth } from "@myllabus/core/auth";
import { AccessError, RateLimited, BudgetExceeded } from "@myllabus/core";
export const sessionActor = async (request: Request) =>
  (await getAuth()?.api.getSession({ headers: request.headers }))?.user.id ??
  null;
import type { AccessResult } from "@myllabus/core";
export function accessResponse<T>(result: AccessResult<T>, status = 200) {
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  if (result.ok) return Response.json(result.value, { status, headers });
  if (result.retryAfter !== undefined)
    headers.set("Retry-After", String(result.retryAfter));
  return Response.json(
    { error: result.error },
    { status: result.status, headers },
  );
}
export async function requireActor(request: Request) {
  const actor = await sessionActor(request);
  if (!actor) throw new AccessError(401, "UNAUTHENTICATED");
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin)
    throw new AccessError(403, "ORIGIN");
  return actor;
}
export async function jsonBody(request: Request): Promise<unknown> {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
    throw new AccessError(415, "CONTENT_TYPE");
  const reader = request.body?.getReader();
  if (!reader) throw new AccessError(400, "INVALID_JSON");
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.byteLength;
    if (size > 16384) {
      await reader.cancel();
      throw new AccessError(413, "TOO_LARGE");
    }
    parts.push(chunk.value);
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString("utf8")) as unknown;
  } catch {
    throw new AccessError(400, "INVALID_JSON");
  }
}
export function failure(error: unknown) {
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  if (error instanceof RateLimited) {
    headers.set("Retry-After", String(error.retryAfter));
    return Response.json({ error: "RATE_LIMITED" }, { status: 429, headers });
  }
  if (error instanceof AccessError)
    return Response.json(
      { error: error.message },
      { status: error.status, headers },
    );
  return Response.json(
    { error: error instanceof BudgetExceeded ? "HIGH_DEMAND" : "UNAVAILABLE" },
    { status: 503, headers },
  );
}
export interface CourseParams {
  params: Promise<{ id: string }>;
}
