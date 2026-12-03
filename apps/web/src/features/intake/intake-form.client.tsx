"use client";

import { ArrowRight, Check, Compass, GraduationCap, Hourglass, Lightbulb, Sparkles, Timer, TriangleExclamationPoint, Unplug } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { CharCount, Label, Spinner, Textarea } from "../../components/ui/primitives.tsx";
import { fetchLimits, generateCourse } from "../../lib/api.ts";
import type { IntakeInput, Limits } from "../../lib/api.ts";
import { cn } from "../../lib/cn.ts";
import { describeError } from "../../lib/errors.ts";
import { Countdown, useApiFailure, useNow } from "../app/providers.client.tsx";
import { StatusBanner } from "../app/states.tsx";
import { OrbitFrame, useTypedPlaceholder } from "../landing/prompt-box.client.tsx";
import { exampleTopics } from "../../lib/topics.ts";
import { useLimitHits, useRequestIndex } from "../learner/learner-state.ts";

type Failure = { status: number; error: string; retryAfter?: number | undefined } | null;

/**
 * Adaptive intake. "Start from beginner" is ticked by default; unticking it reveals the
 * required "What have you learned so far?" field. Steer direction is optional in both modes.
 * Submits to POST /api/courses/generate and moves to the progress screen.
 */
