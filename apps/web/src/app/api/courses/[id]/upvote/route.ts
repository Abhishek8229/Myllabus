import { changeUpvote } from "@myllabus/core";
import { serve } from "../../../../../features/learner/http.ts";
interface Params {
  params: Promise<{ id: string }>;
}
const vote = (request: Request, ctx: Params, on: boolean) =>
  serve(request, "member", async (actor, ip) =>
    changeUpvote(actor, (await ctx.params).id, ip, on),
  );
export const POST = (request: Request, ctx: Params) => vote(request, ctx, true);
export const DELETE = (request: Request, ctx: Params) =>
  vote(request, ctx, false);
