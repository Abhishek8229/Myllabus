import { requestFallback, serviceHealth } from "@myllabus/core";
import { serve } from "../../../../../features/learner/http.ts";
import type { CourseParams } from "../../../../../features/auth/http.ts";

/**
 * Fallback banner state for one of the learner's requests. When the session or the request
 * cannot be read (PostgreSQL or Redis down), the 503 still lists which core service failed.
 */
export async function GET(request: Request, ctx: CourseParams) {
  const response = await serve(request, "member", async (actor, ip) =>
    requestFallback(actor, (await ctx.params).id, ip),
  );
  if (response.status !== 503) return response;
  const services = await serviceHealth().catch(() => []);
  return Response.json(
    { error: "UNAVAILABLE", services },
    { status: 503, headers: { "Cache-Control": "private, no-store" } },
  );
}
