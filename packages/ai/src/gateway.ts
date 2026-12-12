import { createHash } from "node:crypto";
import { generateText, NoObjectGeneratedError, Output, embedMany } from "ai";
import { z } from "zod";
import {
  generationConfig,
  llmCallTimeoutMs,
  withDependency,
} from "@myllabus/config";
import type { CapUsage } from "@myllabus/config";
import { reserveUsage, settleUsage } from "@myllabus/db/ledger";
import {
  acquireProvider,
  backoffProvider,
  reportProviderError,
  reportProviderSuccess,
} from "@myllabus/queue";
import {
  languageModel,
  embeddingModel,
  structuredOutputProviderOptions,
} from "./providers.ts";
import {
  modelError,
  ModelOutputTruncated,
  ModelRequestError,
  providerNote,
} from "./provider-error.ts";
export {
  ModelOutputTruncated,
  ModelRequestError,
  ModelTimeoutError,
} from "./provider-error.ts";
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
    const result = await withDependency(provider, () =>
      run().catch((error: unknown) => {
        throw modelError(error);
      }),
    );
    await reportProviderSuccess(provider).catch(() => undefined);
    return result;
  } catch (error) {
    const note = providerNote(modelError(error));
    if (note?.kind === "backoff")
      await backoffProvider(provider, note.retryMs).catch(() => undefined);
    else if (note?.kind === "error")
      await reportProviderError(provider, note.status).catch(() => undefined);
    throw error;
  } finally {
    await release();
  }
}
// Input limits are bytes and include the system prompt. INTAKE_NORMALIZE must fit the
// input-guard.v1 prompt (1,342 bytes) plus a 200-character topic even when every character is
// escaped, or the classifier sees an empty topic.
const limits = {
  INTAKE_NORMALIZE: [2500, 300, 0.2],
  COURSE_PLAN: [4000, 6000, 0.2],
  SOURCE_RANK: [12000, 1500, 0.2],
  LESSON_QUIZ: [12000, 2000, 0.3],
  TUTOR_REPLY: [6000, 600, 0.4],
} as const;
/** Whole-input bound for structured curriculum passes (AGENTS.md section 10). */
export const curriculumInputLimitBytes = 65000;
/** Per-call bounds: a model call or an embedding batch is aborted after this long. */
export { llmCallTimeoutMs } from "@myllabus/config";
export const embeddingCallTimeoutMs = 30000;
/**
 * Runs a provider call with a hard deadline. The call gets an abort signal, and the returned
 * promise rejects with a TimeoutError at the deadline even if the SDK never settles. Two Wiro
 * calls in request 01a24d1e ignored their abort signal and held their LLM slots until the lease
 * expired; with this race the gateway releases the slot on time.
 */
export function withDeadline<T>(
  ms: number,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = Object.assign(new Error("MODEL_TIMEOUT"), {
        name: "TimeoutError",
      });
      controller.abort(error);
      reject(error);
    }, ms);
  });
  return Promise.race([run(controller.signal), deadline]).finally(() => {
    clearTimeout(timer);
  });
}
/** A curriculum pass whose input cannot fit the bound. Retrying the same input never helps. */
export class CurriculumContextLimit extends Error {
  readonly bytes: number;
  constructor(bytes: number) {
    super("CURRICULUM_CONTEXT_LIMIT");
    this.bytes = bytes;
  }
}
/** Bytes a structured curriculum pass counts against `curriculumInputLimitBytes`. */
export function curriculumInputBytes(system: string, data: unknown) {
  return Buffer.byteLength(dataBlock(data)) + Buffer.byteLength(system) + 32;
}
/** The whole-prompt byte budget for an operation, system prompt included. */
export function inputLimitBytes(operation: keyof typeof limits) {
  return limits[operation][0];
}
export function boundedText(text: string, maxBytes: number) {
  const bytes = Buffer.from(text);
  if (bytes.length <= maxBytes) return text;
  let end = maxBytes;
  while (end > 0 && ((bytes[end] ?? 0) & 0xc0) === 0x80) end--;
  return bytes.subarray(0, end).toString("utf8");
}
/**
 * A structured-output schema plus a repair step for near-miss answers. The model is sent the
 * strict schema unchanged. When its answer is valid JSON that fails the schema, `salvage`
 * reshapes the parsed value and the strict schema validates the result.
 */
export interface LenientSchema<T> {
  schema: z.ZodType<T>;
  salvage: (value: unknown) => unknown;
}
export type OutputSchema<T> = z.ZodType<T> | LenientSchema<T>;
/**
 * The body of the first ``` fence, without an optional `json` tag or leading whitespace: what
 * /```(?:json)?\s*([\s\S]*?)```/i captures. Found with indexOf, because that expression
 * backtracks quadratically on a long unclosed fence (CodeQL js/polynomial-redos).
 */
