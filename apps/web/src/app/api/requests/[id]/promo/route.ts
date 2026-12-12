import { redeemPromo } from "@myllabus/core";
import { jsonBody } from "../../../../../features/auth/http.ts";
import type { CourseParams } from "../../../../../features/auth/http.ts";
import { serve } from "../../../../../features/learner/http.ts";

/** Redeem a builder's promo code: the queued build moves to the priority lane. */
export const POST = (request: Request, ctx: CourseParams) =>
  serve(request, "member", async (actor, ip) =>
    redeemPromo(
      actor,
      (await ctx.params).id,
      await jsonBody(request, 1024),
      ip,
    ),
  );
