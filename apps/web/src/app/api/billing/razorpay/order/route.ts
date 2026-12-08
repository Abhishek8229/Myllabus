import { clientIp } from "@myllabus/core";
import { createPaymentOrder } from "@myllabus/core/billing";
import {
  accessResponse,
  failure,
  jsonBody,
  requireActor,
} from "../../../../../features/auth/http.ts";

export async function POST(request: Request) {
  try {
    const actor = await requireActor(request);
    return accessResponse(
      await createPaymentOrder(
        actor,
        await jsonBody(request, 1024),
        clientIp(request.headers),
      ),
      201,
    );
  } catch (error) {
    return failure(error);
  }
}
