import type { GenerationConfig } from "@myllabus/config";
// USD per million tokens is numerically equal to micro-USD per token.
export function tokenPrice(
  c: GenerationConfig,
  provider: string,
  model: string,
) {
  if (c.GENERATION_MODE === "fixture") return { input: 0, output: 0 };
  const entry = c.MODEL_PRICES_JSON[provider + "/" + model];
  if (!entry) throw new Error("MODEL_PRICE_REQUIRED");
  return entry;
}
