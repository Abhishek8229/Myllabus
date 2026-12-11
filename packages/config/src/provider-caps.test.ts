import { afterEach, describe, expect, it, vi } from "vitest";
import { courseLessonLimit, generationConfig } from "./generation.ts";
import { cappedProviders, providerCap, serviceLabel } from "./provider-caps.ts";

afterEach(() => {
  vi.unstubAllEnvs();
});

const windows = (provider: Parameters<typeof providerCap>[0]) => {
  const cap = providerCap(provider, generationConfig());
  return {
    windows: Object.fromEntries(
      cap.windows.map((w) => [w.id, [w.scope, w.limit, w.measure]]),
    ),
    concurrency: cap.concurrency,
  };
};

describe("provider cap defaults", () => {
  it("shares the configurable course lesson ceiling across readers", () => {
    vi.stubEnv("MAX_COURSE_LESSONS", undefined);
    expect(courseLessonLimit()).toBe(100);
    expect(generationConfig().MAX_COURSE_LESSONS).toBe(100);
    vi.stubEnv("MAX_COURSE_LESSONS", "73");
    expect(courseLessonLimit()).toBe(73);
    expect(generationConfig().MAX_COURSE_LESSONS).toBe(73);
    for (const invalid of ["0", "101", "2.5"]) {
      vi.stubEnv("MAX_COURSE_LESSONS", invalid);
      expect(() => courseLessonLimit()).toThrow();
    }
  });

  it("match the documented per-minute and 24-hour hard caps", () => {
    const c = generationConfig();
    // Firecrawl: 16 per minute in total at 8 per key across 2 keys, 3 at once, 2,500 credits a day.
    expect([
      c.FIRECRAWL_GLOBAL_RPM,
      c.FIRECRAWL_PER_KEY_RPM,
      c.FIRECRAWL_GLOBAL_CONCURRENCY,
    ]).toEqual([16, 8, 3]);
    expect(windows("firecrawl").windows).toEqual({
      credits: ["utc-day", 2500, "credits"],
    });
    expect(windows("openalex").windows).toEqual({
      rpm: ["minute", 50, "requests"],
      searches: ["utc-day", 850, "searches"],
      usd: ["utc-day", 850000, "microUsd"],
    });
    expect(windows("stackexchange").windows).toEqual({
      rpm: ["minute", 60, "requests"],
      daily: ["utc-day", 8500, "requests"],
    });
    expect(windows("github").windows).toEqual({
      rpm: ["minute", 24, "requests"],
      hourly: ["hour", 4000, "requests"],
      daily: ["utc-day", 50000, "requests"],
    });
    expect(windows("wikipedia")).toEqual({
      windows: { rpm: ["minute", 120, "requests"] },
      concurrency: 2,
    });
    expect(windows("dev").windows).toEqual({ rpm: ["minute", 30, "requests"] });
    expect(windows("arxiv")).toEqual({
      windows: { rpm: ["minute", 18, "requests"] },
      concurrency: 1,
    });
    expect(windows("embeddings").windows).toEqual({
      rpm: ["minute", 60, "requests"],
      "tokens-pm": ["minute", 24000, "tokens"],
      daily: ["pacific-day", 850, "requests"],
    });
    expect(windows("llm")).toEqual({
      windows: { rpm: ["minute", 20, "requests"] },
      concurrency: 2,
    });
    expect(windows("youtube").windows).toEqual({
      searches: ["pacific-day", 85, "searches"],
      units: ["pacific-day", 8500, "units"],
    });
    expect(c.YOUTUBE_MODULE_RESULTS).toBe(50);
  });

  it("reads overrides from the environment and rejects a Firecrawl ceiling above 16", () => {
    vi.stubEnv("LLM_RPM", "5");
    vi.stubEnv("YOUTUBE_DAILY_SEARCHES", "3");
    expect(windows("llm").windows).toEqual({ rpm: ["minute", 5, "requests"] });
    expect(windows("youtube").windows["searches"]).toEqual([
      "pacific-day",
      3,
      "searches",
    ]);
    vi.stubEnv("FIRECRAWL_GLOBAL_RPM", "17");
    expect(() => generationConfig()).toThrow();
  });

  it("names every capped provider for the status banner", () => {
    vi.stubEnv("LLM_PROVIDER", "openai-compatible");
    vi.stubEnv("OPENAI_COMPATIBLE_BASE_URL", "https://api.apinex.bond/v1");
    vi.stubEnv("EMBEDDING_PROVIDER", "google");
    const c = generationConfig();
    expect(serviceLabel("llm", c)).toBe("LLM proxy (api.apinex.bond)");
    expect(serviceLabel("embeddings", c)).toBe("Gemini embeddings");
    for (const p of cappedProviders) expect(serviceLabel(p, c)).not.toBe("");
  });

  it("keeps quiz generation paused unless it is switched on", () => {
    expect(generationConfig().QUIZ_GENERATION_ENABLED).toBe(false);
    vi.stubEnv("QUIZ_GENERATION_ENABLED", "true");
    expect(generationConfig().QUIZ_GENERATION_ENABLED).toBe(true);
  });
});
