"use client";

import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { cn } from "../../lib/cn.ts";

/**
 * Native <dialog> wrapper. showModal() gives focus trapping, Escape to close and an inert
 * background without a portal library.
 */
export function Dialog({
  open,
  onClose,
  eyebrow,
  title,
  description,
  children,
  footer,
  variant = "center",
  className,
}: {
  open: boolean;
  onClose: () => void;
  /** Optional label above the title, such as an uppercase pill. */
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  variant?: "center" | "right" | "bottom";
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className={cn(
        "m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-visible bg-transparent p-0 text-foreground backdrop:bg-transparent open:flex",
        variant === "center" && "max-w-md",
        variant === "right" && "mr-0 h-dvh max-h-dvh w-full max-w-[460px]",
        variant === "bottom" && "mb-0 w-full max-w-none",
      )}
    >
      <div
        className={cn(
          "flex w-full flex-col bg-white shadow-lift",
          variant === "center" && "animate-pop rounded-2xl",
          variant === "right" && "sheet-right h-full",
          variant === "bottom" && "sheet-up max-h-[85dvh] rounded-t-3xl",
          className,
        )}
      >
        <div className="flex items-start gap-3 px-6 pt-6">
          <div className="min-w-0 flex-1">
            {eyebrow ? <div className="mb-3">{eyebrow}</div> : null}
            <h2 className="font-display text-lg font-semibold text-stone-900">
              {title}
            </h2>
            {description ? (
              <p className="mt-1 text-sm leading-6 text-stone-600">
                {description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mt-1 -mr-2 grid size-9 place-items-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-900"
          >
            <X className="size-4" />
          </button>
        </div>
        {children ? (
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            {children}
          </div>
        ) : (
          <div className="h-5" />
        )}
        {footer ? (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-stone-100 px-6 py-4">
            {footer}
          </div>
        ) : null}
      </div>
    </dialog>
  );
}
