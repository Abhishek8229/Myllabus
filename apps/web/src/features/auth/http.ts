import { getAuth } from "@myllabus/core/auth";
import { getGoogleAuthConfig } from "@myllabus/config";
import {
  AccessError,
  GuardBlocked,
  GuardUnavailable,
  RateLimited,
  BudgetExceeded,
  ProviderCapExceeded,
} from "@myllabus/core";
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
    { error: result.error, ...(result.guard ? { guard: result.guard } : {}) },
    { status: result.status, headers },
  );
}
export async function requireActor(request: Request) {
  const actor = await sessionActor(request);
  if (!actor) throw new AccessError(401, "UNAUTHENTICATED");
  assertSameOrigin(request);
  return actor;
}
/** 403 ORIGIN for a cross-site write, signed in or not. */
export function assertSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && !sameSite(origin, request))
    throw new AccessError(403, "ORIGIN");
}
// Behind a proxy or in the standalone server, request.url can carry the bind address
// (for example 0.0.0.0), so compare the browser's Origin with the public app URL and the Host
// the browser actually sent, as Next.js does for Server Actions.
function sameSite(origin: string, request: Request) {
  const allowed = new Set([new URL(request.url).origin]);
  const base = getGoogleAuthConfig()?.baseURL;
  if (base) allowed.add(new URL(base).origin);
  const host =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (host) {
    const proto =
      request.headers.get("x-forwarded-proto") ??
      new URL(request.url).protocol.replace(":", "");
    allowed.add(`${proto}://${host}`);
  }
  return allowed.has(origin);
}
export async function jsonBody(
  request: Request,
  maxBytes = 16384,
): Promise<unknown> {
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
    if (size > maxBytes) {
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
  if (error instanceof GuardBlocked) {
    if (error.retryAfter !== undefined)
      headers.set("Retry-After", String(error.retryAfter));
    return Response.json(
      {
        error: error.message,
        ...(error.notice ? { guard: error.notice } : {}),
      },
      { status: error.status, headers },
    );
  }
  if (error instanceof AccessError)
    return Response.json(
      { error: error.message },
      { status: error.status, headers },
    );
  // The input classifier failed or answered off-contract: refuse, charge nothing.
  if (error instanceof GuardUnavailable)
    return Response.json(
      { error: "GUARD_UNAVAILABLE" },
      { status: 503, headers },
    );
  // A shared provider cap: the model or embeddings are at a limit. Say how long to wait.
  if (error instanceof ProviderCapExceeded) {
    headers.set(
      "Retry-After",
      String(Math.max(1, Math.ceil(error.retryMs / 1000))),
    );
    return Response.json({ error: "HIGH_DEMAND" }, { status: 503, headers });
  }
  return Response.json(
    { error: error instanceof BudgetExceeded ? "HIGH_DEMAND" : "UNAVAILABLE" },
    { status: 503, headers },
  );
}
export interface CourseParams {
  params: Promise<{ id: string }>;
}
