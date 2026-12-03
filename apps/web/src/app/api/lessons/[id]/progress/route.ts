import { readLessonProgress, updateLessonProgress } from "@myllabus/core";
import { serve } from "../../../../../features/learner/http.ts";
import { jsonBody } from "../../../../../features/auth/http.ts";
interface Params {
  params: Promise<{ id: string }>;
}
export const GET = (request: Request, ctx: Params) =>
  serve(request, "member", async (actor, ip) =>
    readLessonProgress(actor, (await ctx.params).id, ip),
  );
export const PUT = (request: Request, ctx: Params) =>
  serve(request, "member", async (actor, ip) =>
    updateLessonProgress(
      actor,
      (await ctx.params).id,
      ip,
      await jsonBody(request),
    ),
  );