export function IntakeForm({ initialTopic, dailyGenerations }: { initialTopic: string; dailyGenerations: number }) {
  const router = useRouter();
  const handle = useApiFailure();
  const now = useNow();
  const [, setRequests] = useRequestIndex();
  const [hits, setHits] = useLimitHits();
  const [topic, setTopic] = useState(initialTopic.slice(0, 200));
  const [beginner, setBeginner] = useState(true);
  const [steer, setSteer] = useState("");
  const [prior, setPrior] = useState("");
  const [focused, setFocused] = useState(false);
  const [touched, setTouched] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<Failure>(null);
  const [limits, setLimits] = useState<Limits | null>(null);
  const typed = useTypedPlaceholder(!focused && topic === "");
  const ids = { topic: useId(), steer: useId(), prior: useId(), beginner: useId() };

  useEffect(() => {
    void fetchLimits().then((r) => {
      if (r.ok) setLimits(r.data);
    });
  }, []);

  const topicError = touched && !topic.trim() ? "Add a topic to learn." : null;
  const priorError = touched && !beginner && !prior.trim() ? "Tell us what you already know, or tick “Start from beginner”." : null;
  const blockedUntil = hits["gen"] ? Date.parse(hits["gen"]) : 0;
  const blocked = blockedUntil > now;

  async function submit(e: { preventDefault: () => void }) {
    e.preventDefault();
    setTouched(true);
    setFailure(null);
    if (!topic.trim() || (!beginner && !prior.trim())) return;
    const input: IntakeInput = {
      topic: topic.trim(),
      startFromBeginner: beginner,
      ...(beginner ? {} : { priorKnowledge: prior.trim() }),
      ...(steer.trim() ? { steerDirection: steer.trim() } : {}),
    };
    setPending(true);
    const result = await generateCourse(input);
    if (result.ok) {
      setRequests((all) => [{ id: result.data.requestId, topic: input.topic, createdAt: new Date().toISOString() }, ...all.filter((r) => r.id !== result.data.requestId)].slice(0, 50));
      router.push(`/requests/${result.data.requestId}`);
      return;
    }
    setPending(false);
    if (result.status === 429 && result.retryAfter) {
      const until = new Date(now + result.retryAfter * 1000).toISOString();
      setHits((h) => ({ ...h, gen: until }));
    }
    if (result.status === 401) {
      handle(result, { reason: "Your session ended. Sign in again to build this course." });
      return;
    }
    setFailure({ status: result.status, error: result.error, retryAfter: result.retryAfter });
  }

  const level = beginner ? "Beginner" : prior.trim() ? "Placed from what you know" : "Intermediate or advanced";

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <div className="space-y-6">
        <div className="rounded-3xl bg-white p-5 shadow-lift sm:p-7">
          <Label htmlFor={ids.topic} className="font-display text-lg font-semibold">
            What do you want to learn?
          </Label>
          <div className={cn("relative mt-4 rounded-[18px] bg-stone-50 ring-1 transition-shadow", topicError ? "ring-danger" : "ring-stone-200", focused && "bg-white ring-ember-400")}>
            {!focused && !topic ? <OrbitFrame radius={18} className="[&_rect:first-child]:stroke-transparent" /> : null}
            <input
              id={ids.topic}
              value={topic}
              maxLength={200}
              autoComplete="off"
              aria-invalid={Boolean(topicError)}
              aria-describedby={topicError ? `${ids.topic}-err` : undefined}
              onChange={(e) => {
                setTopic(e.target.value);
              }}
              onFocus={() => {
                setFocused(true);
              }}
              onBlur={() => {
                setFocused(false);
              }}
              placeholder="Any topic"
              className="h-16 w-full rounded-[18px] bg-transparent px-5 font-display text-xl font-medium text-stone-900 placeholder:text-transparent focus:outline-none"
            />
            {!topic ? (
              <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-5 flex items-center font-display text-xl text-stone-400">
                {focused ? "Type a topic…" : typed}
                {!focused ? <span className="ml-0.5 inline-block h-6 w-[1.5px] animate-caret bg-ember-500" /> : null}
              </span>
            ) : null}
          </div>
          <div className="mt-2 flex items-center justify-between gap-3">
            {topicError ? (
              <p id={`${ids.topic}-err`} className="text-sm text-danger">
                {topicError}
              </p>
            ) : (
              <p className="text-sm text-stone-500">A subject, a tool or a skill. Be as broad or as narrow as you like.</p>
            )}
            <CharCount value={topic.length} max={200} />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {exampleTopics.slice(0, 5).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setTopic(t);
                }}
                className="rounded-full bg-stone-100 px-3 py-1.5 text-[13px] text-stone-700 transition-colors hover:bg-ember-50 hover:text-ember-800"
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-3xl bg-white p-5 shadow-card sm:p-7">
          <label htmlFor={ids.beginner} className="flex cursor-pointer items-start gap-4">
            <input
              id={ids.beginner}
              type="checkbox"
              checked={beginner}
              onChange={(e) => {
                setBeginner(e.target.checked);
              }}
              className="peer sr-only"
            />
            <span
              aria-hidden="true"
              className={cn(
                "mt-0.5 grid size-6 shrink-0 place-items-center rounded-lg ring-1 transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ember-500",
                beginner ? "bg-ember-500 text-white ring-ember-600" : "bg-white ring-stone-300",
              )}
            >
              {beginner ? <Check className="size-4" /> : null}
            </span>
            <span>
              <span className="block font-display text-[16px] font-semibold text-stone-900">Start from beginner</span>
              <span className="mt-0.5 block text-sm leading-6 text-stone-600">
                {beginner ? "We'll start at the very first idea. Untick this if you already know some of it." : "We'll place you based on what you've learned and mark those lessons as known."}
              </span>
            </span>
          </label>

          <div className={cn("grid transition-[grid-template-rows,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]", beginner ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr] opacity-100")}>
            <div className="overflow-hidden">
              <div className="pt-6">
                <div className="flex items-baseline justify-between gap-3">
                  <Label htmlFor={ids.prior}>What have you learned so far?</Label>
                  <CharCount value={prior.length} max={2000} />
                </div>
                <Textarea
                  id={ids.prior}
                  value={prior}
                  maxLength={2000}
                  disabled={beginner}
                  aria-invalid={Boolean(priorError)}
                  aria-describedby={`${ids.prior}-hint`}
                  onChange={(e) => {
                    setPrior(e.target.value);
                  }}
                  className="mt-2 min-h-32"
                  placeholder="For example: I write SELECT and JOIN queries every day but have never read a query plan or created an index."
                />
                <p id={`${ids.prior}-hint`} className={cn("mt-2 text-sm", priorError ? "text-danger" : "text-stone-500")}>
                  {priorError ?? "Specific beats modest. List tools, concepts and projects you're comfortable with."}
                </p>
              </div>
            </div>
          </div>

          <div className="mt-6 border-t border-stone-100 pt-6">
            <div className="flex items-baseline justify-between gap-3">
              <Label htmlFor={ids.steer}>
                Steer direction <span className="font-normal text-stone-500">(optional)</span>
              </Label>
              <CharCount value={steer.length} max={500} />
            </div>
            <Textarea
              id={ids.steer}
              value={steer}
              maxLength={500}
              onChange={(e) => {
                setSteer(e.target.value);
              }}
              className="mt-2 min-h-20"
              placeholder="A goal or angle, like “for embedded systems” or “to pass the AWS SAA exam”."
            />
          </div>
        </div>

        {failure ? <IntakeFailure failure={failure} /> : null}

        <div className="flex flex-col-reverse items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-stone-500">You&apos;ll watch it come together for about 15 seconds, then land on your roadmap.</p>
          <Button type="submit" size="lg" disabled={pending || blocked} className="sm:min-w-52">
            {pending ? <Spinner /> : <Sparkles />}
            {pending ? "Starting…" : blocked ? "Daily limit reached" : "Build my course"}
            {!pending && !blocked ? <ArrowRight /> : null}
          </Button>
        </div>
      </div>

      <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
        <div className="rounded-3xl bg-ink-950 p-6 text-white shadow-lift">
          <p className="font-mono text-[10px] tracking-[0.18em] text-ember-200 uppercase">Your brief</p>
          <dl className="mt-4 space-y-4 text-sm">
            <div>
              <dt className="text-stone-400">Topic</dt>
              <dd className="mt-1 font-display text-[17px] font-semibold break-words">{topic.trim() || "Not chosen yet"}</dd>
            </div>
            <div>
              <dt className="text-stone-400">Starting level</dt>
              <dd className="mt-1 inline-flex items-center gap-1.5">
                <GraduationCap className="size-4 text-ember-300" /> {level}
              </dd>
            </div>
            <div>
              <dt className="text-stone-400">Focus</dt>
              <dd className="mt-1 line-clamp-3 text-stone-200">{steer.trim() || "General"}</dd>
            </div>
          </dl>
        </div>
        <QuotaMeter limits={limits} daily={dailyGenerations} blockedUntil={blocked ? blockedUntil : 0} />
        <div className="rounded-3xl bg-white p-5 text-sm leading-6 text-stone-600 shadow-card">
          <p className="flex items-center gap-2 font-medium text-stone-900">
            <Lightbulb className="size-4 text-ember-600" /> Good to know
          </p>
          <p className="mt-2">If someone already built a matching course, you get it immediately and your limit stays untouched.</p>
        </div>
      </aside>
    </form>
  );
}

