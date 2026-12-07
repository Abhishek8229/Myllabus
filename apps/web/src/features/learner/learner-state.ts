import { useCallback, useEffect, useState } from "react";
import {
  fetchCourseProgress,
  saveLessonProgress,
  visitCourse,
} from "../../lib/api.ts";
import type {
  LessonProgress,
  ProgressStatus,
  SkipReason,
} from "../../lib/api.ts";
import {
  emptyRecord,
  limitHits,
  scopeKey,
  useLocal,
} from "../../lib/local-store.ts";
import {
  useApiFailure,
  useSession,
  useSignIn,
} from "../app/providers.client.tsx";
import { useDashboard } from "./dashboard-state.client.tsx";

export function useStreak() {
  const { result } = useDashboard();
  return result?.ok
    ? result.data.streak
    : { current: 0, longest: 0, activeDays: 0, today: "" };
}
const empty: Record<string, LessonProgress> = {};
export function useProgress(courseId: string) {
  const { viewer } = useSession();
  const actor = viewer?.id;
  const handle = useApiFailure(),
    signIn = useSignIn();
  const { refresh } = useDashboard();
  const key = (actor ?? "guest") + ":" + courseId;
  const [loaded, setLoaded] = useState<{
    key: string;
    progress: Record<string, LessonProgress>;
  } | null>(null);
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => {
    setRevision((value) => value + 1);
  }, []);
  useEffect(() => {
    if (!actor) return;
    let active = true;
    void fetchCourseProgress(courseId).then((result) => {
      if (!active) return;
      if (result.ok) setLoaded({ key, progress: result.data });
      else handle(result, { action: "progress" });
    });
    return () => {
      active = false;
    };
  }, [actor, courseId, key, revision, handle]);
  const setStatus = useCallback(
    async (
      lessonId: string,
      status: ProgressStatus,
      reason?: SkipReason,
      viewed?: true,
    ) => {
      if (!actor) {
        if (!viewed)
          signIn({ reason: "Sign in to save your lesson progress." });
        return false;
      }
      const result = await saveLessonProgress(lessonId, {
        status,
        ...(reason ? { reason } : {}),
        ...(viewed ? { viewed } : {}),
      });
      if (!result.ok) {
        handle(result, { action: "progress" });
        return false;
      }
      setLoaded((current) => ({
        key,
        progress: {
          ...(current?.key === key ? current.progress : empty),
          [lessonId]: result.data,
        },
      }));
      reload();
      refresh();
      return true;
    },
    [actor, handle, key, refresh, reload, signIn],
  );
  return {
    progress: loaded?.key === key ? loaded.progress : empty,
    setStatus,
    reload,
  };
}
export function useCourseVisit(courseId: string) {
  const { viewer } = useSession();
  const actor = viewer?.id;
  const { refresh } = useDashboard();
  useEffect(() => {
    if (!actor) return;
    let active = true;
    void visitCourse(courseId).then((result) => {
      if (active && result.ok) refresh();
    });
    return () => {
      active = false;
    };
  }, [actor, courseId, refresh]);
}
function useScope(name: string) {
  const { viewer } = useSession();
  return scopeKey(viewer?.id ?? null, name);
}
export function useLimitHits(dailyGenerations: number) {
  // A cooldown recorded under another cap should not block submissions after a config change.
  const scope = useScope(`limits:${dailyGenerations.toString()}`);
  return useLocal(scope, limitHits, emptyRecord as Record<string, string>);
}
export function useDeviceScope() {
  const { viewer } = useSession();
  return viewer?.id ?? "anon";
}
