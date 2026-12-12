import {
  CircleX,
  Compass,
  Hourglass,
  KeyRound,
  Lock,
  RefreshCw,
  SearchX,
  ShieldBan,
  TriangleExclamationPoint,
  Unplug,
} from "lucide-react";
import type { ReactNode } from "react";
import { LinkButton } from "../../components/ui/button.tsx";
import { cn } from "../../lib/cn.ts";
import { describeError } from "../../lib/errors.ts";
import { Countdown } from "./providers.client.tsx";

function StatusIcon({ status }: { status: number }) {
  const c = "size-6";
  switch (status) {
    case 401:
      return <KeyRound className={c} />;
    case 403:
      return <ShieldBan className={c} />;
    case 404:
      return <SearchX className={c} />;
    case 409:
      return <RefreshCw className={c} />;
    case 422:
      return <TriangleExclamationPoint className={c} />;
    case 429:
      return <Hourglass className={c} />;
    case 503:
      return <Unplug className={c} />;
    default:
      return <CircleX className={c} />;
  }
}

/**
 * Full-panel state for 401, 403, 404, 409, 422, 429 and 503 responses, using the copy table in
 * lib/errors.ts. 429 adds a live countdown from Retry-After.
 */
export function StatusPanel({
  status,
  error,
  retryAfter,
  returnTo,
  actions,
  className,
}: {
  status: number;
  error?: string | null;
  retryAfter?: number | undefined;
  returnTo?: string;
  actions?: ReactNode;
  className?: string;
}) {
  const copy = describeError(error, status);
  return (
    <div
      className={cn(
        "mx-auto max-w-lg rounded-3xl bg-white p-8 text-center shadow-lift sm:p-10",
        className,
      )}
    >
      <span
        className={cn(
          "mx-auto grid size-14 place-items-center rounded-2xl ring-1",
          status === 429 || status === 503
            ? "bg-ember-50 text-ember-700 ring-ember-100"
            : status === 404
              ? "bg-stone-100 text-stone-600 ring-stone-200"
              : "bg-danger-soft text-red-700 ring-red-100",
        )}
      >
        <StatusIcon status={status} />
      </span>
      <p className="mt-5 text-sm text-stone-500">Error {status || "offline"}</p>
      <h2 className="mt-2 font-display text-2xl font-semibold text-stone-900">
        {copy.title}
      </h2>
      <p className="mt-2 text-[15px] leading-7 text-stone-600">{copy.body}</p>
      {status === 429 && retryAfter ? (
        <Countdown
          seconds={retryAfter}
          className="mt-4 text-sm text-ember-700"
        />
      ) : null}
      <div className="mt-7 flex flex-wrap justify-center gap-2">
        {actions ??
          (status === 401 ? (
            <LinkButton
              href={`/login${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ""}`}
            >
              <Lock /> Sign in
            </LinkButton>
          ) : (
            <>
              <LinkButton href="/explore" variant="outline">
                <Compass /> Explore courses
              </LinkButton>
              <LinkButton href="/">Go home</LinkButton>
            </>
          ))}
      </div>
    </div>
  );
}

/** Compact inline banner for partial failures (one panel of a page). */
export function StatusBanner({
  tone = "ember",
  icon,
  title,
  children,
  action,
  className,
}: {
  tone?: "ember" | "danger" | "info" | "neutral";
  icon?: ReactNode;
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-3 rounded-2xl p-4 ring-1 [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0",
        tone === "ember" && "bg-ember-50 text-ember-900 ring-ember-200",
        tone === "danger" && "bg-danger-soft text-red-900 ring-red-200",
        tone === "info" && "bg-info-soft text-blue-900 ring-blue-200",
        tone === "neutral" && "bg-stone-50 text-stone-800 ring-stone-200",
        className,
      )}
    >
      {icon}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{title}</p>
        {children ? (
          <div className="mt-0.5 text-sm leading-6 opacity-85">{children}</div>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
  className,
}: {
  icon: ReactNode;
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center rounded-3xl border border-dashed border-stone-300 bg-white/60 px-6 py-14 text-center",
        className,
      )}
    >
      <span className="grid size-12 place-items-center rounded-2xl bg-ember-50 text-ember-700 ring-1 ring-ember-100 [&_svg]:size-5">
        {icon}
      </span>
      <h3 className="mt-4 font-display text-lg font-semibold text-stone-900">
        {title}
      </h3>
      {children ? (
        <div className="mt-1.5 max-w-md text-sm leading-6 text-stone-600">
          {children}
        </div>
      ) : null}
      {action ? (
        <div className="mt-6 flex flex-wrap justify-center gap-2">{action}</div>
      ) : null}
    </div>
  );
}
