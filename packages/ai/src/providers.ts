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
