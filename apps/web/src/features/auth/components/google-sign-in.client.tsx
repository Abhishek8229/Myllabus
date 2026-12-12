"use client";

import { createAuthClient } from "better-auth/react";
import { useState } from "react";
import { GoogleIcon } from "../../../components/icons.tsx";
import { Spinner } from "../../../components/ui/primitives.tsx";
import { cn } from "../../../lib/cn.ts";
import { welcomePath } from "../../../lib/post-auth.ts";

export const authClient = createAuthClient();

/**
 * "Continue with Google". Calls POST /api/auth/sign-in/social with provider "google"; Better Auth
 * redirects to Google and back to `returnTo`. The first sign-in creates the account. Without a
 * `returnTo`, the welcome route picks /explore for brand-new learners and /me for returning ones.
 */
export function GoogleSignInButton({
  available,
  returnTo = welcomePath,
  label = "Continue with Google",
  className,
}: {
  available: boolean;
  returnTo?: string;
  label?: string;
  className?: string;
}) {
  const [status, setStatus] = useState<"idle" | "pending" | "error">("idle");

  async function signIn() {
    setStatus("pending");
    try {
      const result = await authClient.signIn.social({
        provider: "google",
        callbackURL: returnTo,
        errorCallbackURL:
          returnTo === welcomePath
            ? "/login"
            : `/login?returnTo=${encodeURIComponent(returnTo)}`,
      });
      if (result.error) setStatus("error");
    } catch {
      setStatus("error");
    }
  }

  return (
    <div className="w-full">
      <button
        type="button"
        disabled={!available || status === "pending"}
        onClick={() => void signIn()}
        className={cn(
          "press-spring flex h-12 w-full items-center justify-center gap-3 rounded-xl bg-white px-4 text-[15px] font-medium whitespace-nowrap text-stone-900 shadow-[0_0_0_1px_rgb(28_25_23/0.14),0_1px_2px_rgb(28_25_23/0.06)] hover:bg-stone-50 hover:shadow-[0_0_0_1px_rgb(28_25_23/0.22),0_4px_12px_-4px_rgb(28_25_23/0.18)] disabled:cursor-not-allowed disabled:opacity-60",
          className,
        )}
      >
        {status === "pending" ? (
          <Spinner className="size-[18px]" />
        ) : (
          <GoogleIcon />
        )}
        {status === "pending" ? "Opening Google…" : label}
      </button>
      {!available ? (
        <p className="mt-3 text-center text-sm text-stone-500">
          Sign-in is offline on this server until Google OAuth is configured.
        </p>
      ) : null}
      {status === "error" ? (
        <p role="alert" className="mt-3 text-center text-sm text-danger">
          Google sign-in didn&apos;t start. Try again.
        </p>
      ) : null}
    </div>
  );
}

export async function signOut() {
  await authClient.signOut();
}
