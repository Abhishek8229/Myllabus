"use client";

import { ArrowRight, BookOpen, CircleCheck, CircleX, Clock, Eye, Flame, GitFork, Globe, Hourglass, Lock, Plus, ThumbsUp, Trash, Trophy, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Button, LinkButton } from "../../components/ui/button.tsx";
import { Dialog } from "../../components/ui/dialog.client.tsx";
import { Badge, Skeleton, Spinner } from "../../components/ui/primitives.tsx";
import { Tabs } from "../../components/ui/tabs.client.tsx";
import { deleteCourse, fetchCourse, fetchProgress } from "../../lib/api.ts";
import type { CourseSummary, Progress } from "../../lib/api.ts";
import { cn } from "../../lib/cn.ts";
import { coursePath, lessonPath } from "../../lib/course.ts";
import { describeError } from "../../lib/errors.ts";
import type { ApiFailure } from "../../lib/errors.ts";
import { todayKey } from "../../lib/local-store.ts";
import { editCourseAction } from "../forks/actions.ts";
import { useApiFailure, useNow, useToast } from "../app/providers.client.tsx";
import { EmptyState } from "../app/states.tsx";
import { useActivity, useForkIndex, useRecentCourses, useRequestIndex, useStreak, useUpvoteIndex } from "../learner/learner-state.ts";

type Tab = "learning" | "forks" | "requests" | "upvoted";

