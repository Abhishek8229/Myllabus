"use client";

import {
  Check,
  CircleCheck,
  CircleDashed,
  CircleDot,
  ExternalLink,
  FileText,
  LoaderCircle,
  Lock,
  Play,
  SearchX,
  SkipForward,
  Sparkles,
  Undo2,
} from "lucide-react";
import { Fragment, useState } from "react";
import { Button, LinkButton } from "../../components/ui/button.tsx";
import { Dialog } from "../../components/ui/dialog.client.tsx";
import { Badge } from "../../components/ui/primitives.tsx";
import type { ProgressStatus, SkipReason } from "../../lib/api.ts";
import { cn } from "../../lib/cn.ts";
import type {
  CourseDetail,
  CourseLesson,
  SourceKind,
} from "../../lib/course.ts";
import {
  formatMinutes,
  lessonPath,
  sourceHost,
  sourceKind,
} from "../../lib/course.ts";
import { SourceIcon, sourceLabel } from "../courses/course-card.client.tsx";
import { isDone, nodeStateMeta } from "./node-state.ts";
import type { NodeState } from "./node-state.ts";
import type { RoadmapModule, RoadmapTopic } from "./roadmap.ts";

const nodeStyles: Record<NodeState, string> = {
  locked:
    "border-dashed border-stone-400 bg-stone-50/80 text-stone-500 hover:border-stone-500 hover:text-stone-700",
  available:
    "border-ink-900 bg-white text-stone-900 hover:bg-ember-50 hover:shadow-card",
  "in-progress":
    "border-ember-500 bg-ember-50 text-ember-900 shadow-[0_0_0_4px_rgb(249_102_26/0.14)] hover:bg-ember-100",
  completed: "border-ember-700 bg-ember-600 text-white hover:bg-ember-700",
  known:
    "border-stone-300 bg-stone-100 text-stone-500 line-through decoration-stone-400 hover:bg-stone-200",
  "prior-match":
    "border-dashed border-ember-400 bg-white text-ember-900 hover:bg-ember-50",
  "metadata-only": "border-stone-400 bg-white text-stone-700 hover:bg-stone-50",
};

const topicStatus = {
  READY: { label: "Ready", icon: CircleCheck, className: "text-success" },
  BUILDING: {
    label: "Building",
    icon: LoaderCircle,
    className: "motion-safe:animate-spin text-ember-600",
  },
  PENDING: {
    label: "Pending",
    icon: CircleDashed,
    className: "text-stone-500",
  },
  UNAVAILABLE: {
    label: "No verified source",
    icon: SearchX,
    className: "text-stone-500",
  },
} as const;

function TopicStatus({ status }: { status: RoadmapTopic["status"] }) {
  const { label, icon: Icon, className } = topicStatus[status];
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-stone-600">
      <Icon aria-hidden="true" className={cn("size-3.5 shrink-0", className)} />{" "}
      {label}
    </span>
  );
}

export function StateIcon({
  state,
  className,
}: {
  state: NodeState;
  className?: string;
}) {
  const c = cn("size-3.5 shrink-0", className);
  switch (state) {
    case "locked":
      return <Lock className={c} />;
    case "available":
      return <Play className={c} />;
    case "in-progress":
      return <CircleDot className={c} />;
    case "completed":
      return <Check className={c} />;
    case "known":
      return <SkipForward className={c} />;
    case "prior-match":
      return <Sparkles className={c} />;
    case "metadata-only":
      return <FileText className={c} />;
    default: {
      const unreachable: never = state;
      return unreachable;
    }
  }
}

function supplementalKinds(lesson: CourseLesson) {
  const primary = sourceKind(lesson);
  return [...new Set(lesson.alternates.map(sourceKind))].filter(
    (kind) => kind !== primary,
  );
}

function SupplementalSourceIcons({ kinds }: { kinds: SourceKind[] }) {
  return kinds.map((kind) => (
    <span key={kind} title={sourceLabel(kind)} className="inline-flex">
      <SourceIcon kind={kind} className="size-3.5 shrink-0" />
    </span>
  ));
}

