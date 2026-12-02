import { describe, expect, it, vi } from "vitest";
import { generationConfig } from "@myllabus/config";
import { ProviderError } from "./document.ts";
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
