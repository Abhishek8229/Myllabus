"use client";

import {
  Check,
  ChevronRight,
  CirclePause,
  Clock,
  Hammer,
  Play,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import {
  Badge,
  ProgressBar,
  Spinner,
} from "../../components/ui/primitives.tsx";
import { fetchBuild, resumeBuild } from "../../lib/api.ts";
import type { BuildState } from "../../lib/api.ts";
import { cn } from "../../lib/cn.ts";
import {
  Countdown,
  useApiFailure,
  useNow,
  useSession,
  useSignIn,
  useToast,
} from "../app/providers.client.tsx";
import { StatusBanner } from "../app/states.tsx";

const lessonBuildStages = ["Search", "Verify", "Rank", "Assemble"] as const;

function LessonBuildStages({ build }: { build: BuildState }) {
  const topic = build.topics.find((item) => item.status === "BUILDING");
  // A topic stays BUILDING throughout source discovery, verification, ranking and save.
  const assembling = build.pendingCount === 0;

  return (
    <>
      <ol
        aria-label="Lesson building stages"
        className="mt-3 flex flex-wrap items-center gap-2"
      >
        {lessonBuildStages.map((label, index) => {
          const current = assembling && label === "Assemble";
          const complete = assembling && !current;
          return (
            <li
              key={label}
              aria-current={current ? "step" : undefined}
              className="flex items-center gap-2"
            >
              <Badge
                tone="info"
                className={cn(
                  "motion-safe:transition-colors",
                  topic && "bg-white text-blue-900",
                  current && "bg-blue-900 text-white ring-blue-900",
                )}
              >
                {complete ? <Check aria-hidden="true" /> : null}
                {label}
                {complete ? <span className="sr-only">, complete</span> : null}
              </Badge>
              {index < lessonBuildStages.length - 1 ? (
                <ChevronRight
                  aria-hidden="true"
                  className="hidden size-3 text-blue-900/60 sm:block"
                />
              ) : null}
            </li>
          );
        })}
      </ol>
      <p className="mt-2 text-xs font-medium">
        {assembling
          ? "Finalizing the course roadmap."
          : topic
            ? `Building “${topic.title}”`
            : "Preparing the next lesson."}
      </p>
    </>
  );
}

export function BuildPanel({
  courseId,
  build,
  onBuildChange,
}: {
  courseId: string;
  build: BuildState;
  onBuildChange: (build: BuildState) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const handle = useApiFailure();
  const openSignIn = useSignIn();
  const { viewer } = useSession();
  const [busy, setBusy] = useState(false);
  const ready = useRef(build.readyCount);
  const now = useNow();

  // Poll while building; refresh the server render when a new lesson becomes playable.
  useEffect(() => {
    if (build.status !== "BUILDING") return;
    let active = true;
    let polling = false;
    const t = window.setInterval(() => {
      if (polling) return;
      polling = true;
      void fetchBuild(courseId)
        .then((r) => {
          if (!active || !r.ok || !r.data) return;
          onBuildChange(r.data);
          if (
            r.data.readyCount !== ready.current ||
            r.data.status !== "BUILDING"
          ) {
            ready.current = r.data.readyCount;
            router.refresh();
          }
        })
        .finally(() => {
          polling = false;
        });
    }, 8000);
    return () => {
      active = false;
      window.clearInterval(t);
    };
  }, [build.status, courseId, onBuildChange, router]);

  if (
    build.status === "COMPLETE" &&
    !build.unavailableCount &&
    !build.topics.some((t) => t.alternateShortfall)
  )
    return null;
  const unlockAt = build.resumeAvailableAt
    ? Date.parse(build.resumeAvailableAt)
    : null;
  const canResume =
    build.status === "PAUSED" && unlockAt !== null && now >= unlockAt;

  async function resume() {
    if (!viewer) {
      openSignIn({ reason: "Sign in to resume this course build." });
      return;
    }
    setBusy(true);
    const r = await resumeBuild(courseId);
    setBusy(false);
    if (!r.ok) {
      handle(r, { action: "edit" });
      return;
    }
    onBuildChange(r.data);
    toast({
      tone: "success",
      title: "Build resumed",
      body: "The next lessons are building now. New ones appear here as they finish.",
    });
  }

  return (
    <section
      aria-label="Course build"
      className="rounded-3xl bg-white p-5 shadow-card ring-1 ring-stone-200/60 sm:p-6"
    >
      {build.status === "PAUSED" ? (
        <StatusBanner
          tone="ember"
          icon={<CirclePause />}
          title="Your course is almost done"
          action={
            <Button
              size="sm"
              disabled={!canResume || busy}
              onClick={() => void resume()}
            >
              {busy ? <Spinner /> : <Play />} Resume Course Build
            </Button>
          }
        >
          {build.readyCount} of {build.total} lessons are ready to play now. The
          other {build.pendingCount} topics are pending and build when you
          resume.
          {build.pauseReason === "PROVIDER_EXHAUSTED" && build.exhaustedProvider
            ? ` This session stopped because ${build.exhaustedProvider} reached its daily cap.`
            : null}
          {build.pauseReason === "BUDGET_EXHAUSTED"
            ? " This session used its AI budget."
            : null}
          {build.pauseReason === "BUILD_ERROR"
            ? " A service kept failing during this session."
            : null}
          {unlockAt && !canResume ? (
            <Countdown
              key={unlockAt}
              until={unlockAt}
              prefix="Resume unlocks in"
              className="mt-1 text-sm font-medium"
            />
          ) : null}
        </StatusBanner>
      ) : build.status === "BUILDING" ? (
        <StatusBanner
          tone="info"
          icon={<Hammer />}
          title="Lessons are still building"
        >
          <p>
            You can open the full syllabus now. Finished lessons are playable,
            and new ones appear here as they finish.
          </p>
          <LessonBuildStages build={build} />
        </StatusBanner>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <div className="min-w-48 flex-1">
          <ProgressBar
            value={(build.readyCount / Math.max(1, build.total)) * 100}
            label="Lessons built"
          />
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
          <ul className="mt-1 list-disc pl-5 text-sm text-stone-600">
            {build.outcomes.map((outcome, i) => (
              <li key={i}>{outcome}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
