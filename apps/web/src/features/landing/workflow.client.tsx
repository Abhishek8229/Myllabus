"use client";

import {
  BookOpen,
  Check,
  CircleCheck,
  FileText,
  Lock,
  MessageSquare,
  Pause,
  Play,
  Search,
  Sparkles,
} from "lucide-react";
import { useEffect, useState } from "react";
import { GitHubIcon, YouTubeIcon } from "../../components/icons.tsx";
import { cn } from "../../lib/cn.ts";
import { useReducedMotion } from "../../lib/reduced-motion.ts";

const steps = [
  {
    key: "intake",
    label: "Tell it where you are",
    title: "Start from zero, or from what you know",
    body: "Name a topic. Keep “Start from beginner” ticked, or untick it and describe what you've already learned. Steer it toward a goal if you have one.",
  },
  {
    key: "sources",
    label: "It finds real lessons",
    title: "Real videos, articles and READMEs",
    body: "A background worker searches YouTube, GitHub and the open web, fetches each candidate and keeps the ones it can verify. The model picks among them by ID, so it never writes a link.",
  },
  {
    key: "tree",
    label: "You get a skill tree",
    title: "A roadmap you can skip ahead in",
    body: "Lessons are arranged by prerequisite. Tick off what you already know and the next nodes unlock.",
  },
  {
    key: "study",
    label: "Study with help",
    title: "Notes, a quiz and a tutor for every lesson",
    body: "Each lesson opens beside its source with a summary, a five-question quiz quoted from the source, and a tutor that answers from the transcript.",
  },
] as const;

type StepKey = (typeof steps)[number]["key"];
const DURATION = 6500;