export function LessonNode({
  lesson,
  state,
  onOpen,
  compact = false,
}: {
  lesson: CourseLesson;
  state: NodeState;
  onOpen: () => void;
  compact?: boolean;
}) {
  const supplements = supplementalKinds(lesson);
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={[
        lesson.title,
        nodeStateMeta[state].label,
        ...supplements.map(sourceLabel),
      ].join(", ")}
      className={cn(
        "press-spring group flex w-full items-center gap-2.5 rounded-xl border-2 text-left",
        compact ? "px-3 py-2 text-[13px]" : "px-3.5 py-2.5 text-sm",
        nodeStyles[state],
      )}
    >
      <StateIcon state={state} />
      <span className="min-w-0 flex-1 font-medium">{lesson.title}</span>
      <span
        aria-hidden="true"
        className={cn(
          "inline-flex shrink-0 items-center gap-1.5",
          state === "completed" &&
            supplements.length > 0 &&
            "rounded-md bg-white px-1 py-0.5",
        )}
      >
        <SourceIcon
          kind={sourceKind(lesson)}
          className={cn(
            "size-3.5 shrink-0",
            state === "completed" && supplements.length === 0
              ? "text-white/90"
              : "opacity-70",
          )}
        />
        <SupplementalSourceIcons kinds={supplements} />
      </span>
    </button>
  );
}

export function TreeLegend({ showLimited }: { showLimited: boolean }) {
  const states: NodeState[] = [
    "available",
    "in-progress",
    "completed",
    "known",
    "prior-match",
    "locked",
  ];
  if (showLimited) states.push("metadata-only");
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-2" aria-label="Legend">
      {states.map((s) => (
        <li
          key={s}
          className="flex items-center gap-1.5 text-xs text-stone-600"
          title={nodeStateMeta[s].description}
        >
          <span
            className={cn(
              "grid size-5 place-items-center rounded-md border-2",
              nodeStyles[s],
            )}
          >
            <StateIcon state={s} className="size-3 no-underline" />
          </span>
          {nodeStateMeta[s].label}
        </li>
      ))}
    </ul>
  );
}

interface RoadmapViewProps {
  modules: RoadmapModule[];
  states: Map<string, NodeState>;
  onOpen: (key: string) => void;
}

/**
 * Roadmap layout: a vertical spine with one module node per row. Each module's lessons branch
 * to alternating sides inside a grouped box, joined to the spine by a dotted connector.
 */
