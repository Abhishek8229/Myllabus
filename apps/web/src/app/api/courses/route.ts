import { listCourses } from "@myllabus/core";
import { serve } from "../../../features/learner/http.ts";
export function GET(request: Request) {
  return serve(request, "public", (actor, ip) =>
    listCourses(
      actor,
      ip,
      Object.fromEntries(new URL(request.url).searchParams),
    ),
  );
}