/** Auto-advancing workflow tabs with a timed progress bar per step. */
export function WorkflowShowcase() {
  const [active, setActive] = useState(0);
  // Hovering or focusing inside the showcase holds it; the pause button holds it until pressed again.
  const [hovered, setHovered] = useState(false);
  const [held, setHeld] = useState(false);
  const reduced = useReducedMotion();
  const paused = hovered || held || reduced;

  useEffect(() => {
    if (paused) return;
    const t = window.setTimeout(() => {
      setActive((a) => (a + 1) % steps.length);
    }, DURATION);
    return () => {
      window.clearTimeout(t);
    };
  }, [active, paused]);

  const step = steps[active] ?? steps[0];

  return (
    <div
      className="grid gap-8 lg:grid-cols-[0.9fr_1.1fr] lg:gap-14"
      onMouseEnter={() => {
        setHovered(true);
      }}
      onMouseLeave={() => {
        setHovered(false);
      }}
      onFocusCapture={() => {
        setHovered(true);
      }}
      onBlurCapture={() => {
        setHovered(false);
      }}
    >
      <div>
        <ol className="space-y-2">
          {steps.map((s, i) => {
            const on = i === active;
            return (
              <li key={s.key}>
                <button
                  type="button"
                  aria-current={on ? "step" : undefined}
                  onClick={() => {
                    setActive(i);
                  }}
                  className={cn(
                    "press-spring group relative w-full overflow-hidden rounded-2xl p-5 text-left",
                    on ? "bg-white shadow-card" : "hover:bg-white/70",
                  )}
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={cn(
                        "grid size-7 place-items-center rounded-full text-xs font-semibold tabular-nums transition-[background-color,color,scale] duration-500 ease-spring",
                        on
                          ? "scale-110 bg-ember-500 text-white"
                          : "bg-stone-200 text-stone-700",
                      )}
                    >
                      {i + 1}
                    </span>
                    <span
                      className={cn(
                        "font-display text-[15px] font-semibold",
                        on ? "text-stone-900" : "text-stone-600",
                      )}
                    >
                      {s.label}
                    </span>
                  </div>
                  <div
                    className={cn(
                      "grid transition-[grid-template-rows] duration-500",
                      on ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
                    )}
                  >
                    <div className="overflow-hidden">
                      <span className="mt-3 block font-display text-lg font-semibold text-stone-900">
                        {s.title}
                      </span>
                      <span className="mt-1.5 block text-[15px] leading-7 text-stone-600">
                        {s.body}
                      </span>
                    </div>
                  </div>
                  {on ? (
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 100 2"
                      preserveAspectRatio="none"
                      className="absolute inset-x-0 bottom-0 h-0.5 w-full"
                    >
                      <line
                        key={`${active}-${String(paused)}`}
                        x1="0"
                        x2="100"
                        y1="1"
                        y2="1"
                        strokeWidth="2"
                        pathLength={100}
                        className={cn(
                          "stroke-ember-500",
                          paused
                            ? ""
                            : "draw-path [animation-duration:6.5s] [animation-timing-function:linear]",
                        )}
                      />
                    </svg>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ol>
        {reduced ? null : (
          <button
            type="button"
            onClick={() => {
              setHeld((h) => !h);
            }}
            aria-pressed={held}
            className="press-spring mt-3 ml-5 inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-stone-700 ring-1 ring-stone-200 hover:bg-white hover:text-stone-900"
          >
            {held ? (
              <Play className="size-3.5" aria-hidden="true" />
            ) : (
              <Pause className="size-3.5" aria-hidden="true" />
            )}
            {held ? "Play the steps" : "Pause the steps"}
          </button>
        )}
      </div>
      <div className="relative min-h-[420px] overflow-hidden rounded-3xl bg-ink-950 p-5 shadow-lift sm:p-8">
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[radial-gradient(80%_60%_at_80%_0%,rgb(249_102_26/0.42),transparent_70%)]"
        />
        <div
          aria-hidden="true"
          className="grid-dots absolute inset-0 opacity-30"
        />
        <div className="relative" key={step.key}>
          <StepVisual step={step.key} />
        </div>
      </div>
    </div>
  );
}

function StepVisual({ step }: { step: StepKey }) {
  switch (step) {
    case "intake":
      return <IntakeVisual />;
    case "sources":
      return <SourcesVisual />;
    case "tree":
      return <TreeVisual />;
    case "study":
      return <StudyVisual />;
    default: {
      const unreachable: never = step;
      return unreachable;
    }
  }
}

function TypedLine({
  text,
  delay = 0,
  className,
}: {
  text: string;
  delay?: number;
  className?: string;
}) {
  const [shown, setShown] = useState("");
  useEffect(() => {
    let i = 0;
    let timer = window.setTimeout(function tick() {
      i++;
      setShown(text.slice(0, i));
      if (i < text.length) timer = window.setTimeout(tick, 32);
    }, delay);
    return () => {
      window.clearTimeout(timer);
    };
  }, [text, delay]);
  return (
    <span className={className}>
      {shown}
      {shown.length < text.length ? (
        <span className="ml-px inline-block h-4 w-px animate-caret bg-ember-400 align-middle" />
      ) : null}
    </span>
  );
}

function IntakeVisual() {
  return (
    <div className="mx-auto max-w-md space-y-3 pt-4">
      <div className="animate-fade-up rounded-2xl bg-white p-4 shadow-lift">
        <p className="text-xs font-medium text-stone-400">Topic</p>
        <p className="mt-1 text-[15px] font-medium text-stone-900">
          <TypedLine text="PostgreSQL for backend developers" />
        </p>
      </div>
      <div className="animate-fade-up rounded-2xl bg-white p-4 shadow-lift [animation-delay:1.2s]">
        <div className="flex items-center gap-2 text-sm text-stone-700">
          <span className="grid size-4 place-items-center rounded border border-stone-300 bg-white" />
          Start from beginner
        </div>
        <p className="mt-3 text-xs font-medium text-stone-400">
          What have you learned so far?
        </p>
        <p className="mt-1 text-[14px] leading-6 text-stone-700">
          <TypedLine
            delay={1600}
            text="I write SELECT and JOIN queries daily but have never looked at a query plan."
          />
        </p>
      </div>
      <div className="flex animate-fade-up justify-end [animation-delay:3.6s]">
        <span className="btn-ember inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-white">
          <Sparkles className="size-4" /> Build my course
        </span>
      </div>
    </div>
  );
}

const sources = [
  {
    icon: YouTubeIcon,
    tone: "text-red-500",
    title: "Reading EXPLAIN ANALYZE output",
    meta: "youtube.com, 18 min",
    delay: "",
  },
  {
    icon: FileText,
    tone: "text-stone-500",
    title: "How Postgres chooses an index",
    meta: "postgresql.org, article",
    delay: "[animation-delay:500ms]",
  },
  {
    icon: GitHubIcon,
    tone: "text-stone-800",
    title: "pg-index-advisor / README.md",
    meta: "github.com, MIT",
    delay: "[animation-delay:1s]",
  },
  {
    icon: YouTubeIcon,
    tone: "text-red-500",
    title: "B-tree vs GIN vs BRIN",
    meta: "youtube.com, 24 min",
    delay: "[animation-delay:1.5s]",
  },
];

function SourcesVisual() {
  return (
    <div className="mx-auto max-w-md pt-2">
      <div className="mb-4 flex items-center gap-2 text-xs font-semibold text-ember-200">
        <Search className="size-3.5" /> Verifying sources
      </div>
      <ul className="space-y-2.5">
        {sources.map((s) => (
          <li
            key={s.title}
            className={cn(
              "flex animate-fade-up items-center gap-3 rounded-xl bg-white/[0.06] p-3.5 ring-1 ring-white/10 backdrop-blur",
              s.delay,
            )}
          >
            <span className="grid size-9 place-items-center rounded-lg bg-white">
              <s.icon className={cn("size-4", s.tone)} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-white">
                {s.title}
              </p>
              <p className="text-xs text-stone-400">{s.meta}</p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-green-500/15 px-2 py-0.5 text-[11px] font-medium text-green-300">
              <Check className="size-3" /> Verified
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TreeVisual() {
  const nodes = [
    { x: 160, y: 34, label: "Query basics", state: "done" },
    { x: 60, y: 118, label: "Indexes", state: "done" },
    { x: 260, y: 118, label: "EXPLAIN", state: "next" },
    { x: 60, y: 202, label: "Index types", state: "next" },
    { x: 260, y: 202, label: "Join plans", state: "locked" },
    { x: 160, y: 286, label: "Tuning", state: "locked" },
  ];
  const edges = [
    [0, 1],
    [0, 2],
    [1, 3],
    [2, 4],
    [3, 5],
    [4, 5],
  ] as const;
  return (
    <svg
      viewBox="0 0 320 320"
      className="mx-auto w-full max-w-md"
      role="img"
      aria-label="Example skill tree"
    >
      {edges.map(([a, b], i) => {
        const from = nodes[a];
        const to = nodes[b];
        if (!from || !to) return null;
        return (
          <path
            key={i}
            d={`M${from.x} ${from.y + 16} C${from.x} ${(from.y + to.y) / 2}, ${to.x} ${(from.y + to.y) / 2}, ${to.x} ${to.y - 16}`}
            fill="none"
            pathLength={100}
            strokeWidth="1.5"
            strokeDasharray="100"
            className={cn(
              "draw-path stroke-ember-300/70",
              i > 1 && "[animation-delay:400ms]",
              i > 3 && "[animation-delay:800ms]",
            )}
          />
        );
      })}
      {nodes.map((n, i) => (
        <g
          key={n.label}
          className={cn(
            "animate-pop",
            i > 0 && "[animation-delay:300ms]",
            i > 2 && "[animation-delay:700ms]",
            i > 4 && "[animation-delay:1.1s]",
          )}
        >
          <rect
            x={n.x - 52}
            y={n.y - 16}
            width="104"
            height="32"
            rx="10"
            className={cn(
              n.state === "done"
                ? "fill-ember-500"
                : n.state === "next"
                  ? "fill-white"
                  : "fill-white/10 stroke-white/20",
            )}
          />
          <text
            x={n.x}
            y={n.y + 4}
            textAnchor="middle"
            className={cn(
              "font-sans text-[11px] font-medium",
              n.state === "done"
                ? "fill-white"
                : n.state === "next"
                  ? "fill-stone-900"
                  : "fill-stone-400",
            )}
          >
            {n.label}
          </text>
        </g>
      ))}
    </svg>
  );
}

function StudyVisual() {
  return (
    <div className="mx-auto grid max-w-lg gap-3 pt-2 sm:grid-cols-[1fr_1.1fr]">
      <div className="animate-fade-up overflow-hidden rounded-2xl bg-white/[0.06] ring-1 ring-white/10">
        <div className="grid aspect-video place-items-center bg-gradient-to-br from-ember-900 to-ink-900">
          <YouTubeIcon className="size-9 text-white/90" />
        </div>
        <div className="p-3">
          <p className="text-xs font-medium text-white">
            Reading EXPLAIN ANALYZE output
          </p>
          <p className="mt-0.5 text-[11px] text-stone-400">
            Open original source
          </p>
        </div>
      </div>
      <div className="space-y-2.5">
        <div className="animate-fade-up rounded-2xl rounded-br-md bg-ember-600 p-3 text-[13px] leading-5 text-white [animation-delay:400ms]">
          Why does the planner pick a sequential scan here?
        </div>
        <div className="animate-fade-up rounded-2xl rounded-bl-md bg-white p-3 text-[13px] leading-5 text-stone-800 [animation-delay:1.2s]">
          The table is small enough that reading it in order beats jumping
          through the index.
          <span className="mt-2 flex items-center gap-1.5 text-xs font-medium text-ember-700">
            <MessageSquare className="size-3" /> From the transcript at 12:34
          </span>
        </div>
        <div className="flex animate-fade-up items-center gap-2 rounded-xl bg-white/[0.06] p-2.5 text-[12px] text-stone-300 ring-1 ring-white/10 [animation-delay:2s]">
          <CircleCheck className="size-4 text-green-400" /> Quiz: 5 of 5, each
          answer quoted from the source
        </div>
        <div className="flex animate-fade-up items-center gap-2 rounded-xl bg-white/[0.06] p-2.5 text-[12px] text-stone-300 ring-1 ring-white/10 [animation-delay:2.6s]">
          <Lock className="size-3.5 text-stone-500" />{" "}
          <BookOpen className="size-3.5" /> Next: Index types unlocked
        </div>
      </div>
    </div>
  );
}
