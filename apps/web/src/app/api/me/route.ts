import { dashboard, updateTimezone } from "@myllabus/core";
import { serve } from "../../../features/learner/http.ts";
import { jsonBody } from "../../../features/auth/http.ts";
export const GET = (request: Request) => serve(request, "member", dashboard);
export const PATCH = (request: Request) =>
  serve(request, "member", async (actor, ip) =>
    updateTimezone(actor, ip, await jsonBody(request)),
  );
