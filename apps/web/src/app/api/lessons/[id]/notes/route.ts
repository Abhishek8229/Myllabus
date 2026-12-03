import {
  getLessonNote,
  saveLessonNote,
  removeLessonNote,
} from "@myllabus/core";
import { serve } from "../../../../../features/learner/http.ts";
import { jsonBody } from "../../../../../features/auth/http.ts";
interface Params {
  params: Promise<{ id: string }>;
}
export const GET = (request: Request, ctx: Params) =>
  serve(request, "member", async (actor, ip) =>
    getLessonNote(actor, (await ctx.params).id, ip),
  );
export const PUT = (request: Request, ctx: Params) =>
  serve(request, "member", async (actor, ip) =>
    saveLessonNote(
      actor,
      (await ctx.params).id,
      ip,
      await jsonBody(request, 121000),
    ),
  );
export const DELETE = (request: Request, ctx: Params) =>
  serve(request, "member", async (actor, ip) =>
    removeLessonNote(actor, (await ctx.params).id, ip),
  );
