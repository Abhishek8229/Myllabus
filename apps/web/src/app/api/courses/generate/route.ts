import { submitCourse, clientIp } from "@myllabus/core";
import {
  requireActor,
  failure,
  jsonBody,
} from "../../../../features/auth/http.ts";
export async function POST(request: Request) {
  try {
    const actor = await requireActor(request);
    const result = await submitCourse(
      actor,
      await jsonBody(request),
      clientIp(request.headers),
    );
    return Response.json(result, { status: result.ok ? 202 : 422 });
  } catch (error) {
    return failure(error);
  }
}
