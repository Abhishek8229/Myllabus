import { afterEach, describe, it, expect, vi } from "vitest";
import { generationConfig } from "@myllabus/config";
import { FirecrawlPool, FirecrawlUnavailable } from "./pool.ts";
import type { ProviderGuard } from "./pool.ts";
import { ProviderBusy, ProviderError, digest, request } from "../document.ts";
function setup() {
  const config = { ...generationConfig(), FIRECRAWL_API_KEYS: ["a", "b"] };
  const acquire = vi.fn<ProviderGuard["acquire"]>(),
    release = vi.fn<ProviderGuard["release"]>().mockResolvedValue(undefined);
  const meter = vi.fn<(provider: string, cost: number) => void>();
  const guard: ProviderGuard = {
    acquire,
    release,
    units: () => Promise.resolve(true),
    paid: async (provider, cost, run, admit) => {
      meter(provider, cost);
      await admit?.();
      return run();
    },
    capped: (_provider, _usage, run) => run(),
    record: () => Promise.resolve(),
    exhaust: () => Promise.resolve(),
  };
  const transport = vi.fn<typeof request>();
  return {
    pool: new FirecrawlPool(config, guard, transport),
    acquire,
    release,
    transport,
    meter,
  };
}
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Firecrawl admission and fallback", () => {
  it.each([
    { failure: new ProviderError(408), status: 408 },
    { failure: new ProviderError(503), status: 503 },
    {
      failure: new DOMException("Request timed out", "TimeoutError"),
      status: 408,
    },
    {
      failure: new TypeError("fetch failed", {
        cause: Object.assign(new Error("Connect timeout"), {
          code: "UND_ERR_CONNECT_TIMEOUT",
        }),
      }),
      status: 408,
    },
  ])(
    "retries a transient failure reported as HTTP $status with a new paid lease",
    async ({ failure, status }) => {
      const { pool, acquire, release, transport, meter } = setup();
      const fp = digest("a").slice(0, 8);
      acquire
        .mockResolvedValueOnce({ fp, lease: "1" })
        .mockResolvedValueOnce({ fp, lease: "2" });
      transport
        .mockRejectedValueOnce(failure)
        .mockResolvedValueOnce({ success: true });

      await expect(pool.call("search", "SQL")).resolves.toMatchObject({
        provider: "FIRECRAWL",
      });
      expect(transport).toHaveBeenCalledTimes(2);
      expect(acquire.mock.calls.map(([, , credits]) => credits)).toEqual([
        2, 2,
      ]);
      expect(meter.mock.calls).toEqual([
        ["firecrawl", 2 * generationConfig().FIRECRAWL_COST_MICRO_USD],
        ["firecrawl", 2 * generationConfig().FIRECRAWL_COST_MICRO_USD],
      ]);
      expect(release.mock.calls).toEqual([
        [fp, "1", status, 60000],
        [fp, "2", 200, 60000],
      ]);
      expect(release.mock.invocationCallOrder[0]).toBeLessThan(
        acquire.mock.invocationCallOrder[1] ?? 0,
      );
    },
  );

  it("returns an unavailable source after the second HTTP 408", async () => {
    const { pool, acquire, release, transport } = setup();
    const fp = digest("a").slice(0, 8);
    acquire
      .mockResolvedValueOnce({ fp, lease: "1" })
      .mockResolvedValueOnce({ fp, lease: "2" });
    transport.mockRejectedValue(new ProviderError(408));

    const call = pool.call("search", "SQL");
    await expect(call).rejects.toBeInstanceOf(FirecrawlUnavailable);
    await expect(call).rejects.toMatchObject({ httpStatus: 408 });
    expect(transport).toHaveBeenCalledTimes(2);
    expect(release.mock.calls).toEqual([
      [fp, "1", 408, 60000],
      [fp, "2", 408, 60000],
    ]);
  });

  it.each(["busy", "exhausted"] as const)(
    "skips the retry if the Firecrawl pool is %s",
    async (limit) => {
      const { pool, acquire, transport } = setup();
      acquire
        .mockResolvedValueOnce({ fp: digest("a").slice(0, 8), lease: "1" })
        .mockResolvedValueOnce(limit);
      transport.mockRejectedValueOnce(new ProviderError(408));

      await expect(pool.call("search", "SQL")).rejects.toBeInstanceOf(
        FirecrawlUnavailable,
      );
      expect(acquire).toHaveBeenCalledTimes(2);
      expect(transport).toHaveBeenCalledTimes(1);
    },
  );

  it("never calls another provider to evade a busy global window", async () => {
    const { pool, acquire, transport } = setup();
    acquire.mockResolvedValue("busy");
    await expect(pool.call("search", "SQL")).rejects.toBeInstanceOf(
      ProviderBusy,
    );
    expect(transport).not.toHaveBeenCalled();
  });
  it("acquires a new lease on rotation and uses Jina only after exhaustion", async () => {
    const { pool, acquire, release, transport } = setup();
    const a = digest("a").slice(0, 8),
      b = digest("b").slice(0, 8);
    acquire
      .mockResolvedValueOnce({ fp: a, lease: "1" })
      .mockResolvedValueOnce({ fp: b, lease: "2" })
      .mockResolvedValueOnce("fallback");
    transport
      .mockRejectedValueOnce(new ProviderError(429, 3000))
      .mockRejectedValueOnce(new ProviderError(402))
      .mockResolvedValueOnce({ code: 200 });
    await expect(
      pool.call("scrape", "https://docs.example.test/test"),
    ).resolves.toMatchObject({ provider: "JINA_READER" });
    expect(release).toHaveBeenCalledWith(a, "1", 429, 3000);
    expect(release).toHaveBeenCalledWith(b, "2", 402, 60000);
    expect(transport.mock.calls[2]?.[0]).toBe(
      "https://r.jina.ai/https://docs.example.test/test",
    );
  });
  it("rotates after an HTTP 401 invalidates a key", async () => {
    const { pool, acquire, release, transport } = setup();
    const a = digest("a").slice(0, 8),
      b = digest("b").slice(0, 8);
    acquire
      .mockResolvedValueOnce({ fp: a, lease: "1" })
      .mockResolvedValueOnce({ fp: b, lease: "2" });
    transport
      .mockRejectedValueOnce(new ProviderError(401))
      .mockResolvedValueOnce({});
    await expect(pool.call("search", "SQL")).resolves.toMatchObject({
      provider: "FIRECRAWL",
    });
    expect(release.mock.calls).toEqual([
      [a, "1", 401, 60000],
      [b, "2", 200, 60000],
    ]);
  });
  it.each([
    { name: "without rate-limit headers", headers: {} },
    { name: "with Retry-After", headers: { "Retry-After": "3" } },
    {
      name: "with a remaining-quota header",
      headers: { "X-RateLimit-Remaining": "0" },
    },
  ])(
    "uses Jina for a scrape 403 $name and reuses the key for another URL",
    async ({ headers }) => {
      const { pool, acquire, release, transport } = setup();
      const fp = digest("a").slice(0, 8);
      acquire
        .mockResolvedValueOnce({ fp, lease: "1" })
        .mockResolvedValueOnce({ fp, lease: "2" });
      const fetch = vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValueOnce(new Response(null, { status: 403, headers }))
        .mockResolvedValueOnce(Response.json({ code: 200 }))
        .mockResolvedValueOnce(Response.json({ success: true }));
      vi.stubGlobal("fetch", fetch);
      transport.mockImplementation(request);

      const refused = "https://docs.example.test/refused";
      await expect(pool.call("scrape", refused)).resolves.toMatchObject({
        provider: "JINA_READER",
      });
      expect(acquire).toHaveBeenCalledTimes(1);
      expect(fetch.mock.calls[1]?.[0]).toBe("https://r.jina.ai/" + refused);
      expect(release).toHaveBeenCalledExactlyOnceWith(
        fp,
        "1",
        403,
        headers["Retry-After"] ? 3000 : 60000,
      );

      await expect(
        pool.call("scrape", "https://docs.example.test/another"),
      ).resolves.toMatchObject({
        provider: "FIRECRAWL",
      });
      expect(release).toHaveBeenLastCalledWith(fp, "2", 200, 60000);
    },
  );
  it("returns a per-URL failure when Jina also refuses the scrape", async () => {
    const { pool, acquire, release, transport } = setup();
    const fp = digest("a").slice(0, 8);
    acquire.mockResolvedValueOnce({ fp, lease: "1" });
    const refusal = new ProviderError(403);
    transport
      .mockRejectedValueOnce(new ProviderError(403))
      .mockRejectedValueOnce(refusal);

    await expect(
      pool.call("scrape", "https://docs.example.test/refused"),
    ).rejects.toBe(refusal);
    expect(acquire).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledExactlyOnceWith(fp, "1", 403, 60000);
  });
  it("dispatches at most 16 admitted calls across both keys even when search and scrape overlap", async () => {
    const { pool, acquire, transport } = setup();
    let count = 0;
    acquire.mockImplementation((keys, c) => {
      const i = count++;
      const fp = keys[i % keys.length];
      if (!fp || i >= c.FIRECRAWL_GLOBAL_RPM) return Promise.resolve("busy");
      return Promise.resolve({ fp, lease: i.toString() });
    });
    transport.mockResolvedValue({});
    const results = await Promise.allSettled(
      Array.from({ length: 17 }, (_, i) =>
        pool.call(i % 2 ? "search" : "scrape", "sql"),
      ),
    );
    expect(transport).toHaveBeenCalledTimes(16);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
  });
  it("rejects configuration above 16 requests per minute", () => {
    vi.stubEnv("FIRECRAWL_GLOBAL_RPM", "17");
    try {
      expect(() => generationConfig()).toThrow();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
