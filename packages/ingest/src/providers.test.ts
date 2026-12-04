import { describe, expect, it, vi } from "vitest";
import { generationConfig } from "@myllabus/config";
import { contentIdentity, ProviderError } from "./document.ts";
import type { request } from "./document.ts";
import { Sources } from "./providers.ts";
import { fixtureTransport } from "./fixture-transport.ts";
import type { ProviderGuard } from "./firecrawl-pool/pool.ts";
const guard: ProviderGuard = {
  units: () => Promise.resolve(true),
  acquire: () => Promise.resolve("fallback"),
  release: () => Promise.resolve(),
  paid: async (_name, _cost, call, admit) => {
    await admit?.();
    return call();
  },
  capped: (_provider, _usage, run) => run(),
  record: () => Promise.resolve(),
  exhaust: () => Promise.resolve(),
};
describe("verified source adapters", () => {
  it("keeps a verified YouTube duration and metadata when the transcript is unavailable", async () => {
    const sources = new Sources(
      {
        ...generationConfig(),
        GENERATION_MODE: "fixture",
        TRANSCRIPT_PROVIDER: "none",
      },
      guard,
      fixtureTransport,
    );
    const [candidate] = await sources.search("YOUTUBE_SEARCH", "module 1");
    if (!candidate) throw new Error("Missing fixture");
    const doc = await sources.fetch(candidate);
    expect(doc).toMatchObject({
      completeness: "METADATA_ONLY",
      durationSeconds: 600,
      minutes: 10,
      text: "A recorded lesson",
    });
  });
  it("keeps distinct transcript-less videos out of content deduplication", async () => {
    const sources = new Sources(
      {
        ...generationConfig(),
        GENERATION_MODE: "fixture",
        TRANSCRIPT_PROVIDER: "none",
      },
      guard,
      fixtureTransport,
    );
    const docs = await Promise.all(
      ["module 1", "module 2"].map(async (query) => {
        const [candidate] = await sources.search("YOUTUBE_SEARCH", query);
        if (!candidate) throw new Error("Missing fixture");
        return sources.fetch(candidate);
      }),
    );
    const [first, second] = docs.map(contentIdentity);
    // The channel description is identical, so a content hash alone would merge them.
    expect(docs[0]?.externalId).not.toBe(docs[1]?.externalId);
    expect(first?.hash).toBe(second?.hash);
    expect([first?.comparable, second?.comparable]).toEqual([false, false]);
    expect(
      contentIdentity({
        text: " Row  locks\ncoordinate ",
        completeness: "FULL_TEXT",
      }),
    ).toEqual(
      contentIdentity({
        text: "Row locks coordinate",
        completeness: "FULL_TEXT",
      }),
    );
  });
  it("recovers a failed raw README from the GitHub-reported file through the scraper pool", async () => {
    const repo = "https://github.com/myllabus-fixtures/unit-1";
    const page = repo + "/blob/main/README.md";
    const transport = vi.fn<typeof request>(async (url, opts, raw) => {
      if (url.endsWith("/readme")) {
        if (raw) throw new ProviderError(502);
        return { html_url: page, name: "README.md", type: "file" };
      }
      if (url.startsWith("https://r.jina.ai/"))
        return {
          code: 200,
          data: {
            url: page,
            title: "README",
            content: "SQL joins combine related rows.",
          },
        };
      return fixtureTransport(url, opts, raw);
    });
    const sources = new Sources(
      { ...generationConfig(), FIRECRAWL_API_KEYS: [] },
      guard,
      transport,
    );
    const doc = await sources.fetch({
      url: repo,
      externalId: "myllabus-fixtures/unit-1",
      type: "GITHUB_README",
      title: "Join order",
    });
    expect(doc).toMatchObject({
      url: repo,
      fetcher: "JINA_READER",
      license: "MIT",
      archived: false,
      text: "SQL joins combine related rows.",
    });
  });
});
