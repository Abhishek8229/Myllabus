"use client";

import { Check } from "lucide-react";
import { useState } from "react";
import { buttonClass } from "../../components/ui/button.tsx";
import { cn } from "../../lib/cn.ts";
import { landingAuthReturn } from "../../lib/post-auth.ts";
import { site } from "../../lib/site.ts";
import { useSession, useSignIn } from "../app/providers.client.tsx";
import { RollingNumber } from "./prompt-box.client.tsx";

export interface PlanLimits {
  generations: number;
  tutor: number;
  tutorBurst: number;
  forks: number;
  artifacts: number;
}

type Billing = "monthly" | "yearly";

export function PricingCards({ limits }: { limits: PlanLimits }) {
  const [billing, setBilling] = useState<Billing>("yearly");
  const { viewer } = useSession();
  const openSignIn = useSignIn();
  const pro = billing === "monthly" ? 6 : 4;

  const plans = [
    {
      name: "Free",
      price: 0,
      unit: "/forever",
      blurb: "For anyone learning on their own schedule.",
      features: [
        [`${limits.generations}`, "new courses a day"],
        ["Every", "course others already built, free to open"],
        [`${limits.tutor}`, `tutor messages a day (${limits.tutorBurst} a minute)`],
        [`${limits.forks}`, "forks a day to edit your own copy"],
        ["", "Notes, evidence quizzes and exports"],
      ],
      cta: viewer ? { label: "Build a course", href: "/new" } : { label: "Start learning free", signIn: true },
      highlight: false,
      note: null,
    },
    {
      name: "Pro",
      price: pro,
      unit: "/month",
      blurb: "For people who build courses every week and lean on the tutor.",
      features: [
        ["25", "new courses a day"],
        ["300", "tutor messages a day"],
        ["200", "summary regenerations a day"],
        ["", "First in the generation queue"],
        ["", "Supports the AI and scraping bills that keep Free free"],
      ],
      cta: { label: "Join the Pro waitlist", href: `mailto:${site.contactEmail}?subject=Myllabus%20Pro%20waitlist` },
      highlight: true,
      note: billing === "yearly" ? "Billed $48 a year" : "Billed monthly, cancel any time",
    },
    {
      name: "Credits",
      price: 3,
      unit: "/40 credits",
      blurb: "For a busy week. Credits never expire.",
      features: [
        ["1", "credit per brand-new course past your daily limit"],
        ["10", "tutor messages per credit"],
        ["", "Stacks with Free or Pro"],
        ["", "No subscription"],
      ],
      cta: { label: "Notify me at launch", href: `mailto:${site.contactEmail}?subject=Myllabus%20credits` },
      highlight: false,
      note: "One-time purchase",
    },
  ] as const;

  return (
    <div>
      <div className="mb-10 flex justify-center">
        <div role="radiogroup" aria-label="Billing period" className="inline-flex items-center gap-1 rounded-full bg-stone-100 p-1 ring-1 ring-stone-200">
          {(["monthly", "yearly"] as const).map((b) => (
            <button
              key={b}
              type="button"
              role="radio"
              aria-checked={billing === b}
              onClick={() => {
                setBilling(b);
              }}
              className={cn(
                "h-8 rounded-full px-4 text-sm font-medium capitalize transition-[background-color,color,box-shadow]",
                billing === b ? "bg-white text-stone-900 shadow-card" : "text-stone-600 hover:text-stone-900",
              )}
            >
              {b}
              {b === "yearly" ? <span className="ml-1.5 text-xs text-ember-700">Save 33%</span> : null}
            </button>
          ))}
        </div>
      </div>
      <div className="grid overflow-hidden rounded-3xl bg-white shadow-lift md:grid-cols-3 md:divide-x md:divide-stone-200 max-md:divide-y max-md:divide-stone-200">
        {plans.map((plan) => (
          <div key={plan.name} className={cn("relative flex flex-col px-6 py-8 md:px-8 lg:py-10", plan.highlight && "bg-gradient-to-b from-ember-50/80 to-white")}>
            {plan.highlight ? <div aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-ember-300 via-ember-500 to-ember-700" /> : null}
            <h3 className={cn("flex items-center gap-2 font-display text-base font-semibold", plan.highlight ? "text-ember-700" : "text-stone-900")}>
              {plan.name}
              {plan.highlight ? <span className="rounded-full bg-ember-100 px-2.5 py-0.5 text-xs font-medium text-ember-800">Recommended</span> : null}
            </h3>
            <div className="mt-4 flex items-baseline gap-1.5">
              <RollingNumber value={plan.price} prefix="$" className="font-display text-[44px] font-semibold tracking-tight text-stone-900" />
              <span className="text-sm text-stone-500">{plan.unit}</span>
            </div>
            <p className="mt-1 h-5 text-xs text-stone-500">{plan.note ?? ""}</p>
            <p className="mt-3 min-h-12 text-[15px] leading-6 text-stone-600">{plan.blurb}</p>
            {"signIn" in plan.cta ? (
              <button
                type="button"
                onClick={() => {
                  openSignIn({ reason: "Create your free account with Google, then open any ready-made course for free.", returnTo: landingAuthReturn });
                }}
                className={buttonClass("dark", "md", "mt-6 w-full")}
              >
                {plan.cta.label}
              </button>
            ) : (
              <a href={plan.cta.href} className={buttonClass(plan.highlight ? "primary" : "outline", "md", "mt-6 w-full")}>
                {plan.cta.label}
              </a>
            )}
            <ul className="mt-8 space-y-3 text-[15px] text-stone-700">
              {plan.features.map(([num, text]) => (
                <li key={text} className="flex gap-2.5">
                  <Check className={cn("mt-1 size-4 shrink-0", plan.highlight ? "text-ember-600" : "text-stone-400")} />
                  <span>
                    {num ? <strong className="font-semibold text-stone-900">{num} </strong> : null}
                    {text}
                  </span>
                </li>
              ))}
            </ul>
            {plan.name !== "Free" ? <p className="mt-auto pt-8 font-mono text-[11px] tracking-[0.12em] text-stone-400 uppercase">Launching soon</p> : null}
          </div>
        ))}
      </div>
    </div>
  );
}
