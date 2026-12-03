"use client";

import { Clock, FileText, GitFork, Layers, ThumbsUp, Users } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { GitHubIcon, YouTubeIcon } from "../../components/icons.tsx";
import { Badge } from "../../components/ui/primitives.tsx";
import type { CourseCard as CourseCardData } from "../../lib/api.ts";
import { setUpvote } from "../../lib/api.ts";
import { cn } from "../../lib/cn.ts";
import { coursePath, formatMinutes, levelLabel } from "../../lib/course.ts";
import type { SourceKind } from "../../lib/course.ts";
import { useApiFailure, useSession, useSignIn } from "../app/providers.client.tsx";
import { useUpvoteIndex } from "../learner/learner-state.ts";

export function SourceIcon({ kind, className }: { kind: SourceKind; className?: string }) {
  switch (kind) {
    case "video":
      return <YouTubeIcon className={cn("text-red-500", className)} />;
    case "readme":
      return <GitHubIcon className={cn("text-stone-800", className)} />;
    case "article":
      return <FileText className={cn("size-4 text-stone-500", className)} />;
    default: {
      const unreachable: never = kind;
      return unreachable;
    }
  }
}

export function sourceLabel(kind: SourceKind) {
  return kind === "video" ? "Video" : kind === "readme" ? "README" : "Article";
}

export function UpvoteButton({ courseId, title, count, initial, size = "md" }: { courseId: string; title: string; count: number; initial: boolean; size?: "sm" | "md" }) {
  const { viewer } = useSession();
  const openSignIn = useSignIn();
  const handle = useApiFailure();
  const [index, setIndex] = useUpvoteIndex();
  const local = index.some((u) => u.id === courseId);
  const [state, setState] = useState({ on: initial || local, count });

  async function toggle() {
    if (!viewer) {
      openSignIn({ reason: "Sign in to upvote courses and help other learners find good ones." });
      return;
    }
    const next = !state.on;
    setState({ on: next, count: state.count + (next ? 1 : -1) });
    const result = await setUpvote(courseId, next);
    if (result.ok) setState({ on: next, count: result.data.upvoteCount });
    else if (result.error !== "NOT_AVAILABLE") {
      setState(state);
      handle(result, { action: "upvote" });
      return;
    }
    // Until the upvote route ships, remember the vote on this device.
    setIndex((all) => (next ? [...all.filter((u) => u.id !== courseId), { id: courseId, title }] : all.filter((u) => u.id !== courseId)));
  }

  return (
    <button
      type="button"
      aria-pressed={state.on}
      onClick={() => {
        void toggle();
      }}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-lg font-medium tabular-nums ring-1 ring-inset transition-colors",
        size === "sm" ? "h-7 px-2 text-xs" : "h-9 px-3 text-sm",
        state.on ? "bg-ember-50 text-ember-800 ring-ember-200" : "bg-white text-stone-600 ring-stone-200 hover:text-stone-900 hover:ring-stone-300",
      )}
    >
      <ThumbsUp className={cn("size-3.5", state.on && "fill-ember-500 text-ember-600")} />
      {state.count}
      <span className="sr-only">{state.on ? "Remove upvote" : "Upvote"}</span>
    </button>
  );
}

export function CourseCard({ course }: { course: CourseCardData }) {
  return (
    <article className="group relative flex h-full flex-col rounded-2xl bg-white p-5 shadow-card transition-[box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:shadow-lift">
      <div className="flex items-center gap-2">
        <Badge tone="ember">{levelLabel(course.level)}</Badge>
        <span className="ml-auto flex items-center gap-1.5">
          {course.sourceMix.map((k) => (
            <SourceIcon key={k} kind={k} className="size-3.5" />
          ))}
        </span>
      </div>
      <h3 className="mt-4 line-clamp-2 font-display text-[17px] font-semibold text-stone-900 group-hover:text-ember-800">
        <Link href={coursePath(course.id, course.title)} className="after:absolute after:inset-0 after:rounded-2xl">
          {course.title}
        </Link>
      </h3>
      <p className="mt-2 line-clamp-3 text-sm leading-6 text-stone-600">{course.summary}</p>
      {course.forkedFrom ? (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-stone-500">
          <GitFork className="size-3.5" /> Forked from <span className="truncate font-medium text-stone-700">{course.forkedFrom.title}</span>
          {course.forkedFrom.owner ? <span>by @{course.forkedFrom.owner}</span> : null}
        </p>
      ) : null}
      <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 pt-5 text-xs text-stone-500">
        <span className="inline-flex items-center gap-1">
          <Layers className="size-3.5" /> {course.lessonCount} lessons
        </span>
        <span className="inline-flex items-center gap-1">
          <Clock className="size-3.5" /> {formatMinutes(course.estimatedMinutes)}
        </span>
        <span className="inline-flex items-center gap-1">
          <Users className="size-3.5" /> {course.enrollmentCount}
        </span>
        <span className="relative z-10 ml-auto inline-flex items-center gap-2">
          <span className="inline-flex items-center gap-1">
            <GitFork className="size-3.5" /> {course.forkCount}
          </span>
          <UpvoteButton courseId={course.id} title={course.title} count={course.upvoteCount} initial={course.viewerUpvoted} size="sm" />
        </span>
      </div>
    </article>
  );
}

export function CourseCardSkeleton() {
  return (
    <div className="rounded-2xl bg-white p-5 shadow-card">
      <div className="skeleton h-5 w-20 rounded-full" />
      <div className="skeleton mt-4 h-5 w-4/5" />
      <div className="skeleton mt-3 h-4 w-full" />
      <div className="skeleton mt-2 h-4 w-2/3" />
      <div className="skeleton mt-8 h-4 w-1/2" />
    </div>
  );
}
