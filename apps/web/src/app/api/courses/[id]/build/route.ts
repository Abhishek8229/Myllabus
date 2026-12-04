import { readCourseBuild } from "@myllabus/core";
import { serve } from "../../../../../features/learner/http.ts";
import type { CourseParams } from "../../../../../features/auth/http.ts";

/** The master syllabus of a long-course build, with each topic's status. Null for other courses. */
export const GET = (request: Request, ctx: CourseParams) =>
  serve(request, "public", async (actor, ip) =>
    readCourseBuild(actor, (await ctx.params).id, ip),
  );
