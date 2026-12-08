import { clientIp, redeemLifetimePromo } from "@myllabus/core";
import {
  accessResponse,
  failure,
  jsonBody,
  requireActor,
} from "../../../../features/auth/http.ts";

export async function POST(request: Request) {
  try {
    const actor = await requireActor(request);
    return accessResponse(
      await redeemLifetimePromo(
        actor,
        await jsonBody(request, 1024),
        clientIp(request.headers),
      ),
    );
  } catch (error) {
    return failure(error);
  }
}