function QuotaMeter({ limits, daily, blockedUntil }: { limits: Limits | null; daily: number; blockedUntil: number }) {
  const total = limits?.gen.limit ?? daily;
  const used = blockedUntil ? total : (limits?.gen.used ?? null);
  return (
    <div className="rounded-3xl bg-white p-5 shadow-card">
      <div className="flex items-center justify-between">
        <p className="font-display text-sm font-semibold text-stone-900">New courses today</p>
        {used !== null ? (
          <span className="font-mono text-xs text-stone-500 tabular-nums">
            {Math.max(0, total - used)} of {total} left
          </span>
        ) : (
          <span className="font-mono text-xs text-stone-500">{total} a day</span>
        )}
      </div>
      <div className="mt-3 flex gap-1.5" aria-hidden="true">
        {Array.from({ length: Math.min(total, 12) }, (_, i) => (
          <span key={i} className={cn("h-2 flex-1 rounded-full", used !== null && i < used ? "bg-stone-200" : "bg-ember-400")} />
        ))}
      </div>
      {blockedUntil ? (
        <Countdown until={blockedUntil} prefix="More in" className="mt-3 text-xs text-ember-700" />
      ) : (
        <p className="mt-3 text-xs leading-5 text-stone-500">Only brand-new courses count. Limits roll over every 24 hours.</p>
      )}
    </div>
  );
}

function IntakeFailure({ failure }: { failure: NonNullable<Failure> }) {
  const copy = describeError(failure.error, failure.status);
  if (failure.status === 429)
    return (
      <StatusBanner tone="ember" icon={<Hourglass />} title={copy.title}>
        {copy.body}
        {failure.retryAfter ? <Countdown seconds={failure.retryAfter} className="mt-1 text-sm font-medium" /> : null}
      </StatusBanner>
    );
  if (failure.status === 503)
    return (
      <StatusBanner tone="ember" icon={failure.error === "HIGH_DEMAND" ? <Timer /> : <Unplug />} title={copy.title}>
        {copy.body}
      </StatusBanner>
    );
  if (failure.error === "UNSUPPORTED_TOPIC")
    return (
      <StatusBanner tone="neutral" icon={<Compass />} title={copy.title}>
        {copy.body}
      </StatusBanner>
    );
  return (
    <StatusBanner tone="danger" icon={<TriangleExclamationPoint />} title={copy.title}>
      {copy.body}
    </StatusBanner>
  );
}
