"use client";

import {
  Clock,
  FileText,
  GitFork,
  GraduationCap,
  Layers,
  Library,
  MessagesSquare,
  Sparkles,
  ThumbsUp,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { GitHubIcon, YouTubeIcon } from "../../components/icons.tsx";
import { Badge } from "../../components/ui/primitives.tsx";
import type { CourseCard as CourseCardData } from "../../lib/api.ts";
import { setUpvote } from "../../lib/api.ts";
import { cn } from "../../lib/cn.ts";
import { coursePath, formatMinutes, levelLabel } from "../../lib/course.ts";
import type { SourceKind } from "../../lib/course.ts";
import { trackLabels } from "../../lib/explore-filters.ts";
import {
  useApiFailure,
  useSession,
  useSignIn,
} from "../app/providers.client.tsx";
import { useDashboard } from "../learner/dashboard-state.client.tsx";

export function SourceIcon({
  kind,
  className,
}: {
  kind: SourceKind;
  className?: string;
}) {
  switch (kind) {
    case "video":
      return <YouTubeIcon className={cn("text-red-500", className)} />;
    case "repo":
      return <GitHubIcon className={cn("text-stone-800", className)} />;
    case "article":
      return <FileText className={cn("size-4 text-stone-500", className)} />;
    case "paper":
      return (
        <GraduationCap className={cn("size-4 text-indigo-600", className)} />
      );
    case "qa":
      return (
        <MessagesSquare className={cn("size-4 text-amber-600", className)} />
      );
    case "wiki":
      return <Library className={cn("size-4 text-stone-700", className)} />;
    case "other":
      return <Layers className={cn("size-4 text-stone-700", className)} />;
    default: {
      const unreachable: never = kind;
      return unreachable;
    }
  }
}

/** Badge and filter names: Video, Articles & Guides, Papers, Q&A, Wiki, Repos. */
export const sourceKindLabels: Record<
  SourceKind,
  { one: string; many: string }
> = {
  video: { one: "Video", many: "Video" },
  article: { one: "Article", many: "Articles & Guides" },
  paper: { one: "Paper", many: "Papers" },
  qa: { one: "Q&A answer", many: "Q&A" },
  wiki: { one: "Wiki article", many: "Wiki" },
  repo: { one: "Repository", many: "Repos" },
  other: { one: "Interactive resource", many: "Other" },
};

export function sourceLabel(kind: SourceKind) {
  return sourceKindLabels[kind].one;
}

export function UpvoteButton({
  courseId,
  count,
  initial,
  size = "md",
}: {
  courseId: string;
  count: number;
  initial: boolean;
  size?: "sm" | "md";
}) {
  const { viewer } = useSession();
  const openSignIn = useSignIn();
  const handle = useApiFailure();
  const { refresh } = useDashboard();
  const [state, setState] = useState({ on: initial, count });
  const [pending, setPending] = useState(false);

  async function toggle() {
    if (!viewer) {
      openSignIn({
        reason:
          "Sign in to upvote courses and help other learners find good ones.",
      });
      return;
    }
    const next = !state.on;
    setPending(true);
    setState({ on: next, count: state.count + (next ? 1 : -1) });
    const result = await setUpvote(courseId, next);
    setPending(false);
    if (result.ok) {
      setState({ on: next, count: result.data.upvoteCount });
      refresh();
    } else {
      setState(state);
      handle(result, { action: "upvote" });
    }
  }

  return (
    <button
      type="button"
      aria-pressed={state.on}
      disabled={pending}
      onClick={() => {
        void toggle();
      }}
      className={cn(
        "press-spring boing-on inline-flex items-center gap-1.5 rounded-lg font-medium tabular-nums ring-1 ring-inset",
        size === "sm" ? "h-8 px-2.5 text-xs" : "h-9 px-3 text-sm",
        state.on
          ? "bg-ember-50 text-ember-800 ring-ember-200"
          : "bg-white text-stone-600 ring-stone-200 hover:bg-ember-50 hover:text-ember-800 hover:ring-ember-200",
      )}
    >
      <ThumbsUp
        className={cn("size-3.5", state.on && "fill-ember-500 text-ember-600")}
      />
      {state.count}
      <span className="sr-only">{state.on ? "Remove upvote" : "Upvote"}</span>
    </button>
  );
}

export function CourseCard({ course }: { course: CourseCardData }) {
  const platform = course.platform;
  return (
    <article
      data-platform={platform ? "true" : undefined}
      className={cn(
        "lift-spring group relative flex h-full flex-col rounded-2xl p-5 shadow-card hover:shadow-lift",
        platform
          ? "bg-linear-to-br from-ember-50 via-white to-ember-50/40 ring-2 ring-ember-300"
          : "bg-white",
      )}
    >
      {platform ? (
        <p className="-mt-1 mb-3 flex items-center gap-1.5 text-[13px] font-semibold text-ember-800">
          <Sparkles className="size-3.5 text-ember-500" aria-hidden="true" />{" "}
          Powered by Myllabus
          <span className="sr-only">: an official Ultimate course</span>
        </p>
      ) : null}
      <div className="flex items-center gap-2">
        <Badge tone={platform ? "dark" : "ember"}>
          {levelLabel(course.level)}
        </Badge>
        <Badge tone="neutral">{trackLabels[course.track]}</Badge>
        <span className="ml-auto flex items-center gap-1.5">
          {course.sourceMix.map((k) => (
            <span
              key={k}
              title={sourceKindLabels[k].many}
              className="inline-flex"
            >
              <SourceIcon kind={k} className="size-3.5" />
              <span className="sr-only">{sourceKindLabels[k].many}</span>
            </span>
          ))}
        </span>
      </div>
      <h3 className="mt-4 line-clamp-2 font-display text-[17px] font-semibold text-stone-900 group-hover:text-ember-800">
        <Link
          href={coursePath(course.id, course.title)}
          className="after:absolute after:inset-0 after:rounded-2xl"
        >
          {course.title}
        </Link>
      </h3>
      <p className="mt-2 line-clamp-3 text-sm leading-6 text-stone-600">
        {course.summary}
      </p>
      {course.forkedFrom ? (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-stone-500">
          <GitFork className="size-3.5" /> Forked from{" "}
          <span className="truncate font-medium text-stone-700">
            {course.forkedFrom.title}
          </span>
          {course.forkedFrom.owner ? (
            <span>by @{course.forkedFrom.owner}</span>
          ) : null}
        </p>
      ) : null}
      <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 pt-5 text-xs text-stone-500">
        <span className="inline-flex items-center gap-1">
          <Layers className="size-3.5" /> {course.lessonCount} lessons
        </span>
        <span className="inline-flex items-center gap-1">
          <Clock className="size-3.5" />{" "}
          {formatMinutes(course.estimatedMinutes)}
        </span>
        <span className="inline-flex items-center gap-1">
          <Users className="size-3.5" /> {course.enrollmentCount}
        </span>
        <span className="relative z-10 ml-auto inline-flex items-center gap-2">
          <span className="inline-flex items-center gap-1">
            <GitFork className="size-3.5" /> {course.forkCount}
          </span>
          <UpvoteButton
            courseId={course.id}
            count={course.upvoteCount}
            initial={course.viewerUpvoted}
            size="sm"
          />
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
