import { createHmac, timingSafeEqual } from "node:crypto";

export function matchesRazorpaySignature(
  message: string,
  signature: string | null,
  secret: string,
) {
  if (signature?.length !== 64 || !/^[a-f0-9]+$/i.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(message).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}
