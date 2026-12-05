import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../../lib/cn.ts";

const variants = {
  primary: "btn-ember text-white",
  dark: "bg-ink-900 text-white shadow-[0_0_0_1px_#000,inset_0_1px_0_rgb(255_255_255/0.12)] hover:bg-ink-800",
  secondary: "bg-white text-stone-900 shadow-card hover:bg-stone-50",
  ghost: "text-stone-700 hover:bg-stone-900/[0.05]",
  "ghost-dark": "text-white hover:bg-white/15",
  "ghost-ember": "text-ink-950 ring-1 ring-ink-950/25 hover:bg-white/25 hover:ring-ink-950/40",
  outline: "border border-stone-300 bg-white text-stone-800 hover:border-stone-400 hover:bg-stone-50",
  danger: "bg-danger text-white shadow-[0_0_0_1px_#b91c1c,inset_0_1px_0_rgb(255_255_255/0.2)] hover:bg-red-700",
  // Gentle red and green for low-stakes choices (popups, nudges). Destructive confirms keep `danger`.
  "success-soft": "bg-green-100 font-semibold text-green-800 ring-1 ring-green-300/70 ring-inset hover:bg-green-200/80 hover:text-green-900",
  "danger-soft": "bg-red-50 text-red-700 ring-1 ring-red-200 ring-inset hover:bg-red-100 hover:text-red-800",
  soft: "bg-ember-50 text-ember-800 hover:bg-ember-100",
} as const;

const sizes = {
  sm: "h-8 gap-1.5 rounded-lg px-3 text-[13px]",
  md: "h-10 gap-2 rounded-[10px] px-4 text-sm",
  lg: "h-12 gap-2 rounded-xl px-5 text-[15px]",
  icon: "size-10 rounded-[10px]",
  "icon-sm": "size-8 rounded-lg",
} as const;

export type ButtonVariant = keyof typeof variants;
export type ButtonSize = keyof typeof sizes;

export function buttonClass(variant: ButtonVariant = "primary", size: ButtonSize = "md", className?: string) {
  return cn(
    "inline-flex shrink-0 items-center justify-center font-medium whitespace-nowrap transition-[background-color,background-image,box-shadow,transform,color] duration-150 select-none active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
    variants[variant],
    sizes[size],
    className,
  );
}

type ButtonProps = ComponentProps<"button"> & { variant?: ButtonVariant; size?: ButtonSize };

export function Button({ variant, size, className, type = "button", ...props }: ButtonProps) {
  return <button type={type} className={buttonClass(variant, size, className)} {...props} />;
}

type LinkButtonProps = Omit<ComponentProps<typeof Link>, "className"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  children: ReactNode;
};

export function LinkButton({ variant, size, className, ...props }: LinkButtonProps) {
  return <Link className={buttonClass(variant, size, className)} {...props} />;
}
