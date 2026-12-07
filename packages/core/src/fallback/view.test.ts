import { describe, expect, it } from "vitest";
import { fallbackView } from "./view.ts";
import type { ServiceStatus } from "./view.ts";

const ok = (service: string, essential = false): ServiceStatus => ({
  service,
  label: service,
  essential,
  state: "ok",
});
const healthy = [
  ok("postgres", true),
  ok("redis", true),
  ok("llm", true),
  ok("embeddings", true),
  ok("youtube"),
  ok("openalex"),
];
const replace = (service: string, patch: Partial<ServiceStatus>) =>
  healthy.map((s) => (s.service === service ? { ...s, ...patch } : s));
const waiting = { status: "WAITING" as const, error: null };

describe("fallback banner locking", () => {
  it("stays blurred with the limited option locked while the build is healthy", () => {
    const view = fallbackView({
      request: waiting,
      build: null,
      services: healthy,
    });
    expect(view).toMatchObject({
      active: false,
      reason: "healthy",
      essentialDown: false,
      limited: { locked: true, reason: "healthy" },
    });
  });

  it("unblurs on a non-essential 24-hour cap and allows the limited continuation", () => {
    const services = replace("youtube", {
      state: "exhausted",
      window: "searches",
      resetAt: "2026-12-05T08:00:00.000Z",
    });
    const view = fallbackView({ request: waiting, build: null, services });
    expect(view).toMatchObject({
      active: true,
      reason: "exhausted",
      essentialDown: false,
      blockedProvider: "youtube",
      limited: { locked: false, reason: null },
    });
    expect(view.problems).toEqual([
      expect.objectContaining({ service: "youtube", window: "searches" }),
    ]);
  });

  it.each(["llm", "embeddings", "postgres", "redis"])(
    "keeps the limited continuation locked while the essential %s service fails",
    (service) => {
      const view = fallbackView({
        request: waiting,
        build: null,
        services: replace(service, {
          state: service === "llm" ? "exhausted" : "down",
        }),
      });
      expect(view.active).toBe(true);
      expect(view.essentialDown).toBe(true);
      expect(view.limited).toEqual({ locked: true, reason: "essential-down" });
    },
  );

  it("treats a temporary throttle of an essential service as no outage", () => {
    const view = fallbackView({
      request: waiting,
      build: null,
      services: replace("llm", { state: "throttled", status: 429 }),
    });
    expect(view.essentialDown).toBe(false);
    expect(view.active).toBe(false);
  });

  it("unblurs for a failed request and for an exhausted pause, but not for a timeout pause", () => {
    expect(
      fallbackView({
        request: { status: "FAILED", error: "NO_VERIFIED_SOURCES" },
        build: null,
        services: healthy,
      }),
    ).toMatchObject({
      active: true,
      reason: "failed",
      error: "NO_VERIFIED_SOURCES",
      limited: { locked: false },
    });
    const ready = { status: "READY" as const, error: null };
    const paused = (pauseReason: string) => ({
      status: "PAUSED",
      pauseReason,
      exhaustedProvider: "embeddings",
    });
    expect(
      fallbackView({
        request: ready,
        build: paused("PROVIDER_EXHAUSTED"),
        services: healthy,
      }),
    ).toMatchObject({
      active: true,
      reason: "exhausted",
      blockedProvider: "embeddings",
    });
    expect(
      fallbackView({
        request: ready,
        build: paused("SESSION_TIMEOUT"),
        services: healthy,
      }).active,
    ).toBe(false);
  });

  it("reports a failed build with no quota spent as a failure, never as exhausted", () => {
    // The stalled Deep Mastery build: every cap had room, the request failed with GENERATION_FAILED.
    const view = fallbackView({
      request: { status: "FAILED", error: "GENERATION_FAILED" },
      build: null,
      services: healthy,
    });
    expect(view).toMatchObject({
      active: true,
      reason: "failed",
      error: "GENERATION_FAILED",
      problems: [],
      blockedProvider: null,
    });
    const erroring = fallbackView({
      request: waiting,
      build: null,
      services: replace("llm", { state: "error", status: 504 }),
    });
    expect(erroring).toMatchObject({ active: true, reason: "error" });
  });
});
