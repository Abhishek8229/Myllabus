import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { bedrock } from "./providers/bedrock.ts";
import type { GenerationConfig } from "@myllabus/config";
function compatible(c: GenerationConfig) {
  if (!c.OPENAI_COMPATIBLE_BASE_URL)
    throw new Error("OPENAI_COMPATIBLE_BASE_URL required");
  return createOpenAICompatible({
    name: "compatible",
    baseURL: c.OPENAI_COMPATIBLE_BASE_URL,
    apiKey: c.OPENAI_COMPATIBLE_API_KEY,
    supportsStructuredOutputs: true,
  });
}

/**
 * Provider options for every gateway call. Wiro counts DeepSeek V4.1 Flash reasoning against
 * `max_tokens`, and the output caps in AGENTS.md section 10 are sized for the JSON answer alone:
 * with reasoning on, a COURSE_PLAN design pass spent all 6,000 tokens thinking and returned no
 * answer. Every gateway call asks for structured output, so reasoning is off for all of them.
 */
export function structuredOutputProviderOptions(
  c: GenerationConfig,
  model: string,
) {
  if (
    c.LLM_PROVIDER === "openai-compatible" &&
    URL.parse(c.OPENAI_COMPATIBLE_BASE_URL)?.origin === "https://llm.wiro.ai" &&
    (model === "deepseek/v4-1-flash" || model === "deepseek/v4-1-flash-economy")
  ) {
    return { compatible: { reasoning: { enabled: false } } };
  }
  return undefined;
}

export function languageModel(c: GenerationConfig, id: string) {
  const providers = {
    openai: () => createOpenAI({ apiKey: c.OPENAI_API_KEY })(id),
    anthropic: () => createAnthropic({ apiKey: c.ANTHROPIC_API_KEY })(id),
    google: () =>
      createGoogleGenerativeAI({ apiKey: c.GOOGLE_GENERATIVE_AI_API_KEY })(id),
    bedrock: () => bedrock(c)(id),
    "openai-compatible": () => compatible(c)(id),
  };
  return providers[c.LLM_PROVIDER]();
}
export function embeddingModel(c: GenerationConfig) {
  const id = c.EMBEDDING_MODEL;
  const providers = {
    openai: () => createOpenAI({ apiKey: c.OPENAI_API_KEY }).embeddingModel(id),
    google: () =>
      createGoogleGenerativeAI({
        apiKey: c.GOOGLE_GENERATIVE_AI_API_KEY,
      }).embeddingModel(id),
    bedrock: () => bedrock(c).embeddingModel(id),
    "openai-compatible": () => compatible(c).embeddingModel(id),
  };
  return providers[c.EMBEDDING_PROVIDER]();
}
