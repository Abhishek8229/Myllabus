import { createHash } from "node:crypto";
import { generateText, Output, embedMany } from "ai";
import { z } from "zod";
import { generationConfig } from "@myllabus/config";
import type { CapUsage } from "@myllabus/config";
import { reserveUsage, settleUsage } from "@myllabus/db/ledger";
import {
  acquireProvider,
  backoffProvider,
  reportProviderError,
  reportProviderSuccess,
} from "@myllabus/queue";
import { languageModel, embeddingModel } from "./providers.ts";
import { modelError, ModelRequestError } from "./provider-error.ts";
export { ModelRequestError } from "./provider-error.ts";
import { tokenPrice } from "./pricing.ts";
export { BudgetExceeded, settleAbandonedUsage } from "@myllabus/db/ledger";
export { ProviderCapExceeded } from "@myllabus/queue";
export interface Context {
  generationJobId?: string;
  userId?: string;
}

/**
 * Runs one live model call inside the shared Redis caps: LLM_RPM and LLM_CONCURRENCY for the
 * language model, EMBEDDING_RPM, EMBEDDING_TPM and EMBEDDING_DAILY_REQUESTS for embeddings.
 * A provider 429 makes every process back off; other failures are recorded for the status
 * banner. Fixture mode never reaches this, so offline evals need no Redis.
 */
