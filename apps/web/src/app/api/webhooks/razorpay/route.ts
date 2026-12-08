import { AccessError } from "@myllabus/core";
import { acceptRazorpayWebhook } from "@myllabus/core/billing";
import { accessResponse, failure } from "../../../../features/auth/http.ts";

const maxBytes = 64 * 1024;

export async function POST(request: Request) {
  try {
    const signature = request.headers.get("x-razorpay-signature");
    if (!signature) throw new AccessError(403, "INVALID_PAYMENT_PROOF");
    if (Number(request.headers.get("content-length")) > maxBytes)
      throw new AccessError(413, "TOO_LARGE");
    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody) > maxBytes)
      throw new AccessError(413, "TOO_LARGE");
    return accessResponse(await acceptRazorpayWebhook(rawBody, signature));
  } catch (error) {
    return failure(error);
  }
}