function relative(iso: string, now: number) {
  const diff = (now - Date.parse(iso)) / 1000;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  const days = Math.floor(diff / 86400);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

export function Dashboard() {
  const [tab, setTab] = useState<Tab>("learning");
  const [recent] = useRecentCourses();
  const [forks] = useForkIndex();
  const [requests] = useRequestIndex();
  const [upvotes] = useUpvoteIndex();
  const count = (n: number) => (n ? <span className="rounded-full bg-stone-200/70 px-1.5 font-mono text-[11px] text-stone-600">{n}</span> : null);

  return (
    <div className="space-y-6">
      <Stats />
      <div className="rounded-3xl bg-white shadow-card">
        <div className="px-4 pt-2 sm:px-6">
          <Tabs
            label="My courses"
            variant="underline"
            value={tab}
            onChange={setTab}
            items={[
              { key: "learning", label: "Learning", icon: <BookOpen />, badge: count(recent.length) },
              { key: "forks", label: "My forks", icon: <GitFork />, badge: count(forks.length) },
              { key: "requests", label: "Requests", icon: <Clock />, badge: count(requests.length) },
              { key: "upvoted", label: "Upvoted", icon: <ThumbsUp />, badge: count(upvotes.length) },
            ]}
          />
        </div>
        <div role="tabpanel" className="p-4 sm:p-6">
          {tab === "learning" ? <LearningTab /> : null}
          {tab === "forks" ? <ForksTab /> : null}
          {tab === "requests" ? <RequestsTab /> : null}
          {tab === "upvoted" ? <UpvotedTab /> : null}
        </div>
      </div>
    </div>
  );
}

function Stats() {
  const streak = useStreak();
  const [activity] = useActivity();
  const total = Object.values(activity).reduce((a, b) => a + b, 0);
  const today = activity[todayKey()] ?? 0;
  return (
    <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
      <div className="relative overflow-hidden rounded-3xl bg-ink-950 p-6 text-white shadow-lift">
        <div aria-hidden="true" className="absolute -top-16 -right-10 size-48 rounded-full bg-ember-500/30 blur-3xl" />
        <div className="relative flex items-center gap-4">
          <span className={cn("grid size-14 place-items-center rounded-2xl", streak.current ? "bg-ember-500" : "bg-white/10")}>
            <Flame className={cn("size-7", streak.current ? "fill-ember-200 text-white" : "text-stone-400")} />
          </span>
          <div>
            <p className="font-display text-4xl font-bold tabular-nums">{streak.current}</p>
            <p className="text-sm text-stone-300">day streak</p>
          </div>
        </div>
        <dl className="relative mt-6 grid grid-cols-3 gap-3 border-t border-white/10 pt-5 text-center">
          <div>
            <dt className="text-[11px] text-stone-400">Longest</dt>
            <dd className="mt-0.5 font-display text-lg font-semibold tabular-nums">{streak.longest}</dd>
          </div>
          <div>
            <dt className="text-[11px] text-stone-400">Lessons</dt>
            <dd className="mt-0.5 font-display text-lg font-semibold tabular-nums">{total}</dd>
          </div>
          <div>
            <dt className="text-[11px] text-stone-400">Today</dt>
            <dd className="mt-0.5 font-display text-lg font-semibold tabular-nums">{today}</dd>
          </div>
        </dl>
        <p className="relative mt-4 text-xs text-stone-400">{streak.current ? (today ? "You've studied today. Nice." : "Finish a lesson today to keep it going.") : "Finish a lesson to start a streak."}</p>
      </div>
      <div className="rounded-3xl bg-white p-6 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-display text-[15px] font-semibold text-stone-900">Study activity</p>
          <p className="text-xs text-stone-500">{streak.activeDays} active days · last 20 weeks</p>
        </div>
        <Heatmap activity={activity} />
      </div>
    </div>
  );
}

const heatClass = ["fill-stone-100", "fill-ember-200", "fill-ember-300", "fill-ember-500", "fill-ember-700"];

function Heatmap({ activity }: { activity: Record<string, number> }) {
  const weeks = 20;
  const today = useNow(60000);
  const cells = useMemo(() => {
    const end = new Date(today);
    const start = new Date(end);
    start.setDate(end.getDate() + (6 - end.getDay()) - (weeks * 7 - 1));
    const out: { x: number; y: number; key: string; n: number; future: boolean }[] = [];
    for (let i = 0; i < weeks * 7; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const key = todayKey(d);
      out.push({ x: Math.floor(i / 7), y: d.getDay(), key, n: activity[key] ?? 0, future: d > end });
    }
    return out;
  }, [activity, today]);
  return (
    <div className="mt-4 overflow-x-auto">
      <svg viewBox={`0 0 ${weeks * 14} ${7 * 14}`} className="h-auto w-full min-w-[420px]" role="img" aria-label="Lessons completed per day over the last 20 weeks">
        {cells.map((c) => (
          <rect key={c.key} x={c.x * 14} y={c.y * 14} width="11" height="11" rx="2.5" className={c.future ? "fill-transparent" : (heatClass[Math.min(4, c.n)] ?? "fill-stone-100")}>
            <title>{`${c.key}: ${c.n} lesson${c.n === 1 ? "" : "s"}`}</title>
          </rect>
        ))}
      </svg>
      <div className="mt-3 flex items-center justify-end gap-1.5 text-[11px] text-stone-500">
        Less
        {heatClass.map((h) => (
          <svg key={h} viewBox="0 0 11 11" className="size-2.5" aria-hidden="true">
            <rect width="11" height="11" rx="2.5" className={h} />
          </svg>
        ))}
        More
      </div>
    </div>
  );
}

function LearningTab() {
  const [recent, setRecent] = useRecentCourses();
  const now = useNow(60000);
  if (!recent.length)
    return (
      <EmptyState
        icon={<BookOpen />}
        title="No courses yet"
        action={
          <>
            <LinkButton href="/new">
              <Plus /> Build a course
            </LinkButton>
            <LinkButton href="/explore" variant="outline">
              Explore
            </LinkButton>
          </>
        }
      >
        Courses you open show up here so you can jump back in.
      </EmptyState>
    );
  return (
    <ul className="divide-y divide-stone-100">
      {recent.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center gap-4 py-4">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-ember-50 font-display text-base font-bold text-ember-700 ring-1 ring-ember-100">{r.title.slice(0, 1).toUpperCase()}</span>
          <div className="min-w-0 flex-1">
            <Link href={coursePath(r.id, r.title)} className="block truncate font-medium text-stone-900 hover:text-ember-700">
              {r.title}
            </Link>
            <p className="text-xs text-stone-500">
              {r.lessonCount} lessons · opened {relative(r.visitedAt, now)}
            </p>
          </div>
          <LinkButton href={r.lessonId ? lessonPath(r.id, r.lessonId) : coursePath(r.id, r.title)} size="sm" variant="dark">
            Continue <ArrowRight />
          </LinkButton>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Remove ${r.title} from this list`}
            onClick={() => {
              setRecent((all) => all.filter((x) => x.id !== r.id));
            }}
          >
            <X />
          </Button>
        </li>
      ))}
    </ul>
  );
}

interface ForkRow {
  data: CourseSummary | null;
  failure: ApiFailure | null;
}

/** Owned forks, read live from GET /api/courses/[id]; visibility and delete use the real routes. */
function ForksTab() {
  const [forks, setForks] = useForkIndex();
  const [rows, setRows] = useState<Record<string, ForkRow>>({});
  const [deleting, setDeleting] = useState<CourseSummary | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const handle = useApiFailure();
  const toast = useToast();
  const now = useNow(60000);
  const ids = forks.map((f) => f.id).join(",");

  useEffect(() => {
    let live = true;
    for (const id of ids ? ids.split(",") : []) {
      void fetchCourse(id).then((res) => {
        if (!live) return;
        if (!res.ok && res.status === 404 && res.error !== "NOT_AVAILABLE") {
          setForks((all) => all.filter((x) => x.id !== id));
          return;
        }
        setRows((r) => ({ ...r, [id]: { data: res.ok ? res.data : null, failure: res.ok ? null : res } }));
      });
    }
    return () => {
      live = false;
    };
  }, [ids, setForks]);

  async function setVisibility(c: CourseSummary, visibility: CourseSummary["visibility"]) {
    setBusy(c.id);
    const r = await editCourseAction(c.id, { action: "update", version: c.version, visibility });
    setBusy(null);
    if (!r.ok) {
      handle(r, { action: "edit" });
      return;
    }
    setRows((all) => {
      const row = all[c.id];
      return row?.data ? { ...all, [c.id]: { ...row, data: { ...row.data, visibility, version: r.value.version } } } : all;
    });
    toast({ tone: "success", title: "Visibility updated" });
  }

  async function confirmDelete() {
    if (!deleting) return;
    const target = deleting;
    setBusy(target.id);
    const r = await deleteCourse(target.id, target.version);
    setBusy(null);
    if (!r.ok) {
      handle(r, { action: "edit" });
      return;
    }
    setForks((all) => all.filter((x) => x.id !== target.id));
    setDeleting(null);
    toast({ tone: "success", title: "Fork deleted" });
  }

  if (!forks.length)
    return (
      <EmptyState icon={<GitFork />} title="You haven't forked anything yet" action={<LinkButton href="/explore">Find a course to fork</LinkButton>}>
        Fork any course to get a private copy you can rename, reorder and trim, then publish as your own.
      </EmptyState>
    );

  return (
    <>
      <ul className="divide-y divide-stone-100">
        {forks.map((f) => {
          const row = rows[f.id];
          const c = row?.data ?? null;
          return (
            <li key={f.id} className="flex flex-wrap items-center gap-4 py-4">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-info-soft text-blue-700 ring-1 ring-blue-100">
                <GitFork className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <Link href={coursePath(f.id, c?.title ?? f.title)} className="block truncate font-medium text-stone-900 hover:text-ember-700">
                  {c?.title ?? f.title}
                </Link>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  {!row ? (
                    <Skeleton className="h-5 w-32 rounded-full" />
                  ) : c ? (
                    <>
                      <Badge tone={c.status === "PUBLISHED" ? "success" : "neutral"}>{c.status === "PUBLISHED" ? "Published" : "Draft"}</Badge>
                      <Badge>
                        {c.visibility === "PUBLIC" ? <Globe /> : c.visibility === "UNLISTED" ? <Eye /> : <Lock />}
                        {c.visibility.charAt(0) + c.visibility.slice(1).toLowerCase()}
                      </Badge>
                      <span className="text-xs text-stone-500">
                        {c.modules.reduce((n, m) => n + m.lessons.length, 0)} lessons · forked {relative(f.createdAt, now)}
                      </span>
                    </>
                  ) : (
                    <span className="text-xs text-danger">{describeError(row.failure?.error, row.failure?.status).title}</span>
                  )}
                </div>
              </div>
              {c ? (
                <div className="flex items-center gap-2">
                  <label className="sr-only" htmlFor={`vis-${f.id}`}>
                    Visibility
                  </label>
                  <select
                    id={`vis-${f.id}`}
                    value={c.visibility}
                    disabled={busy === f.id}
                    onChange={(e) => void setVisibility(c, e.target.value as CourseSummary["visibility"])}
                    className="h-8 rounded-lg bg-white px-2 text-[13px] text-stone-700 ring-1 ring-stone-200 focus:ring-2 focus:ring-ember-400 focus:outline-none"
                  >
                    <option value="PUBLIC">Public</option>
                    <option value="UNLISTED">Unlisted</option>
                    <option value="PRIVATE">Private</option>
                  </select>
                  <LinkButton href={coursePath(f.id, c.title)} size="sm" variant="outline">
                    Edit
                  </LinkButton>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Delete ${c.title}`}
                    onClick={() => {
                      setDeleting(c);
                    }}
                  >
                    {busy === f.id ? <Spinner /> : <Trash />}
                  </Button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      <Dialog
        open={deleting !== null}
        onClose={() => {
          setDeleting(null);
        }}
        title="Delete this fork?"
        description={deleting ? `“${deleting.title}” will be removed for everyone, including anyone you shared it with. The original course isn't affected.` : undefined}
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => {
                setDeleting(null);
              }}
            >
              Keep it
            </Button>
            <Button variant="danger" disabled={busy !== null} onClick={() => void confirmDelete()}>
              {busy ? <Spinner /> : <Trash />} Delete fork
            </Button>
          </>
        }
      />
    </>
  );
}

