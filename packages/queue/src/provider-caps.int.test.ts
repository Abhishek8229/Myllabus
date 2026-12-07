// Shared Redis caps against a real Valkey (test/integration.setup.ts gives this file its own
// logical database). Every scenario starts from an empty database.
import { setTimeout as delay } from "node:timers/promises";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { generationConfig } from "@myllabus/config";
import { closeRedis, getRedis } from "./index.ts";
import { acquireFirecrawl, releaseFirecrawl } from "./limits.ts";
import {
  acquireProvider,
  backoffProvider,
  leaseTtlMs,
  ProviderCapExceeded,
  providerRemaining,
  providerStates,
  recordProviderUsage,
  reportProviderError,
  reportProviderSuccess,
} from "./provider-caps.ts";

const stubbed = new Set<string>();
const env = (name: string, value: string) => {
  stubbed.add(name);
  vi.stubEnv(name, value);
};
beforeEach(async () => {
  // Clear only this file's overrides; the setup file's DATABASE_URL and REDIS_URL stay.
  for (const name of stubbed) vi.stubEnv(name, undefined);
  stubbed.clear();
  await getRedis().flushdb();
});
afterAll(() => {
  closeRedis();
});
const stateOf = async (provider: string) =>
  (await providerStates()).find((s) => s.provider === provider)?.state ?? null;

