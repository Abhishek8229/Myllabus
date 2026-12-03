import { gradeLessonQuiz } from "@myllabus/core";
import { serve } from "../../../../../../features/learner/http.ts";
import { jsonBody } from "../../../../../../features/auth/http.ts";
export function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  return serve(request, "member", async (actor, ip) =>
    gradeLessonQuiz(actor, (await ctx.params).id, ip, await jsonBody(request)),
  );
}
