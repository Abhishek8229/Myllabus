"use client";

import {
  ArrowRight,
  Check,
  CircleCheck,
  CircleX,
  Code,
  ExternalLink,
  Eye,
  Hourglass,
  ListChecks,
  MessageSquare,
  NotebookPen,
  Pencil,
  Quote,
  RefreshCw,
  Send,
  Sparkles,
  Timer,
  X,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Markdown } from "../../components/markdown.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  Badge,
  CharCount,
  ProgressRing,
  Skeleton,
  Spinner,
  Textarea,
} from "../../components/ui/primitives.tsx";
import { askTutor, fetchNotes, fetchQuiz, submitQuiz } from "../../lib/api.ts";
import type {
  GuardNotice as GuardNoticeData,
  LessonDetail,
  QuizResult,
  QuizView,
} from "../../lib/api.ts";
import { cn } from "../../lib/cn.ts";
import type { CourseLesson } from "../../lib/course.ts";
import { describeError } from "../../lib/errors.ts";
import {
  Countdown,
  useApiFailure,
  useNow,
  useSession,
  useSignIn,
} from "../app/providers.client.tsx";
import { EmptyState, StatusBanner } from "../app/states.tsx";
import { GuardNotice } from "../guard/guard-notice.tsx";
import { useBalances } from "../learner/balances.client.tsx";
import {
  flushNoteDraft,
  noteDraftKey,
  noteSavesSettled,
  readNoteDraft,
  saveNoteDraft,
  writeNoteDraft,
} from "./note-drafts.ts";

// ---------------------------------------------------------------- Summary

