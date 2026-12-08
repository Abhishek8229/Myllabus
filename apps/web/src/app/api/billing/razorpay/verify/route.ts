import { verifyPaymentOrder } from "@myllabus/core/billing";
import {
  accessResponse,
  failure,
  jsonBody,
  requireActor,
} from "../../../../../features/auth/http.ts";

export async function POST(request: Request) {
  try {
    const actor = await requireActor(request);
    const verification = await verifyPaymentOrder(
      actor,
      await jsonBody(request, 1024),
    );
    return accessResponse(
      verification,
      verification.ok && verification.value.status === "pending" ? 202 : 200,
    );
  } catch (error) {
    return failure(error);
  }
}
