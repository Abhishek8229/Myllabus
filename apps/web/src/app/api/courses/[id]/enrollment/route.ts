import { visitCourse } from "@myllabus/core";
import { serve } from "../../../../../features/learner/http.ts";
export function PUT(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  return serve(request, "member", async (actor, ip) =>
    visitCourse(actor, (await ctx.params).id, ip),
  );
}
