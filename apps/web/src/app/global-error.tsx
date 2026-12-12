"use client";

import "./globals.css";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="bg-page-top grid min-h-dvh place-items-center px-4 text-center">
        <div className="max-w-md">
          <h1 className="text-on-ember font-display text-4xl font-bold text-white">
            Myllabus didn&apos;t load
          </h1>
          <p className="mt-4 text-[17px] leading-8 font-medium text-ink-950/85">
            A core part of the page failed. Reloading usually fixes it.
          </p>
          <button
            type="button"
            onClick={reset}
            className="mt-8 h-12 rounded-xl bg-white px-6 font-medium text-stone-900 shadow-lift hover:bg-stone-100"
          >
            Reload
          </button>
        </div>
      </body>
    </html>
  );
}