function fencedBody(text: string) {
  const open = text.indexOf("```");
  if (open === -1) return undefined;
  let start = open + 3;
  if (/^json$/i.test(text.slice(start, start + 4))) start += 4;
  const close = text.indexOf("```", start);
  return close === -1 ? undefined : text.slice(start, close).trimStart();
}
/**
 * The JSON value in a model answer: the whole text, else a fenced code block, else the span
 * from the first `{` to the last `}`. Undefined when none of them parses.
 */
export function jsonFromText(text: string): unknown {
  const fenced = fencedBody(text);
  const braces = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  for (const candidate of [text, fenced, braces]) {
    if (!candidate?.trim()) continue;
    try {
      const value: unknown = JSON.parse(candidate);
      return value;
    } catch {
      // Try the next candidate.
    }
  }
  return undefined;
}
/**
 * The answer of a call the AI SDK rejected as off-schema or unparseable (finish reason other
 * than "length"; truncations never reach this). Wrapped JSON is unwrapped, `salvage` runs when
 * given, and the strict schema decides. A remaining violation throws a ZodError, whose issue
 * paths the worker logs; text with no JSON at all rethrows the SDK error.
 */
export function recoveredAnswer<T>(
  error: NoObjectGeneratedError,
  schema: z.ZodType<T>,
  salvage?: (value: unknown) => unknown,
) {
  const value = error.text === undefined ? undefined : jsonFromText(error.text);
  if (value === undefined) throw error;
  return schema.parse(salvage ? salvage(value) : value);
}
// Link syntax in model output: URL schemes, mailto/javascript/data, "www." and Markdown links.
// A scheme is a letter followed by [a-z\d+.-]* before "://"; `[a-z][\d+.-]*` matches the same
// strings (the run before "://" ends in its last letter) without rescanning long letter runs
// (CodeQL js/polynomial-redos).
const linkSyntax =
  /(?:https?:|[a-z][\d+.-]*:\/\/|(?:mailto|javascript|data):|www\.|\]\(\s*[^\s)])/i;
/**
 * Whether `text` contains an HTML anchor with an href, as /<a\s[^>]*href\s*=/i matches it. That
 * expression rescans the rest of the text from every "<a "; checking each ">"-free segment from
 * its first "<a " gives the same answer in linear time.
 */
function hasAnchorHref(text: string) {
  return text.split(">").some((segment) => {
    const open = /<a\s/i.exec(segment);
    return open !== null && /href\s*=/i.test(segment.slice(open.index + 3));
  });
}
/** JSON.stringify with its runtime result type: undefined for undefined, functions and symbols. */
const toJson = (value: unknown): string | undefined => JSON.stringify(value);
export function rejectLinks(value: unknown) {
  // JSON.stringify returns undefined for undefined, though its declared type is string; the old
  // RegExp#test read that as the text "undefined".
  const text = toJson(value) ?? "undefined";
  if (linkSyntax.test(text) || hasAnchorHref(text))
    throw new Error("MODEL_OUTPUT_LINK");
}
export function generate<T>(
  operation: keyof typeof limits,
  schema: OutputSchema<T>,
  system: string,
  data: unknown,
  fixture: () => unknown,
  ctx: Context,
  promptVersion?: string,
): Promise<T>;
export function generate<T, R>(
  operation: keyof typeof limits,
  schema: OutputSchema<T>,
  system: string,
  data: unknown,
  fixture: () => unknown,
  ctx: Context,
  promptVersion: string,
  finalize: (output: T) => R,
): Promise<R>;
export async function generate<T, R>(
  operation: keyof typeof limits,
  schema: OutputSchema<T>,
  system: string,
  data: unknown,
  fixture: () => unknown,
  ctx: Context,
  promptVersion = "v1",
  finalize?: (output: T) => R,
) {
  return run(
    operation,
    schema,
    system,
    data,
    [],
    fixture,
    ctx,
    promptVersion,
    finalize,
  );
}

/** Delimiters for text a learner typed. The prompt names these as data, never instructions. */
export type LearnerTag = "learner_message" | "learner_context";
export interface LearnerText {
  tag: LearnerTag;
  /** Which field the text came from, such as `steer_direction`. */
  name: string;
  text: string;
}

/**
 * Serialized `data` with every `<` and `>` escaped as JSON unicode escapes. The JSON stays valid
 * and readable, but no value (a source excerpt, a chat turn) can close `</data>` or open a tag.
 */
