import { learnerLimits } from "@myllabus/core";
import { serve } from "../../../../features/learner/http.ts";
export const GET = (request: Request) =>
  serve(request, "member", learnerLimits);
