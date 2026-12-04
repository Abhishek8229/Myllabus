import { joinBuildQueue, leaveBuildQueue } from "@myllabus/core";
import { serve } from "../../../../../features/learner/http.ts";
import type { CourseParams } from "../../../../../features/auth/http.ts";

/** Join the persistent FIFO build queue; the response carries the live line position. */
export const POST = (request: Request, ctx: CourseParams) =>
  serve(request, "member", async (actor, ip) =>
    joinBuildQueue(actor, (await ctx.params).id, ip),
  );
export const DELETE = (request: Request, ctx: CourseParams) =>
  serve(request, "member", async (actor, ip) =>
    leaveBuildQueue(actor, (await ctx.params).id, ip),
  );
