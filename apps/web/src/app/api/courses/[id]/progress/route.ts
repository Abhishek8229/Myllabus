import { courseProgress } from "@myllabus/core";
import { serve } from "../../../../../features/learner/http.ts";
export function GET(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  return serve(request, "member", async (actor, ip) =>
    courseProgress(actor, (await ctx.params).id, ip),
  );
}
