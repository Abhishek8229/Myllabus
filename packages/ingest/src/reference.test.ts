import { describe, expect, it, vi } from "vitest";
import { generationConfig } from "@myllabus/config";
import { ProviderError } from "./document.ts";
import type { request } from "./document.ts";
import { fixtureTransport } from "./fixture-transport.ts";
import type { ProviderGuard } from "./firecrawl-pool/pool.ts";
import { Sources } from "./providers.ts";

const guard: ProviderGuard = {
  units: () => Promise.resolve(true),
  acquire: () => Promise.reject(new Error("References must use their own API")),
  release: () => Promise.resolve(),
  paid: (_provider, _cost, dispatch) => dispatch(),
  capped: (_provider, _usage, run) => run(),
  record: () => Promise.resolve(),
  exhaust: () => Promise.resolve(),
};
const config = { ...generationConfig(), GENERATION_MODE: "fixture" } as const;

describe("native source API fixtures", () => {
  it.each([
    [
      "DEV_SEARCH",
      "JavaScript source coverage module 1",
      "javascript",
      "DEV_API",
      "DEV fixture author",
      null,
      "FULL_TEXT",
      "Join order determines",
    ],
    [
      "STACKEXCHANGE_SEARCH",
      "JavaScript source coverage module 1",
      "stackoverflow",
      "STACKEXCHANGE_API",
      "Fixture & Answerer",
      "CC BY-SA 4.0",
      "FULL_TEXT",
      "Window frames select",
    ],
    [
      "WIKIPEDIA_SEARCH",
      "JavaScript source coverage module 2",
      "",
      "MEDIAWIKI_API",
      "Wikipedia contributors",
      "CC BY-SA 4.0",
      "FULL_TEXT",
      "Row locks coordinate",
    ],
    [
      "OPENALEX_SEARCH",
      "JavaScript source coverage module 2",
      "",
      "OPENALEX_API",
      "OpenAlex fixture author",
      "cc-by",
      "METADATA_ONLY",
      "Write ahead logging records",
    ],
    [
      "ARXIV_SEARCH",
      "JavaScript source coverage module 2",
      "",
      "ARXIV_API",
      "arXiv fixture author",
      "CC0-1.0",
      "METADATA_ONLY",
      "Table statistics describe",
    ],
  ] as const)(
    "verifies %s and extracts the source body and attribution",
    async (
      provider,
      query,
      scope,
      fetcher,
      author,
      license,
      completeness,
      phrase,
    ) => {
      const transport = vi.fn(fixtureTransport);
      const sources = new Sources(config, guard, transport);
      const [candidate] = await sources.search(provider, query, scope);
      if (!candidate) throw new Error("Missing fixture candidate");
      const doc = await sources.fetch(candidate);
      expect(doc).toMatchObject({
        fetcher,
        author,
        license,
        completeness,
        url: candidate.url,
      });
      expect(doc.text).toContain(phrase);
      expect(doc.text).not.toMatch(/<p>|discard this script|tags: sql|{%/);
      expect(doc.text.length).toBeGreaterThan(80);
      expect(
        transport.mock.calls.every(([input]) => !input.includes("firecrawl")),
      ).toBe(true);
      await expect(
        sources.fetch({ ...candidate, url: "https://example.com/wrong" }),
      ).rejects.toMatchObject({ status: 422 });
    },
  );

  it("uses Stack Exchange site scope and supports both optional keys", async () => {
    const transport = vi.fn(fixtureTransport);
    const sources = new Sources(
      {
        ...config,
        STACKEXCHANGE_KEY: "test-stack",
        OPENALEX_API_KEY: "test-openalex",
      },
      guard,
      transport,
    );
    const [question] = await sources.search(
      "STACKEXCHANGE_SEARCH",
      "source coverage module 1",
      "dba",
    );
    if (!question) throw new Error("Missing question");
    await sources.fetch(question);
    await sources.search(
      "OPENALEX_SEARCH",
      "JavaScript source coverage module 2",
    );
    const calls = transport.mock.calls.map(([input, options]) => ({
      url: new URL(input),
      options,
    }));
    expect(
      calls
        .filter(({ url }) => url.hostname === "api.stackexchange.com")
        .map(({ url }) => [
          url.searchParams.get("site"),
          url.searchParams.get("key"),
        ]),
    ).toEqual(Array.from({ length: 3 }, () => ["dba", "test-stack"]));
    expect(calls.at(-1)?.options?.headers).toEqual({
      Authorization: "Bearer test-openalex",
    });
  });

  it("backs off a throttled API while another provider can still discover sources", async () => {
    const transport: typeof request = (input, options, raw) =>
      new URL(input).hostname === "api.openalex.org"
        ? Promise.reject(new ProviderError(429, 5000))
        : fixtureTransport(input, options, raw);
    const backoff = vi
      .fn<(host: string, retryMs?: number) => Promise<boolean>>()
      .mockResolvedValue(false);
    const sources = new Sources(
      config,
      { ...guard, referenceBackoff: backoff },
      transport,
    );
    await expect(
      sources.search("OPENALEX_SEARCH", "history"),
    ).rejects.toMatchObject({ status: 429 });
    expect(backoff).toHaveBeenCalledWith("api.openalex.org", 5000);
    await expect(
      sources.search(
        "WIKIPEDIA_SEARCH",
        "Renaissance source coverage module 1",
      ),
    ).resolves.toHaveLength(1);
  });
});

describe("shared provider caps", () => {
  it("charges every reference call to its provider and lets cap errors through untouched", async () => {
    const calls: [string, unknown][] = [];
    const capped: ProviderGuard["capped"] = (provider, usage, run) => {
      calls.push([provider, usage]);
      return run();
    };
    const sources = new Sources(config, { ...guard, capped }, fixtureTransport);
    await sources.search(
      "WIKIPEDIA_SEARCH",
      "Renaissance source coverage module 1",
    );
    await sources.search(
      "DEV_SEARCH",
      "JavaScript source coverage module 1",
      "javascript",
    );
    await sources.search(
      "STACKEXCHANGE_SEARCH",
      "source coverage module 1",
      "dba",
    );
    await sources.search("ARXIV_SEARCH", "JavaScript source coverage module 2");
    await sources.search(
      "OPENALEX_SEARCH",
      "JavaScript source coverage module 2",
    );
    expect(calls).toEqual([
      ["wikipedia", {}],
      ["dev", {}],
      ["stackexchange", {}],
      ["arxiv", {}],
      ["openalex", { searches: 1 }],
    ]);
    const { ProviderBusy, ProviderExhausted } = await import("./document.ts");
    const busy = new Sources(
      config,
      { ...guard, capped: () => Promise.reject(new ProviderBusy(1500)) },
      fixtureTransport,
    );
    await expect(
      busy.search("DEV_SEARCH", "x", "javascript"),
    ).rejects.toBeInstanceOf(ProviderBusy);
    const spent = new Sources(
      config,
      {
        ...guard,
        capped: () => Promise.reject(new ProviderExhausted("openalex", 60000)),
      },
      fixtureTransport,
    );
    await expect(spent.search("OPENALEX_SEARCH", "x")).rejects.toBeInstanceOf(
      ProviderExhausted,
    );
  });

  it("records OpenAlex spend from the credit header and marks the budget spent when none is left", async () => {
    const record = vi
      .fn<ProviderGuard["record"]>()
      .mockResolvedValue(undefined);
    const exhaust = vi
      .fn<ProviderGuard["exhaust"]>()
      .mockResolvedValue(undefined);
    // The headers count credits of $0.0001: a search costs 10, a free key has 10,000 a day.
    let headers = {
      "x-ratelimit-credits-used": "10",
      "x-ratelimit-limit": "10000",
      "x-ratelimit-remaining": "9990",
      "x-ratelimit-reset": "120",
    };
    const transport: typeof request = async (input, options, raw, observe) => {
      if (new URL(input).hostname === "api.openalex.org")
        observe?.(new Headers(headers));
      return fixtureTransport(input, options, raw);
    };
    const sources = new Sources(
      config,
      { ...guard, record, exhaust },
      transport,
    );
    await sources.search(
      "OPENALEX_SEARCH",
      "JavaScript source coverage module 2",
    );
    // 10 credits is $0.001. Request 01a24d0d read them as $10 and exhausted the $0.85 cap.
    expect(record).toHaveBeenCalledWith("openalex", "microUsd", 1000);
    expect(exhaust).not.toHaveBeenCalled();
    headers = { ...headers, "x-ratelimit-remaining": "0" };
    await sources.search(
      "OPENALEX_SEARCH",
      "JavaScript source coverage module 3",
    );
    expect(exhaust).toHaveBeenCalledWith("openalex", 120000);
  });
});
