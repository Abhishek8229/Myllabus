import { randomUUID } from "node:crypto";
import {
  billingPack,
  lifetimePacks,
  razorpayCheckoutConfig,
  razorpayWebhookSecret,
} from "@myllabus/config";
import { getDatabase } from "@myllabus/db";
import type { PaymentOrder } from "@myllabus/db";
import Razorpay from "razorpay";
import { z } from "zod";
import { AccessError, accessUseCase, admit } from "../courses/access.ts";
import { matchesRazorpaySignature } from "./signatures.ts";

const orderId = z
  .string()
  .max(64)
  .regex(/^order_[a-zA-Z0-9]+$/);
const paymentId = z
  .string()
  .max(64)
  .regex(/^pay_[a-zA-Z0-9]+$/);
const amount = z.number().int().positive();
const currency = z.string().regex(/^[A-Z]{3}$/);
const orderInput = z.strictObject({ packId: billingPack });
const providerOrder = z.object({ id: orderId, amount, currency });
const proofInput = z.strictObject({
  razorpay_order_id: orderId,
  razorpay_payment_id: paymentId,
  razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/i),
});
const providerPayment = z.object({
  id: paymentId,
  order_id: orderId.nullable(),
  amount,
  currency,
  status: z.enum(["created", "authorized", "captured", "refunded", "failed"]),
});
const webhookEvent = z.object({ event: z.string() });
const captureEvent = z.object({
  payload: z.object({
    payment: z.object({
      entity: providerPayment.extend({ status: z.literal("captured") }),
    }),
  }),
});

const balanceFields = {
  courseCredits: true,
  tutorMessages: true,
  unlimited: true,
} as const;

function checkoutConfig() {
  const config = razorpayCheckoutConfig();
  if (
    !config.keyId ||
    !config.keySecret ||
    (config.publicKeyId && config.publicKeyId !== config.keyId)
  )
    throw new AccessError(503, "BILLING_UNAVAILABLE");
  return config;
}

function razorpay({ keyId, keySecret }: ReturnType<typeof checkoutConfig>) {
  return new Razorpay({ key_id: keyId, key_secret: keySecret });
}

export const createPaymentOrder = accessUseCase(
  async (actor: string, input: unknown, ip: string) => {
    const parsed = orderInput.safeParse(input);
    if (!parsed.success) throw new AccessError(422, "INVALID_PACK");
    const { packId } = parsed.data;
    const config = checkoutConfig();
    await admit("edit", actor, ip);
    const amount = lifetimePacks[packId].amountPaise;
    const currency = config.currency;
    const received = providerOrder.parse(
      await razorpay(config).orders.create({
        amount,
        currency,
        receipt: randomUUID(),
        partial_payment: false,
      }),
    );
    if (received.amount !== amount || received.currency !== currency)
      throw new AccessError(503, "BILLING_UNAVAILABLE");
    await getDatabase().paymentOrder.create({
      data: {
        userId: actor,
        razorpayOrderId: received.id,
        packId,
        amount,
        currency,
      },
    });
    return { orderId: received.id, amount, currency, keyId: config.keyId };
  },
);

type ProviderPayment = z.infer<typeof providerPayment>;

async function fulfill(order: PaymentOrder, payment: ProviderPayment) {
  if (
    payment.order_id !== order.razorpayOrderId ||
    payment.amount !== order.amount ||
    payment.currency !== order.currency
  )
    throw new AccessError(409, "PAYMENT_MISMATCH");
  if (payment.status === "authorized" || payment.status === "created")
    return { status: "pending" } as const;
  if (payment.status !== "captured")
    throw new AccessError(409, "PAYMENT_NOT_CAPTURED");
  const pack = lifetimePacks[billingPack.parse(order.packId)];
  const balances = await getDatabase().$transaction(
    async (tx) => {
      const claimed = await tx.paymentOrder.updateMany({
        where: { id: order.id, status: "PENDING" },
        data: { status: "PAID", razorpayPaymentId: payment.id },
      });
      const where = { id: order.userId };
      if (claimed.count) {
        return tx.user.update({
          where,
          data: {
            courseCredits: { increment: pack.courseCredits },
            tutorMessages: { increment: pack.tutorMessages },
          },
          select: balanceFields,
        });
      }
      const existing = await tx.paymentOrder.findUniqueOrThrow({
        where: { id: order.id },
        select: { razorpayPaymentId: true },
      });
      if (existing.razorpayPaymentId !== payment.id)
        throw new AccessError(409, "PAYMENT_MISMATCH");
      return tx.user.findUniqueOrThrow({ where, select: balanceFields });
    },
    { isolationLevel: "ReadCommitted" },
  );
  return { status: "paid", balances } as const;
}

export const verifyPaymentOrder = accessUseCase(
  async (actor: string, input: unknown) => {
    const parsed = proofInput.safeParse(input);
    if (!parsed.success) throw new AccessError(422, "INVALID_PAYMENT_PROOF");
    const proof = parsed.data;
    const order = await getDatabase().paymentOrder.findUnique({
      where: { razorpayOrderId: proof.razorpay_order_id, userId: actor },
    });
    if (!order) throw new AccessError(404, "NOT_FOUND");
    const config = checkoutConfig();
    const signed = order.razorpayOrderId + "|" + proof.razorpay_payment_id;
    if (
      !matchesRazorpaySignature(
        signed,
        proof.razorpay_signature,
        config.keySecret,
      )
    )
      throw new AccessError(403, "INVALID_PAYMENT_PROOF");
    if (order.status === "PAID") {
      if (order.razorpayPaymentId !== proof.razorpay_payment_id)
        throw new AccessError(409, "PAYMENT_MISMATCH");
      const balances = await getDatabase().user.findUniqueOrThrow({
        where: { id: actor },
        select: balanceFields,
      });
      return { status: "paid", balances } as const;
    }
    const payment = providerPayment.parse(
      await razorpay(config).payments.fetch(proof.razorpay_payment_id),
    );
    if (payment.id !== proof.razorpay_payment_id)
      throw new AccessError(409, "PAYMENT_MISMATCH");
    return fulfill(order, payment);
  },
);

export const acceptRazorpayWebhook = accessUseCase(
  async (rawBody: string, signature: string | null) => {
    const secret = razorpayWebhookSecret();
    if (!secret) throw new AccessError(503, "BILLING_UNAVAILABLE");
    if (!matchesRazorpaySignature(rawBody, signature, secret))
      throw new AccessError(403, "INVALID_PAYMENT_PROOF");

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody) as unknown;
    } catch {
      throw new AccessError(400, "INVALID_JSON");
    }
    const event = webhookEvent.safeParse(payload);
    if (!event.success) throw new AccessError(422, "INVALID_PAYMENT_EVENT");
    if (event.data.event === "payment.captured") {
      const capture = captureEvent.safeParse(payload);
      if (!capture.success) throw new AccessError(422, "INVALID_PAYMENT_EVENT");
      const payment = capture.data.payload.payment.entity;
      if (payment.order_id) {
        const order = await getDatabase().paymentOrder.findUnique({
          where: { razorpayOrderId: payment.order_id },
        });
        if (order) await fulfill(order, payment);
      }
    }
    return { received: true };
  },
);