describe("shared provider caps", () => {
  it("refuses the call past a per-minute cap for every caller", async () => {
    env("DEV_RPM", "3");
    env("PROVIDER_WAIT_MS", "0");
    for (let i = 0; i < 3; i++) await acquireProvider("dev");
    const refused = acquireProvider("dev");
    await expect(refused).rejects.toBeInstanceOf(ProviderCapExceeded);
    await expect(refused).rejects.toMatchObject({
      provider: "dev",
      scope: "minute",
      daily: false,
    });
    const error = await acquireProvider("dev").catch((e: unknown) => e);
    expect(
      error instanceof ProviderCapExceeded &&
        error.retryMs > 0 &&
        error.retryMs <= 60000,
    ).toBe(true);
    expect(await providerRemaining("dev", "rpm")).toBe(0);
    // A minute window is a throttle, not an outage.
    expect(await stateOf("dev")).toBeNull();
  });

  it("limits concurrency and waits in-process for a lease within PROVIDER_WAIT_MS", async () => {
    env("WIKIPEDIA_CONCURRENCY", "1");
    env("PROVIDER_WAIT_MS", "0");
    const release = await acquireProvider("wikipedia");
    await expect(acquireProvider("wikipedia")).rejects.toMatchObject({
      scope: "concurrency",
    });
    env("PROVIDER_WAIT_MS", "5000");
    const waiting = acquireProvider("wikipedia");
    await delay(300);
    await release();
    const second = await waiting;
    await second();
  });

  it("charges weighted tokens against the embeddings TPM window", async () => {
    env("EMBEDDING_TPM", "1000");
    env("PROVIDER_WAIT_MS", "0");
    await acquireProvider("embeddings", { tokens: 600 });
    await expect(
      acquireProvider("embeddings", { tokens: 600 }),
    ).rejects.toMatchObject({ scope: "minute" });
    await acquireProvider("embeddings", { tokens: 400 });
    expect(await providerRemaining("embeddings", "tokens-pm")).toBe(0);
    expect(await providerRemaining("embeddings", "rpm")).toBe(58);
  });

  it("hard-stops at a 24-hour cap and records the exhausted provider until the reset", async () => {
    env("STACKEXCHANGE_DAILY_REQUESTS", "2");
    await acquireProvider("stackexchange");
    await acquireProvider("stackexchange");
    const error = await acquireProvider("stackexchange").catch(
      (e: unknown) => e,
    );
    expect(error).toMatchObject({
      provider: "stackexchange",
      scope: "utc-day",
      daily: true,
    });
    const state = await stateOf("stackexchange");
    expect(state).toMatchObject({
      state: "exhausted",
      scope: "utc-day",
      window: "daily",
    });
    const reset = Date.parse(state?.resetAt ?? "");
    expect(reset - Date.now()).toBeGreaterThan(0);
    expect(reset - Date.now()).toBeLessThanOrEqual(86400000);
    // The reset is the next UTC midnight, not the daily counter's TTL (an hour later).
    const midnight = new Date();
    midnight.setUTCHours(24, 0, 0, 0);
    expect(Math.abs(reset - midnight.getTime())).toBeLessThan(5000);
    if (!(error instanceof ProviderCapExceeded))
      throw new Error("Expected a cap");
    expect(
      Math.abs(error.retryMs - (midnight.getTime() - Date.now())),
    ).toBeLessThan(5000);
    // A success elsewhere never clears an exhausted daily cap.
    await reportProviderSuccess("stackexchange");
    expect((await stateOf("stackexchange"))?.state).toBe("exhausted");
  });

  it("counts YouTube searches and units per Pacific day and keeps videos.list open after the search cap", async () => {
    env("YOUTUBE_DAILY_SEARCHES", "1");
    env("YOUTUBE_DAILY_QUOTA_UNITS", "150");
    await acquireProvider("youtube", { searches: 1, units: 100 });
    await expect(
      acquireProvider("youtube", { searches: 1, units: 100 }),
    ).rejects.toMatchObject({
      scope: "pacific-day",
      daily: true,
    });
    expect(await stateOf("youtube")).toMatchObject({
      state: "exhausted",
      window: "searches",
    });
    // The bulk videos.list check spends one unit and no search.
    await acquireProvider("youtube", { units: 1 });
    expect(await providerRemaining("youtube", "units")).toBe(49);
    expect(await providerRemaining("youtube", "searches")).toBe(0);
  });

  it("holds LLM slots on short leases so a dead process frees its slot within 30 seconds", async () => {
    env("LLM_CONCURRENCY", "1");
    env("PROVIDER_WAIT_MS", "0");
    const release = await acquireProvider("llm");
    const ttl = await getRedis().pttl("cap:llm:leases");
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(leaseTtlMs + 1000);
    // The slot is taken while the call runs, and free again once it is released.
    await expect(acquireProvider("llm")).rejects.toMatchObject({
      scope: "concurrency",
    });
    await release();
    const again = await acquireProvider("llm");
    await again();
    // A lease whose holder stopped renewing it expires on its own.
    await getRedis().zadd(
      "cap:llm:leases",
      Date.now() - leaseTtlMs - 1000,
      "crashed-process",
    );
    const next = await acquireProvider("llm");
    await next();
  });

  it("adds OpenAlex spend reported after the response and stops at the daily budget", async () => {
    env("OPENALEX_DAILY_BUDGET_USD", "0.002");
    await acquireProvider("openalex", { searches: 1 });
    await recordProviderUsage("openalex", "microUsd", 2000);
    await expect(acquireProvider("openalex")).rejects.toMatchObject({
      scope: "utc-day",
      daily: true,
    });
    expect(await stateOf("openalex")).toMatchObject({
      state: "exhausted",
      window: "usd",
    });
  });

  it("makes every caller wait out a provider 429 and reports errors until a success", async () => {
    env("PROVIDER_WAIT_MS", "0");
    await backoffProvider("github", 1500);
    await expect(acquireProvider("github")).rejects.toMatchObject({
      scope: "backoff",
    });
    expect(await stateOf("github")).toMatchObject({
      state: "throttled",
      status: 429,
    });
    env("PROVIDER_WAIT_MS", "5000");
    const started = Date.now();
    await acquireProvider("github");
    expect(Date.now() - started).toBeGreaterThanOrEqual(900);
    await reportProviderError("dev", 503);
    expect(await stateOf("dev")).toMatchObject({ state: "error", status: 503 });
    await reportProviderSuccess("dev");
    expect(await stateOf("dev")).toBeNull();
  });

  it("holds Firecrawl to 3 calls at once, 16 a minute at 8 per key, and its daily credits", async () => {
    const c = generationConfig();
    const fps = ["aa", "bb"];
    const open: { fp: string; lease: string }[] = [];
    for (let i = 0; i < 3; i++) {
      const slot = await acquireFirecrawl(fps, c, 1);
      if (typeof slot === "string") throw new Error(slot);
      open.push(slot);
    }
    await expect(acquireFirecrawl(fps, c, 1)).resolves.toBe("busy");
    for (const slot of open)
      await releaseFirecrawl(slot.fp, slot.lease, 200, 0);
    const counts = new Map<string, number>();
    for (const slot of open)
      counts.set(slot.fp, (counts.get(slot.fp) ?? 0) + 1);
    for (let i = 3; i < 16; i++) {
      const slot = await acquireFirecrawl(fps, c, 1);
      if (typeof slot === "string") throw new Error(slot);
      counts.set(slot.fp, (counts.get(slot.fp) ?? 0) + 1);
      await releaseFirecrawl(slot.fp, slot.lease, 200, 0);
    }
    expect([...counts.values()].sort()).toEqual([8, 8]);
    await expect(acquireFirecrawl(fps, c, 1)).resolves.toBe("busy");

    await getRedis().flushdb();
    env("FIRECRAWL_DAILY_CREDITS", "4");
    const daily = generationConfig();
    for (let i = 0; i < 2; i++) {
      const slot = await acquireFirecrawl(fps, daily, 2);
      if (typeof slot === "string") throw new Error(slot);
      await releaseFirecrawl(slot.fp, slot.lease, 200, 0);
    }
    // A spent daily budget sends calls to the Jina fallback and shows on the status banner.
    await expect(acquireFirecrawl(fps, daily, 1)).resolves.toBe("exhausted");
    expect(await stateOf("firecrawl")).toMatchObject({
      state: "exhausted",
      window: "credits",
    });
  });
});
