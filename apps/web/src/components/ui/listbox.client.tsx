"use client";

import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { cn } from "../../lib/cn.ts";

export interface ListboxOption {
  key: string;
  label: string;
  icon?: ReactNode;
}

/**
 * A select-only combobox (WAI-ARIA APG) styled like the header popovers: a pill trigger showing
 * the label and current value, and a floating white panel. Arrow keys, Home/End and typeahead
 * move the active option; Enter or Space picks it; Escape, Tab and outside clicks close.
 */
export function Listbox({
  label,
  value,
  options,
  onChange,
  columns = 1,
  className,
}: {
  label: string;
  value: string;
  options: readonly ListboxOption[];
  onChange: (value: string) => void;
  /** Two columns from the sm breakpoint, for long lists such as Topics. */
  columns?: 1 | 2;
  className?: string;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.key === value),
  );
  const [active, setActive] = useState(selectedIndex);
  const typed = useRef({ text: "", at: 0 });
  const selected = options[selectedIndex];
  const filtered = Boolean(value);

  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => {
      if (
        box.current &&
        e.target instanceof Node &&
        !box.current.contains(e.target)
      )
        setOpen(false);
    };
    document.addEventListener("mousedown", click);
    return () => {
      document.removeEventListener("mousedown", click);
    };
  }, [open]);

  // Keep the active option in view while the keyboard moves through a scrolling list.
  useEffect(() => {
    if (!open) return;
    list.current
      ?.querySelector<HTMLElement>(`[data-index="${String(active)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  function show(index = selectedIndex) {
    setActive(index);
    setOpen(true);
  }
  function close() {
    setOpen(false);
    trigger.current?.focus();
  }
  function pick(index: number) {
    const option = options[index];
    if (option && option.key !== value) onChange(option.key);
    close();
  }
  function typeahead(char: string) {
    const now = Date.now();
    const text =
      (now - typed.current.at < 600 ? typed.current.text : "") +
      char.toLowerCase();
    typed.current = { text, at: now };
    const start = open ? active : selectedIndex;
    const order = [...options.keys()].map(
      (i) => (start + (text.length === 1 ? 1 : 0) + i) % options.length,
    );
    const hit = order.find((i) =>
      options[i]?.label.toLowerCase().startsWith(text),
    );
    if (hit !== undefined) {
      if (open) setActive(hit);
      else show(hit);
    }
  }

  function onKeyDown(e: KeyboardEvent) {
    const last = options.length - 1;
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        show(
          e.key === "ArrowUp" ? Math.max(0, selectedIndex - 1) : selectedIndex,
        );
      } else if (e.key.length === 1 && /\S/.test(e.key)) typeahead(e.key);
      return;
    }
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setActive((i) => Math.min(last, i + 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        setActive((i) => Math.max(0, i - 1));
        break;
      case "Home":
        e.preventDefault();
        setActive(0);
        break;
      case "End":
        e.preventDefault();
        setActive(last);
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        pick(active);
        break;
      case "Escape":
        e.preventDefault();
        close();
        break;
      case "Tab":
        setOpen(false);
        break;
      default:
        if (e.key.length === 1 && /\S/.test(e.key)) typeahead(e.key);
    }
  }

  return (
    <div ref={box} className={cn("relative", className)}>
      <button
        ref={trigger}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-labelledby={`${id}-label ${id}-value`}
        {...(open
          ? { "aria-activedescendant": `${id}-${String(active)}` }
          : {})}
        data-filtered={filtered ? "true" : undefined}
        onClick={() => {
          if (open) setOpen(false);
          else show();
        }}
        onKeyDown={onKeyDown}
        className={cn(
          "press-spring group inline-flex h-9 w-full items-center gap-1.5 rounded-full pr-2.5 pl-3.5 text-[13px] ring-1 outline-none focus-visible:ring-2 focus-visible:ring-ember-700",
          filtered
            ? "bg-ember-50 ring-ember-300 hover:bg-ember-100/70"
            : "bg-white ring-stone-200 hover:bg-stone-50 hover:ring-stone-300",
          open && "ring-2 ring-ember-700",
        )}
      >
        <span
          id={`${id}-label`}
          className={cn(filtered ? "text-ember-700" : "text-stone-500")}
        >
          {label}
        </span>
        <span
          id={`${id}-value`}
          className={cn(
            "flex min-w-0 items-center gap-1.5 truncate font-semibold",
            filtered ? "text-ember-900" : "text-stone-900",
          )}
        >
          {filtered && selected?.icon ? (
            <span className="inline-flex shrink-0 [&_svg]:size-3.5">
              {selected.icon}
            </span>
          ) : null}
          <span className="truncate">{selected?.label ?? ""}</span>
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "ml-auto size-4 shrink-0 transition-[rotate] duration-500 ease-spring",
            filtered ? "text-ember-700" : "text-stone-500",
            open && "rotate-180",
          )}
        />
      </button>
      {open ? (
        <div
          className={cn(
            "absolute top-full left-0 z-50 mt-2 animate-pop overflow-hidden rounded-2xl bg-white shadow-lift",
            columns === 2
              ? "w-[min(26rem,calc(100vw-2rem))]"
              : "w-[max(100%,14rem)]",
          )}
        >
          <p className="border-b border-stone-100 px-4 pt-3 pb-2 text-xs font-medium text-stone-600">
            {label}
          </p>
          <ul
            ref={list}
            id={`${id}-list`}
            role="listbox"
            aria-labelledby={`${id}-label`}
            tabIndex={-1}
            className={cn(
              "max-h-80 overflow-y-auto overscroll-contain p-1.5",
              columns === 2 && "grid gap-x-1 sm:grid-cols-2",
            )}
          >
            {options.map((option, index) => {
              const isSelected = index === selectedIndex;
              return (
                <li
                  key={option.key}
                  id={`${id}-${String(index)}`}
                  data-index={index}
                  role="option"
                  aria-selected={isSelected}
                  onMouseMove={() => {
                    if (active !== index) setActive(index);
                  }}
                  onMouseDown={(e) => {
                    // Keep focus on the trigger so the panel does not blur-close first.
                    e.preventDefault();
                  }}
                  onClick={() => {
                    pick(index);
                  }}
                  className={cn(
                    "flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] transition-colors select-none",
                    index === active
                      ? "bg-stone-100 text-stone-900"
                      : "text-stone-700",
                    isSelected && "bg-ember-50 font-semibold text-ember-900",
                    isSelected && index === active && "bg-ember-100/70",
                  )}
                >
                  {option.icon ? (
                    <span className="inline-flex size-4 shrink-0 items-center justify-center [&_svg]:size-4">
                      {option.icon}
                    </span>
                  ) : null}
                  <span className="min-w-0 flex-1 truncate">
                    {option.label}
                  </span>
                  <Check
                    aria-hidden="true"
                    className={cn(
                      "size-4 shrink-0 text-ember-600",
                      isSelected ? "opacity-100" : "opacity-0",
                    )}
                  />
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
