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
