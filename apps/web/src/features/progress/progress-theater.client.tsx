"use client";

import {
  ArrowRight,
  Check,
  Info,
  RefreshCw,
  Sparkles,
  Wifi,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { LogoMark } from "../../components/icons.tsx";
import { LinkButton } from "../../components/ui/button.tsx";
import { fetchProgress, progressSchema } from "../../lib/api.ts";
import type { FailureDetail, Progress } from "../../lib/api.ts";
import { cn } from "../../lib/cn.ts";
import { describeError } from "../../lib/errors.ts";
import { useDashboard } from "../learner/dashboard-state.client.tsx";
import { markRoadmapArrival } from "../roadmap/roadmap-arrival.ts";
import { BuildDiagnostics, BuilderContact } from "./build-diagnostics.tsx";

const stages = [
  {
    label: "Analyze Topic",
    pill: "Analyzing your topic",
    line: "Working out what your course should cover based on your goal.",
  },
  {
    label: "Structure Syllabus",
    pill: "Structuring your syllabus",
    line: "Organizing topics into modules and putting prerequisites first.",
  },
  {
    label: "Prepare Roadmap",
    pill: "Preparing your roadmap",
    line: "Getting the syllabus ready to open as a roadmap.",
  },
] as const;

function syllabusStage({ stage, pct }: Progress) {
  switch (stage) {
    case "PLANNING":
      // At 5% the topic evidence is ready and curriculum design begins.
      return pct < 5 ? 0 : 1;
    case "VALIDATING_DAG":
    case "DISCOVERING":
    case "INGESTING":
    case "RANKING":
    case "ASSEMBLING":
      return 2;
    case null:
    default:
      return -1;
  }
}

const cacheHitLines = [
  "Matching your goal to a verified course…",
  "Applying what you already know…",
  "Marking the lessons you can skip…",
  "Preparing your first lesson…",
];

const genericWords = [
  "video lessons",
  "READMEs",
  "articles",
  "prerequisites",
  "quiz questions",
  "transcripts",
  "summaries",
  "skill tree",
  "practice",
  "chapters",
  "examples",
  "open source",
];

const BUILD_PROGRESS_DURATION_MS = 7 * 60 * 1000;
const BUILD_PROGRESS_LIMIT = 99;

type Connection = "stream" | "polling" | "reconnecting";

export function ProgressTheater({
  requestId,
  initial,
}: {
  requestId: string;
  initial: Progress;
}) {
  const router = useRouter();
  const [progress, setProgress] = useState<Progress>(initial);
  const [connection, setConnection] = useState<Connection>("stream");
  const [startedAt] = useState(() => Date.now());
  const [now, setNow] = useState(startedAt);
  const [line, setLine] = useState(0);
  const navigationStarted = useRef(false);
  const { result } = useDashboard();
  const topic = result?.ok
    ? (result.data.requests.find((r) => r.id === requestId)?.topic ?? null)
    : null;

  // Live updates: SSE first, with GET polling as the fallback.
  useEffect(() => {
    if (initial.status !== "WAITING") return;
    let poll = 0;
    let closed = false;
    const apply = (raw: string) => {
      try {
        const parsed = progressSchema.safeParse(JSON.parse(raw));
        if (parsed.success) setProgress(parsed.data);
      } catch {
        // Ignore malformed frames; the next event or poll corrects the state.
      }
    };
    const startPolling = () => {
      if (poll || closed) return;
      setConnection("polling");
      poll = window.setInterval(() => {
        void fetchProgress(requestId).then((r) => {
          if (r.ok) {
            setProgress(r.data);
            if (r.data.status !== "WAITING") window.clearInterval(poll);
          }
        });
      }, 2000);
    };
    let source: EventSource | null = null;
    if (typeof EventSource === "undefined") startPolling();
    else {
      source = new EventSource(
        `/api/requests/${encodeURIComponent(requestId)}/events`,
      );
      const handler = (e: MessageEvent) => {
        if (typeof e.data === "string") apply(e.data);
      };
      source.addEventListener("stage", handler);
      source.addEventListener("ready", (e) => {
        handler(e);
        source?.close();
      });
      source.addEventListener("failed", (e) => {
        handler(e);
        source?.close();
      });
      source.onerror = () => {
        source?.close();
        setConnection("reconnecting");
        startPolling();
      };
    }
    return () => {
      closed = true;
      source?.close();
      window.clearInterval(poll);
    };
  }, [initial.status, requestId]);

  // Clock for progress animation and the rotating cache-hit copy.
  useEffect(() => {
    const t = window.setInterval(() => {
      setNow(Date.now());
    }, 250);
    const l = window.setInterval(() => {
      setLine((n) => n + 1);
    }, 3200);
    return () => {
      window.clearInterval(t);
      window.clearInterval(l);
    };
  }, []);

  // After the reveal time, a waiting stream can still be one poll behind. Nudge it.
  const revealAt = Date.parse(progress.minRevealAt);
  const revealPending = now < revealAt;
  useEffect(() => {
    if (progress.status !== "WAITING" || revealPending || progress.pct < 100)
      return;
    const t = window.setTimeout(() => {
      void fetchProgress(requestId).then((r) => {
        if (r.ok) setProgress(r.data);
      });
    }, 600);
    return () => {
      window.clearTimeout(t);
    };
  }, [progress.status, progress.pct, revealPending, requestId]);

  const cacheHit = progress.stage === null && progress.pct >= 100;
  const { courseId, slug } = progress;
  const target = courseId && slug ? `/c/${courseId}/${slug}` : null;
  useEffect(() => {
    if (progress.status !== "READY" || !target || !courseId) return;
    router.prefetch(target);
    const t = window.setTimeout(() => {
      if (navigationStarted.current) return;
      navigationStarted.current = true;
      markRoadmapArrival(courseId, !cacheHit);
      router.push(target, { scroll: false });
    }, 1400);
    return () => {
      window.clearTimeout(t);
    };
  }, [cacheHit, courseId, progress.status, router, target]);

  const ready = progress.status === "READY";
  const stageIndex =
    ready || cacheHit ? stages.length - 1 : syllabusStage(progress);
  const current = stages[stageIndex] ?? null;

  const words = useMemo(() => {
    const base = topic ? topic.split(/\s+/).filter((w) => w.length > 2) : [];
    return [...base.map((w) => w.toLowerCase()), topic ?? "", ...genericWords]
      .filter(Boolean)
      .slice(0, 16);
  }, [topic]);

  if (progress.status === "FAILED")
    return (
      <FailureCard
        requestId={requestId}
        error={progress.error}
        topic={topic}
        diagnostics={progress.diagnostics ?? []}
      />
    );

  const elapsedMs = Math.max(0, now - startedAt);
  const buildPct =
    Math.min(1, elapsedMs / BUILD_PROGRESS_DURATION_MS) * BUILD_PROGRESS_LIMIT;
  const cacheStartedAt = revealAt - 15000;
  const cachePct = Math.min(
    96,
    Math.max(0, ((now - cacheStartedAt) / 15000) * 96),
  );
  const pct = ready ? 100 : cacheHit ? cachePct : buildPct;
  const displayedPct = cacheHit ? Math.round(pct) : Math.floor(pct);
  const showRefiningMessage =
    !ready && !cacheHit && elapsedMs >= BUILD_PROGRESS_DURATION_MS;
  const pill = ready
    ? cacheHit
      ? "Course ready"
      : "Syllabus ready"
    : cacheHit
      ? "Personalizing your course"
      : (current?.pill ?? "Queued");
  const title = ready
    ? cacheHit
      ? "Your course is ready"
      : "Your roadmap is ready"
    : topic
      ? `Building “${topic}”`
      : "Building your course";
  const body = ready
    ? cacheHit
      ? "Opening your roadmap…"
      : "Syllabus ready — opening your roadmap to fetch lesson sources..."
    : cacheHit
      ? (cacheHitLines[line % cacheHitLines.length] ?? "")
      : (current?.line ??
        "Your request is next in line. This usually starts within a few seconds.");

  return (
    <div
      className={cn(
        "mx-auto max-w-3xl motion-safe:transition-opacity motion-safe:duration-300 motion-safe:ease-out-soft",
        ready &&
          target &&
          "motion-safe:opacity-75 motion-safe:delay-[1100ms] motion-safe:starting:opacity-100",
      )}
    >
      <Stepper index={stageIndex} />
      <div className="mt-6 overflow-hidden rounded-3xl bg-white shadow-lift">
        <div className="relative h-56 overflow-hidden sm:h-64">
          <div
            aria-hidden="true"
            className="mask-fade-b absolute inset-0 flex flex-wrap content-center justify-center gap-2 px-6 py-8 opacity-70"
          >
            {words.concat(words).map((w, i) => (
              <span
                key={`${w}-${i}`}
                className={cn(
                  "rounded-md bg-ember-50/80 px-2.5 py-1 font-mono text-[12px] text-ember-900/50",
                  i % 3 === 0 && "animate-drift",
                  i % 3 === 1 && "animate-drift [animation-delay:1.5s]",
                  i % 3 === 2 && "animate-drift [animation-delay:3s]",
                )}
              >
                {w}
              </span>
            ))}
          </div>
          <div className="absolute inset-0 grid place-items-center">
            <div className="flex flex-col items-center gap-3">
              <span className="relative grid size-16 place-items-center rounded-full bg-white shadow-lift">
                {!ready ? (
                  <span className="absolute inset-0 animate-pulse-ring rounded-full ring-2 ring-ember-300" />
                ) : null}
                {ready ? (
                  <span className="grid size-10 animate-pop place-items-center rounded-full bg-success text-white">
                    <Check className="size-5" />
                  </span>
                ) : (
                  <>
                    <svg
                      viewBox="0 0 64 64"
                      aria-hidden="true"
                      className="absolute inset-0 size-16 animate-spin [animation-duration:1.4s]"
                    >
                      <circle
                        cx="32"
                        cy="32"
                        r="29"
                        fill="none"
                        strokeWidth="3"
                        className="stroke-stone-100"
                      />
                      <path
                        d="M32 3a29 29 0 0 1 29 29"
                        fill="none"
                        strokeWidth="3"
                        strokeLinecap="round"
                        className="stroke-ember-500"
                      />
                    </svg>
                    <LogoMark className="size-8" />
                  </>
                )}
              </span>
              <span
                className="rounded-md bg-stone-900/[0.06] px-3 py-1 font-mono text-[11px] font-medium tracking-[0.14em] text-stone-700 uppercase backdrop-blur"
                aria-live="polite"
              >
                {pill}
              </span>
            </div>
          </div>
        </div>
        <div className="px-6 pb-8 text-center sm:px-12">
          <h1 className="font-display text-2xl font-semibold text-stone-900 sm:text-[28px]">
            {title}
          </h1>
          <p
            className="mx-auto mt-3 max-w-lg text-[15px] leading-7 text-stone-600"
            aria-live="polite"
          >
            <span key={body} className="block motion-safe:animate-fade-up">
              {body}
            </span>
          </p>
          <div className="mx-auto mt-7 max-w-md">
            <svg
              role="progressbar"
              aria-label="Course progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={displayedPct}
              viewBox="0 0 100 4"
              preserveAspectRatio="none"
              className="h-1.5 w-full overflow-hidden rounded-full"
            >
              <rect width="100" height="4" rx="2" className="fill-stone-200" />
              <rect
                width={pct}
                height="4"
                rx="2"
                className="fill-ember-500 motion-safe:transition-[width] motion-safe:duration-200 motion-safe:ease-linear"
              />
            </svg>
            <div className="mt-2 flex items-center justify-between font-mono text-xs text-stone-500 tabular-nums">
              <span>{displayedPct}%</span>
              {ready ||
              (!revealPending &&
                progress.pct >= 100 &&
                !showRefiningMessage) ? (
                <span>{ready ? "Done" : "Finishing up…"}</span>
              ) : null}
            </div>
            <div role="status">
              {showRefiningMessage ? (
                <p className="mt-3 text-sm leading-6 text-stone-700">
                  Don&apos;t worry, we&apos;re refining your course to make it
                  great — good things take time.
                </p>
              ) : null}
            </div>
          </div>
          {ready && target && courseId ? (
            <LinkButton
              href={target}
              size="lg"
              className="mt-7"
              scroll={false}
              onNavigate={(event) => {
                if (navigationStarted.current) {
                  event.preventDefault();
                  return;
                }
                navigationStarted.current = true;
                markRoadmapArrival(courseId, !cacheHit);
              }}
            >
              {cacheHit ? "Open your course" : "Open your roadmap"}{" "}
              <ArrowRight />
            </LinkButton>
          ) : null}
        </div>
        <div className="border-t border-stone-100 bg-stone-50 px-6 py-5 sm:px-8">
          <p className="flex items-center gap-2 text-sm font-semibold text-stone-800">
            <Info className="size-4 text-stone-500" /> What happens next
          </p>
          <p className="mt-1.5 text-sm leading-6 text-stone-600">
            {cacheHit
              ? "A course like this already exists, so it's free and won't use your daily limit. We'll open the roadmap with the lessons you know already marked."
              : "You can leave this page. The course keeps building, and you'll find it under My courses › Requests when it's done."}
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500">
            <span className="inline-flex items-center gap-1.5">
              <Wifi
                className={cn(
                  "size-3.5",
                  connection === "stream" ? "text-success" : "text-ember-600",
                )}
              />
              {connection === "stream"
                ? "Live updates"
                : connection === "polling"
                  ? "Checking every 2 seconds"
                  : "Reconnecting…"}
            </span>
            <Link
              href="/me"
              className="font-medium text-stone-700 hover:text-ember-700"
            >
              Go to My courses
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

function Stepper({ index }: { index: number }) {
  return (
    <ol
      aria-label="Syllabus stages"
      className="flex flex-wrap items-center justify-center gap-x-1 gap-y-2 px-1 sm:gap-x-2"
    >
      {stages.map((s, i) => {
        const done = i < index;
        const active = i === index;
        return (
          <li
            key={s.label}
            aria-current={active ? "step" : undefined}
            className="flex items-center gap-1 sm:gap-2"
          >
            <span
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap ring-1 motion-safe:transition-colors motion-safe:duration-300 sm:text-[13px]",
                done && "bg-white text-stone-800 ring-stone-200",
                active && "bg-ink-900 text-white ring-ink-900",
                !done && !active && "text-ink-950/80 ring-ink-950/20",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "grid size-4 place-items-center rounded-full",
                  done && "bg-success text-white",
                )}
              >
                {done ? (
                  <Check className="size-3" />
                ) : active ? (
                  <span className="size-2 rounded-full bg-ember-400 motion-safe:animate-pulse" />
                ) : (
                  <span className="font-mono text-[11px]">{i + 1}</span>
                )}
              </span>
              <span>
                {s.label}
                {done ? <span className="sr-only">, complete</span> : null}
              </span>
            </span>
            {i < stages.length - 1 ? (
              <span
                aria-hidden="true"
                className={cn(
                  "hidden h-px w-3 sm:inline-block sm:w-5 motion-safe:transition-colors",
                  done ? "bg-ink-950/60" : "bg-ink-950/20",
                )}
              />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

export function FailureCard({
  error,
  topic,
  requestId,
  diagnostics,
  unreadable = false,
}: {
  error: string | null;
  topic: string | null;
  requestId: string;
  diagnostics: readonly FailureDetail[];
  unreadable?: boolean;
}) {
  const copy = describeError(error, 503);
  const retry = topic ? `/new?topic=${encodeURIComponent(topic)}` : "/new";
  const contactDetails = diagnostics.length
    ? diagnostics
    : [{ label: "Course build", code: error ?? "GENERATION_FAILED" }];
  return (
    <div className="mx-auto max-w-xl overflow-hidden rounded-3xl bg-white shadow-lift">
      <div
        className="bg-gradient-to-b from-danger-soft to-white px-8 pt-10 pb-6 text-center"
        role="alert"
      >
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-white text-red-600 shadow-card">
          <RefreshCw className="size-6" />
        </span>
        <h1 className="mt-5 font-display text-2xl font-semibold text-stone-900">
          {unreadable ? "We couldn’t read your build" : copy.title}
        </h1>
        {diagnostics.length ? (
          <div className="mx-auto mt-4 max-w-sm text-left">
            <BuildDiagnostics details={diagnostics} />
          </div>
        ) : (
          <>
            <p className="mx-auto mt-2 max-w-sm text-[15px] leading-7 text-stone-600">
              {copy.body}
            </p>
            <p className="mt-2 font-mono text-xs break-all text-red-700">
              {contactDetails[0]?.code}
            </p>
          </>
        )}
      </div>
      <div className="px-8 pb-8">
        {!unreadable ? (
          <p className="rounded-xl bg-stone-50 p-3 text-center text-sm text-stone-600 ring-1 ring-stone-200">
            <Sparkles className="mr-1.5 inline size-4 text-ember-600" />
            Failed courses don&apos;t count toward your daily limit.
          </p>
        ) : null}
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <BuilderContact requestId={requestId} details={contactDetails} />
        </div>
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          <LinkButton
            href={unreadable ? `/requests/${requestId}` : retry}
            variant="outline"
          >
            <RefreshCw /> {unreadable ? "Check build status" : "Try again"}
          </LinkButton>
          <LinkButton href="/explore" variant="outline">
            Browse existing courses
          </LinkButton>
        </div>
      </div>
    </div>
  );
}
