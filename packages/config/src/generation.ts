import { z } from "zod";

const provider = z.enum([
  "openai",
  "anthropic",
  "google",
  "bedrock",
  "openai-compatible",
]);
const count = (fallback: number, max: number) =>
  z.coerce.number().int().min(1).max(max).default(fallback);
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
  LIMIT_COURSE_GENERATIONS_PER_DAY: count(3, 10000),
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
  FIRECRAWL_GLOBAL_CONCURRENCY: count(4, 4),
  FIRECRAWL_PER_KEY_RPM: count(10, 16),
  FIRECRAWL_PER_KEY_CONCURRENCY: count(2, 4),
  FIRECRAWL_PER_KEY_MONTHLY_CREDITS: count(50000, 50000),
  JINA_API_KEY: z.string().default(""),
  JINA_RPM: count(20, 1000),
  YOUTUBE_API_KEY: z.string().default(""),
  YOUTUBE_DAILY_QUOTA_UNITS: count(10000, 1000000),
  TRANSCRIPT_PROVIDER: z.enum(["builtin", "none"]).default("builtin"),
  TRANSCRIPT_RPM: count(10, 1000),
  GITHUB_TOKEN: z.string().default(""),
  OPENALEX_API_KEY: z.string().trim().default(""),
  STACKEXCHANGE_KEY: z.string().trim().default(""),
});
export function generationConfig() {
  return config.parse(process.env);
}
export type GenerationConfig = z.infer<typeof config>;
