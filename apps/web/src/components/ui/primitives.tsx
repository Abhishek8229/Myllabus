import type { ComponentProps, ReactNode } from "react";
import { cn } from "../../lib/cn.ts";

const badgeTones = {
  neutral: "bg-stone-100 text-stone-700 ring-stone-200",
  ember: "bg-ember-50 text-ember-800 ring-ember-200",
  success: "bg-success-soft text-green-800 ring-green-200",
  danger: "bg-danger-soft text-red-800 ring-red-200",
  info: "bg-info-soft text-blue-800 ring-blue-200",
  dark: "bg-ink-800 text-stone-100 ring-white/10",
} as const;

export function Badge({
  tone = "neutral",
  className,
  ...props
}: ComponentProps<"span"> & { tone?: keyof typeof badgeTones }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset [&_svg]:size-3",
        badgeTones[tone],
        className,
      )}
      {...props}
    />
  );
}

export function Card({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn("rounded-2xl bg-white shadow-card", className)}
      {...props}
    />
  );
}

export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      aria-hidden="true"
      className={cn("skeleton rounded-lg", className)}
      {...props}
    />
  );
}

export function Label({ className, ...props }: ComponentProps<"label">) {
  return (
    <label
      className={cn("text-sm font-medium text-stone-800", className)}
      {...props}
    />
  );
}

const field =
  "w-full rounded-xl border border-stone-500/80 bg-white px-3.5 text-[15px] text-stone-900 shadow-[0_1px_2px_rgb(28_25_23/0.04)] transition-[border-color,box-shadow,outline-color] duration-150 placeholder:text-stone-500 hover:border-stone-600 focus:border-ember-700 focus:outline-2 focus:-outline-offset-1 focus:outline-ember-700 disabled:cursor-not-allowed disabled:bg-stone-50 aria-[invalid=true]:border-danger";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(field, "h-11", className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      className={cn(field, "min-h-24 resize-y py-3 leading-6", className)}
      {...props}
    />
  );
}

export function Select({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      className={cn(field, "h-11 appearance-none pr-9", className)}
      {...props}
    />
  );
}

export function CharCount({
  value,
  max,
  className,
}: {
  value: number;
  max: number;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "font-mono text-xs tabular-nums",
        value > max ? "text-danger" : "text-stone-500",
        className,
      )}
    >
      {value}/{max}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-md border border-stone-300 bg-stone-50 px-1.5 py-0.5 font-mono text-[11px] text-stone-600 shadow-[inset_0_-1px_0_rgb(0_0_0/0.08)]">
      {children}
    </kbd>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={cn("size-4 animate-spin", className)}
      aria-hidden="true"
    >
      <circle
        cx="12"
        cy="12"
        r="9"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.2"
        strokeWidth="3"
      />
      <path
        d="M21 12a9 9 0 0 0-9-9"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Fill steps as literal classes, so Tailwind generates them. The fill scales; it never animates width. */
const fillSteps = [
  "scale-x-0",
  "scale-x-[0.05]",
  "scale-x-[0.1]",
  "scale-x-[0.15]",
  "scale-x-[0.2]",
  "scale-x-[0.25]",
  "scale-x-[0.3]",
  "scale-x-[0.35]",
  "scale-x-[0.4]",
  "scale-x-[0.45]",
  "scale-x-[0.5]",
  "scale-x-[0.55]",
  "scale-x-[0.6]",
  "scale-x-[0.65]",
  "scale-x-[0.7]",
  "scale-x-[0.75]",
  "scale-x-[0.8]",
  "scale-x-[0.85]",
  "scale-x-[0.9]",
  "scale-x-[0.95]",
  "scale-x-100",
] as const;

/** SVG progress bar: no inline styles, so it stays within the strict style CSP. */
export function ProgressBar({
  value,
  className,
  tone = "ember",
  label,
}: {
  value: number;
  className?: string;
  tone?: "ember" | "dark" | "success";
  label?: string;
}) {
  const pct = Math.min(100, Math.max(0, value));
  const fill =
    tone === "ember"
      ? "fill-ember-500"
      : tone === "success"
        ? "fill-success"
        : "fill-ink-900";
  const step = fillSteps[Math.round(pct / 5)] ?? "scale-x-0";
  return (
    <svg
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      aria-label={label}
      viewBox="0 0 100 4"
      preserveAspectRatio="none"
      className={cn("h-1.5 w-full overflow-hidden rounded-full", className)}
    >
      <rect width="100" height="4" rx="2" className="fill-stone-200" />
      <rect
        width="100"
        height="4"
        rx="2"
        className={cn(
          fill,
          step,
          "origin-left transition-[scale] duration-700 ease-spring-soft [transform-box:fill-box]",
        )}
      />
    </svg>
  );
}

export function ProgressRing({
  value,
  size = 44,
  stroke = 4,
  className,
  children,
}: {
  value: number;
  size?: number;
  stroke?: number;
  className?: string;
  children?: ReactNode;
}) {
  const pct = Math.min(100, Math.max(0, value));
  const r = (size - stroke) / 2;
  return (
    <span className={cn("relative inline-grid place-items-center", className)}>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        aria-hidden="true"
        className="-rotate-90"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          className="stroke-stone-200"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          pathLength={100}
          strokeDasharray="100"
          strokeDashoffset={100 - pct}
          className="stroke-ember-500 transition-[stroke-dashoffset] duration-700"
        />
      </svg>
      {children ? (
        <span className="absolute inset-0 grid place-items-center">
          {children}
        </span>
      ) : null}
    </span>
  );
}

export function Avatar({
  name,
  image,
  className,
}: {
  name: string;
  image?: string | null | undefined;
  className?: string;
}) {
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return (
    <span
      className={cn(
        "relative inline-grid size-8 shrink-0 place-items-center overflow-hidden rounded-full bg-ember-100 text-xs font-semibold text-ember-800 ring-1 ring-black/5",
        className,
      )}
    >
      {initials || "?"}
      {image ? (
        // Google profile photos are remote URLs; next/image would add a style attribute the CSP blocks.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={image}
          alt=""
          referrerPolicy="no-referrer"
          className="absolute inset-0 size-full object-cover"
        />
      ) : null}
    </span>
  );
}

export function SectionEyebrow({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <p className={cn("text-sm font-semibold text-ember-700", className)}>
      {children}
    </p>
  );
}
