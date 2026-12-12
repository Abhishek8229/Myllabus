"use client";

import { CircleCheck, CircleX, Info, Timer, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { Wordmark } from "../../components/icons.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Dialog } from "../../components/ui/dialog.client.tsx";
import { cn } from "../../lib/cn.ts";
import type { ApiFailure } from "../../lib/errors.ts";
import { describeError, formatWait } from "../../lib/errors.ts";
import {
  limitHits,
  scopeKey,
  writeLocal,
  readLocal,
} from "../../lib/local-store.ts";
import { landingAuthReturn, welcomePath } from "../../lib/post-auth.ts";
import type { Viewer } from "../auth/session.ts";
import { DashboardProvider } from "../learner/dashboard-state.client.tsx";
import { BalanceProvider } from "../learner/balances.client.tsx";
import { GoogleSignInButton } from "../auth/components/google-sign-in.client.tsx";

// ---------------------------------------------------------------- session

interface SessionValue {
  viewer: Viewer | null;
  authAvailable: boolean;
}
const SessionContext = createContext<SessionValue>({
  viewer: null,
  authAvailable: false,
});
export const useSession = () => useContext(SessionContext);

// ---------------------------------------------------------------- toasts

type ToastTone = "success" | "error" | "info" | "limit";
interface Toast {
  id: number;
  tone: ToastTone;
  title: string;
  body?: string | undefined;
  until?: number | undefined;
  action?: { label: string; onClick: () => void } | undefined;
}
interface ToastInput {
  tone?: ToastTone;
  title: string;
  body?: string;
  retryAfter?: number;
  action?: { label: string; onClick: () => void };
}
const ToastContext = createContext<(t: ToastInput) => void>(() => undefined);
export const useToast = () => useContext(ToastContext);

// ---------------------------------------------------------------- sign-in modal

interface SignInRequest {
  reason?: string;
  returnTo?: string;
}
const SignInContext = createContext<(r?: SignInRequest) => void>(
  () => undefined,
);
export const useSignIn = () => useContext(SignInContext);

export function AppProviders({
  viewer,
  authAvailable,
  children,
}: SessionValue & { children: ReactNode }) {
  const pathname = usePathname();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [signIn, setSignIn] = useState<SignInRequest | null>(null);
  const counter = useRef(0);

  const push = useCallback((t: ToastInput) => {
    counter.current += 1;
    const id = counter.current;
    const until = t.retryAfter ? Date.now() + t.retryAfter * 1000 : undefined;
    setToasts((all) => [
      ...all.slice(-3),
      {
        id,
        tone: t.tone ?? "info",
        title: t.title,
        body: t.body,
        until,
        action: t.action,
      },
    ]);
    window.setTimeout(
      () => {
        setToasts((all) => all.filter((x) => x.id !== id));
      },
      t.tone === "limit" ? 12000 : 6000,
    );
  }, []);

  const session = useMemo(
    () => ({ viewer, authAvailable }),
    [viewer, authAvailable],
  );
  const openSignIn = useCallback(
    (r?: SignInRequest) => {
      // Sign-in from the landing page opens the free library; elsewhere it returns to the page.
      const fallback = pathname === "/" ? landingAuthReturn : pathname;
      setSignIn({
        reason: r?.reason ?? "Sign in to save your progress and build courses.",
        returnTo: r?.returnTo ?? fallback,
      });
    },
    [pathname],
  );

  return (
    <SessionContext value={session}>
      <ToastContext value={push}>
        <SignInContext value={openSignIn}>
          <DashboardProvider
            key={viewer?.id ?? "anonymous"}
            userId={viewer?.id ?? null}
          >
            <BalanceProvider userId={viewer?.id ?? null}>
              {children}
            </BalanceProvider>
          </DashboardProvider>
          <Dialog
            open={signIn !== null}
            onClose={() => {
              setSignIn(null);
            }}
            title={<Wordmark tone="dark" />}
          >
            <div className="pb-2">
              <h3 className="font-display text-xl font-semibold text-stone-900">
                Sign in to Myllabus
              </h3>
              <p className="mt-1.5 text-sm leading-6 text-stone-600">
                {signIn?.reason}
              </p>
              <div className="mt-6">
                <GoogleSignInButton
                  available={authAvailable}
                  returnTo={signIn?.returnTo ?? welcomePath}
                />
              </div>
              <p className="mt-5 text-center text-xs leading-5 text-stone-500">
                New here? The same button creates your free account. By
                continuing you agree to the{" "}
                <Link
                  className="underline underline-offset-2 hover:text-stone-800"
                  href="/terms"
                >
                  Terms
                </Link>{" "}
                and{" "}
                <Link
                  className="underline underline-offset-2 hover:text-stone-800"
                  href="/privacy"
                >
                  Privacy Policy
                </Link>
                .
              </p>
            </div>
          </Dialog>
          <ToastViewport
            toasts={toasts}
            onDismiss={(id) => {
              setToasts((all) => all.filter((x) => x.id !== id));
            }}
          />
        </SignInContext>
      </ToastContext>
    </SessionContext>
  );
}

function ToastViewport({
  toasts,
  onDismiss,
}: {
  toasts: Toast[];
  onDismiss: (id: number) => void;
}) {
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4 sm:right-4 sm:left-auto sm:items-end"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.tone === "error" ? "alert" : "status"}
          className="pointer-events-auto flex w-full max-w-sm animate-fade-up items-start gap-3 rounded-2xl bg-ink-900 p-4 text-white shadow-lift ring-1 ring-white/10"
        >
          <span
            className={cn(
              "mt-0.5 [&_svg]:size-4",
              t.tone === "success" && "text-green-400",
              t.tone === "error" && "text-red-400",
              t.tone === "info" && "text-ember-300",
              t.tone === "limit" && "text-ember-400",
            )}
          >
            {t.tone === "success" ? (
              <CircleCheck />
            ) : t.tone === "error" ? (
              <CircleX />
            ) : t.tone === "limit" ? (
              <Timer />
            ) : (
              <Info />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{t.title}</p>
            {t.body ? (
              <p className="mt-0.5 text-[13px] leading-5 text-stone-300">
                {t.body}
              </p>
            ) : null}
            {t.until ? (
              <Countdown
                until={t.until}
                className="mt-1.5 text-[13px] text-ember-300"
              />
            ) : null}
            {t.action ? (
              <button
                type="button"
                onClick={t.action.onClick}
                className="mt-2 text-[13px] font-medium text-ember-300 underline underline-offset-2 hover:text-ember-200"
              >
                {t.action.label}
              </button>
            ) : null}
          </div>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => {
              onDismiss(t.id);
            }}
            className="-m-1 grid size-7 place-items-center rounded-md text-stone-400 hover:bg-white/10 hover:text-white"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

/** Current time, refreshed on an interval. Components read time from here, never during render. */
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => {
      setNow(Date.now());
    }, intervalMs);
    return () => {
      window.clearInterval(t);
    };
  }, [intervalMs]);
  return now;
}

