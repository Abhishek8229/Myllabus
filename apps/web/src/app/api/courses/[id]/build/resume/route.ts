import { resumeCourseBuild } from "@myllabus/core";
import { serve } from "../../../../../../features/learner/http.ts";
import type { CourseParams } from "../../../../../../features/auth/http.ts";

/** "Resume Course Build": 409 RESUME_LOCKED until 24 hours after the pause. */
export const POST = (request: Request, ctx: CourseParams) =>
  serve(request, "member", async (actor, ip) =>
    resumeCourseBuild(actor, (await ctx.params).id, ip),
  );