export function dataBlock(data: unknown) {
  return JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
}
/** Learner text as character data: it cannot close its own tag or forge another. */
export function escapeLearnerText(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
/**
 * The model prompt: learner sections first, each within the remaining byte budget, then the
 * data block in whatever budget is left. Field names are fixed identifiers, never learner text.
 */
export function buildPrompt(
  data: unknown,
  learner: readonly LearnerText[],
  budgetBytes: number,
) {
  let remaining = Math.max(0, budgetBytes);
  const sections = learner.map(({ tag, name, text }) => {
    if (!/^[a-z_]{1,40}$/.test(name)) throw new Error("INVALID_LEARNER_FIELD");
    const open = `<${tag} name="${name}">`,
      close = `</${tag}>`;
    const body = boundedText(
      escapeLearnerText(text),
      Math.max(0, remaining - open.length - close.length),
    ).replace(/&[a-z]*$/, "");
    remaining -= open.length + close.length + Buffer.byteLength(body);
    return open + body + close;
  });
  return (
    sections.join("") +
    "<data>" +
    boundedText(dataBlock(data), Math.max(0, remaining)) +
    "</data>"
  );
}

/** Like `generate`, with learner-typed text isolated in `<learner_message>` and `<learner_context>`. */
export function generateWithLearner<T>(
  operation: keyof typeof limits,
  schema: z.ZodType<T>,
  system: string,
  input: { data: unknown; learner: readonly LearnerText[] },
  fixture: () => unknown,
  ctx: Context,
  promptVersion: string,
): Promise<T> {
  return run<T, T>(
    operation,
    schema,
    system,
    input.data,
    input.learner,
    fixture,
    ctx,
    promptVersion,
  );
}

/**
 * The structured answer of a finished call. The AI SDK throws `NoOutputGeneratedError` from
 * `output` when the model wrote no answer text. At finish reason "length" that means the output
 * cap was spent before the answer began (Wiro counts reasoning against it), so it is reported
 * as a truncation rather than as an unknown failure.
 */
export function structuredAnswer(result: {
  readonly output: unknown;
  readonly finishReason: string;
}) {
  try {
    return result.output;
  } catch (error) {
    if (result.finishReason === "length") throw new ModelOutputTruncated();
    throw error;
  }
}

async function run<T, R>(
  operation: keyof typeof limits,
  schema: OutputSchema<T>,
  system: string,
  data: unknown,
  learner: readonly LearnerText[],
  fixture: () => unknown,
  ctx: Context,
  promptVersion: string,
  finalize?: (output: T) => R,
) {
  const c = generationConfig();
  const { schema: strict, salvage } =
    schema instanceof z.ZodType ? { schema, salvage: undefined } : schema;
  const [inputLimit, maxOut, temperature] = limits[operation];
  // Curriculum passes carry structured records. Never cut a capability or evidence ID mid-JSON.
  const structured = promptVersion.startsWith("backward-");
  const bytes = curriculumInputBytes(system, data);
  if (structured && bytes > curriculumInputLimitBytes)
    throw new CurriculumContextLimit(bytes);
  const maxIn = structured ? bytes : inputLimit;
  const model =
    c.GENERATION_MODE === "fixture"
      ? "fixture-v1"
      : operation === "COURSE_PLAN"
        ? c.LLM_MODEL_SMART
        : c.LLM_MODEL_FAST;
  const provider = c.GENERATION_MODE === "fixture" ? "fixture" : c.LLM_PROVIDER;
  const price = await withDependency("llm", () =>
    tokenPrice(c, provider, model),
  );
  const prompt = buildPrompt(
    data,
    learner,
    maxIn - Buffer.byteLength(system) - 32,
  );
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
      const providerOptions = structuredOutputProviderOptions(c, model);
      // An off-schema or wrapped answer still arrives with its text and usage, so it is
      // recovered and metered here instead of failing the job attempt.
      const call = await capped("llm", {}, () => {
        dispatched = true;
        return withDeadline(llmCallTimeoutMs, (abortSignal) =>
          generateText({
            model: languageModel(c, model),
            instructions: system,
            prompt,
            temperature,
            maxOutputTokens: maxOut,
            ...(providerOptions ? { providerOptions } : {}),
            maxRetries: 0,
            abortSignal,
            output: Output.object({ schema: strict }),
          }),
        );
      }).catch((error: unknown) => {
        if (NoObjectGeneratedError.isInstance(error)) return error;
        throw error;
      });
      inputTokens = call.usage?.inputTokens ?? maxIn;
      outputTokens = call.usage?.outputTokens ?? maxOut;
      cost = Math.ceil(inputTokens * price.input + outputTokens * price.output);
      output = await withDependency("llm", () =>
        NoObjectGeneratedError.isInstance(call)
          ? recoveredAnswer(call, strict, salvage)
          : structuredAnswer(call),
      );
    }
    const result = await withDependency("llm", () => {
      const parsed = strict.parse(output);
      rejectLinks(parsed);
      return finalize ? finalize(parsed) : parsed;
    });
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
  const price = await withDependency("embeddings", () =>
    tokenPrice(c, provider, c.EMBEDDING_MODEL),
  );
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
        return withDeadline(embeddingCallTimeoutMs, (abortSignal) =>
          embedMany({
            model: embeddingModel(c),
            values,
            maxParallelCalls: 1,
            maxRetries: 0,
            abortSignal,
            dimensions: 1024,
          }),
        );
      });
      tokens = Number.isFinite(response.usage.tokens)
        ? response.usage.tokens
        : tokenLimit;
      cost = Math.ceil(tokens * price.input);
      vectors = response.embeddings;
    }
    const parsed = await withDependency("embeddings", () =>
      z
        .array(z.array(z.number()).length(1024))
        .length(values.length)
        .parse(vectors),
    );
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
