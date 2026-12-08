import { createHmac } from "node:crypto";
import { closeDatabase, getDatabase } from "@myllabus/db";
import { closeRedis } from "@myllabus/queue";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { z } from "zod";
import { POST as order } from "../../web/src/app/api/billing/razorpay/order/route.ts";
import { POST as verify } from "../../web/src/app/api/billing/razorpay/verify/route.ts";
import { POST as webhook } from "../../web/src/app/api/webhooks/razorpay/route.ts";
import { call, configureAuth, read, signIn } from "./support/harness.ts";

const keyId = "rzp_test_fixture";
const keySecret = "test-checkout-secret";
const webhookSecret = "test-webhook-secret";
const hmac = (body: string, secret: string) =>
  createHmac("sha256", secret).update(body).digest("hex");
const db = getDatabase;
const orderResponse = z.object({
  orderId: z.string(),
  amount: z.number(),
  currency: z.literal("INR"),
  keyId: z.string(),
});
const providerRequest = z.strictObject({
  amount: z.number(),
  currency: z.literal("INR"),
  receipt: z.uuid(),
  partial_payment: z.literal(false),
});

let sequence = 0;
let reads = 0;
const orderAmounts: number[] = [];
const payments = new Map<
  string,
  {
    id: string;
    order_id: string;
    amount: number;
    currency: string;
    status: string;
  }
>();
const provider = setupServer(
  http.post("https://api.razorpay.com/v1/orders", async ({ request }) => {
    expect(request.headers.get("authorization")).toBe(
      "Basic " + Buffer.from(keyId + ":" + keySecret).toString("base64"),
    );
    const values = providerRequest.parse(await request.json());
    orderAmounts.push(values.amount);
    sequence++;
    return HttpResponse.json({
      id: "order_fixture" + sequence.toString(),
      ...values,
    });
  }),
  http.get("https://api.razorpay.com/v1/payments/:id", ({ params }) => {
    reads++;
    const id = z.string().parse(params["id"]);
    const payment = payments.get(id);
    return payment
      ? HttpResponse.json(payment)
      : new HttpResponse(null, { status: 404 });
  }),
);

beforeAll(() => {
  configureAuth();
  vi.stubEnv("RAZORPAY_KEY_ID", keyId);
  vi.stubEnv("RAZORPAY_KEY_SECRET", keySecret);
  vi.stubEnv("NEXT_PUBLIC_RAZORPAY_KEY_ID", keyId);
  vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", webhookSecret);
  vi.stubEnv("RAZORPAY_CURRENCY", "INR");
  provider.listen({ onUnhandledRequest: "error" });
});
afterAll(async () => {
  provider.close();
  closeRedis();
  await closeDatabase();
  vi.unstubAllEnvs();
});

const requestOrder = (cookie: string, body: unknown) =>
  order(call("POST", "/api/billing/razorpay/order", { cookie, body }));
const confirm = (cookie: string, body: unknown) =>
  verify(call("POST", "/api/billing/razorpay/verify", { cookie, body }));
const proof = (orderId: string, paymentId: string, secret = keySecret) => ({
  razorpay_order_id: orderId,
  razorpay_payment_id: paymentId,
  razorpay_signature: hmac(orderId + "|" + paymentId, secret),
});
const notify = (raw: string, signature = hmac(raw, webhookSecret)) =>
  webhook(
    new Request("http://localhost:3000/api/webhooks/razorpay", {
      method: "POST",
      body: raw,
      headers: {
        "content-type": "application/json",
        "x-razorpay-signature": signature,
      },
    }),
  );
const eventFor = (entity: unknown, event = "payment.captured") =>
  JSON.stringify({ event, payload: { payment: { entity } } }, null, 2) + "\n";
const balances = (userId: string) =>
  db().user.findUniqueOrThrow({
    where: { id: userId },
    select: { courseCredits: true, tutorMessages: true },
  });

it("sets INR prices on the server and stores the order for its authenticated owner", async () => {
  const cookie = await signIn("order-owner");
  expect((await requestOrder("", { packId: "starter" })).status).toBe(401);
  expect((await requestOrder(cookie, { packId: "free" })).status).toBe(422);
  expect(
    (
      await requestOrder(cookie, {
        packId: "starter",
        amount: 1,
        currency: "USD",
      })
    ).status,
  ).toBe(422);
  expect(orderAmounts).toEqual([]);

  for (const [packId, amount] of [
    ["starter", 17900],
    ["builder", 26900],
  ] as const) {
    const response = await requestOrder(cookie, { packId });
    expect(response.status).toBe(201);
    const created = await read(response, orderResponse);
    expect(created).toEqual({
      orderId: created.orderId,
      amount,
      currency: "INR",
      keyId,
    });
    expect(
      await db().paymentOrder.findUniqueOrThrow({
        where: { razorpayOrderId: created.orderId },
      }),
    ).toMatchObject({
      userId: "order-owner",
      packId,
      amount,
      currency: "INR",
      status: "PENDING",
      razorpayPaymentId: null,
    });
  }
  expect(orderAmounts).toEqual([17900, 26900]);
  expect(await balances("order-owner")).toEqual({
    courseCredits: 2,
    tutorMessages: 3,
  });
});

