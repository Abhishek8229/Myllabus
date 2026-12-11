"use client";

import {
  ArrowRight,
  Check,
  Compass,
  Hourglass,
  Library,
  Mountain,
  Sparkles,
  Target,
  Timer,
  TriangleExclamationPoint,
  Unplug,
  Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useId, useState } from "react";
import type { SubmitEvent } from "react";
import { Button, LinkButton } from "../../components/ui/button.tsx";
import {
  CharCount,
  Label,
  Spinner,
  Textarea,
} from "../../components/ui/primitives.tsx";
import { generateCourse, intakeInput } from "../../lib/api.ts";
import type { IntakeInput } from "../../lib/api.ts";
import { cn } from "../../lib/cn.ts";
import {
  courseTypeOptions,
  defaultCourseType,
  intakeInputFrom,
} from "../../lib/course-types.ts";
import type { CourseTypeId } from "../../lib/course-types.ts";
import { describeError } from "../../lib/errors.ts";
import { Countdown, useApiFailure } from "../app/providers.client.tsx";
import { StatusBanner } from "../app/states.tsx";
import {
  OrbitFrame,
  useTypedPlaceholder,
} from "../landing/prompt-box.client.tsx";
import { exampleTopics } from "../../lib/topics.ts";
import { useBalances } from "../learner/balances.client.tsx";
import { useDashboard } from "../learner/dashboard-state.client.tsx";
import { GuardNotice } from "../guard/guard-notice.tsx";
import type { GuardNotice as Notice } from "../../lib/api.ts";
import { ArrivalPopup } from "./arrival-popup.client.tsx";
import type { MatchedCourse } from "./arrival-popup.client.tsx";

type Failure = {
  status: number;
  error: string;
  retryAfter?: number | undefined;
} | null;

const courseTypeField = "courseType";
const courseTypeIcons: Record<CourseTypeId, LucideIcon> = {
  CRASH_COURSE: Zap,
  ESSENTIALS: Target,
  DEEP_MASTERY: Mountain,
};

/**
 * Adaptive intake. The course type starts on Crash Course. "Start from beginner" is ticked by
 * default; unticking it reveals the required "What have you learned so far?" field. Steer
 * direction is optional in both modes. Submits to POST /api/courses/generate and moves to the
 * progress screen. Eligible arrivals see a matching course or the free-library popup.
 */
