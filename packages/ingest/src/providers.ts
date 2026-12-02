import type { GenerationConfig } from "@myllabus/config";
import { request } from "./document.ts";
import type { Candidate, SourceContext } from "./document.ts";
import { FirecrawlPool } from "./firecrawl-pool/pool.ts";
import type { ProviderGuard } from "./firecrawl-pool/pool.ts";
import { fetchWeb, searchWeb } from "./firecrawl-pool/web.ts";
import { fetchYoutube, searchYoutube } from "./youtube/adapter.ts";
import { fetchGithub, searchGithub } from "./github/adapter.ts";
export type SearchProvider =
  "YOUTUBE_SEARCH" | "GITHUB_SEARCH" | "FIRECRAWL_SEARCH";
export class Sources {
  private readonly pool: FirecrawlPool;
  private readonly context: SourceContext;
  constructor(
    config: GenerationConfig,
    guard: ProviderGuard,
    http: typeof request = request,
  ) {
    this.pool = new FirecrawlPool(config, guard, http);
    this.context = { config, guard, http };
  }
  search(provider: SearchProvider, query: string) {
    switch (provider) {
      case "YOUTUBE_SEARCH":
        return searchYoutube(this.context, query);
      case "GITHUB_SEARCH":
        return searchGithub(this.context, query);
      case "FIRECRAWL_SEARCH":
        return searchWeb(this.pool, query);
    }
  }
  fetch(candidate: Candidate) {
    switch (candidate.type) {
      case "YOUTUBE_VIDEO":
        return fetchYoutube(this.context, candidate);
      case "GITHUB_README":
        return fetchGithub(this.context, candidate, this.pool);
      case "WEB_ARTICLE":
        return fetchWeb(this.pool, candidate);
    }
  }
}
