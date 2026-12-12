"use client";

import { RefreshCw } from "lucide-react";
import { Button, LinkButton } from "../components/ui/button.tsx";
import { site } from "../lib/site.ts";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main id="main">
      <section className="bg-page-top pt-20 pb-32">
        <div className="mx-auto max-w-2xl px-4 text-center">
          <p className="font-mono text-[11px] font-semibold tracking-[0.18em] text-ink-950 uppercase">
            Error 500
          </p>
          <h1 className="text-on-ember mt-3 font-display text-4xl font-bold text-white sm:text-5xl">
            Something broke on our side
          </h1>
          <p className="mx-auto mt-4 max-w-md text-[17px] leading-8 font-medium text-ink-950/85">
            Your courses and progress are safe. Try again, and if it keeps
            happening, tell us what you were doing.
          </p>
          {error.digest ? (
            <p className="mt-3 font-mono text-xs text-ink-950/75">
              Reference {error.digest}
            </p>
          ) : null}
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <Button size="lg" variant="secondary" onClick={reset}>
              <RefreshCw /> Try again
            </Button>
            <LinkButton
              href={`${site.repoUrl}/issues/new`}
              size="lg"
              variant="ghost-ember"
            >
              Report the problem
            </LinkButton>
          </div>
        </div>
      </section>
    </main>
  );
}
