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
  let stored = false;
  try {
    window.localStorage.setItem(prefix + key, JSON.stringify(value));
    stored = true;
  } catch {
    // Storage full or disabled: the in-memory UI state still updates through React.
  }
  emit();
  return stored;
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
      writeLocal(
        key,
        typeof next === "function" ? (next as (c: T) => T)(current) : next,
      );
    },
    [key, schema, fallback],
  );
  return [value, set] as const;
}

// ---------------------------------------------------------------- schemas

export const limitHits = z.record(z.string(), z.string());

export const emptyRecord = {};

export function scopeKey(userId: string | null, name: string) {
  return `${userId ?? "anon"}:${name}`;
}

export function todayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