/** Live "Try again in 4m 12s" countdown. Pass an absolute `until` or a Retry-After `seconds`. */
export function Countdown({
  until,
  seconds,
  className,
  prefix = "Try again in",
}: {
  until?: number;
  seconds?: number;
  className?: string;
  prefix?: string;
}) {
  const [target] = useState(() => until ?? Date.now() + (seconds ?? 0) * 1000);
  const now = useNow();
  const left = Math.max(0, (target - now) / 1000);
  return (
    <p
      className={cn("font-mono tabular-nums", className)}
      aria-live="off"
      suppressHydrationWarning
    >
      {left > 0 ? `${prefix} ${formatWait(left)}` : "You can try again now."}
    </p>
  );
}

/**
 * One place that turns API failures into UI: 401 opens the sign-in modal, 429 shows a
 * Retry-After countdown (and remembers it for quota meters), 409 offers a reload, and the rest
 * become toasts with plain-language copy from lib/errors.ts.
 */
export function useApiFailure() {
  const toast = useToast();
  const openSignIn = useSignIn();
  const router = useRouter();
  const { viewer } = useSession();
  return useCallback(
    (failure: ApiFailure, context?: { action?: string; reason?: string }) => {
      const copy = describeError(failure.error, failure.status);
      if (failure.status === 401) {
        openSignIn(context?.reason ? { reason: context.reason } : undefined);
        return;
      }
      if (failure.status === 429) {
        if (context?.action && failure.retryAfter) {
          const key = scopeKey(viewer?.id ?? null, "limits");
          const hits = readLocal(key, limitHits, {});
          writeLocal(key, {
            ...hits,
            [context.action]: new Date(
              Date.now() + failure.retryAfter * 1000,
            ).toISOString(),
          });
        }
        toast({
          tone: "limit",
          title: copy.title,
          body: copy.body,
          ...(failure.retryAfter ? { retryAfter: failure.retryAfter } : {}),
        });
        return;
      }
      if (failure.status === 409) {
        toast({
          tone: "error",
          title: copy.title,
          body: copy.body,
          action: {
            label: "Reload course",
            onClick: () => {
              router.refresh();
            },
          },
        });
        return;
      }
      if (failure.error === "OFFLINE") {
        toast({
          tone: "error",
          title: "You're offline",
          body: "Check your connection and try again.",
        });
        return;
      }
      toast({ tone: "error", title: copy.title, body: copy.body });
    },
    [openSignIn, router, toast, viewer],
  );
}

export function SignInPromptButton({
  children,
  reason,
  returnTo,
  className,
}: {
  children: ReactNode;
  reason: string;
  returnTo?: string;
  className?: string;
}) {
  const open = useSignIn();
  return (
    <Button
      className={className}
      onClick={() => {
        open({ reason, ...(returnTo ? { returnTo } : {}) });
      }}
    >
      {children}
    </Button>
  );
}
