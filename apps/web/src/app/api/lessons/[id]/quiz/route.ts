import { getLessonQuiz } from "@myllabus/core";
import { serve } from "../../../../../features/learner/http.ts";
export function GET(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  return serve(request, "public", async (actor, ip) =>
    getLessonQuiz(actor, (await ctx.params).id, ip),
  );
}
