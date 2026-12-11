import { checkInput, clientIp } from "@myllabus/core";
import {
  accessResponse,
  assertSameOrigin,
  failure,
  jsonBody,
  sessionActor,
} from "../../../features/auth/http.ts";

/**
 * The explicit-submit input check for the landing-page topic box and the library search. 200
 * with a verdict, or 429 while the abuse cooldown runs. Signed-out callers get the rules only.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    return accessResponse(
      await checkInput(
        await sessionActor(request),
        clientIp(request.headers),
        await jsonBody(request, 2048),
      ),
    );
  } catch (error) {
    return failure(error);
  }
}
