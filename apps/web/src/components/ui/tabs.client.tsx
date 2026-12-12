"use client";

import { useId, useLayoutEffect, useRef } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { cn } from "../../lib/cn.ts";

export interface TabItem<K extends string> {
  key: K;
  label: ReactNode;
  icon?: ReactNode;
  badge?: ReactNode;
}

const motionQuery = "(prefers-reduced-motion: reduce)";

/**
 * Slides the selection indicator to the selected tab. The CSP forbids inline style attributes, so
 * the indicator is positioned through the CSSOM. It moves FLIP-style: it jumps to the new tab's
 * size, is transformed back over the old one, then springs into place with transform only.
 */
function useIndicator(
  listRef: { current: HTMLDivElement | null },
  indicatorRef: { current: HTMLSpanElement | null },
  selected: number,
) {
  const last = useRef<{ x: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    const bar = indicatorRef.current;
    const tab = list?.querySelectorAll<HTMLElement>('[role="tab"]')[selected];
    if (!list || !bar || !tab) return;
    const place = () => {
      const next = { x: tab.offsetLeft, width: tab.offsetWidth };
      const prev = last.current;
      last.current = next;
      bar.style.width = `${next.width}px`;
      const reduced = window.matchMedia(motionQuery).matches;
      if (!prev || reduced || !list.dataset["ready"]) {
        bar.style.transition = "none";
        bar.style.transform = `translateX(${next.x}px)`;
        list.dataset["ready"] = "true";
        return;
      }
      bar.style.transition = "none";
      bar.style.transform = `translateX(${prev.x}px) scaleX(${prev.width / next.width})`;
      // Commit the start position before the transition begins.
      bar.getBoundingClientRect();
      bar.style.transition = "transform 0.45s var(--ease-spring-soft)";
      bar.style.transform = `translateX(${next.x}px)`;
    };
    place();
    // Tabs change width when fonts load or the list scrolls into a new size: follow them.
    const observer = new ResizeObserver(() => {
      last.current = null;
      place();
    });
    observer.observe(list);
    return () => {
      observer.disconnect();
    };
  }, [listRef, indicatorRef, selected]);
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
  const listRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const selectedIndex = Math.max(
    0,
    items.findIndex((item) => item.key === value),
  );
  useIndicator(listRef, indicatorRef, selectedIndex);

  function onKey(event: KeyboardEvent, index: number) {
    const last = items.length - 1;
    const next =
      event.key === "ArrowRight"
        ? index === last
          ? 0
          : index + 1
        : event.key === "ArrowLeft"
          ? index === 0
            ? last
            : index - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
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
      ref={listRef}
      role="tablist"
      aria-label={label}
      className={cn(
        "group/tabs relative isolate flex items-center gap-1 overflow-x-auto [scrollbar-width:none]",
        variant === "pill" && "rounded-xl bg-stone-100 p-1",
        variant === "underline" && "border-b border-stone-200",
        className,
      )}
    >
      {/* The sliding indicator. Until it is placed, the selected tab draws its own surface. */}
      <span
        ref={indicatorRef}
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute left-0 -z-10 origin-left opacity-0 group-data-[ready=true]/tabs:opacity-100",
          variant === "pill" &&
            "top-1 bottom-1 rounded-lg bg-white shadow-card",
          variant === "underline" && "bottom-0 h-0.5 rounded-full bg-ember-600",
        )}
      />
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
              "press-spring inline-flex shrink-0 items-center gap-1.5 text-sm font-medium whitespace-nowrap focus-visible:-outline-offset-2 [&_svg]:size-4",
              variant === "pill" && "h-8 rounded-lg px-3",
              variant === "pill" &&
                (selected
                  ? "bg-white text-stone-900 shadow-card group-data-[ready=true]/tabs:bg-transparent group-data-[ready=true]/tabs:shadow-none"
                  : "text-stone-600 hover:text-stone-900"),
              variant === "underline" && "-mb-px h-11 border-b-2 px-3",
              variant === "underline" &&
                (selected
                  ? "border-ember-600 text-stone-900 group-data-[ready=true]/tabs:border-transparent"
                  : "border-transparent text-stone-600 hover:text-stone-900"),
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