export function SummaryPanel({
  lesson,
  detail,
}: {
  lesson: CourseLesson;
  detail: LessonDetail | null | "loading";
}) {
  return (
    <div className="space-y-7">
      <section>
        <h3 className="text-[13px] font-semibold text-stone-700">
          Lesson summary
        </h3>
        <p className="mt-2 text-[15px] leading-7 text-stone-700">
          {lesson.summary ||
            "This lesson has no summary yet. Start with the source on the left."}
        </p>
      </section>
      {lesson.objectives.length ? (
        <section>
          <h3 className="text-[13px] font-semibold text-stone-700">
            By the end you&apos;ll be able to
          </h3>
          <ul className="mt-3 space-y-2.5">
            {lesson.objectives.map((o, i) => (
              <li
                key={o}
                className="flex gap-3 text-[15px] leading-6 text-stone-700"
              >
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-ember-50 font-mono text-[11px] font-semibold text-ember-800 ring-1 ring-ember-200">
                  {i + 1}
                </span>
                {o}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section>
        <h3 className="flex items-center gap-2 text-[13px] font-semibold text-stone-700">
          <Sparkles className="size-3.5" />{" "}
          {lesson.curatedQuiz ? "Study notes" : "AI notes"}
        </h3>
        {detail === "loading" ? (
          <div className="mt-3 space-y-2">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        ) : detail?.aiNotesMarkdown ? (
          <Markdown
            className="mt-2 text-[15px]"
            allowedLinks={[
              lesson.sourceUrl,
              ...detail.practiceLinks.map((p) => p.url),
            ]}
          >
            {detail.aiNotesMarkdown}
          </Markdown>
        ) : (
          <p className="mt-2 rounded-xl bg-stone-50 p-4 text-sm leading-6 text-stone-600 ring-1 ring-stone-200">
            AI notes are unavailable for this lesson. You can still study the
            original source and save your own notes.
          </p>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- My notes

export function NotesPanel({ lessonId }: { lessonId: string }) {
  const { viewer } = useSession();
  const openSignIn = useSignIn();
  if (!viewer)
    return (
      <EmptyState
        icon={<NotebookPen />}
        title="Save your lesson notes"
        action={
          <Button
            onClick={() => {
              openSignIn();
            }}
          >
            Sign in
          </Button>
        }
      >
        Your notes are private to your account.
      </EmptyState>
    );
  return (
    <SignedInNotes
      key={viewer.id + ":" + lessonId}
      draftKey={noteDraftKey(viewer.id, lessonId)}
      lessonId={lessonId}
    />
  );
}
function SignedInNotes({
  lessonId,
  draftKey,
}: {
  lessonId: string;
  draftKey: string;
}) {
  const [saved, setSaved] = useState<{
    markdown: string;
    updatedAt: string | null;
  } | null>(null);
  const [text, setText] = useState("");
  const [mode, setMode] = useState<"write" | "preview">("write");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadVersion, retryLoad] = useState(0);
  const id = useId();
  useEffect(() => {
    let active = true;
    // A save started when this lesson's panel last closed must land before the note is read.
    void noteSavesSettled(draftKey)
      .then(() => fetchNotes(lessonId))
      .then((result) => {
        if (!active) return;
        if (result.ok) {
          setSaved(result.data);
          // An unsaved draft from an earlier visit wins; the autosave below then retries it.
          setText(readNoteDraft(draftKey) ?? result.data.markdown);
          setError(null);
        } else setError(describeError(result.error, result.status).title);
      });
    return () => {
      active = false;
    };
  }, [draftKey, lessonId, loadVersion]);
  useEffect(() => {
    if (!saved || saving || error || text === saved.markdown) return;
    const timer = window.setTimeout(() => {
      setSaving(true);
      void saveNoteDraft(draftKey, lessonId, text).then((result) => {
        setSaving(false);
        if (result.ok) setSaved(result.data);
        else setError(describeError(result.error, result.status).title);
      });
    }, 700);
    return () => {
      window.clearTimeout(timer);
    };
  }, [draftKey, error, lessonId, saved, saving, text]);
  // Switching study tabs unmounts this panel and cancels the timer above, and closing the page
  // never lets it fire. Both save the draft instead of dropping it.
  useEffect(() => {
    const onPageHide = () => {
      void flushNoteDraft(draftKey, lessonId, { unloading: true });
    };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      void flushNoteDraft(draftKey, lessonId);
    };
  }, [draftKey, lessonId]);
  if (!saved)
    return error ? (
      <EmptyState
        icon={<NotebookPen />}
        title={error}
        action={
          <Button
            onClick={() => {
              setError(null);
              retryLoad((v) => v + 1);
            }}
          >
            Retry
          </Button>
        }
      />
    ) : (
      <Skeleton className="min-h-72 w-full rounded-xl" />
    );

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-3">
        <label
          htmlFor={id}
          className="font-display text-[15px] font-semibold text-stone-900"
        >
          My notes
        </label>
        <div className="flex items-center gap-1 rounded-lg bg-stone-100 p-0.5">
          {(["write", "preview"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => {
                setMode(m);
              }}
              className={cn(
                "press-spring inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs font-medium capitalize",
                mode === m
                  ? "bg-white text-stone-900 shadow-card"
                  : "text-stone-600 hover:text-stone-900",
              )}
            >
              {m === "write" ? (
                <Pencil className="size-3" />
              ) : (
                <Eye className="size-3" />
              )}
              {m}
            </button>
          ))}
        </div>
      </div>
      {mode === "write" ? (
        <Textarea
          id={id}
          value={text}
          maxLength={20000}
          onChange={(e) => {
            setText(e.target.value);
            writeNoteDraft(draftKey, e.target.value, saved.markdown);
          }}
          placeholder={
            "Write in Markdown.\n\n- Key idea in your own words\n- A question to ask the tutor\n- `code` you want to remember"
          }
          className="mt-3 min-h-72 flex-1 font-mono text-[13.5px] leading-6"
        />
      ) : (
        <div className="mt-3 min-h-72 flex-1 rounded-xl bg-white p-4 ring-1 ring-stone-200">
          {text.trim() ? (
            <Markdown>{text}</Markdown>
          ) : (
            <p className="text-sm text-stone-500">Nothing to preview yet.</p>
          )}
        </div>
      )}
      <p
        className="mt-2 flex items-center gap-1.5 text-xs text-stone-500"
        aria-live="polite"
      >
        {saving ? (
          <>
            <Spinner className="size-3" /> Saving…
          </>
        ) : error ? (
          <>
            <span role="alert">{error}. Your draft is still open.</span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setError(null);
              }}
            >
              Retry
            </Button>
          </>
        ) : text !== saved.markdown ? (
          "Unsaved changes"
        ) : saved.updatedAt ? (
          <>
            <Check className="size-3 text-success" /> Saved to your account
          </>
        ) : (
          "Notes save automatically as you type."
        )}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- Quiz

type QuizState =
  | { kind: "loading" }
  | { kind: "missing"; reason: "unavailable" | "metadata" | "error" }
  | { kind: "ready"; quiz: QuizView };

export function QuizPanel({
  lessonId,
  metadataOnly,
  onGraded,
}: {
  lessonId: string;
  metadataOnly: boolean;
  onGraded: () => void;
}) {
  const handle = useApiFailure();
  const { viewer } = useSession();
  const openSignIn = useSignIn();
  const [state, setState] = useState<QuizState>(
    metadataOnly
      ? { kind: "missing", reason: "metadata" }
      : { kind: "loading" },
  );
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [index, setIndex] = useState(0);
  const [result, setResult] = useState<QuizResult | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (metadataOnly) return;
    let live = true;
    void fetchQuiz(lessonId).then((r) => {
      if (!live) return;
      if (r.ok && r.data.questions.length)
        setState({ kind: "ready", quiz: r.data });
      else
        setState({
          kind: "missing",
          reason: r.ok || r.status === 404 ? "unavailable" : "error",
        });
    });
    return () => {
      live = false;
    };
  }, [lessonId, metadataOnly]);

  if (state.kind === "loading")
    return (
      <div className="space-y-3">
        <Skeleton className="h-5 w-2/3" />
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-12 w-full rounded-xl" />
        ))}
      </div>
    );
  if (state.kind === "missing")
    return (
      <EmptyState
        icon={<ListChecks />}
        title={
          state.reason === "metadata"
            ? "No quiz for this lesson"
            : state.reason === "error"
              ? "The quiz didn't load"
              : "The quiz isn't ready yet"
        }
      >
        {state.reason === "metadata"
          ? "Quizzes require a full source. This lesson uses an abstract or other limited source text."
          : state.reason === "error"
            ? "Try again in a moment."
            : "A verified quiz is unavailable for this lesson. You can still study the source and mark the lesson complete."}
      </EmptyState>
    );

  const questions = state.quiz.questions;
  const q = questions[index];

  if (result)
    return (
      <QuizResults
        quiz={state.quiz}
        result={result}
        answers={answers}
        onRetake={() => {
          setResult(null);
          setAnswers({});
          setIndex(0);
        }}
      />
    );
  if (!q) return null;

  async function submit() {
    if (!viewer) {
      openSignIn({
        reason: "Sign in to check your answers and save your best score.",
      });
      return;
    }
    setSubmitting(true);
    const r = await submitQuiz(
      lessonId,
      questions.map((x) => ({
        questionId: x.id,
        choiceId: answers[x.id] ?? "",
      })),
    );
    setSubmitting(false);
    if (r.ok) {
      setResult(r.data);
      onGraded();
    } else handle(r, { action: "quiz" });
  }

  const chosen = answers[q.id];
  const last = index === questions.length - 1;
  return (
    <div>
      <div className="flex items-center justify-between">
        <span className="font-mono text-xs text-stone-500 tabular-nums">
          Question {index + 1} of {questions.length}
        </span>
        <div className="flex gap-1" aria-hidden="true">
          {questions.map((x, i) => (
            <span
              key={x.id}
              className={cn(
                "h-1.5 w-6 rounded-full transition-[background-color,scale] duration-500 ease-spring",
                i === index
                  ? "scale-x-125 bg-ember-500"
                  : answers[x.id]
                    ? "bg-ember-200"
                    : "bg-stone-200",
              )}
            />
          ))}
        </div>
      </div>
      <fieldset key={q.id} className="mt-4 animate-fade-up">
        <legend className="font-display text-[17px] leading-7 font-semibold text-stone-900">
          {q.prompt}
        </legend>
        <div className="mt-4 space-y-2">
          {q.choices.map((c, ci) => {
            const on = chosen === c.id;
            return (
              <label
                key={c.id}
                className={cn(
                  "press-spring flex cursor-pointer items-start gap-3 rounded-xl p-3.5 ring-1 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ember-700",
                  on
                    ? "bg-ember-50 ring-2 ring-ember-500"
                    : "ring-stone-200 hover:bg-ember-50/50 hover:ring-ember-200",
                )}
              >
                <input
                  type="radio"
                  name={q.id}
                  value={c.id}
                  checked={on}
                  onChange={() => {
                    setAnswers((a) => ({ ...a, [q.id]: c.id }));
                  }}
                  className="sr-only"
                />
                <span
                  className={cn(
                    "grid size-6 shrink-0 place-items-center rounded-md font-mono text-xs font-semibold transition-[scale,rotate,background-color,color] duration-500 ease-spring",
                    on
                      ? "scale-110 -rotate-6 bg-ember-500 text-white"
                      : "bg-stone-100 text-stone-600",
                  )}
                >
                  {String.fromCharCode(65 + ci)}
                </span>
                <span className="text-[15px] leading-6 text-stone-800">
                  {c.text}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <div className="mt-6 flex items-center justify-between">
        <Button
          variant="ghost"
          disabled={index === 0}
          onClick={() => {
            setIndex((i) => i - 1);
          }}
        >
          Back
        </Button>
        {last ? (
          <Button
            disabled={
              Object.keys(answers).length < questions.length || submitting
            }
            onClick={() => void submit()}
          >
            {submitting ? <Spinner /> : <Check />} Check answers
          </Button>
        ) : (
          <Button
            variant="dark"
            disabled={!chosen}
            onClick={() => {
              setIndex((i) => i + 1);
            }}
          >
            Next <ArrowRight />
          </Button>
        )}
      </div>
    </div>
  );
}

function QuizResults({
  quiz,
  result,
  answers,
  onRetake,
}: {
  quiz: QuizView;
  result: QuizResult;
  answers: Record<string, string>;
  onRetake: () => void;
}) {
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-4 rounded-2xl bg-ink-950 p-5 text-white">
        <ProgressRing
          value={result.score}
          size={64}
          stroke={6}
          className="[&_circle:first-child]:stroke-white/15"
        >
          <span className="font-display text-sm font-semibold tabular-nums">
            {result.score}%
          </span>
        </ProgressRing>
        <div>
          <p className="font-display text-lg font-semibold">
            {result.correctCount} of {result.totalCount} correct
          </p>
          <p className="text-sm text-stone-300">
            {result.bestScore !== null
              ? `Best score ${result.bestScore}%`
              : "First attempt"}
            {result.score >= 80 ? ". Lesson marked complete" : ""}
          </p>
        </div>
        <Button
          variant="ghost-dark"
          size="sm"
          className="ml-auto ring-1 ring-white/15"
          onClick={onRetake}
        >
          <RefreshCw /> Retake
        </Button>
      </div>
      <ol className="space-y-3">
        {quiz.questions.map((q, i) => {
          const r = result.results.find((x) => x.questionId === q.id);
          if (!r) return null;
          const mine = q.choices.find((c) => c.id === answers[q.id]);

          return (
            <li key={q.id} className="rounded-2xl p-4 ring-1 ring-stone-200">
              <p className="flex gap-2 text-sm font-semibold text-stone-900">
                {r.correct ? (
                  <CircleCheck className="mt-0.5 size-4 shrink-0 animate-boing text-success" />
                ) : (
                  <CircleX className="mt-0.5 size-4 shrink-0 text-danger" />
                )}
                {i + 1}. {q.prompt}
              </p>
              {!r.correct && mine ? (
                <p className="mt-2 pl-6 text-sm text-red-800 line-through decoration-red-300">
                  {mine.text}
                </p>
              ) : null}
              {r.correct && mine ? (
                <p className="mt-1 pl-6 text-sm font-medium text-green-800">
                  {mine.text}
                </p>
              ) : null}
              <p className="mt-2 pl-6 text-sm leading-6 text-stone-600">
                {r.explanation}
              </p>
              <figure className="mt-3 ml-6 rounded-xl border-l-2 border-ember-400 bg-ember-50/60 py-2.5 pr-3 pl-4">
                <Quote className="size-3.5 text-ember-500" />
                <blockquote className="mt-1 text-[13.5px] leading-6 text-stone-700 italic">
                  {r.evidence}
                </blockquote>
                <figcaption className="mt-1 font-mono text-[10px] tracking-[0.12em] text-ember-700 uppercase">
                  From the source
                </figcaption>
              </figure>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// ---------------------------------------------------------------- Practice

export function PracticePanel({
  detail,
}: {
  detail: LessonDetail | null | "loading";
}) {
  if (detail === "loading")
    return (
      <div className="space-y-2">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-16 w-full rounded-xl" />
        ))}
      </div>
    );
  const links = detail?.practiceLinks ?? [];
  if (!links.length)
    return (
      <EmptyState icon={<Code />} title="No practice exercises yet">
        When we find exercises on sites like Exercism, LeetCode or freeCodeCamp
        that match this lesson, they&apos;ll appear here. Each link is checked
        before it&apos;s added.
      </EmptyState>
    );
  return (
    <ul className="space-y-2">
      {links.map((p) => (
        <li key={p.id}>
          <a
            href={p.url}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="flex items-center gap-3 rounded-xl p-3.5 ring-1 ring-stone-200 hover:bg-stone-50 hover:ring-stone-300"
          >
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-ink-900 font-mono text-[11px] font-semibold text-white uppercase">
              {p.provider.slice(0, 2)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-stone-900">
                {p.title}
              </span>
              <span className="text-xs text-stone-500 capitalize">
                {p.provider.toLowerCase()}
                {p.difficulty ? `, ${p.difficulty}` : ""}
              </span>
            </span>
            <ExternalLink className="size-4 text-stone-400" />
          </a>
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------- Tutor

interface ChatMessage {
  id: number;
  role: "user" | "assistant";
  text: string;
  citations?: string[];
  failed?: boolean;
}

export function TutorPanel({
  lesson,
  metadataOnly,
  freeTutorMessages,
}: {
  lesson: CourseLesson;
  metadataOnly: boolean;
  freeTutorMessages: number;
}) {
  const { viewer } = useSession();
  const openSignIn = useSignIn();
  const handle = useApiFailure();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [cooldown, setCooldown] = useState<{
    until: number;
    error: string;
  } | null>(null);
  const [guard, setGuard] = useState<GuardNoticeData | null>(null);
  const { balances, refreshBalances } = useBalances();
  const counter = useRef(0);
  const scroller = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);
  const inputId = useId();
  const now = useNow();

  useEffect(() => {
    const controller = abort;
    return () => controller.current?.abort();
  }, []);

  useEffect(() => {
    scroller.current?.scrollTo({
      top: scroller.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, pending]);

  const suggestions = [
    ...lesson.objectives.slice(0, 2).map((o) => `Help me with this: ${o}`),
    "What should I remember from this lesson?",
    "Give me a quick example.",
  ].slice(0, 3);

  async function send(text: string) {
    const message = text.trim();
    if (!message || pending) return;
    if (!viewer) {
      openSignIn({
        reason:
          "Sign in to ask the tutor. It answers from this lesson's source.",
      });
      return;
    }
    counter.current += 1;
    const userMsg: ChatMessage = {
      id: counter.current,
      role: "user",
      text: message,
    };
    setMessages((m) => [...m.filter((x) => !x.failed), userMsg]);
    setDraft("");
    setGuard(null);
    setPending(true);
    abort.current = new AbortController();
    const r = await askTutor(lesson.id, message, abort.current.signal);
    setPending(false);
    refreshBalances();
    if (r.ok) {
      counter.current += 1;
      const reply: ChatMessage = {
        id: counter.current,
        role: "assistant",
        text: r.data.answer,
        citations: r.data.citations,
      };
      setMessages((m) => [...m, reply]);
      return;
    }
    if (r.error === "ABORTED") return;
    if (r.guard) {
      // The input guard refused the message before it reached the tutor: nothing was charged.
      setGuard(r.guard);
      setDraft(message);
      setMessages((m) => m.filter((x) => x.id !== userMsg.id));
      return;
    }
    if (r.status === 429 || r.error === "HIGH_DEMAND") {
      setCooldown({
        until: r.retryAfter ? now + r.retryAfter * 1000 : 0,
        error: r.error,
      });
      setDraft(message);
      setMessages((m) => m.filter((x) => x.id !== userMsg.id));
      return;
    }
    if (r.status === 401 || r.status === 404) {
      handle(r);
      setMessages((m) => m.filter((x) => x.id !== userMsg.id));
      return;
    }
    counter.current += 1;
    const failed: ChatMessage = {
      id: counter.current,
      role: "assistant",
      text: describeError(r.error, r.status).body,
      failed: true,
    };
    setDraft(message);
    setMessages((m) => [...m, failed]);
  }

  const cooling =
    cooldown !== null &&
    (cooldown.until === 0 || cooldown.until > now) &&
    !(
      balances?.unlimited &&
      ["RATE_LIMITED", "ABUSE_COOLDOWN", "NO_TUTOR_MESSAGES"].includes(
        cooldown.error,
      )
    ) &&
    (cooldown.error !== "NO_TUTOR_MESSAGES" ||
      !balances ||
      balances.tutorMessages === 0);
  const tutorLabel = !viewer
    ? `${freeTutorMessages} lifetime messages`
    : balances?.unlimited
      ? "Unlimited"
      : balances
        ? `${balances.tutorMessages} left`
        : "Tutor messages";

  return (
    <div className="flex h-full min-h-[460px] flex-col">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="font-display text-[15px] font-semibold text-stone-900">
            Lesson tutor
          </p>
          <p className="text-xs text-stone-500">
            Answers come from this lesson&apos;s source.
          </p>
        </div>
        <Badge tone="neutral" className="tabular-nums">
          <MessageSquare /> {tutorLabel}
        </Badge>
      </div>
      {metadataOnly ? (
        <StatusBanner
          className="mt-3"
          tone="info"
          icon={<NotebookPen />}
          title="Limited answers for this lesson"
        >
          The tutor can only answer from the source excerpt available for this
          lesson.
        </StatusBanner>
      ) : null}

      <div
        ref={scroller}
        className="mt-4 min-h-0 flex-1 space-y-3 overflow-y-auto rounded-2xl bg-stone-50 p-3 ring-1 ring-stone-200"
        aria-live="polite"
      >
        {messages.length === 0 && !pending ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 py-8 text-center">
            <span className="grid size-11 place-items-center rounded-2xl bg-white text-ember-600 shadow-card">
              <Sparkles className="size-5" />
            </span>
            <p className="max-w-xs text-sm text-stone-600">
              Stuck on something in this lesson? Ask in your own words.
            </p>
            <div className="mt-1 flex flex-col gap-2">
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => void send(s)}
                  className="rounded-full bg-white px-3.5 py-1.5 text-left text-[13px] text-stone-700 ring-1 ring-stone-200 hover:ring-ember-300 hover:text-ember-800"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {messages.map((m) =>
          m.role === "user" ? (
            <div
              key={m.id}
              className="ml-auto max-w-[85%] animate-fade-up rounded-2xl rounded-br-md bg-ember-600 px-3.5 py-2.5 text-[14px] leading-6 whitespace-pre-wrap text-white"
            >
              {m.text}
            </div>
          ) : (
            <div
              key={m.id}
              className={cn(
                "max-w-[92%] animate-fade-up rounded-2xl rounded-bl-md px-3.5 py-2.5 text-[14px] leading-6",
                m.failed
                  ? "bg-danger-soft text-red-900"
                  : "bg-white text-stone-800 shadow-card",
              )}
            >
              {m.failed ? (
                <span className="flex items-start gap-2">
                  <CircleX className="mt-1 size-4 shrink-0" /> {m.text}
                </span>
              ) : (
                <Markdown
                  allowedLinks={[lesson.sourceUrl]}
                  className="text-[14px] leading-6 [&_p]:my-1.5"
                >
                  {m.text}
                </Markdown>
              )}
              {m.citations?.length ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {m.citations.map((c, i) => (
                    <span
                      key={c}
                      title="A verified excerpt from this lesson's source"
                      className="inline-flex items-center gap-1 rounded-md bg-ember-50 px-2 py-0.5 font-mono text-[10px] text-ember-800 ring-1 ring-ember-200"
                    >
                      <Quote className="size-2.5" /> Source excerpt {i + 1}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          ),
        )}
        {pending ? (
          <div className="flex w-fit items-center gap-2 rounded-2xl rounded-bl-md bg-white px-3.5 py-3 shadow-card">
            <span className="flex gap-1" aria-hidden="true">
              <span className="size-1.5 animate-bounce rounded-full bg-ember-400" />
              <span className="size-1.5 animate-bounce rounded-full bg-ember-400 [animation-delay:150ms]" />
              <span className="size-1.5 animate-bounce rounded-full bg-ember-400 [animation-delay:300ms]" />
            </span>
            <span className="text-xs text-stone-500">
              Reading the source and checking citations…
            </span>
          </div>
        ) : null}
      </div>

      {cooling ? (
        <StatusBanner
          className="mt-3"
          tone="ember"
          icon={cooldown.error === "HIGH_DEMAND" ? <Timer /> : <Hourglass />}
          title={
            describeError(
              cooldown.error,
              cooldown.error === "RATE_LIMITED" ? 429 : 503,
            ).title
          }
          action={
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => {
                setCooldown(null);
              }}
              className="text-ember-800/60 hover:text-ember-900"
            >
              <X className="size-4" />
            </button>
          }
        >
          {describeError(cooldown.error, 503).body}
          {cooldown.error === "NO_TUTOR_MESSAGES" ? (
            <a href="/#pricing" className="mt-1 block font-medium underline">
              See credit packs
            </a>
          ) : null}
          {cooldown.until ? (
            <Countdown
              until={cooldown.until}
              className="mt-1 text-sm font-medium"
            />
          ) : null}
        </StatusBanner>
      ) : null}

      {guard ? <GuardNotice notice={guard} className="mt-3" /> : null}

      <form
        className="mt-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send(draft);
        }}
      >
        <label htmlFor={inputId} className="sr-only">
          Ask the tutor
        </label>
        <div className="flex items-end gap-2 rounded-2xl bg-white p-2 ring-1 ring-stone-500/80 transition-shadow duration-150 focus-within:ring-2 focus-within:ring-ember-700">
          <textarea
            id={inputId}
            value={draft}
            maxLength={1500}
            rows={2}
            onChange={(e) => {
              setDraft(e.target.value);
              setGuard(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send(draft);
              }
            }}
            placeholder={
              viewer ? "Ask about this lesson…" : "Sign in to ask the tutor"
            }
            className="max-h-40 min-h-10 flex-1 resize-none bg-transparent px-2 py-1.5 text-[14px] leading-6 text-stone-900 placeholder:text-stone-500 focus:outline-none"
          />
          <Button
            type="submit"
            size="icon-sm"
            aria-label="Send"
            disabled={pending || !draft.trim() || cooling}
          >
            {pending ? <Spinner /> : <Send />}
          </Button>
        </div>
        <div className="mt-1.5 flex justify-between px-1 text-[11px] text-stone-400">
          <span>Enter to send, Shift + Enter for a new line</span>
          <CharCount value={draft.length} max={1500} className="text-[11px]" />
        </div>
      </form>
    </div>
  );
}
