import { BadgeCheck, CircleX, Flame, GitFork, ListTree } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Wordmark } from "../../components/icons.tsx";
import { Card } from "../../components/ui/primitives.tsx";
import { authCallbackPath } from "../../lib/post-auth.ts";
import { authAvailable, getViewer } from "./session.ts";
import { GoogleSignInButton } from "./components/google-sign-in.client.tsx";

const benefits = [
  {
    icon: ListTree,
    title: "A roadmap that skips what you know",
    body: "Tick off known lessons and the next ones unlock.",
  },
  {
    icon: BadgeCheck,
    title: "Only verified sources",
    body: "Real videos, articles and READMEs, each linked to the original.",
  },
  {
    icon: Flame,
    title: "Progress that follows you",
    body: "Streaks, quiz scores and notes saved to your account.",
  },
  {
    icon: GitFork,
    title: "Fork and improve",
    body: "Make a private copy of any public course and edit it.",
  },
];

const errorCopy: Record<string, string> = {
  access_denied:
    "Google sign-in was cancelled. You can try again whenever you're ready.",
  account_not_linked:
    "That Google account is linked to a different sign-in. Use the account you signed up with.",
};

export async function AuthPage({
  mode,
  searchParams,
}: {
  mode: "login" | "signup";
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  // No requested page means the welcome route decides: /explore for brand-new learners, /me otherwise.
  const returnTo = authCallbackPath(params["returnTo"]);
  if (await getViewer()) redirect(returnTo);
  const rawError = params["error"];
  const error = Array.isArray(rawError) ? rawError[0] : rawError;
  const other = mode === "login" ? "/signup" : "/login";
  const otherQuery = params["returnTo"]
    ? `?returnTo=${encodeURIComponent(returnTo)}`
    : "";

  return (
    <section className="bg-page-top pt-16 pb-24">
      <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-[1fr_0.95fr]">
        <div className="animate-blur-in text-white max-lg:text-center">
          <p className="font-mono text-[11px] font-semibold tracking-[0.18em] text-ink-950 uppercase">
            {mode === "login" ? "Welcome back" : "Free account"}
          </p>
          <h1 className="text-on-ember mt-3 font-display text-4xl font-bold tracking-tight sm:text-5xl">
            {mode === "login"
              ? "Pick up where you left off"
              : "Your first course is a sentence away"}
          </h1>
          <p className="mt-4 max-w-lg text-[17px] leading-8 font-medium text-ink-950/85 max-lg:mx-auto">
            {mode === "login"
              ? "Sign in to see your roadmaps, streak and notes."
              : "Create an account with Google. There's no password to remember and nothing to pay."}
          </p>
          <ul className="mt-10 grid gap-5 text-left sm:grid-cols-2 max-lg:hidden">
            {benefits.map((b) => (
              <li key={b.title} className="flex gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/30 ring-1 ring-white/50">
                  <b.icon className="size-4 text-ink-950" />
                </span>
                <span>
                  <span className="block text-sm font-semibold text-ink-950">
                    {b.title}
                  </span>
                  <span className="mt-0.5 block text-sm leading-6 text-ink-950/80">
                    {b.body}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <Card className="mx-auto w-full max-w-md animate-pop p-8 shadow-lift sm:p-10">
          <Wordmark tone="dark" />
          <h2 className="mt-8 font-display text-2xl font-semibold text-stone-900">
            {mode === "login" ? "Sign in" : "Create your account"}
          </h2>
          <p className="mt-2 text-sm leading-6 text-stone-600">
            {mode === "login"
              ? "Use the Google account you signed up with."
              : "One click with Google. We only receive your name, email and profile photo."}
          </p>
          {error ? (
            <p
              role="alert"
              className="mt-5 flex gap-2 rounded-xl bg-danger-soft p-3 text-sm text-red-800"
            >
              <CircleX className="mt-0.5 size-4 shrink-0" />
              {errorCopy[error] ?? "Google sign-in didn't finish. Try again."}
            </p>
          ) : null}
          <div className="mt-7">
            <GoogleSignInButton
              available={authAvailable()}
              returnTo={returnTo}
              label={
                mode === "login"
                  ? "Continue with Google"
                  : "Sign up with Google"
              }
            />
          </div>
          <p className="mt-6 text-center text-sm text-stone-600">
            {mode === "login"
              ? "New to Myllabus? "
              : "Already have an account? "}
            <Link
              href={`${other}${otherQuery}`}
              className="font-medium text-ember-700 hover:underline"
            >
              {mode === "login" ? "Create an account" : "Sign in"}
            </Link>
          </p>
          <p className="mt-8 border-t border-stone-100 pt-6 text-center text-xs leading-5 text-stone-500">
            By continuing you agree to the{" "}
            <Link
              href="/terms"
              className="underline underline-offset-2 hover:text-stone-800"
            >
              Terms
            </Link>{" "}
            and{" "}
            <Link
              href="/privacy"
              className="underline underline-offset-2 hover:text-stone-800"
            >
              Privacy Policy
            </Link>
            .
          </p>
        </Card>
      </div>
    </section>
  );
}