export function IntakeForm({
  userId,
  initialTopic,
  match,
  initialGuard = null,
}: {
  userId: string;
  initialTopic: string;
  match: MatchedCourse | null;
  initialGuard?: Notice | null;
}) {
  const router = useRouter();
  const handle = useApiFailure();
  const { refresh } = useDashboard();
  const { refreshBalances } = useBalances();
  const [topic, setTopic] = useState(initialTopic.slice(0, 200));
  const [beginner, setBeginner] = useState(true);
  const [steer, setSteer] = useState("");
  const [prior, setPrior] = useState("");
  const [focused, setFocused] = useState(false);
  const [touched, setTouched] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<Failure>(null);
  // The input guard's answer for one field, shown under it. Editing that field clears it.
  const [guard, setGuard] = useState<Notice | null>(initialGuard);
  const clearGuard = (field: Notice["field"]) => {
    setGuard((g) => (g?.field === field ? null : g));
  };
  const typed = useTypedPlaceholder(!focused && topic === "");
  const ids = {
    topic: useId(),
    steer: useId(),
    prior: useId(),
    beginner: useId(),
  };

  const focusTopic = useCallback(() => {
    document.getElementById(ids.topic)?.focus();
  }, [ids.topic]);

  const topicError = touched && !topic.trim() ? "Add a topic to learn." : null;
  const priorError =
    touched && !beginner && !prior.trim()
      ? "Tell us what you already know, or tick “Start from beginner”."
      : null;

  async function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setTouched(true);
    setFailure(null);
    setGuard(null);
    if (!topic.trim() || (!beginner && !prior.trim())) return;
    // Use the checked radio even when the browser restores it without a change event.
    const courseType = intakeInput.shape.courseType.safeParse(
      new FormData(e.currentTarget).get(courseTypeField),
    );
    if (!courseType.success) {
      setFailure({ status: 422, error: "INVALID_INTAKE" });
      return;
    }
    const input: IntakeInput = intakeInputFrom({
      topic,
      beginner,
      prior,
      steer,
      courseType: courseType.data,
    });
    setPending(true);
    const result = await generateCourse(input);
    if (result.ok) {
      refresh();
      refreshBalances();
      router.push(`/requests/${result.data.requestId}`);
      return;
    }
    setPending(false);
    if (result.error === "NO_COURSE_CREDITS") refreshBalances();
    if (result.status === 401) {
      handle(result, {
        reason: "Your session ended. Sign in again to build this course.",
      });
      return;
    }
    if (result.guard) {
      const field = result.guard.field;
      setGuard(result.guard);
      document
        .getElementById(
          field === "priorKnowledge"
            ? ids.prior
            : field === "steerDirection"
              ? ids.steer
              : ids.topic,
        )
        ?.focus();
      return;
    }
    setFailure({
      status: result.status,
      error: result.error,
      retryAfter: result.retryAfter,
    });
  }

  return (
    <>
      {initialGuard && initialGuard.verdict !== "TOO_BROAD" ? null : (
        <ArrivalPopup
          userId={userId}
          topic={initialTopic.trim().slice(0, 200)}
          match={match}
          onDismiss={focusTopic}
        />
      )}
      <form
        onSubmit={(e) => void submit(e)}
        noValidate
        className="grid gap-6 lg:grid-cols-[1fr_340px]"
      >
        <div className="space-y-6">
          <div className="rounded-3xl bg-white p-5 shadow-lift sm:p-7">
            <Label
              htmlFor={ids.topic}
              className="font-display text-lg font-semibold"
            >
              What do you want to learn?
            </Label>
            <CourseTypePicker />
            <div
              className={cn(
                "relative mt-5 rounded-[18px] bg-stone-50 ring-1 transition-[background-color,box-shadow] duration-150",
                topicError ? "ring-danger" : "ring-stone-500/80",
                focused && "bg-white ring-2 ring-ember-700",
              )}
            >
              {!focused && !topic ? (
                <OrbitFrame
                  radius={18}
                  className="[&_rect:first-child]:stroke-transparent"
                />
              ) : null}
              <input
                id={ids.topic}
                value={topic}
                maxLength={200}
                autoComplete="off"
                aria-invalid={Boolean(topicError)}
                aria-describedby={topicError ? `${ids.topic}-err` : undefined}
                onChange={(e) => {
                  setTopic(e.target.value);
                  clearGuard("topic");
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
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-5 flex items-center font-display text-xl text-stone-500"
                >
                  {focused ? "Type a topic…" : typed}
                  {!focused ? (
                    <span className="ml-0.5 inline-block h-6 w-[1.5px] animate-caret bg-ember-500" />
                  ) : null}
                </span>
              ) : null}
            </div>
            <div className="mt-2 flex items-center justify-between gap-3">
              {topicError ? (
                <p id={`${ids.topic}-err`} className="text-sm text-danger">
                  {topicError}
                </p>
              ) : (
                <p className="text-sm text-stone-500">
                  A subject, a tool or a skill. Be as broad or as narrow as you
                  like.
                </p>
              )}
              <CharCount value={topic.length} max={200} />
            </div>
            {guard?.field === "topic" ? (
              <GuardNotice
                notice={guard}
                className="mt-3"
                onPick={(t) => {
                  setTopic(t);
                  setGuard(null);
                  focusTopic();
                }}
              />
            ) : null}
            <div className="mt-4 flex flex-wrap gap-2">
              {exampleTopics.slice(0, 5).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setTopic(t);
                    clearGuard("topic");
                  }}
                  className="press-spring rounded-full bg-stone-100 px-3 py-1.5 text-[13px] text-stone-700 hover:bg-ember-50 hover:text-ember-800"
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-3xl bg-white p-5 shadow-card sm:p-7">
            <label
              htmlFor={ids.beginner}
              className="flex cursor-pointer items-start gap-4"
            >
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
                  "mt-0.5 grid size-6 shrink-0 place-items-center rounded-lg ring-1 transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ember-700",
                  beginner
                    ? "bg-ember-500 text-white ring-ember-600"
                    : "bg-white ring-stone-300",
                )}
              >
                {beginner ? <Check className="size-4 animate-pop" /> : null}
              </span>
              <span>
                <span className="block font-display text-[16px] font-semibold text-stone-900">
                  Start from beginner
                </span>
                <span className="mt-0.5 block text-sm leading-6 text-stone-600">
                  {beginner
                    ? "We'll start at the very first idea. Untick this if you already know some of it."
                    : "We'll place you based on what you've learned and mark those lessons as known."}
                </span>
              </span>
            </label>

            <div
              className={cn(
                "grid transition-[grid-template-rows,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]",
                beginner
                  ? "grid-rows-[0fr] opacity-0"
                  : "grid-rows-[1fr] opacity-100",
              )}
            >
              <div className="overflow-hidden">
                <div className="pt-6">
                  <div className="flex items-baseline justify-between gap-3">
                    <Label htmlFor={ids.prior}>
                      What have you learned so far?
                    </Label>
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
                      clearGuard("priorKnowledge");
                    }}
                    className="mt-2 min-h-32"
                    placeholder="For example: I write SELECT and JOIN queries every day but have never read a query plan or created an index."
                  />
                  <p
                    id={`${ids.prior}-hint`}
                    className={cn(
                      "mt-2 text-sm",
                      priorError ? "text-danger" : "text-stone-500",
                    )}
                  >
                    {priorError ??
                      "Specific beats modest. List tools, concepts and projects you're comfortable with."}
                  </p>
                  {guard?.field === "priorKnowledge" ? (
                    <GuardNotice notice={guard} className="mt-3" />
                  ) : null}
                </div>
              </div>
            </div>

            <div className="mt-6 border-t border-stone-100 pt-6">
              <div className="flex items-baseline justify-between gap-3">
                <Label htmlFor={ids.steer}>
                  Steer direction{" "}
                  <span className="font-normal text-stone-500">(optional)</span>
                </Label>
                <CharCount value={steer.length} max={500} />
              </div>
              <Textarea
                id={ids.steer}
                value={steer}
                maxLength={500}
                onChange={(e) => {
                  setSteer(e.target.value);
                  clearGuard("steerDirection");
                }}
                className="mt-2 min-h-20"
                placeholder="A goal or angle, like “for embedded systems” or “to pass the AWS SAA exam”."
              />
              {guard?.field === "steerDirection" ? (
                <GuardNotice notice={guard} className="mt-3" />
              ) : null}
            </div>
          </div>

          {failure ? <IntakeFailure failure={failure} /> : null}

          <div className="flex flex-col-reverse items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-stone-500">
              Track your request, then explore your interactive roadmap.
            </p>
            <Button
              type="submit"
              size="lg"
              disabled={pending}
              className="sm:min-w-52"
            >
              {pending ? <Spinner /> : <Sparkles />}
              {pending ? "Starting…" : "Build my course"}
              {!pending ? <ArrowRight /> : null}
            </Button>
          </div>
        </div>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <FreeLibraryCard />
        </aside>
      </form>
    </>
  );
}

