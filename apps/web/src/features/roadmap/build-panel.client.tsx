"use client";

import { CircleCheck, CircleDashed, CirclePause, Clock, Hammer, LoaderCircle, Play, SearchX } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Badge, ProgressBar, Spinner } from "../../components/ui/primitives.tsx";
import { fetchBuild, resumeBuild } from "../../lib/api.ts";
import type { BuildState } from "../../lib/api.ts";
import { cn } from "../../lib/cn.ts";
import type { CourseDetail } from "../../lib/course.ts";
import { lessonPath } from "../../lib/course.ts";
import { Countdown, useApiFailure, useNow, useSession, useSignIn, useToast } from "../app/providers.client.tsx";
import { StatusBanner } from "../app/states.tsx";

const topicMeta = {
  READY: { label: "Ready", icon: CircleCheck, className: "text-success" },
  BUILDING: { label: "Building", icon: LoaderCircle, className: "animate-spin text-ember-600" },
  PENDING: { label: "Pending", icon: CircleDashed, className: "text-stone-400" },
  UNAVAILABLE: { label: "No verified source", icon: SearchX, className: "text-stone-400" },
} as const;

/**
 * The master syllabus of a long course while it builds. The full tree is visible from the start;
 * lessons become playable as their topics finish. When a 15-minute session ends the build pauses
 * cleanly and "Resume Course Build" unlocks after the countdown.
 */
export function BuildPanel({ course }: { course: CourseDetail & { build: BuildState } }) {
  const router = useRouter();
  const toast = useToast();
  const handle = useApiFailure();
  const openSignIn = useSignIn();
  const { viewer } = useSession();
  const [build, setBuild] = useState<BuildState>(course.build);
  const [busy, setBusy] = useState(false);
  const ready = useRef(course.build.readyCount);
  const now = useNow();

  // Poll while building; refresh the server render when a new lesson becomes playable.
  useEffect(() => {
    if (build.status !== "BUILDING") return;
    const t = window.setInterval(() => {
      void fetchBuild(course.id).then((r) => {
        if (!r.ok || !r.data) return;
        setBuild(r.data);
        if (r.data.readyCount !== ready.current || r.data.status !== "BUILDING") {
          ready.current = r.data.readyCount;
          router.refresh();
        }
      });
    }, 8000);
    return () => {
      window.clearInterval(t);
    };
  }, [build.status, course.id, router]);

  if (build.status === "COMPLETE" && !build.unavailableCount && !build.topics.some(t=>t.alternateShortfall)) return null;
  const titles = new Map(build.topics.map(t=>[t.key,t.title]));
  const unlockAt = build.resumeAvailableAt ? Date.parse(build.resumeAvailableAt) : null;
  const canResume = build.status === "PAUSED" && unlockAt !== null && now >= unlockAt;

  async function resume() {
    if (!viewer) {
      openSignIn({ reason: "Sign in to resume this course build." });
      return;
    }
    setBusy(true);
    const r = await resumeBuild(course.id);
    setBusy(false);
    if (!r.ok) {
      handle(r, { action: "edit" });
      return;
    }
    setBuild(r.data);
    toast({ tone: "success", title: "Build resumed", body: "The next lessons are building now. New ones appear here as they finish." });
  }

  const modules = course.modules.map((m) => ({
    ...m,
    topics: build.topics.filter((t) => t.moduleId === m.id),
  }));

  return (
    <section aria-label="Course build" className="rounded-3xl bg-white p-5 shadow-card ring-1 ring-stone-200/60 sm:p-6">
      {build.status === "PAUSED" ? (
        <StatusBanner
          tone="ember"
          icon={<CirclePause />}
          title="Your course is almost done"
          action={
            <Button size="sm" disabled={!canResume || busy} onClick={() => void resume()}>
              {busy ? <Spinner /> : <Play />} Resume Course Build
            </Button>
          }
        >
          {build.readyCount} of {build.total} lessons are ready to play now. The other {build.pendingCount} topics are pending and build when you resume.
          {build.pauseReason === "PROVIDER_EXHAUSTED" && build.exhaustedProvider ? ` This session stopped because ${build.exhaustedProvider} reached its daily cap.` : null}
          {build.pauseReason === "BUDGET_EXHAUSTED" ? " This session used its AI budget." : null}
          {build.pauseReason === "BUILD_ERROR" ? " A service kept failing during this session." : null}
          {unlockAt && !canResume ? <Countdown key={unlockAt} until={unlockAt} prefix="Resume unlocks in" className="mt-1 text-sm font-medium" /> : null}
        </StatusBanner>
      ) : build.status === "BUILDING" ? (
        <StatusBanner tone="info" icon={<Hammer />} title="Lessons are still building">
          You can open the full syllabus now. Finished lessons are playable, and new ones appear here as they finish.
        </StatusBanner>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <div className="min-w-48 flex-1">
          <ProgressBar value={(build.readyCount / Math.max(1, build.total)) * 100} label="Lessons built" />
        </div>
        <span className="font-mono text-xs text-stone-600 tabular-nums">
          {build.readyCount}/{build.total} ready
        </span>
        {build.status === "BUILDING" ? (
          <Badge tone="info">
            <Clock /> Session {build.session}
          </Badge>
        ) : null}
      </div>

      {build.outcomes?.length ? (
        <div className="mt-5">
          <h3 className="text-sm font-semibold">Course outcomes</h3>
          <ul className="mt-1 list-disc pl-5 text-sm text-stone-600">{build.outcomes.map((outcome,i)=><li key={i}>{outcome}</li>)}</ul>
        </div>
      ) : null}
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {modules.map((m) => (
          <div key={m.id} className="rounded-2xl p-4 ring-1 ring-stone-200">
            <p className="text-sm font-semibold text-stone-900">{m.title}</p>
            <ul className="mt-2 space-y-1.5">
              {m.topics.map((t) => {
                const meta = topicMeta[t.status];
                const Icon = meta.icon;
                return (
                  <li key={t.key} className="text-[13px]"><div className="flex items-center gap-2">
                    <Icon className={cn("size-4 shrink-0", meta.className)} aria-hidden="true" />
                    {t.status === "READY" && t.lessonId ? (
                      <Link href={lessonPath(course.id, t.lessonId)} className="min-w-0 flex-1 truncate font-medium text-stone-900 hover:text-ember-700">
                        {t.title}
                      </Link>
                    ) : (
                      <span className={cn("min-w-0 flex-1 truncate", t.status === "UNAVAILABLE" ? "text-stone-400 line-through" : "text-stone-600")}>{t.title}</span>
                    )}
                    <span className="shrink-0 text-xs text-stone-500">{meta.label}{t.status === "READY" && t.alternateShortfall ? ` · ${2-t.alternateShortfall} of 2 alternates` : ""}</span>
                  </div>{t.prerequisiteKeys?.length ? <p className="ml-6 text-xs text-stone-500">Builds on {t.prerequisiteKeys.map(k=>titles.get(k) ?? k).join(", ")}</p> : null}</li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