async function capped<T>(
  provider: "llm" | "embeddings",
  usage: CapUsage,
  run: () => Promise<T>,
) {
  const release = await acquireProvider(provider, usage);
  try {
    const result = await run();
    await reportProviderSuccess(provider).catch(() => undefined);
    return result;
  } catch (error) {
    const failure = modelError(error);
    if (failure instanceof ModelRequestError) {
      if (failure.status === 429)
        await backoffProvider(provider, failure.retryMs).catch(() => undefined);
      else if (failure.status >= 500 || [401, 403].includes(failure.status))
        await reportProviderError(provider, failure.status).catch(
          () => undefined,
        );
    } else if (error instanceof Error && error.name === "TimeoutError")
      await reportProviderError(provider, 504).catch(() => undefined);
    throw error;
  } finally {
    await release();
  }
}
const limits = {
  INTAKE_NORMALIZE: [1000, 300, 0.2],
  COURSE_PLAN: [4000, 6000, 0.2],
  SOURCE_RANK: [12000, 1500, 0.2],
  LESSON_QUIZ: [12000, 2000, 0.3],
  TUTOR_REPLY: [6000, 600, 0.4],
} as const;
export function boundedText(text: string, maxBytes: number) {
  const bytes = Buffer.from(text);
  if (bytes.length <= maxBytes) return text;
  let end = maxBytes;
  while (end > 0 && ((bytes[end] ?? 0) & 0xc0) === 0x80) end--;
  return bytes.subarray(0, end).toString("utf8");
}
export function rejectLinks(value: unknown) {
  if (
    /(?:https?:|[a-z][a-z\d+.-]*:\/\/|(?:mailto|javascript|data):|www\.|\]\(\s*[^\s)]|<a\s[^>]*href\s*=)/i.test(
      JSON.stringify(value),
    )
  )
    throw new Error("MODEL_OUTPUT_LINK");
}
export function generate<T>(
  operation: keyof typeof limits,
  schema: z.ZodType<T>,
  system: string,
  data: unknown,
  fixture: () => unknown,
  ctx: Context,
  promptVersion?: string,
): Promise<T>;
export function generate<T, R>(
  operation: keyof typeof limits,
  schema: z.ZodType<T>,
  system: string,
  data: unknown,
  fixture: () => unknown,
  ctx: Context,
  promptVersion: string,
  finalize: (output: T) => R,
): Promise<R>;
export async function generate<T, R>(
  operation: keyof typeof limits,
  schema: z.ZodType<T>,
  system: string,
  data: unknown,
  fixture: () => unknown,
  ctx: Context,
  promptVersion = "v1",
  finalize?: (output: T) => R,
) {
  const c = generationConfig();
  const [inputLimit, maxOut, temperature] = limits[operation];
  // Curriculum passes carry structured records. Never cut a capability or evidence ID mid-JSON.
  const input = JSON.stringify(data);
  const structured = promptVersion.startsWith("backward-");
  const bytes = Buffer.byteLength(input) + Buffer.byteLength(system) + 32;
  if (structured && bytes > 65000) throw new Error("CURRICULUM_CONTEXT_LIMIT");
  const maxIn = structured ? bytes : inputLimit;
  const model =
    c.GENERATION_MODE === "fixture"
      ? "fixture-v1"
      : operation === "COURSE_PLAN"
        ? c.LLM_MODEL_SMART
        : c.LLM_MODEL_FAST;
  const provider = c.GENERATION_MODE === "fixture" ? "fixture" : c.LLM_PROVIDER;
  const price = tokenPrice(c, provider, model);
  const prompt =
    "<data>" +
    boundedText(input, Math.max(0, maxIn - Buffer.byteLength(system) - 32)) +
    "</data>";
  const maxCost = Math.ceil(maxIn * price.input + maxOut * price.output);
  const charge = await reserveUsage(
    { ...ctx, operation, provider, model, promptVersion },
    maxCost,
  );
  let cost = maxCost,
    inputTokens = 0,
    outputTokens = 0,
    succeeded = false,
    dispatched = c.GENERATION_MODE === "fixture";
  try {
    let output: unknown;
    if (c.GENERATION_MODE === "fixture") output = fixture();
    else {
      const result = await capped("llm", {}, () => {
        dispatched = true;
        return generateText({
          model: languageModel(c, model),
          instructions: system,
          prompt,
          temperature,
          maxOutputTokens: maxOut,
          maxRetries: 0,
          abortSignal: AbortSignal.timeout(60000),
          output: Output.object({ schema }),
        });
      });
      inputTokens = result.usage.inputTokens ?? maxIn;
      outputTokens = result.usage.outputTokens ?? maxOut;
      cost = Math.ceil(inputTokens * price.input + outputTokens * price.output);
      output = result.output;
    }
    const parsed = schema.parse(output);
    rejectLinks(parsed);
    const result = finalize ? finalize(parsed) : parsed;
    succeeded = true;
    return result;
  } catch (error) {
    const failure = modelError(error);
    if (failure instanceof ModelRequestError && failure.status === 429)
      cost = 0;
    throw failure;
  } finally {
    // A call the caps never let through costs nothing.
    await settleUsage(
      charge,
      inputTokens,
      outputTokens,
      dispatched ? cost : 0,
      succeeded,
    );
  }
}
export function vectorModelName() {
  const c = generationConfig();
  return c.GENERATION_MODE === "fixture"
    ? "fixture/hash-v1"
    : c.EMBEDDING_PROVIDER + "/" + c.EMBEDDING_MODEL;
}
/** The deterministic `fixture/hash-v1` embedding: a hashed bag of words. Pure and offline. */
export function fixtureEmbedding(value: string) {
  const vector = Array.from({ length: 1024 }, () => 0);
  for (const word of value.toLowerCase().match(/[\p{L}\d]+/gu) ?? ["blank"]) {
    const i = createHash("sha256").update(word).digest().readUInt16LE() % 1024;
    vector[i] = (vector[i] ?? 0) + 1;
  }
  return vector;
}
export async function embedTexts(texts: string[], ctx: Context) {
  const c = generationConfig();
  const values = z
    .array(z.string().min(1))
    .min(1)
    .max(96)
    .parse(texts)
    .map((text) => boundedText(text, 8000));
  const provider =
    c.GENERATION_MODE === "fixture" ? "fixture" : c.EMBEDDING_PROVIDER;
  const model = vectorModelName();
  const price = tokenPrice(c, provider, c.EMBEDDING_MODEL);
  const tokenLimit = values.reduce(
    (sum, value) => sum + Buffer.byteLength(value),
    0,
  );
  const maximum = Math.ceil(tokenLimit * price.input);
  const charge = await reserveUsage(
    { ...ctx, operation: "EMBEDDING", provider, model, promptVersion: "v1" },
    maximum,
  );
  let tokens = 0,
    cost = maximum,
    ok = false,
    dispatched = c.GENERATION_MODE === "fixture";
  try {
    let vectors: number[][];
    if (c.GENERATION_MODE === "fixture") {
      vectors = values.map(fixtureEmbedding);
    } else {
      // About four bytes per token; the TPM window is charged with this estimate.
      const estimate = Math.ceil(tokenLimit / 4);
      const response = await capped("embeddings", { tokens: estimate }, () => {
        dispatched = true;
        return embedMany({
          model: embeddingModel(c),
          values,
          maxParallelCalls: 1,
          maxRetries: 0,
          abortSignal: AbortSignal.timeout(30000),
          dimensions: 1024,
        });
      });
      tokens = Number.isFinite(response.usage.tokens)
        ? response.usage.tokens
        : tokenLimit;
      cost = Math.ceil(tokens * price.input);
      vectors = response.embeddings;
    }
    const parsed = z
      .array(z.array(z.number()).length(1024))
      .length(values.length)
      .parse(vectors);
    ok = true;
    return parsed;
  } catch (error) {
    const failure = modelError(error);
    if (failure instanceof ModelRequestError && failure.status === 429)
      cost = 0;
    throw failure;
  } finally {
    await settleUsage(charge, tokens, 0, dispatched ? cost : 0, ok);
  }
}
export async function embedText(value: string, ctx: Context) {
  const [embedding] = await embedTexts([value], ctx);
  if (!embedding) throw new Error("MISSING_EMBEDDING");
  return embedding;
}
export async function providerRequest<T>(
  provider: string,
  cost: number,
  ctx: Context,
  call: () => Promise<T>,
  admit?: () => Promise<void>,
) {
  const maximum = generationConfig().GENERATION_MODE === "fixture" ? 0 : cost;
  const charge = await reserveUsage(
    { ...ctx, operation: "PROVIDER_REQUEST", provider, model: "api" },
    maximum,
  );
  let ok = false;
  let dispatched = false;
  try {
    await admit?.();
    dispatched = true;
    const result = await call();
    ok = true;
    return result;
  } finally {
    await settleUsage(charge, 0, 0, dispatched ? maximum : 0, ok);
  }
}

/** Meter a live operator probe even when the application runs in fixture mode. */
export async function modelHealthProbe<T extends { passed: boolean }>(
  provider: string,
  model: string,
  outputTokenLimit: number,
  probe: () => Promise<T>,
) {
  const price = tokenPrice(
    { ...generationConfig(), GENERATION_MODE: "live" },
    provider,
    model,
  );
  // The probes use a single fixed, short message and no tools or system prompt.
  const maximum = Math.ceil(64 * price.input + outputTokenLimit * price.output);
  const charge = await reserveUsage(
    { operation: "PROVIDER_REQUEST", provider, model },
    maximum,
  );
  let succeeded = false;
  try {
    const result = await probe();
    succeeded = result.passed;
    return result;
  } finally {
    await settleUsage(charge, 0, 0, maximum, succeeded);
  }
}
