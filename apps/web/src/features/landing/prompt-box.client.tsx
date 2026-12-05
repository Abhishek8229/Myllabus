"use client";

import { ArrowRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import type { ReactNode } from "react";
import { cn } from "../../lib/cn.ts";
import { topicSearchPath } from "../../lib/post-auth.ts";
import { exampleTopics } from "../../lib/topics.ts";
import { useSession, useSignIn } from "../app/providers.client.tsx";



/** Types the example topics into the placeholder, one character at a time, and deletes them. */
export function useTypedPlaceholder(enabled: boolean, items = exampleTopics) {
  const [text, setText] = useState("");
  useEffect(() => {
    if (!enabled) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let item = 0;
    let char = 0;
    let deleting = false;
    let timer = 0;
    const tick = () => {
      const word = items[item % items.length] ?? "";
      if (reduce) {
        setText(word);
        return;
      }
      if (!deleting) {
        char++;
        setText(word.slice(0, char));
        if (char >= word.length) {
          deleting = true;
          timer = window.setTimeout(tick, 1800);
          return;
        }
        timer = window.setTimeout(tick, 55 + Math.random() * 45);
      } else {
        char--;
        setText(word.slice(0, char));
        if (char <= 0) {
          deleting = false;
          item++;
          timer = window.setTimeout(tick, 350);
          return;
        }
        timer = window.setTimeout(tick, 28);
      }
    };
    timer = window.setTimeout(tick, 900);
    return () => {
      window.clearTimeout(timer);
    };
  }, [enabled, items]);
  return text;
}

/** The orbiting light trace around the prompt surface. Pure SVG, so it needs no inline styles. */
export function OrbitFrame({ className, radius = 18 }: { className?: string; radius?: number }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg aria-hidden="true" className={cn("pointer-events-none absolute inset-0 size-full overflow-visible", className)}>
      <defs>
        <linearGradient id={`orbit-${id}`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#fff3ea" stopOpacity="0" />
          <stop offset="0.4" stopColor="#ffd3b5" />
          <stop offset="0.7" stopColor="#f9661a" />
          <stop offset="1" stopColor="#ea540b" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="100%" height="100%" rx={radius} fill="none" strokeWidth="1.5" className="stroke-white/25" />
      <rect
        x="0"
        y="0"
        width="100%"
        height="100%"
        rx={radius}
        fill="none"
        strokeWidth="2"
        strokeLinecap="round"
        pathLength={100}
        strokeDasharray="14 86"
        stroke={`url(#orbit-${id})`}
        className="animate-orbit"
      />
    </svg>
  );
}

export function HeroPromptBox() {
  const router = useRouter();
  const { viewer } = useSession();
  const openSignIn = useSignIn();
  const [topic, setTopic] = useState("");
  const [focused, setFocused] = useState(false);
  const typed = useTypedPlaceholder(!focused && topic === "");
  const inputId = useId();

  function go() {
    // A topic search always lands on /new with the topic, so the course match runs first.
    const target = topicSearchPath(topic.trim() || typed);
    if (viewer) router.push(target);
    else
      openSignIn({
        reason: "Sign in with Google to build this course. Your first sign-in creates a free account.",
        returnTo: target,
      });
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        go();
      }}
      className="relative mx-auto w-full max-w-2xl animate-blur-in [animation-delay:240ms]"
    >
      <div className="relative rounded-[20px] bg-white/[0.97] p-2 shadow-[0_24px_60px_-24px_rgb(10_10_11/0.65),0_0_0_1px_rgb(255_255_255/0.4)]">
        <OrbitFrame radius={20} />
        <div className="flex items-center gap-2">
          <label htmlFor={inputId} className="sr-only">
            What do you want to learn?
          </label>
          <span className="pl-3 font-mono text-[11px] font-medium tracking-[0.14em] text-ember-700 uppercase max-sm:hidden">Learn</span>
          <div className="relative min-w-0 flex-1">
            <input
              id={inputId}
              value={topic}
              maxLength={200}
              autoComplete="off"
              onChange={(e) => {
                setTopic(e.target.value);
              }}
              onFocus={() => {
                setFocused(true);
              }}
              onBlur={() => {
                setFocused(false);
              }}
              className="h-12 w-full bg-transparent px-2 text-base text-stone-900 placeholder:text-transparent focus:outline-none"
              placeholder="Any topic"
            />
            {topic === "" ? (
              <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-2 flex items-center truncate text-base text-stone-400">
                {focused ? "Type any topic…" : typed}
                {!focused ? <span className="ml-px inline-block h-5 w-[1.5px] animate-caret bg-ember-500" /> : null}
              </span>
            ) : null}
          </div>
          <button type="submit" className="btn-ember inline-flex h-11 shrink-0 items-center gap-2 rounded-[14px] px-4 text-sm font-semibold text-white sm:px-5">
            <span className="max-sm:sr-only">Build my course</span>
            <ArrowRight className="size-4" />
          </button>
        </div>
      </div>
    </form>
  );
}

const digitShift = [
  "translate-y-0",
  "-translate-y-[10%]",
  "-translate-y-[20%]",
  "-translate-y-[30%]",
  "-translate-y-[40%]",
  "-translate-y-[50%]",
  "-translate-y-[60%]",
  "-translate-y-[70%]",
  "-translate-y-[80%]",
  "-translate-y-[90%]",
];

/** Odometer-style number: each digit is a 0-9 column moved with a static translate class. */
export function RollingNumber({ value, className, prefix }: { value: number; className?: string; prefix?: ReactNode }) {
  const digits = String(Math.max(0, Math.round(value))).split("");
  return (
    <span className={cn("inline-flex items-baseline tabular-nums", className)} aria-label={`${typeof prefix === "string" ? prefix : ""}${value}`}>
      {prefix ? <span aria-hidden="true">{prefix}</span> : null}
      <span aria-hidden="true" className="inline-flex h-[1em] items-start overflow-hidden leading-none">
        {digits.map((d, i) => (
          <span key={`${digits.length}-${i}`} className={cn("flex shrink-0 flex-col transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]", digitShift[Number(d)])}>
            {digitShift.map((_, n) => (
              <span key={n} className="block h-[1em] leading-none">
                {n}
              </span>
            ))}
          </span>
        ))}
      </span>
    </span>
  );
}
