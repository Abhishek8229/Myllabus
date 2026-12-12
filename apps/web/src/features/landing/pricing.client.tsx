"use client";

import { Check } from "lucide-react";
import type { lifetimePacks } from "@myllabus/config";
import { Button, buttonClass } from "../../components/ui/button.tsx";
import { cn } from "../../lib/cn.ts";
import { landingAuthReturn } from "../../lib/post-auth.ts";
import { useSession, useSignIn } from "../app/providers.client.tsx";
import { useBalances } from "../learner/balances.client.tsx";
import { PromoForm } from "../learner/promo-form.client.tsx";
import { RollingNumber } from "./prompt-box.client.tsx";
import { useRazorpayCheckout } from "./razorpay-checkout.client.ts";

export function PricingCards({
  packs,
  forks,
}: {
  packs: typeof lifetimePacks;
  forks: number;
}) {
  const { viewer } = useSession();
  const openSignIn = useSignIn();
  const { balances } = useBalances();
  const { checkout, start } = useRazorpayCheckout();

  const plans = [
    {
      name: "Free",
      price: packs.free.amountPaise / 100,
      unit: "/forever",
      blurb: "For anyone learning on their own schedule.",
      features: [
        [`${packs.free.courseCredits}`, "lifetime course credits"],
        ["Unlimited", "access to ready-made courses"],
        [`${packs.free.tutorMessages}`, "lifetime tutor messages"],
        [`${forks}`, "forks a day to edit your own copy"],
        ["", "Notes, evidence quizzes and exports"],
      ],
      cta: viewer
        ? { label: "Build a course", href: "/new" }
        : { label: "Start learning free", signIn: true },
      highlight: false,
      note: null,
    },
    {
      name: "Starter",
      price: packs.starter.amountPaise / 100,
      unit: "/pack",
      blurb: "For a busy week. Credits never expire.",
      features: [
        [`+${packs.starter.courseCredits}`, "course credits"],
        [`+${packs.starter.tutorMessages}`, "tutor messages"],
        ["", "Adds to your Free balance"],
        ["", "No subscription"],
        ["", "Supports the AI and scraping bills that keep Free free"],
      ],
      cta: { label: "Buy Starter", packId: "starter" },
      highlight: true,
      note: "One-time purchase",
    },
    {
      name: "Builder",
      price: packs.builder.amountPaise / 100,
      unit: "/pack",
      blurb: "For people who build often and lean on the tutor.",
      features: [
        [`+${packs.builder.courseCredits}`, "course credits"],
        [`+${packs.builder.tutorMessages}`, "tutor messages"],
        ["", "Adds to your balance and never expires"],
        ["", "No subscription"],
      ],
      cta: { label: "Buy Builder", packId: "builder" },
      highlight: false,
      note: "One-time purchase",
    },
  ] as const;

  return (
    <div>
      <p className="mb-6 text-center text-sm font-medium text-stone-700">
        1 credit = 1 course build. Credits and tutor messages never expire.
      </p>
      <div className="grid overflow-hidden rounded-3xl bg-white shadow-lift md:grid-cols-3 md:divide-x md:divide-stone-200 max-md:divide-y max-md:divide-stone-200">
        {plans.map(({ cta, ...plan }) => (
          <div
            key={plan.name}
            className={cn(
              "relative flex flex-col px-6 py-8 md:px-8 lg:py-10",
              plan.highlight && "bg-gradient-to-b from-ember-50/80 to-white",
            )}
          >
            {plan.highlight ? (
              <div
                aria-hidden="true"
                className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-ember-300 via-ember-500 to-ember-700"
              />
            ) : null}
            <h3
              className={cn(
                "flex items-center gap-2 font-display text-base font-semibold",
                plan.highlight ? "text-ember-700" : "text-stone-900",
              )}
            >
              {plan.name}
              {plan.highlight ? (
                <span className="rounded-full bg-ember-100 px-2.5 py-0.5 text-xs font-medium text-ember-800">
                  Recommended
                </span>
              ) : null}
            </h3>
            <div className="mt-4 flex items-baseline gap-1.5">
              <RollingNumber
                value={plan.price}
                prefix="₹"
                className="font-display text-[44px] font-semibold tracking-tight text-stone-900"
              />
              <span className="text-sm text-stone-500">{plan.unit}</span>
            </div>
            <p className="mt-1 h-5 text-xs text-stone-500">{plan.note ?? ""}</p>
            <p className="mt-3 min-h-12 text-[15px] leading-6 text-stone-600">
              {plan.blurb}
            </p>
            {"packId" in cta ? (
              <Button
                type="button"
                variant={plan.highlight ? "primary" : "outline"}
                className="mt-6 w-full"
                disabled={checkout !== null}
                aria-busy={checkout?.packId === cta.packId}
                onClick={() => {
                  void start(cta.packId, plan.name);
                }}
              >
                {checkout?.packId === cta.packId ? checkout.phase : cta.label}
              </Button>
            ) : "signIn" in cta ? (
              <button
                type="button"
                onClick={() => {
                  openSignIn({
                    reason:
                      "Create your free account with Google, then open any ready-made course for free.",
                    returnTo: landingAuthReturn,
                  });
                }}
                className={buttonClass("dark", "md", "mt-6 w-full")}
              >
                {cta.label}
              </button>
            ) : (
              <a
                href={cta.href}
                className={buttonClass(
                  plan.highlight ? "primary" : "outline",
                  "md",
                  "mt-6 w-full",
                )}
              >
                {cta.label}
              </a>
            )}
            <ul className="mt-8 space-y-3 text-[15px] text-stone-700">
              {plan.features.map(([num, text]) => (
                <li key={text} className="flex gap-2.5">
                  <Check
                    className={cn(
                      "mt-1 size-4 shrink-0",
                      plan.highlight ? "text-ember-600" : "text-stone-500",
                    )}
                  />
                  <span>
                    {num ? (
                      <strong className="font-semibold text-stone-900">
                        {num}{" "}
                      </strong>
                    ) : null}
                    {text}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="mt-8 grid gap-4 rounded-2xl bg-white/70 p-6 ring-1 ring-stone-200 sm:grid-cols-[1fr_minmax(0,320px)] sm:items-start">
        <div>
          <p className="font-display font-semibold text-stone-900">
            Have a promo code?
          </p>
          {balances ? (
            <p className="mt-1 text-sm leading-6 text-stone-600">
              {balances.unlimited
                ? "Unlimited course builds and tutor messages."
                : `${balances.courseCredits} course ${balances.courseCredits === 1 ? "credit" : "credits"} and ${balances.tutorMessages} tutor ${balances.tutorMessages === 1 ? "message" : "messages"} left.`}
            </p>
          ) : null}
        </div>
        <PromoForm />
      </div>
    </div>
  );
}
