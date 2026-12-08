"use client";

import type { BillingPack } from "@myllabus/config";
import { useRef, useState } from "react";
import {
  createRazorpayOrder,
  razorpayProof,
  verifyRazorpayOrder,
} from "../../lib/api.ts";
import { describeError } from "../../lib/errors.ts";
import { useSession, useSignIn, useToast } from "../app/providers.client.tsx";
import { useBalances } from "../learner/balances.client.tsx";

interface CheckoutOptions {
  key: string;
  order_id: string;
  amount: number;
  currency: "INR";
  name: string;
  description: string;
  handler: (proof: unknown) => void;
  modal: { ondismiss: () => void };
}
type CheckoutConstructor = new (options: CheckoutOptions) => {
  open: () => void;
};

declare global {
  interface Window {
    Razorpay?: CheckoutConstructor;
  }
}

let loading: Promise<CheckoutConstructor> | undefined;
function loadCheckout() {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  loading ??= new Promise<CheckoutConstructor>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    const failed = () => {
      script.remove();
      reject(new Error("Razorpay Checkout did not load"));
    };
    const timeout = window.setTimeout(failed, 15_000);
    script.onload = () => {
      window.clearTimeout(timeout);
      if (window.Razorpay) resolve(window.Razorpay);
      else failed();
    };
    script.onerror = () => {
      window.clearTimeout(timeout);
      failed();
    };
    document.head.append(script);
  }).catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

export function useRazorpayCheckout() {
  const { viewer } = useSession();
  const openSignIn = useSignIn();
  const toast = useToast();
  const { refreshBalances } = useBalances();
  const active = useRef(false);
  const [checkout, setCheckout] = useState<{
    packId: BillingPack;
    phase: "Opening checkout…" | "Checkout open" | "Verifying payment…";
  } | null>(null);

  async function start(packId: BillingPack, name: string) {
    if (active.current) return;
    if (!viewer) {
      openSignIn({
        reason: "Sign in to buy a credit pack for your account.",
        returnTo: "/#pricing",
      });
      return;
    }
    active.current = true;
    setCheckout({ packId, phase: "Opening checkout…" });
    const finish = () => {
      active.current = false;
      setCheckout(null);
    };

    try {
      const Razorpay = await loadCheckout();
      const order = await createRazorpayOrder(packId);
      if (!order.ok) {
        if (order.status === 401)
          openSignIn({
            reason: "Sign in again to buy a credit pack.",
            returnTo: "/#pricing",
          });
        else
          toast({ tone: "error", ...describeError(order.error, order.status) });
        finish();
        return;
      }
      const { orderId, amount, currency, keyId } = order.data;
      let confirming = false;
      const payment = new Razorpay({
        key: keyId,
        order_id: orderId,
        amount,
        currency,
        name: "Myllabus",
        description: name + " credit pack",
        handler: (input) => {
          if (confirming) return;
          confirming = true;
          setCheckout({ packId, phase: "Verifying payment…" });
          void confirm(input).finally(finish);
        },
        modal: {
          ondismiss: () => {
            if (!confirming) finish();
          },
        },
      });

      async function confirm(input: unknown) {
        const proof = razorpayProof.safeParse(input);
        if (proof.success && proof.data.razorpay_order_id === orderId) {
          // Automatic capture may complete just after the checkout callback.
          for (let attempt = 0; attempt < 3; attempt++) {
            if (attempt > 0)
              await new Promise<void>((resolve) =>
                window.setTimeout(resolve, 1000),
              );
            const result = await verifyRazorpayOrder(proof.data);
            if (!result.ok) {
              if (result.status === 0 || result.status >= 500) continue;
              break;
            }
            if (result.data.status === "paid") {
              refreshBalances(result.data.balances);
              toast({
                tone: "success",
                title: name + " pack added",
                body: "Your course credits and tutor messages are ready to use.",
              });
              return;
            }
          }
        }
        refreshBalances();
        toast({
          tone: "info",
          title: "Payment confirmation pending",
          body: "Your balance will update after Razorpay confirms the payment.",
        });
      }

      setCheckout({ packId, phase: "Checkout open" });
      payment.open();
    } catch {
      finish();
      toast({
        tone: "error",
        title: "Checkout couldn't open",
        body: "Please try opening checkout again.",
      });
    }
  }

  return { checkout, start };
}
