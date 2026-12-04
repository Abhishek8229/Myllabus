import type { GenerationConfig } from "@myllabus/config";
import { z } from "zod";

export interface CheckResult {
  passed: boolean;
  status?: number;
  quota?: string;
  detail?: string;
}

interface Check {
  label: string;
  run?: () => Promise<CheckResult>;
}

const userAgent = "Myllabus/0.1 (https://github.com/Abhishek8229/Myllabus)";
const bearer = (key: string) => ({ Authorization: "Bearer " + key });
const timeoutMs = 10000;
const quotaHeaders = [
  ["x-ratelimit-remaining", "remaining"],
  ["ratelimit-remaining", "remaining"],
  ["x-ratelimit-remaining-requests", "requests"],
  ["x-ratelimit-remaining-tokens", "tokens"],
  ["x-ratelimit-remaining-credits", "credits"],
] as const;

function headerQuota(headers: Headers) {
  const values = new Map<string, string>();
  for (const [header, label] of quotaHeaders) {
    const value = headers.get(header);
    // Print only counts. A proxy or provider can return arbitrary header text.
    if (value && /^\d{1,12}(?:\.\d{1,8})?$/.test(value))
      values.set(label, value);
  }
  return [...values].map(([label, value]) => label + "=" + value);
}

export async function httpProbe(
  url: string | URL,
  inspect: (data: unknown) => CheckResult,
  init: RequestInit = {},
  format: "json" | "text" = "json",
): Promise<CheckResult> {
  let response: Response;
  try {
    const headers = new Headers(init.headers);
    headers.set("User-Agent", userAgent);
    response = await fetch(url, {
      ...init,
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    return {
      passed: false,
      detail:
        error instanceof Error && error.name === "TimeoutError"
          ? "Request timed out"
          : "Connection failed",
    };
  }
  const counts = headerQuota(response.headers);
  try {
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return {
        passed: false,
        status: response.status,
        quota: counts.join(", "),
        detail: "HTTP request failed",
      };
    }
    const data: unknown =
      format === "json" ? await response.json() : await response.text();
    const result = inspect(data);
    if (result.quota) counts.push(result.quota);
    return { ...result, status: response.status, quota: counts.join(", ") };
  } catch {
    return {
      passed: false,
      status: response.status,
      quota: counts.join(", "),
      detail: "Invalid provider response",
    };
  }
}

function matches(schema: z.ZodType, detail = "Unexpected provider response") {
  return (data: unknown): CheckResult =>
    schema.safeParse(data).success
      ? { passed: true }
      : { passed: false, detail };
}

function endpoint(base: string, route: string) {
  const url = URL.parse(base);
  // Local OpenAI-compatible servers and self-hosted Firecrawl can use HTTP.
  if (
    !url ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      ))
  )
    return undefined;
  url.pathname = url.pathname.replace(/\/+$/, "") + route;
  return url;
}

const invalidEndpoint = {
  passed: false,
  detail: "Missing or invalid API base URL",
};

function post(keyHeaders: Record<string, string>, data: unknown) {
  return {
    method: "POST",
    headers: { ...keyHeaders, "Content-Type": "application/json" },
    body: JSON.stringify(data),
  };
}

async function metered(
  provider: string,
  model: string,
  maxOutputTokens: number,
  run: () => Promise<CheckResult>,
) {
  try {
    const { modelHealthProbe } = await import("@myllabus/ai");
    return await modelHealthProbe(provider, model, maxOutputTokens, run);
  } catch (error) {
    // SDK and database error messages can include credentials or connection URLs.
    const detail =
      error instanceof Error && error.message === "MODEL_PRICE_REQUIRED"
        ? "Missing model price"
        : error instanceof Error && error.message === "BUDGET_DAILY"
          ? "Daily budget exhausted"
          : "Usage ledger unavailable";
    return { passed: false, detail };
  }
}

function modelChecks(config: GenerationConfig): Check[] {
  const url = endpoint(config.OPENAI_COMPATIBLE_BASE_URL, "/chat/completions");
  const key = config.OPENAI_COMPATIBLE_API_KEY.trim();
  const fast = config.LLM_MODEL_FAST.trim();
  const smart = config.LLM_MODEL_SMART.trim();
  const roles =
    fast && fast === smart
      ? [{ label: "OpenAI-compatible fast / smart", model: fast }]
      : [
          { label: "OpenAI-compatible fast", model: fast },
          { label: "OpenAI-compatible smart", model: smart },
        ];
  const chatResult = matches(
    z.object({
      error: z.undefined().optional(),
      choices: z
        .array(
          z.object({ message: z.object({ role: z.literal("assistant") }) }),
        )
        .length(1),
    }),
  );
  const maxTokens = 1;
  return roles.map(({ label, model }) =>
    key
      ? {
          label,
          run: async () => {
            if (!url) return invalidEndpoint;
            if (!model) return { passed: false, detail: "Missing model name" };
            return metered("openai-compatible", model, maxTokens, () =>
              httpProbe(
                url,
                chatResult,
                post(bearer(key), {
                  model,
                  messages: [{ role: "user", content: "Say OK." }],
                  max_tokens: maxTokens,
                }),
              ),
            );
          },
        }
      : { label },
  );
}

