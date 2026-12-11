import { z } from "zod";

export const llmCallTimeoutMs = 90000;
export const supportedCourseLessonLimit = 100;

const provider = z.enum([
  "openai",
  "anthropic",
  "google",
  "bedrock",
  "openai-compatible",
]);
const count = (fallback: number, max: number) =>
  z.coerce.number().int().min(1).max(max).default(fallback);
const courseLessonLimitSchema = count(
  supportedCourseLessonLimit,
  supportedCourseLessonLimit,
);
const money = z.coerce.number().nonnegative().max(2000);
const config = z.object({
  GENERATION_MODE: z.enum(["live", "fixture"]).default("live"),
  LLM_PROVIDER: provider.default("openai"),
  EMBEDDING_PROVIDER: provider.exclude(["anthropic"]).default("openai"),
  LLM_MODEL_FAST: z.string().default(""),
  LLM_MODEL_SMART: z.string().default(""),
  EMBEDDING_MODEL: z.string().default("text-embedding-3-small"),
  EMBEDDING_DIMENSIONS: z.coerce
    .number()
    .refine((n) => n === 1024)
    .default(1024),
  OPENAI_API_KEY: z.string().default(""),
  ANTHROPIC_API_KEY: z.string().default(""),
  GOOGLE_GENERATIVE_AI_API_KEY: z.string().default(""),
  OPENAI_COMPATIBLE_API_KEY: z.string().default(""),
  OPENAI_COMPATIBLE_BASE_URL: z.string().default(""),
  AWS_REGION: z.string().default("us-east-1"),
  LLM_DAILY_BUDGET_USD: money.default(5),
  LLM_JOB_BUDGET_USD: money.default(0.25),
  MODEL_PRICES_JSON: z
    .string()
    .default("{}")
    .transform((s, ctx) => {
      try {
        return z
          .record(z.string(), z.object({ input: money, output: money }))
          .parse(JSON.parse(s));
      } catch {
        ctx.addIssue({ code: "custom", message: "Invalid model price table" });
        return z.NEVER;
      }
    }),
  FIRECRAWL_COST_MICRO_USD: z.coerce.number().int().nonnegative().default(1000),
  JINA_COST_MICRO_USD: z.coerce.number().int().nonnegative().default(1000),
  THEATER_MIN_MS: z.coerce.number().int().min(15000).default(15000),
  SEMANTIC_CACHE_MAX_DISTANCE: z.coerce.number().min(0).max(1).default(0.12),
  SOURCE_DEDUP_MAX_DISTANCE: z.coerce.number().min(0).max(1).default(0.05),
  PRIOR_KNOWLEDGE_SKIP_MAX_DISTANCE: z.coerce
    .number()
    .min(0)
    .max(1)
    .default(0.25),
  FIRECRAWL_API_KEYS: z
    .string()
    .default("")
    .transform((s) => [
      ...new Set(
        s
          .split(",")
          .map((k) => k.trim())
          .filter(Boolean),
      ),
    ]),
  FIRECRAWL_API_URL: z.url().default("https://api.firecrawl.dev"),
  FIRECRAWL_GLOBAL_RPM: count(16, 16),
  FIRECRAWL_GLOBAL_CONCURRENCY: count(3, 4),
  FIRECRAWL_PER_KEY_RPM: count(8, 16),
  FIRECRAWL_PER_KEY_CONCURRENCY: count(2, 4),
  FIRECRAWL_PER_KEY_MONTHLY_CREDITS: count(50000, 50000),
  /** Credits across every key per UTC day. Searches cost 2 credits, scrapes 1. */
  FIRECRAWL_DAILY_CREDITS: count(2500, 1000000),
  JINA_API_KEY: z.string().default(""),
  JINA_RPM: count(20, 1000),
  YOUTUBE_API_KEY: z.string().default(""),
  /** Pacific-day quota units: search.list costs 100, videos.list costs 1 for up to 50 IDs. */
  YOUTUBE_DAILY_QUOTA_UNITS: count(8500, 1000000),
  YOUTUBE_DAILY_SEARCHES: count(85, 10000),
  /** search.list maxResults for the one module-level search. */
  YOUTUBE_MODULE_RESULTS: count(50, 50),
  /** search.list maxResults for a targeted topic backup search. */
  YOUTUBE_TOPIC_RESULTS: count(10, 50),
  /** Videos below this public view count are treated as low-quality clips. */
  YOUTUBE_MIN_VIEWS: z.coerce.number().int().min(0).default(1000),
  TRANSCRIPT_PROVIDER: z.enum(["builtin", "none"]).default("builtin"),
  TRANSCRIPT_RPM: count(10, 1000),
  GITHUB_TOKEN: z.string().default(""),
  GITHUB_RPM: count(24, 5000),
  GITHUB_HOURLY_REQUESTS: count(4000, 5000),
  GITHUB_DAILY_REQUESTS: count(50000, 120000),
  OPENALEX_API_KEY: z.string().trim().default(""),
  OPENALEX_RPM: count(50, 3000),
  OPENALEX_DAILY_SEARCHES: count(850, 1000000),
  /** Spend per UTC day, read from the X-RateLimit-Credits-Used response header. */
  OPENALEX_DAILY_BUDGET_USD: money.default(0.85),
  STACKEXCHANGE_KEY: z.string().trim().default(""),
  STACKEXCHANGE_RPM: count(60, 1800),
  STACKEXCHANGE_DAILY_REQUESTS: count(8500, 10000),
  WIKIPEDIA_RPM: count(120, 6000),
  WIKIPEDIA_CONCURRENCY: count(2, 16),
  DEV_RPM: count(30, 600),
  ARXIV_RPM: count(18, 60),
  ARXIV_CONCURRENCY: count(1, 4),
  EMBEDDING_RPM: count(60, 10000),
  EMBEDDING_TPM: count(24000, 10000000),
  EMBEDDING_DAILY_REQUESTS: count(850, 1000000),
  LLM_RPM: count(20, 10000),
  LLM_CONCURRENCY: count(2, 64),
  /** Longest in-process wait for a per-minute, per-hour or concurrency window to open. */
  PROVIDER_WAIT_MS: z.coerce.number().int().min(0).max(120000).default(15000),
  /** One build session. When it ends, the build pauses before the next unbuilt topic. */
  GENERATION_SESSION_MS: z.coerce
    .number()
    .int()
    .min(1)
    .max(86400000)
    .default(1200000),
  /** Delay after a pause before "Resume Course Build" unlocks. */
  BUILD_RESUME_DELAY_MS: z.coerce
    .number()
    .int()
    .min(1)
    .max(604800000)
    .default(86400000),
  MAX_COURSE_LESSONS: courseLessonLimitSchema,
  /** Worker quiz generation is paused unless this is "true". Quiz tables are kept. */
  QUIZ_GENERATION_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  /** Queued builds started per maintenance tick once quotas allow. */
  BUILD_QUEUE_DISPATCH_PER_TICK: count(1, 50),
});
export function generationConfig() {
  return config.parse(process.env);
}
export function courseLessonLimit() {
  return courseLessonLimitSchema.parse(process.env["MAX_COURSE_LESSONS"]);
}
export type GenerationConfig = z.infer<typeof config>;
