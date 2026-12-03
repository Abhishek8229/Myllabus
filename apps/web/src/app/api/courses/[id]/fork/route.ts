import { clientIp, forkCourse, AccessError } from "@myllabus/core";
import {
  requireActor,
  accessResponse,
  failure,
  jsonBody,
} from "../../../../../features/auth/http.ts";
import type { CourseParams } from "../../../../../features/auth/http.ts";
export async function POST(request: Request, ctx: CourseParams) {
  try {
    const actor = await requireActor(request);
    if (request.body) {
      const body = await jsonBody(request);
      if (
        !body ||
        typeof body !== "object" ||
        Array.isArray(body) ||
        Object.keys(body).length
      )
        throw new AccessError(422, "INVALID_FORK");
    }
    return accessResponse(
      await forkCourse(actor, (await ctx.params).id, clientIp(request.headers)),
      201,
    );
  } catch (e) {
    return failure(e);
  }
}
