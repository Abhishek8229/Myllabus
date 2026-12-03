"use client";

import { useId, useRef } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { cn } from "../../lib/cn.ts";

export interface TabItem<K extends string> {
  key: K;
  label: ReactNode;
  icon?: ReactNode;
  badge?: ReactNode;
}

/** WAI-ARIA tabs with roving focus. The parent owns the selected key and renders the panel. */
export function Tabs<K extends string>({
  items,
  value,
  onChange,
  className,
  variant = "pill",
  label,
}: {
  items: TabItem<K>[];
  value: K;
  onChange: (key: K) => void;
  className?: string;
  variant?: "pill" | "underline";
  label: string;
}) {
  const id = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKey(event: KeyboardEvent, index: number) {
    const last = items.length - 1;
    const next = event.key === "ArrowRight" ? (index === last ? 0 : index + 1) : event.key === "ArrowLeft" ? (index === 0 ? last : index - 1) : event.key === "Home" ? 0 : event.key === "End" ? last : null;
    if (next === null) return;
    event.preventDefault();
    const item = items[next];
    if (item) {
      onChange(item.key);
      refs.current[next]?.focus();
    }
  }

  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn(
        "flex items-center gap-1 overflow-x-auto [scrollbar-width:none]",
        variant === "pill" && "rounded-xl bg-stone-100 p-1",
        variant === "underline" && "border-b border-stone-200",
        className,
      )}
    >
      {items.map((item, index) => {
        const selected = item.key === value;
        return (
          <button
            key={item.key}
            ref={(el) => {
              refs.current[index] = el;
            }}
            id={`${id}-${item.key}`}
            role="tab"
            type="button"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => {
              onChange(item.key);
            }}
            onKeyDown={(e) => {
              onKey(e, index);
            }}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 text-sm font-medium whitespace-nowrap transition-colors [&_svg]:size-4",
              variant === "pill" && "h-8 rounded-lg px-3",
              variant === "pill" && (selected ? "bg-white text-stone-900 shadow-card" : "text-stone-600 hover:text-stone-900"),
              variant === "underline" && "-mb-px h-11 border-b-2 px-3",
              variant === "underline" && (selected ? "border-ember-500 text-stone-900" : "border-transparent text-stone-500 hover:text-stone-800"),
            )}
          >
            {item.icon}
            {item.label}
            {item.badge}
          </button>
        );
      })}
    </div>
  );
}
