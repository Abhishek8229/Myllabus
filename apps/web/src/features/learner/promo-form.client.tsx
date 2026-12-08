"use client";

import { useId, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Input, Label } from "../../components/ui/primitives.tsx";
import { redeemLifetimePromo } from "../../lib/api.ts";
import { describeError } from "../../lib/errors.ts";
import { useSession, useSignIn } from "../app/providers.client.tsx";
import { useBalances } from "./balances.client.tsx";

export function PromoForm() {
  const { viewer } = useSession();
  const openSignIn = useSignIn();
  const { refreshBalances } = useBalances();
  const id = useId();
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{
    text: string;
    error: boolean;
  } | null>(null);

  async function apply() {
    if (!viewer) {
      openSignIn({
        reason: "Sign in to apply a promo code to your account.",
        returnTo: "/#pricing",
      });
      return;
    }
    const value = code.trim();
    if (!value || pending) return;
    setPending(true);
    setFeedback(null);
    const result = await redeemLifetimePromo(value);
    setPending(false);
    if (!result.ok) {
      if (result.status === 401) {
        openSignIn({
          reason: "Sign in again to apply your promo code.",
          returnTo: "/#pricing",
        });
        return;
      }
      setFeedback({
        text: describeError(result.error, result.status).body,
        error: true,
      });
      return;
    }
    refreshBalances(result.data);
    setCode("");
    const pack = result.data.pack === "starter" ? "Starter" : "Builder";
    const text =
      result.data.pack === "developer"
        ? "Unlimited access is active."
        : result.data.applied
          ? `${pack} pack added to your balance.`
          : `You already redeemed the ${pack} pack.`;
    setFeedback({ text, error: false });
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void apply();
      }}
    >
      <Label htmlFor={id}>Promo code</Label>
      <div className="mt-1.5 flex items-center gap-2">
        <Input
          id={id}
          className="h-9 min-w-0"
          value={code}
          placeholder="Enter code"
          autoComplete="off"
          spellCheck={false}
          maxLength={64}
          aria-invalid={feedback?.error}
          onChange={(event) => {
            setCode(event.target.value);
            setFeedback(null);
          }}
        />
        <Button
          type="submit"
          size="sm"
          disabled={pending || (!!viewer && !code.trim())}
        >
          {pending ? "Applying…" : "Apply"}
        </Button>
      </div>
      {!viewer ? (
        <p className="mt-1.5 text-[13px] text-stone-600">
          Sign in to apply a code.
        </p>
      ) : null}
      {feedback ? (
        <p
          role={feedback.error ? "alert" : "status"}
          className={
            feedback.error
              ? "mt-2 text-[13px] text-red-800"
              : "mt-2 text-[13px] text-stone-700"
          }
        >
          {feedback.text}
        </p>
      ) : null}
    </form>
  );
}