function keyed(
  label: string,
  key: string,
  run: (key: string) => Promise<CheckResult>,
): Check {
  const value = key.trim();
  return value ? { label, run: () => run(value) } : { label };
}

const oneItem = (item: z.ZodType) =>
  z.object({
    error: z.undefined().optional(),
    items: z.array(item).length(1),
  });

const firecrawlQuota = z.object({
  success: z.literal(true),
  data: z.object({ remainingCredits: z.number().nonnegative() }),
});
const stackQuota = oneItem(
  z.object({ question_id: z.literal(11227809) }),
).extend({
  error_id: z.undefined().optional(),
  quota_remaining: z.number().int().nonnegative(),
});

export function apiChecks(config: GenerationConfig): Check[] {
  const geminiModel = "gemini-embedding-001";
  const firecrawlUrl = endpoint(
    config.FIRECRAWL_API_URL,
    "/v2/team/credit-usage",
  );
  return [
    ...modelChecks(config),
    keyed("Gemini embedding", config.GOOGLE_GENERATIVE_AI_API_KEY, (key) =>
      metered("google", geminiModel, 0, () =>
        httpProbe(
          "https://generativelanguage.googleapis.com/v1beta/models/" +
            geminiModel +
            ":embedContent",
          matches(
            z.object({
              embedding: z.object({ values: z.array(z.number()).length(1024) }),
            }),
            "Expected 1024 embedding values",
          ),
          post(
            { "x-goog-api-key": key },
            {
              content: { parts: [{ text: "health" }] },
              outputDimensionality: 1024,
            },
          ),
        ),
      ),
    ),
    keyed("YouTube", config.YOUTUBE_API_KEY, (key) => {
      const id = "jNQXAC9IVRw";
      const url = new URL("https://www.googleapis.com/youtube/v3/videos");
      url.search = new URLSearchParams({
        id,
        key,
        part: "id",
        fields: "items(id)",
      }).toString();
      return httpProbe(url, matches(oneItem(z.object({ id: z.literal(id) }))));
    }),
    ...(config.FIRECRAWL_API_KEYS.length
      ? config.FIRECRAWL_API_KEYS.map((key, index) =>
          keyed("Firecrawl #" + String(index + 1), key, async (value) =>
            firecrawlUrl
              ? httpProbe(
                  firecrawlUrl,
                  (data) => {
                    const parsed = firecrawlQuota.safeParse(data);
                    return parsed.success
                      ? {
                          passed: true,
                          quota:
                            "credits=" +
                            String(parsed.data.data.remainingCredits),
                        }
                      : { passed: false, detail: "No credit usage returned" };
                  },
                  { headers: bearer(value) },
                )
              : invalidEndpoint,
          ),
        )
      : [{ label: "Firecrawl" }]),
    keyed("GitHub", config.GITHUB_TOKEN, (key) =>
      httpProbe(
        "https://api.github.com/rate_limit",
        matches(
          z.object({
            resources: z.object({
              core: z.object({
                // The anonymous limit is 60. Verify that GitHub recognized the token.
                limit: z.number().gt(60),
              }),
            }),
          }),
          "Authenticated quota missing",
        ),
        { headers: { ...bearer(key), Accept: "application/vnd.github+json" } },
      ),
    ),
    keyed("OpenAlex", config.OPENALEX_API_KEY, (key) =>
      httpProbe(
        "https://api.openalex.org/works/W2741809807?select=id",
        matches(
          z.object({ id: z.literal("https://openalex.org/W2741809807") }),
        ),
        { headers: bearer(key) },
      ),
    ),
    keyed("Stack Exchange", config.STACKEXCHANGE_KEY, (key) => {
      const url = new URL(
        "https://api.stackexchange.com/2.3/questions/11227809",
      );
      url.search = new URLSearchParams({
        site: "stackoverflow",
        key,
      }).toString();
      return httpProbe(url, (data) => {
        const parsed = stackQuota.safeParse(data);
        return parsed.success
          ? {
              passed: true,
              quota: "remaining=" + String(parsed.data.quota_remaining),
            }
          : { passed: false, detail: "Question or quota missing" };
      });
    }),
    {
      label: "DEV.to",
      run: () =>
        httpProbe(
          "https://dev.to/api/articles?tag=javascript&per_page=1",
          matches(
            z.array(z.object({ id: z.number().int().positive() })).length(1),
          ),
        ),
    },
    {
      label: "arXiv",
      run: () =>
        httpProbe(
          "https://export.arxiv.org/api/query?id_list=1706.03762&max_results=1",
          matches(
            z
              .string()
              .regex(
                /<entry\b[\s\S]*?<id>\s*https?:\/\/arxiv\.org\/abs\/1706\.03762(?:v\d+)?\s*<\/id>/,
              ),
          ),
          { headers: { Accept: "application/atom+xml" } },
          "text",
        ),
    },
    {
      label: "Wikipedia",
      run: () =>
        httpProbe(
          "https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&titles=Wikipedia",
          matches(
            z.object({
              query: z.object({
                pages: z
                  .array(
                    z.object({
                      pageid: z.number().int().positive(),
                      title: z.literal("Wikipedia"),
                    }),
                  )
                  .length(1),
              }),
            }),
          ),
        ),
    },
  ];
}
