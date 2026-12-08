import { z } from "zod";

export const billingPack = z.enum(["starter", "builder"]);
export type BillingPack = z.infer<typeof billingPack>;

const secret = z.string().trim().default("");
const checkout = z.object({
  RAZORPAY_KEY_ID: secret,
  RAZORPAY_KEY_SECRET: secret,
  NEXT_PUBLIC_RAZORPAY_KEY_ID: secret,
  RAZORPAY_CURRENCY: z.literal("INR").default("INR"),
});

export function razorpayCheckoutConfig() {
  const config = checkout.parse(process.env);
  return {
    keyId: config.RAZORPAY_KEY_ID,
    keySecret: config.RAZORPAY_KEY_SECRET,
    publicKeyId: config.NEXT_PUBLIC_RAZORPAY_KEY_ID,
    currency: config.RAZORPAY_CURRENCY,
  };
}

export function razorpayWebhookSecret() {
  return secret.parse(process.env["RAZORPAY_WEBHOOK_SECRET"]);
}
