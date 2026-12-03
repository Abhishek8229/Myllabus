import { clientIp, editCourse, readCourse, AccessError } from "@myllabus/core";
import {
  sessionActor,
  requireActor,
  accessResponse,
  jsonBody,
  failure,
} from "../../../../features/auth/http.ts";
import type { CourseParams } from "../../../../features/auth/http.ts";
export async function GET(request: Request, ctx: CourseParams) {
  try {
    return accessResponse(
      await readCourse(
        await sessionActor(request),
        (await ctx.params).id,
        clientIp(request.headers),
      ),
    );
  } catch (e) {
    return failure(e);
  }
}
async function mutate(request: Request, ctx: CourseParams, deleting: boolean) {
  try {
    const actor = await requireActor(request),
      input = await jsonBody(request);
    if (!input || typeof input !== "object" || Array.isArray(input))
      throw new AccessError(422, "INVALID_EDIT");
    if (
      (deleting && "action" in input) ||
      (!deleting && "action" in input && input.action === "delete")
    )
      throw new AccessError(422, "INVALID_EDIT");
    return accessResponse(
      await editCourse(
        actor,
        (await ctx.params).id,
        deleting ? { ...input, action: "delete" } : input,
        clientIp(request.headers),
      ),
    );
  } catch (e) {
    return failure(e);
  }
}
export const PATCH = (r: Request, c: CourseParams) => mutate(r, c, false);
export const DELETE = (r: Request, c: CourseParams) => mutate(r, c, true);