/** Three course types as a radio group: native inputs for keyboard and screen readers, cards for the eye. */
function CourseTypePicker() {
  return (
    <fieldset className="mt-4">
      <legend className="sr-only">Course type</legend>
      <div className="grid gap-3 sm:grid-cols-3">
        {courseTypeOptions.map((option) => {
          const Icon = courseTypeIcons[option.id];
          return (
            <label
              key={option.id}
              className="group/course-type press-spring relative flex cursor-pointer flex-col rounded-2xl bg-white p-4 ring-1 ring-stone-200 not-has-checked:hover:bg-ember-50/40 not-has-checked:hover:ring-ember-200 has-checked:bg-ember-50 has-checked:ring-2 has-checked:ring-ember-500 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ember-700"
            >
              <input
                type="radio"
                name={courseTypeField}
                value={option.id}
                defaultChecked={option.id === defaultCourseType}
                className="sr-only"
              />
              <span className="flex items-center justify-between gap-2">
                <span className="grid size-9 place-items-center rounded-xl bg-stone-100 text-stone-600 transition-[scale,rotate,background-color,color] duration-500 ease-spring group-has-checked/course-type:scale-110 group-has-checked/course-type:-rotate-6 group-has-checked/course-type:bg-ember-500 group-has-checked/course-type:text-white">
                  <Icon className="size-[18px]" aria-hidden="true" />
                </span>
                <span
                  aria-hidden="true"
                  className="grid size-5 place-items-center rounded-full bg-white ring-1 ring-stone-300 transition-colors group-has-checked/course-type:bg-ember-500 group-has-checked/course-type:text-white group-has-checked/course-type:ring-ember-600"
                >
                  <Check className="hidden size-3 animate-pop group-has-checked/course-type:block" />
                </span>
              </span>
              <span className="mt-3 font-display text-[16px] font-semibold text-stone-900">
                {option.title}
              </span>
              <span className="mt-1.5 inline-flex w-fit rounded-full bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-600 group-has-checked/course-type:bg-ember-100 group-has-checked/course-type:text-ember-800">
                {option.badge}
              </span>
              <span className="mt-2 text-[13px] leading-5 text-stone-600">
                {option.description}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

function FreeLibraryCard() {
  return (
    <div className="rounded-3xl bg-ink-950 p-6 text-white shadow-lift">
      <span className="grid size-11 place-items-center rounded-2xl bg-ember-500/20 text-ember-300">
        <Library className="size-5" aria-hidden="true" />
      </span>
      <p className="mt-4 text-[13px] font-semibold text-ember-200">
        Free course library
      </p>
      <h2 className="mt-2 font-display text-xl font-semibold leading-snug">
        Your course may already exist
      </h2>
      <p className="mt-3 text-sm leading-6 text-stone-300">
        Myllabus already has ready-made courses, built by the platform and by
        other learners. Every one is free to open and uses no credits.
      </p>
      <LinkButton href="/explore" size="lg" className="mt-5 w-full">
        Browse free courses <ArrowRight />
      </LinkButton>
    </div>
  );
}

function IntakeFailure({ failure }: { failure: NonNullable<Failure> }) {
  const copy = describeError(failure.error, failure.status);
  if (failure.status === 429)
    return (
      <StatusBanner tone="ember" icon={<Hourglass />} title={copy.title}>
        {copy.body}
        {failure.retryAfter ? (
          <Countdown
            seconds={failure.retryAfter}
            className="mt-1 text-sm font-medium"
          />
        ) : null}
        {failure.error === "NO_COURSE_CREDITS" ? (
          <a
            href="/#pricing"
            className="mt-1 block text-sm font-medium underline"
          >
            See credit packs
          </a>
        ) : null}
      </StatusBanner>
    );
  if (failure.status === 503)
    return (
      <StatusBanner
        tone="ember"
        icon={failure.error === "HIGH_DEMAND" ? <Timer /> : <Unplug />}
        title={copy.title}
      >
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
    <StatusBanner
      tone="danger"
      icon={<TriangleExclamationPoint />}
      title={copy.title}
    >
      {copy.body}
    </StatusBanner>
  );
}
