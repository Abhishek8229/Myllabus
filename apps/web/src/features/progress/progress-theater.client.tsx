"use client";

import { ArrowRight, Check, Info, RefreshCw, Sparkles, Wifi } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { LogoMark } from "../../components/icons.tsx";
import { LinkButton } from "../../components/ui/button.tsx";
import { ProgressBar } from "../../components/ui/primitives.tsx";
import { fetchProgress, progressSchema } from "../../lib/api.ts";
import type { FailureDetail, Progress } from "../../lib/api.ts";
import { cn } from "../../lib/cn.ts";
import { describeError } from "../../lib/errors.ts";
import { useDashboard } from "../learner/dashboard-state.client.tsx";
import { BuildDiagnostics, BuilderContact } from "./build-diagnostics.tsx";

const stages = [
  { key: "PLANNING", label: "Plan", pill: "Planning the syllabus", line: "Breaking the topic into modules and lessons." },
  { key: "VALIDATING_DAG", label: "Order", pill: "Ordering prerequisites", line: "Checking that every lesson comes after what it depends on." },
  { key: "DISCOVERING", label: "Search", pill: "Searching for sources", line: "Looking through YouTube, GitHub and the open web." },
  { key: "INGESTING", label: "Verify", pill: "Fetching and verifying", line: "Opening each candidate and keeping the ones that check out." },
  { key: "RANKING", label: "Rank", pill: "Choosing the best lessons", line: "Matching each lesson to the clearest source." },
  { key: "ASSEMBLING", label: "Assemble", pill: "Assembling your course", line: "Writing summaries and quizzes from the sources." },
] as const;

const cacheHitLines = [
  "Matching your goal to a verified course…",
  "Applying what you already know…",
  "Marking the lessons you can skip…",
  "Preparing your first lesson…",
];

const genericWords = ["video lessons", "READMEs", "articles", "prerequisites", "quiz questions", "transcripts", "summaries", "skill tree", "practice", "chapters", "examples", "open source"];

type Connection = "stream" | "polling" | "reconnecting";