/** Course requests from this device, with live status from GET /api/requests/[id]. */
function RequestsTab() {
  const [requests, setRequests] = useRequestIndex();
  const [status, setStatus] = useState<Record<string, Progress | "missing">>({});
  const now = useNow(60000);
  const ids = requests
    .slice(0, 20)
    .map((r) => r.id)
    .join(",");

  useEffect(() => {
    let live = true;
    for (const id of ids ? ids.split(",") : []) {
      void fetchProgress(id).then((res) => {
        if (live) setStatus((s) => ({ ...s, [id]: res.ok ? res.data : "missing" }));
      });
    }
    return () => {
      live = false;
    };
  }, [ids]);

  if (!requests.length)
    return (
      <EmptyState
        icon={<Clock />}
        title="No course requests yet"
        action={
          <LinkButton href="/new">
            <Plus /> Build a course
          </LinkButton>
        }
      >
        Every course you ask for appears here with its status, so you can leave the progress screen and come back.
      </EmptyState>
    );

  return (
    <ul className="divide-y divide-stone-100">
      {requests.map((r) => {
        const s = status[r.id];
        const known = s && s !== "missing" ? s : null;
        return (
          <li key={r.id} className="flex flex-wrap items-center gap-4 py-4">
            <span
              className={cn(
                "grid size-11 shrink-0 place-items-center rounded-xl ring-1",
                !known ? "bg-stone-50 text-stone-400 ring-stone-200" : known.status === "READY" ? "bg-success-soft text-green-700 ring-green-200" : known.status === "FAILED" ? "bg-danger-soft text-red-700 ring-red-200" : "bg-ember-50 text-ember-700 ring-ember-200",
              )}
            >
              {s === undefined ? <Spinner /> : s === "missing" ? <X className="size-5" /> : s.status === "READY" ? <CircleCheck className="size-5" /> : s.status === "FAILED" ? <CircleX className="size-5" /> : <Hourglass className="size-5" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-stone-900">{r.topic}</p>
              <p className="text-xs text-stone-500">
                Requested {relative(r.createdAt, now)} ·{" "}
                {s === undefined ? "Checking…" : s === "missing" ? "No longer available" : s.status === "READY" ? "Ready" : s.status === "FAILED" ? describeError(s.error, 503).title : `In progress · ${Math.round(s.pct)}%`}
              </p>
            </div>
            {known?.status === "READY" && known.courseId ? (
              <LinkButton href={`/c/${known.courseId}/${known.slug ?? "course"}`} size="sm" variant="dark">
                Open course <ArrowRight />
              </LinkButton>
            ) : known?.status === "FAILED" ? (
              <LinkButton href={`/new?topic=${encodeURIComponent(r.topic)}`} size="sm" variant="outline">
                Try again
              </LinkButton>
            ) : known ? (
              <LinkButton href={`/requests/${r.id}`} size="sm" variant="outline">
                Watch progress
              </LinkButton>
            ) : null}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Remove ${r.topic} from this list`}
              onClick={() => {
                setRequests((all) => all.filter((x) => x.id !== r.id));
              }}
            >
              <X />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

function UpvotedTab() {
  const [upvotes] = useUpvoteIndex();
  if (!upvotes.length)
    return (
      <EmptyState icon={<Trophy />} title="Nothing upvoted yet" action={<LinkButton href="/explore">Explore courses</LinkButton>}>
        Upvote courses that taught you something. It helps the next learner find them.
      </EmptyState>
    );
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {upvotes.map((u) => (
        <li key={u.id}>
          <Link href={coursePath(u.id, u.title)} className="flex items-center gap-3 rounded-2xl p-4 ring-1 ring-stone-200 hover:bg-stone-50">
            <ThumbsUp className="size-4 fill-ember-500 text-ember-600" />
            <span className="min-w-0 flex-1 truncate text-sm font-medium text-stone-900">{u.title}</span>
            <ArrowRight className="size-4 text-stone-400" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