it("verifies the signature and owner, waits for capture, and grants the Starter pack once", async () => {
  const cookie = await signIn("callback-buyer");
  const other = await signIn("other-buyer");
  const { orderId } = await read(
    await requestOrder(cookie, { packId: "starter" }),
    orderResponse,
  );
  const payment = {
    id: "pay_callback",
    order_id: orderId,
    amount: 17900,
    currency: "INR",
    status: "authorized",
  };
  payments.set(payment.id, payment);
  const signed = proof(orderId, payment.id);
  const before = reads;

  expect((await confirm("", signed)).status).toBe(401);
  expect((await confirm(other, signed)).status).toBe(404);
  expect(
    (await confirm(cookie, proof(orderId, payment.id, webhookSecret))).status,
  ).toBe(403);
  expect(
    (await confirm(cookie, { ...signed, razorpay_payment_id: "pay_tampered" }))
      .status,
  ).toBe(403);
  expect(reads).toBe(before);
  const pending = await confirm(cookie, signed);
  expect(pending.status).toBe(202);
  expect(await pending.json()).toEqual({ status: "pending" });
  expect(await balances("callback-buyer")).toEqual({
    courseCredits: 2,
    tutorMessages: 3,
  });

  payments.set(payment.id, { ...payment, status: "captured", amount: 100 });
  expect((await confirm(cookie, signed)).status).toBe(409);
  payments.set(payment.id, { ...payment, status: "captured" });
  const results = await Promise.all([
    confirm(cookie, signed),
    confirm(cookie, signed),
    confirm(cookie, signed),
  ]);
  for (const result of results) {
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({
      status: "paid",
      balances: { courseCredits: 7, tutorMessages: 43, unlimited: false },
    });
  }
  const after = reads;
  expect((await confirm(cookie, signed)).status).toBe(200);
  expect(reads).toBe(after);
  expect(await balances("callback-buyer")).toEqual({
    courseCredits: 7,
    tutorMessages: 43,
  });
});

it("authenticates the raw webhook before parsing, then fulfills after checkout closes", async () => {
  const cookie = await signIn("webhook-buyer");
  const { orderId } = await read(
    await requestOrder(cookie, { packId: "builder" }),
    orderResponse,
  );
  const payment = {
    id: "pay_webhook",
    order_id: orderId,
    amount: 26900,
    currency: "INR",
    status: "captured",
  };
  const raw = eventFor(payment);
  expect((await notify("{", "f".repeat(64))).status).toBe(403);
  expect((await notify("{")).status).toBe(400);
  expect((await notify(raw.trim(), hmac(raw, webhookSecret))).status).toBe(403);
  expect((await notify(eventFor({ ...payment, currency: "USD" }))).status).toBe(
    409,
  );
  expect(
    (
      await notify(
        eventFor({ ...payment, status: "authorized" }, "payment.authorized"),
      )
    ).status,
  ).toBe(200);
  expect(await balances("webhook-buyer")).toEqual({
    courseCredits: 2,
    tutorMessages: 3,
  });

  const results = await Promise.all([notify(raw), notify(raw)]);
  expect(results.map((result) => result.status)).toEqual([200, 200]);
  const saved = await db().paymentOrder.findUniqueOrThrow({
    where: { razorpayOrderId: orderId },
  });
  expect(saved).toMatchObject({
    razorpayPaymentId: payment.id,
    status: "PAID",
  });
  expect(await balances("webhook-buyer")).toEqual({
    courseCredits: 12,
    tutorMessages: 103,
  });
  expect((await confirm(cookie, proof(orderId, payment.id))).status).toBe(200);
  expect(await balances("webhook-buyer")).toEqual({
    courseCredits: 12,
    tutorMessages: 103,
  });
});

it("grants a captured order once when its callback and webhook race", async () => {
  const cookie = await signIn("race-buyer");
  const { orderId } = await read(
    await requestOrder(cookie, { packId: "starter" }),
    orderResponse,
  );
  const payment = {
    id: "pay_race",
    order_id: orderId,
    amount: 17900,
    currency: "INR",
    status: "captured",
  };
  payments.set(payment.id, payment);
  const raw = eventFor(payment);
  const results = await Promise.all([
    confirm(cookie, proof(orderId, payment.id)),
    notify(raw),
    notify(raw),
  ]);
  expect(results.map((result) => result.status)).toEqual([200, 200, 200]);
  const second = await read(
    await requestOrder(cookie, { packId: "starter" }),
    orderResponse,
  );
  expect(
    (await confirm(cookie, proof(second.orderId, payment.id))).status,
  ).toBe(409);
  expect(await balances("race-buyer")).toEqual({
    courseCredits: 7,
    tutorMessages: 43,
  });
});
