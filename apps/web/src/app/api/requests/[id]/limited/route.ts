import { continueWithLimitedSources } from "@myllabus/core";
import { serve } from "../../../../../features/learner/http.ts";
import type { CourseParams } from "../../../../../features/auth/http.ts";

/** The "not recommended" continuation. 423 while an essential core service fails. */
export const POST = (request: Request, ctx: CourseParams) =>
  serve(request, "member", async (actor, ip) =>
    continueWithLimitedSources(actor, (await ctx.params).id, ip),
  );
