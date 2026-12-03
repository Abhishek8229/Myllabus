import { useCallback, useMemo } from "react";
import { saveLessonProgress } from "../../lib/api.ts";
import type { ProgressStatus, SkipReason } from "../../lib/api.ts";
import {
  activityMap,
  emptyList,
  emptyRecord,
  forkIndex,
  limitHits,
  notesMap,
  preferences,
  emptyPrefs,
  progressMap,
  recentIndex,
  requestIndex,
  scopeKey,
  streakFrom,
  todayKey,
  upvoteIndex,
  useLocal,
} from "../../lib/local-store.ts";
import type { ProgressEntry } from "../../lib/local-store.ts";
import { useSession } from "../app/providers.client.tsx";

function useScope(name: string) {
  const { viewer } = useSession();
  return scopeKey(viewer?.id ?? null, name);
}

export function useActivity() {
  return useLocal(useScope("activity"), activityMap, emptyRecord as Record<string, number>);
}

export function useStreak() {
  const [activity] = useActivity();
  return useMemo(() => streakFrom(activity), [activity]);
}

export function useProgress() {
  const [map, setMap] = useLocal(useScope("progress"), progressMap, emptyRecord as Record<string, ProgressEntry>);
  const [, setActivity] = useActivity();

  const setStatus = useCallback(
    (lessonId: string, status: ProgressStatus, reason?: SkipReason) => {
      const entry: ProgressEntry = { status, updatedAt: new Date().toISOString(), ...(reason ? { reason } : {}) };
      setMap((current) =>
        status === "NOT_STARTED" ? Object.fromEntries(Object.entries(current).filter(([id]) => id !== lessonId)) : { ...current, [lessonId]: entry },
      );
      if (status === "COMPLETED") {
        const day = todayKey();
        setActivity((current) => ({ ...current, [day]: (current[day] ?? 0) + 1 }));
      }
      // Stage 5 persists progress server-side. Until the route exists, this device is the record.
      void saveLessonProgress(lessonId, { status, ...(reason ? { reason } : {}) });
    },
    [setActivity, setMap],
  );

  return { progress: map, setStatus };
}

export function useNotes() {
  return useLocal(useScope("notes"), notesMap, emptyRecord as Record<string, { text: string; updatedAt: string }>);
}

export function useRequestIndex() {
  return useLocal(useScope("requests"), requestIndex, emptyList);
}

export function useForkIndex() {
  return useLocal(useScope("forks"), forkIndex, emptyList);
}

export function useRecentCourses() {
  return useLocal(useScope("recent"), recentIndex, emptyList);
}

export function useUpvoteIndex() {
  return useLocal(useScope("upvotes"), upvoteIndex, emptyList);
}

export function useLimitHits() {
  return useLocal(useScope("limits"), limitHits, emptyRecord as Record<string, string>);
}

export function usePreferences() {
  return useLocal(useScope("prefs"), preferences, emptyPrefs as { timezone?: string; reduceMotion?: boolean });
}

export function useDeviceScope() {
  const { viewer } = useSession();
  return viewer?.id ?? "anon";
}
