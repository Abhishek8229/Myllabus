import type { GenerationConfig } from "@myllabus/config";
import { request } from "./document.ts";
import type { Candidate, SourceContext } from "./document.ts";
import { FirecrawlPool } from "./firecrawl-pool/pool.ts";
import type { ProviderGuard } from "./firecrawl-pool/pool.ts";
import { fetchWeb, searchWeb } from "./firecrawl-pool/web.ts";
import { fetchYoutube, searchYoutube } from "./youtube/adapter.ts";
import { fetchGithub, searchGithub } from "./github/adapter.ts";
import { fetchDev, searchDev } from "./dev/adapter.ts";
import {
  fetchStackExchange,
  searchStackExchange,
} from "./stackexchange/adapter.ts";
import { fetchOpenAlex, searchOpenAlex } from "./openalex/adapter.ts";
import { fetchArxiv, searchArxiv } from "./arxiv/adapter.ts";
import { fetchWikipedia, searchWikipedia } from "./wikipedia/adapter.ts";
import { readReference } from "./reference.ts";

export const searchProviders = [
  "YOUTUBE_SEARCH",
  "GITHUB_SEARCH",
  "FIRECRAWL_SEARCH",
  "DEV_SEARCH",
  "STACKEXCHANGE_SEARCH",
  "OPENALEX_SEARCH",
  "ARXIV_SEARCH",
  "WIKIPEDIA_SEARCH",
] as const;
export type SearchProvider = (typeof searchProviders)[number];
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
  search(provider: SearchProvider, query: string, scope = "") {
    switch (provider) {
      case "YOUTUBE_SEARCH":
        return searchYoutube(this.context, query, scope);
      case "GITHUB_SEARCH":
        return searchGithub(this.context, query);
      case "FIRECRAWL_SEARCH":
        return searchWeb(this.pool, query);
      case "DEV_SEARCH":
        return readReference(searchDev(this.context, query, scope));
      case "STACKEXCHANGE_SEARCH":
        return readReference(searchStackExchange(this.context, query, scope));
      case "OPENALEX_SEARCH":
        return readReference(searchOpenAlex(this.context, query));
      case "ARXIV_SEARCH":
        return readReference(searchArxiv(this.context, query));
      case "WIKIPEDIA_SEARCH":
        return readReference(searchWikipedia(this.context, query));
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
      case "DEV_ARTICLE":
        return readReference(fetchDev(this.context, candidate));
      case "STACKEXCHANGE_ANSWER":
        return readReference(fetchStackExchange(this.context, candidate));
      case "OPENALEX_ABSTRACT":
        return readReference(fetchOpenAlex(this.context, candidate));
      case "ARXIV_ABSTRACT":
        return readReference(fetchArxiv(this.context, candidate));
      case "WIKIPEDIA_ARTICLE":
        return readReference(fetchWikipedia(this.context, candidate));
    }
  }
}
