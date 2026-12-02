"use client";

import { createAuthClient } from "better-auth/react";
import { useState } from "react";

const authClient = createAuthClient();

export function GoogleSignIn({ available }: { available: boolean }) {
  const [status, setStatus] = useState<"idle" | "pending" | "error">("idle");

  async function signIn() {
    setStatus("pending");
    try {
      const result = await authClient.signIn.social({
        provider: "google",
        callbackURL: "/",
      });
      if (result.error) {
        setStatus("error");
      }
    } catch {
      setStatus("error");
    }
  }

  return (
    <>
      <button
        type="button"
        disabled={!available || status === "pending"}
        onClick={() => void signIn()}
      >
        Continue with Google
      </button>
      {!available && (
        <p>Google sign-in is unavailable until OAuth is configured.</p>
      )}
      {status === "error" && (
        <p role="alert">Could not start Google sign-in. Try again.</p>
      )}
    </>
  );
}
