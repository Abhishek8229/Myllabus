import { useCallback, useSyncExternalStore } from "react";
import { z } from "zod";

/**
 * On-device storage for learner state whose server endpoints ship in Stage 5 (progress, notes,
 * streak activity) and for indexes the dashboard needs today (requests, forks, recent courses).
 * Keys are scoped per signed-in user so a shared browser does not mix accounts.
 */
const prefix = "myllabus:v1:";
const listeners = new Set<() => void>();
const cache = new Map<string, { raw: string | null; value: unknown }>();

function emit() {
  for (const l of listeners) l();
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key?.startsWith(prefix)) emit();
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function read<T>(key: string, schema: z.ZodType<T>, fallback: T): T {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(prefix + key);
  } catch {
    return fallback;
  }
  const hit = cache.get(key);
  if (hit?.raw === raw) return hit.value as T;
  let value = fallback;
  if (raw !== null) {
    try {
      const parsed = schema.safeParse(JSON.parse(raw));
      if (parsed.success) value = parsed.data;
    } catch {
      value = fallback;
    }
  }
  cache.set(key, { raw, value });
  return value;
}

export function writeLocal(key: string, value: unknown) {
  try {
    window.localStorage.setItem(prefix + key, JSON.stringify(value));
  } catch {
    // Storage full or disabled: the in-memory UI state still updates through React.
  }
  emit();
}

export function readLocal<T>(key: string, schema: z.ZodType<T>, fallback: T) {
  return typeof window === "undefined" ? fallback : read(key, schema, fallback);
}

export function clearLocal(scope: string) {
  try {
    const doomed: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key?.startsWith(prefix + scope + ":")) doomed.push(key);
    }
    for (const key of doomed) window.localStorage.removeItem(key);
  } catch {
    // Nothing to clear.
  }
  cache.clear();
  emit();
}

export function useLocal<T>(key: string, schema: z.ZodType<T>, fallback: T) {
  const value = useSyncExternalStore(
    subscribe,
    () => read(key, schema, fallback),
    () => fallback,
  );
  const set = useCallback(
    (next: T | ((current: T) => T)) => {
      const current = read(key, schema, fallback);
      writeLocal(key, typeof next === "function" ? (next as (c: T) => T)(current) : next);
    },
    [key, schema, fallback],
  );
  return [value, set] as const;
}

// ---------------------------------------------------------------- schemas

export const progressEntry = z.object({
  status: z.enum(["NOT_STARTED", "IN_PROGRESS", "COMPLETED", "SKIPPED"]),
  reason: z.enum(["USER_MARKED_KNOWN", "PRIOR_KNOWLEDGE_MATCH"]).optional(),
  updatedAt: z.string(),
});
export type ProgressEntry = z.infer<typeof progressEntry>;
export const progressMap = z.record(z.string(), progressEntry);
export type ProgressMap = z.infer<typeof progressMap>;

export const notesMap = z.record(z.string(), z.object({ text: z.string(), updatedAt: z.string() }));
export const activityMap = z.record(z.string(), z.number());

export const requestIndex = z.array(z.object({ id: z.string(), topic: z.string(), createdAt: z.string() }));
export type RequestIndex = z.infer<typeof requestIndex>;

export const forkIndex = z.array(z.object({ id: z.string(), title: z.string(), createdAt: z.string() }));
export const recentIndex = z.array(
  z.object({ id: z.string(), title: z.string(), lessonId: z.string().nullable(), lessonCount: z.number(), visitedAt: z.string() }),
);
export type RecentIndex = z.infer<typeof recentIndex>;
export const upvoteIndex = z.array(z.object({ id: z.string(), title: z.string() }));
export const limitHits = z.record(z.string(), z.string());
export const preferences = z.object({ timezone: z.string().optional(), reduceMotion: z.boolean().optional() });

export const emptyRecord = {};
export const emptyList: never[] = [];
export const emptyPrefs = {};

export function scopeKey(userId: string | null, name: string) {
  return `${userId ?? "anon"}:${name}`;
}

export function todayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function streakFrom(activity: Record<string, number>) {
  const days = new Set(Object.keys(activity).filter((k) => (activity[k] ?? 0) > 0));
  const cursor = new Date();
  if (!days.has(todayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  let current = 0;
  while (days.has(todayKey(cursor))) {
    current++;
    cursor.setDate(cursor.getDate() - 1);
  }
  const sorted = [...days].sort();
  let longest = 0;
  let run = 0;
  let previous: Date | null = null;
  for (const key of sorted) {
    const date = new Date(key + "T00:00:00");
    run = previous && date.getTime() - previous.getTime() === 86400000 ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = date;
  }
  return { current, longest, activeDays: days.size };
}