export function ProgressTheater({ requestId, initial }: { requestId: string; initial: Progress }) {
  const router = useRouter();
  const [progress, setProgress] = useState<Progress>(initial);
  const [connection, setConnection] = useState<Connection>("stream");
  const [now, setNow] = useState(() => Date.now());
  const [line, setLine] = useState(0);
  const { result } = useDashboard();
  const topic = result?.ok
    ? (result.data.requests.find((r) => r.id === requestId)?.topic ?? null)
    : null;
  const redirected = useRef(false);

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
      source = new EventSource(`/api/requests/${encodeURIComponent(requestId)}/events`);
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

  // Countdown clock and the rotating cache-hit copy.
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
  const remaining = Math.max(0, Math.ceil((revealAt - now) / 1000));
  useEffect(() => {
    if (progress.status !== "WAITING" || remaining > 0 || progress.pct < 100) return;
    const t = window.setTimeout(() => {
      void fetchProgress(requestId).then((r) => {
        if (r.ok) setProgress(r.data);
      });
    }, 600);
    return () => {
      window.clearTimeout(t);
    };
  }, [progress.status, progress.pct, remaining, requestId]);

  const target = progress.courseId && progress.slug ? `/c/${progress.courseId}/${progress.slug}` : null;
  useEffect(() => {
    if (progress.status !== "READY" || !target || redirected.current) return;
    redirected.current = true;
    const t = window.setTimeout(() => {
      router.push(target);
    }, 1400);
    return () => {
      window.clearTimeout(t);
    };
  }, [progress.status, router, target]);

  const cacheHit = progress.stage === null && progress.pct >= 100;
  const stageIndex = stages.findIndex((s) => s.key === progress.stage);
  const current = stages[stageIndex] ?? null;
  // Time-based floor so the bar keeps moving during the 15-second minimum.
  const startedAt = useMemo(() => revealAt - 15000, [revealAt]);
  const timePct = Math.min(96, Math.max(0, ((now - startedAt) / 15000) * 96));
  const pct = progress.status === "READY" ? 100 : cacheHit ? timePct : Math.max(progress.pct, Math.min(timePct, progress.pct + 8));

  const words = useMemo(() => {
    const base = topic ? topic.split(/\s+/).filter((w) => w.length > 2) : [];
    return [...base.map((w) => w.toLowerCase()), topic ?? "", ...genericWords].filter(Boolean).slice(0, 16);
  }, [topic]);

  if (progress.status === "FAILED") return <FailureCard requestId={requestId} error={progress.error} topic={topic} diagnostics={progress.diagnostics ?? []} />;

  const ready = progress.status === "READY";
  const pill = ready ? "Course ready" : cacheHit ? "Personalizing your course" : (current?.pill ?? "Queued");
  const body = ready
    ? "Opening your roadmap…"
    : cacheHit
      ? (cacheHitLines[line % cacheHitLines.length] ?? "")
      : (current?.line ?? "Your request is next in line. This usually starts within a few seconds.");

  return (
    <div className="mx-auto max-w-3xl">
      <Stepper index={ready ? stages.length : cacheHit ? stages.length - 1 : stageIndex} cacheHit={cacheHit} />
      <div className="mt-6 overflow-hidden rounded-3xl bg-white shadow-lift">
        <div className="relative h-56 overflow-hidden sm:h-64">
          <div aria-hidden="true" className="mask-fade-b absolute inset-0 flex flex-wrap content-center justify-center gap-2 px-6 py-8 opacity-70">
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
                {!ready ? <span className="absolute inset-0 animate-pulse-ring rounded-full ring-2 ring-ember-300" /> : null}
                {ready ? (
                  <span className="grid size-10 animate-pop place-items-center rounded-full bg-success text-white">
                    <Check className="size-5" />
                  </span>
                ) : (
                  <>
                    <svg viewBox="0 0 64 64" aria-hidden="true" className="absolute inset-0 size-16 animate-spin [animation-duration:1.4s]">
                      <circle cx="32" cy="32" r="29" fill="none" strokeWidth="3" className="stroke-stone-100" />
                      <path d="M32 3a29 29 0 0 1 29 29" fill="none" strokeWidth="3" strokeLinecap="round" className="stroke-ember-500" />
                    </svg>
                    <LogoMark className="size-8" />
                  </>
                )}
              </span>
              <span className="rounded-md bg-stone-900/[0.06] px-3 py-1 font-mono text-[11px] font-medium tracking-[0.14em] text-stone-700 uppercase backdrop-blur" aria-live="polite">
                {pill}
              </span>
            </div>
          </div>
        </div>
        <div className="px-6 pb-8 text-center sm:px-12">
          <h1 className="font-display text-2xl font-semibold text-stone-900 sm:text-[28px]">{ready ? "Your course is ready" : topic ? `Building “${topic}”` : "Building your course"}</h1>
          <p key={body} className="mx-auto mt-3 max-w-lg animate-fade-up text-[15px] leading-7 text-stone-600" aria-live="polite">
            {body}
          </p>
          <div className="mx-auto mt-7 max-w-md">
            <ProgressBar value={pct} label="Course progress" />
            <div className="mt-2 flex items-center justify-between font-mono text-xs text-stone-500 tabular-nums">
              <span>{Math.round(pct)}%</span>
              <span>{ready ? "Done" : remaining > 0 ? `Ready in about ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}` : "Finishing up…"}</span>
            </div>
          </div>
          {ready && target ? (
            <LinkButton href={target} size="lg" className="mt-7">
              Open your course <ArrowRight />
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
              <Wifi className={cn("size-3.5", connection === "stream" ? "text-success" : "text-ember-600")} />
              {connection === "stream" ? "Live updates" : connection === "polling" ? "Checking every 2 seconds" : "Reconnecting…"}
            </span>
            <Link href="/me" className="font-medium text-stone-700 hover:text-ember-700">
              Go to My courses
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

function Stepper({ index, cacheHit }: { index: number; cacheHit: boolean }) {
  return (
    <ol aria-label="Generation stages" className="flex items-center justify-center gap-1 overflow-x-auto px-1 sm:gap-2">
      {stages.map((s, i) => {
        const done = i < index || (cacheHit && i < stages.length - 1);
        const active = i === index;
        return (
          <li key={s.key} className="flex items-center gap-1 sm:gap-2">
            <span
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium whitespace-nowrap ring-1 transition-colors",
                done && "bg-white text-stone-800 ring-stone-200",
                active && "bg-ink-900 text-white ring-ink-900",
                !done && !active && "text-ink-950/80 ring-ink-950/20",
              )}
            >
              {done ? (
                <span className="grid size-4 place-items-center rounded-full bg-success text-white">
                  <Check className="size-3" />
                </span>
              ) : active ? (
                <span className="size-2 animate-pulse rounded-full bg-ember-400" />
              ) : (
                <span className="font-mono text-[11px]">{i + 1}</span>
              )}
              <span className={cn(!active && "max-sm:sr-only")}>{s.label}</span>
            </span>
            {i < stages.length - 1 ? <span aria-hidden="true" className={cn("h-px w-3 sm:w-5", done ? "bg-ink-950/60" : "bg-ink-950/20")} /> : null}
          </li>
        );
      })}
    </ol>
  );
}

export function FailureCard({ error, topic, requestId, diagnostics, unreadable = false }: { error: string | null; topic: string | null; requestId: string; diagnostics: readonly FailureDetail[]; unreadable?: boolean }) {
  const copy = describeError(error, 503);
  const retry = topic ? `/new?topic=${encodeURIComponent(topic)}` : "/new";
  const contactDetails = diagnostics.length ? diagnostics : [{ label: "Course build", code: error ?? "GENERATION_FAILED" }];
  return (
    <div className="mx-auto max-w-xl overflow-hidden rounded-3xl bg-white shadow-lift">
      <div className="bg-gradient-to-b from-danger-soft to-white px-8 pt-10 pb-6 text-center" role="alert">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-white text-red-600 shadow-card">
          <RefreshCw className="size-6" />
        </span>
        <h1 className="mt-5 font-display text-2xl font-semibold text-stone-900">{unreadable ? "We couldn’t read your build" : copy.title}</h1>
        {diagnostics.length ? <div className="mx-auto mt-4 max-w-sm text-left"><BuildDiagnostics details={diagnostics} /></div> : (
          <>
            <p className="mx-auto mt-2 max-w-sm text-[15px] leading-7 text-stone-600">{copy.body}</p>
            <p className="mt-2 font-mono text-xs break-all text-red-700">{contactDetails[0]?.code}</p>
          </>
        )}
      </div>
      <div className="px-8 pb-8">
        {!unreadable ? <p className="rounded-xl bg-stone-50 p-3 text-center text-sm text-stone-600 ring-1 ring-stone-200">
          <Sparkles className="mr-1.5 inline size-4 text-ember-600" />
          Failed courses don&apos;t count toward your daily limit.
        </p> : null}
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <BuilderContact requestId={requestId} details={contactDetails} />
        </div>
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          <LinkButton href={unreadable ? `/requests/${requestId}` : retry} variant="outline">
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