export function SkillTree({
  title,
  modules,
  states,
  onOpen,
}: RoadmapViewProps & { title: string }) {
  return (
    <div className="relative py-4">
      <div
        aria-hidden="true"
        className="absolute top-0 bottom-0 left-5 w-0.5 bg-gradient-to-b from-transparent via-ember-400 to-transparent md:left-1/2 md:-translate-x-1/2"
      />
      <div className="relative mb-10 flex md:justify-center">
        <span className="ml-10 inline-flex max-w-md items-center rounded-2xl bg-ink-900 px-5 py-3 font-display text-[15px] font-semibold text-white shadow-lift md:ml-0 md:text-center">
          {title}
        </span>
      </div>
      <ol className="relative space-y-14 md:space-y-16">
        {modules.map((m, i) => {
          const right = i % 2 === 0;
          const total = m.entries.length;
          const done = m.entries.filter(({ lesson }) => {
            const s = lesson ? states.get(lesson.id) : undefined;
            return s ? isDone(s) : false;
          }).length;
          const cluster = (
            <div
              className={cn(
                "relative ml-10 rounded-2xl bg-stone-100/80 p-2.5 md:ml-0",
                "md:before:absolute md:before:top-1/2 md:before:w-10 md:before:border-t-2 md:before:border-dotted md:before:border-ember-500",
                right ? "md:before:-left-10" : "md:before:-right-10",
              )}
            >
              <ul className="grid gap-2 sm:grid-cols-2 md:grid-cols-1 xl:grid-cols-2">
                {m.entries.map(({ key, lesson, topic }) => (
                  <li key={key}>
                    {lesson ? (
                      <LessonNode
                        lesson={lesson}
                        state={states.get(lesson.id) ?? "available"}
                        compact
                        onOpen={() => {
                          onOpen(key);
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          onOpen(key);
                        }}
                        className="press-spring flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-xl border-2 border-dashed border-stone-300 bg-white px-3 py-2 text-left text-[13px] text-stone-700 hover:border-ember-400 hover:bg-ember-50"
                      >
                        <span className="font-medium">{topic.title}</span>
                        <TopicStatus status={topic.status} />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <p className="px-1.5 pt-2 pb-0.5 text-center text-xs text-stone-600">
                {m.title}
              </p>
            </div>
          );
          return (
            <li
              key={m.id}
              className="grid items-center gap-4 md:grid-cols-[1fr_auto_1fr] md:gap-10"
            >
              <div className={cn("hidden md:block", right && "md:invisible")}>
                {right ? null : cluster}
              </div>
              <div className="relative flex items-center gap-3 md:flex-col md:gap-1.5">
                <span
                  className="absolute left-5 z-10 size-3 -translate-x-1/2 rounded-full bg-ember-500 ring-4 ring-white md:hidden"
                  aria-hidden="true"
                />
                <div className="ml-10 flex flex-col md:ml-0 md:items-center">
                  <span className="rounded-md bg-white px-1.5 text-xs font-medium text-stone-600">
                    Module {i + 1}
                  </span>
                  <span className="mt-1 inline-flex max-w-[240px] items-center gap-2 rounded-xl border-2 border-ink-900 bg-ember-200 px-4 py-2.5 text-center font-display text-sm font-semibold text-ember-950 shadow-[0_2px_0_#0a0a0b]">
                    {m.title}
                  </span>
                  <span className="mt-1.5 rounded-md bg-white px-1.5 text-xs text-stone-600 tabular-nums">
                    {done}/{total} done
                  </span>
                </div>
              </div>
              <div className={cn(right ? "" : "md:hidden")}>{cluster}</div>
            </li>
          );
        })}
      </ol>
      <div className="relative mt-14 flex md:justify-center">
        <span className="ml-10 inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-medium text-stone-700 shadow-card md:ml-0">
          <Check className="size-4 text-ember-600" /> Course complete
        </span>
      </div>
    </div>
  );
}

export function OutlineView({ modules, states, onOpen }: RoadmapViewProps) {
  let n = 0;
  return (
    <ol className="space-y-4">
      {modules.map((m, i) => (
        <li
          key={m.id}
          className="overflow-hidden rounded-2xl bg-white shadow-card"
        >
          <div className="flex items-center gap-3 border-b border-stone-100 px-5 py-3.5">
            <span className="grid size-7 place-items-center rounded-lg bg-ember-100 font-mono text-xs font-semibold text-ember-800">
              {i + 1}
            </span>
            <h3 className="font-display text-[15px] font-semibold text-stone-900">
              {m.title}
            </h3>
            <span className="ml-auto text-xs text-stone-500">
              {m.entries.length} lessons
            </span>
          </div>
          <ul className="divide-y divide-stone-100">
            {m.entries.map(({ key, lesson, topic }) => {
              n++;
              const state = lesson
                ? (states.get(lesson.id) ?? "available")
                : null;
              const supplements = lesson ? supplementalKinds(lesson) : [];
              return (
                <li key={key}>
                  <button
                    type="button"
                    onClick={() => {
                      onOpen(key);
                    }}
                    className="flex w-full items-center gap-3 px-5 py-3 text-left transition-colors duration-150 hover:bg-ember-50/60 active:bg-ember-50"
                  >
                    <span className="w-6 shrink-0 font-mono text-xs text-stone-500 tabular-nums">
                      {String(n).padStart(2, "0")}
                    </span>
                    {lesson && state ? (
                      <>
                        <span
                          className={cn(
                            "grid size-6 place-items-center rounded-md border-2",
                            nodeStyles[state],
                          )}
                        >
                          <StateIcon state={state} className="size-3" />
                        </span>
                        <span
                          className={cn(
                            "min-w-0 flex-1 text-sm font-medium text-stone-900",
                            state === "known" && "text-stone-500 line-through",
                          )}
                        >
                          {lesson.title}
                        </span>
                        <span className="hidden items-center gap-1.5 text-xs text-stone-500 sm:inline-flex">
                          <SourceIcon
                            kind={sourceKind(lesson)}
                            className="size-3.5"
                          />{" "}
                          {sourceLabel(sourceKind(lesson))}
                        </span>
                        {supplements.length > 0 ? (
                          <span className="inline-flex shrink-0 items-center gap-1.5">
                            <span
                              aria-hidden="true"
                              className="inline-flex items-center gap-1.5"
                            >
                              <SupplementalSourceIcons kinds={supplements} />
                            </span>
                            <span className="sr-only">
                              {supplements.map(sourceLabel).join(", ")}
                            </span>
                          </span>
                        ) : null}
                        <span className="w-16 text-right text-xs text-stone-500 tabular-nums">
                          {lesson.estimatedMinutes} min
                        </span>
                      </>
                    ) : topic ? (
                      <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1">
                        <span className="text-sm font-medium text-stone-700">
                          {topic.title}
                        </span>
                        <TopicStatus status={topic.status} />
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </li>
      ))}
    </ol>
  );
}

export function TopicDrawer({
  courseId,
  topic,
  prerequisites,
  onClose,
}: {
  courseId: string;
  topic: RoadmapTopic | null;
  prerequisites: string[];
  onClose: () => void;
}) {
  return (
    <Dialog
      open={topic !== null}
      variant="right"
      title={topic?.title ?? ""}
      onClose={onClose}
      footer={
        topic?.lessonId ? (
          <LinkButton href={lessonPath(courseId, topic.lessonId)}>
            <Play /> Start lesson
          </LinkButton>
        ) : null
      }
    >
      {topic ? (
        <div className="space-y-6">
          <TopicStatus status={topic.status} />
          {topic.objectives.length ? (
            <section>
              <h3 className="text-[13px] font-semibold text-stone-700">
                You&apos;ll be able to
              </h3>
              <ul className="mt-2 space-y-2">
                {topic.objectives.map((objective) => (
                  <li
                    key={objective}
                    className="flex items-start gap-2 text-sm leading-6 text-stone-700"
                  >
                    <Check className="mt-1 size-3.5 shrink-0 text-ember-600" />{" "}
                    {objective}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {prerequisites.length ? (
            <section>
              <h3 className="text-[13px] font-semibold text-stone-700">
                Builds on
              </h3>
              <div className="mt-2 flex flex-wrap gap-2">
                {prerequisites.map((title, index) => (
                  <Badge key={index}>{title}</Badge>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}
    </Dialog>
  );
}

/** Node detail drawer with study, skip and undo actions. */
export function LessonDrawer({
  course,
  lesson,
  state,
  alternateShortfall,
  prerequisites,
  onClose,
  onStatus,
}: {
  course: CourseDetail;
  lesson: (CourseLesson & { moduleTitle: string }) | null;
  state: NodeState;
  alternateShortfall?: number | null | undefined;
  prerequisites: { id: string; title: string; state: NodeState }[];
  onClose: () => void;
  onStatus: (
    ids: string[],
    status: ProgressStatus,
    reason?: SkipReason,
  ) => void;
}) {
  const [askPrereqs, setAskPrereqs] = useState(false);
  const pendingPrereqs = prerequisites.filter((p) => !isDone(p.state));
  const done = isDone(state);
  const kind = lesson ? sourceKind(lesson) : "article";
  const supplements = lesson ? supplementalKinds(lesson) : [];

  return (
    <Dialog
      open={lesson !== null}
      onClose={() => {
        setAskPrereqs(false);
        onClose();
      }}
      variant="right"
      title={lesson?.title ?? ""}
      description={
        lesson
          ? `${lesson.moduleTitle}, ${formatMinutes(lesson.estimatedMinutes)}`
          : undefined
      }
      footer={
        lesson ? (
          <>
            {done ? (
              <Button
                variant="outline"
                onClick={() => {
                  onStatus([lesson.id], "NOT_STARTED");
                }}
              >
                <Undo2 /> Undo
              </Button>
            ) : (
              <Button
                variant="outline"
                onClick={() => {
                  if (pendingPrereqs.length) setAskPrereqs(true);
                  else onStatus([lesson.id], "SKIPPED", "USER_MARKED_KNOWN");
                }}
              >
                <SkipForward /> I know this
              </Button>
            )}
            <LinkButton href={lessonPath(course.id, lesson.id)}>
              <Play />{" "}
              {state === "completed"
                ? "Review lesson"
                : state === "in-progress"
                  ? "Continue"
                  : "Start lesson"}
            </LinkButton>
          </>
        ) : null
      }
    >
      {lesson ? (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              tone={
                state === "completed"
                  ? "ember"
                  : state === "locked"
                    ? "neutral"
                    : state === "prior-match"
                      ? "info"
                      : "neutral"
              }
            >
              <StateIcon state={state} /> {nodeStateMeta[state].label}
            </Badge>
            <span className="text-xs text-stone-500">
              {nodeStateMeta[state].description}
            </span>
            {alternateShortfall ? (
              <Badge>{2 - alternateShortfall} of 2 alternate sources</Badge>
            ) : null}
          </div>
          {askPrereqs ? (
            <div className="animate-fade-up rounded-2xl bg-ember-50 p-4 ring-1 ring-ember-200">
              <p className="text-sm font-semibold text-ember-950">
                Mark its prerequisites as known too?
              </p>
              <ul className="mt-2 space-y-1 text-sm text-ember-900/80">
                {pendingPrereqs.map((p) => (
                  <li key={p.id}>· {p.title}</li>
                ))}
              </ul>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  size="sm"
                  onClick={() => {
                    onStatus(
                      [lesson.id, ...pendingPrereqs.map((p) => p.id)],
                      "SKIPPED",
                      "USER_MARKED_KNOWN",
                    );
                    setAskPrereqs(false);
                  }}
                >
                  Mark all {pendingPrereqs.length + 1}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    onStatus([lesson.id], "SKIPPED", "USER_MARKED_KNOWN");
                    setAskPrereqs(false);
                  }}
                >
                  Just this one
                </Button>
              </div>
            </div>
          ) : null}
          {lesson.summary ? (
            <section>
              <h3 className="text-[13px] font-semibold text-stone-700">
                Summary
              </h3>
              <p className="mt-2 text-[15px] leading-7 text-stone-700">
                {lesson.summary}
              </p>
            </section>
          ) : null}
          {lesson.objectives.length ? (
            <section>
              <h3 className="text-[13px] font-semibold text-stone-700">
                You&apos;ll be able to
              </h3>
              <ul className="mt-2 space-y-2">
                {lesson.objectives.map((o) => (
                  <li
                    key={o}
                    className="flex gap-2 text-sm leading-6 text-stone-700"
                  >
                    <Check className="mt-1 size-3.5 shrink-0 text-ember-600" />{" "}
                    {o}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <section>
            <h3 className="text-[13px] font-semibold text-stone-700">Source</h3>
            <a
              href={lesson.sourceUrl}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="mt-2 flex items-start gap-3 rounded-2xl p-4 ring-1 ring-stone-200 hover:bg-stone-50 hover:ring-stone-300"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-stone-100">
                <SourceIcon kind={kind} className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-stone-900">
                  {lesson.sourceTitle}
                </span>
                <span className="mt-0.5 block text-xs text-stone-500">
                  {sourceLabel(kind)},{" "}
                  {lesson.sourceAuthor ?? sourceHost(lesson.sourceUrl)}
                  {lesson.sourceLicense ? `, ${lesson.sourceLicense}` : ""}
                </span>
              </span>
              <ExternalLink className="size-4 shrink-0 text-stone-500" />
            </a>
            {supplements.length > 0 ? (
              <ul
                aria-label="Supplemental source types"
                className="mt-2 flex flex-wrap gap-2"
              >
                {supplements.map((supplement) => (
                  <li key={supplement}>
                    <Badge>
                      <span aria-hidden="true">
                        <SourceIcon kind={supplement} className="size-3.5" />
                      </span>
                      {sourceLabel(supplement)}
                    </Badge>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
          {prerequisites.length ? (
            <section>
              <h3 className="text-[13px] font-semibold text-stone-700">
                Builds on
              </h3>
              <ul className="mt-2 flex flex-wrap gap-2">
                {prerequisites.map((p) => (
                  <li key={p.id}>
                    <Badge tone={isDone(p.state) ? "ember" : "neutral"}>
                      <StateIcon state={p.state} /> {p.title}
                    </Badge>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      ) : (
        <Fragment />
      )}
    </Dialog>
  );
}
