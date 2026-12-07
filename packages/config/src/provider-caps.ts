import type { GenerationConfig } from "./generation.ts";

/**
 * Providers whose calls pass a shared Redis cap (AGENTS.md section 10). Firecrawl keeps its own
 * key-pool script (per-key and global windows), and only its daily credit total is listed here.
 */
export const cappedProviders = [
  "llm",
  "embeddings",
  "youtube",
  "firecrawl",
  "openalex",
  "stackexchange",
  "github",
  "wikipedia",
  "dev",
  "arxiv",
  "jina",
] as const;
export type CappedProvider = (typeof cappedProviders)[number];
/** Core services: without them no course can be built, so limited-source builds stay locked. */
export const essentialServices = [
  "llm",
  "embeddings",
  "postgres",
  "redis",
] as const;
export type EssentialService = (typeof essentialServices)[number];
export type CapMeasure =
  "requests" | "searches" | "units" | "tokens" | "microUsd" | "credits";
export type CapScope = "minute" | "hour" | "utc-day" | "pacific-day";
export interface CapWindow {
  /** Stable name, part of the Redis key. */
  id: string;
  scope: CapScope;
  limit: number;
  measure: CapMeasure;
}
export interface ProviderCap {
  provider: CappedProvider;
  windows: CapWindow[];
  /** Calls in flight at once across every process, or undefined for no limit. */
  concurrency?: number;
}
export type CapUsage = Partial<Record<CapMeasure, number>>;

const minute = (
  limit: number,
  measure: CapMeasure = "requests",
): CapWindow => ({
  id: measure === "requests" ? "rpm" : measure + "-pm",
  scope: "minute",
  limit,
  measure,
});

/** The cap table, read from the environment. Daily windows are the 24-hour hard caps. */
export function providerCap(
  provider: CappedProvider,
  c: GenerationConfig,
): ProviderCap {
  switch (provider) {
    case "llm":
      return {
        provider,
        windows: [minute(c.LLM_RPM)],
        concurrency: c.LLM_CONCURRENCY,
      };
    case "embeddings":
      return {
        provider,
        windows: [
          minute(c.EMBEDDING_RPM),
          minute(c.EMBEDDING_TPM, "tokens"),
          {
            id: "daily",
            scope: "pacific-day",
            limit: c.EMBEDDING_DAILY_REQUESTS,
            measure: "requests",
          },
        ],
      };
    case "youtube":
      return {
        provider,
        windows: [
          {
            id: "searches",
            scope: "pacific-day",
            limit: c.YOUTUBE_DAILY_SEARCHES,
            measure: "searches",
          },
          {
            id: "units",
            scope: "pacific-day",
            limit: c.YOUTUBE_DAILY_QUOTA_UNITS,
            measure: "units",
          },
        ],
      };
    case "firecrawl":
      // The key-pool script enforces this window together with the per-key and global minute
      // windows and the global concurrency, in one atomic step (packages/queue/src/limits.ts).
      return {
        provider,
        windows: [
          {
            id: "credits",
            scope: "utc-day",
            limit: c.FIRECRAWL_DAILY_CREDITS,
            measure: "credits",
          },
        ],
      };
    case "openalex":
      return {
        provider,
        windows: [
          minute(c.OPENALEX_RPM),
          {
            id: "searches",
            scope: "utc-day",
            limit: c.OPENALEX_DAILY_SEARCHES,
            measure: "searches",
          },
          {
            id: "usd",
            scope: "utc-day",
            limit: Math.round(c.OPENALEX_DAILY_BUDGET_USD * 1e6),
            measure: "microUsd",
          },
        ],
      };
    case "stackexchange":
      return {
        provider,
        windows: [
          minute(c.STACKEXCHANGE_RPM),
          {
            id: "daily",
            scope: "utc-day",
            limit: c.STACKEXCHANGE_DAILY_REQUESTS,
            measure: "requests",
          },
        ],
      };
    case "github":
      return {
        provider,
        windows: [
          minute(c.GITHUB_RPM),
          {
            id: "hourly",
            scope: "hour",
            limit: c.GITHUB_HOURLY_REQUESTS,
            measure: "requests",
          },
          {
            id: "daily",
            scope: "utc-day",
            limit: c.GITHUB_DAILY_REQUESTS,
            measure: "requests",
          },
        ],
      };
    case "wikipedia":
      return {
        provider,
        windows: [minute(c.WIKIPEDIA_RPM)],
        concurrency: c.WIKIPEDIA_CONCURRENCY,
      };
    case "dev":
      return { provider, windows: [minute(c.DEV_RPM)] };
    case "arxiv":
      return {
        provider,
        windows: [minute(c.ARXIV_RPM)],
        concurrency: c.ARXIV_CONCURRENCY,
      };
    case "jina":
      return { provider, windows: [minute(c.JINA_RPM)] };
    default: {
      const unreachable: never = provider;
      throw new Error("Unknown provider " + String(unreachable));
    }
  }
}

/** Human-readable names for status pages and the fallback banner. */
export function serviceLabel(
  service: CappedProvider | EssentialService,
  c: GenerationConfig,
) {
  switch (service) {
    case "llm": {
      if (c.LLM_PROVIDER !== "openai-compatible")
        return "LLM (" + c.LLM_PROVIDER + ")";
      try {
        const host = new URL(c.OPENAI_COMPATIBLE_BASE_URL).hostname;
        if (host === "llm.wiro.ai") return "Wiro.ai LLM Gateway";
        return "LLM proxy (" + host + ")";
      } catch {
        return "LLM proxy";
      }
    }
    case "embeddings":
      return c.EMBEDDING_PROVIDER === "google"
        ? "Gemini embeddings"
        : "Embeddings (" + c.EMBEDDING_PROVIDER + ")";
    case "postgres":
      return "PostgreSQL";
    case "redis":
      return "Redis";
    case "youtube":
      return "YouTube Data API";
    case "firecrawl":
      return "Firecrawl";
    case "openalex":
      return "OpenAlex";
    case "stackexchange":
      return "Stack Exchange";
    case "github":
      return "GitHub";
    case "wikipedia":
      return "Wikipedia";
    case "dev":
      return "DEV.to";
    case "arxiv":
      return "arXiv";
    case "jina":
      return "Jina Reader";
    default: {
      const unreachable: never = service;
      return String(unreachable);
    }
  }
}
