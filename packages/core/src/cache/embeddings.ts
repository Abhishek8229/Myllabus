import { createHash } from "node:crypto";
import { z } from "zod";
import { embedText, embedTexts, vectorModelName } from "@myllabus/ai";
import type { Context } from "@myllabus/ai";
import { cachedValue, getRedis } from "@myllabus/queue";

// Embeddings are cached by text and model for 30 days (AGENTS.md section 10).
const ttlSeconds = 2592000;
const vector = z.array(z.number()).length(1024);
const hash = (v: string) => createHash("sha256").update(v).digest("hex");
const key = (value: string) =>
  "embedding:" + hash(vectorModelName() + "|" + value);

export async function cachedEmbedding(value: string, ctx: Context) {
  return cachedValue(key(value), vector, ttlSeconds, () =>
    embedText(value, ctx),
  );
}

/** Cached vectors only, with null for each value that has none. Never calls a provider. */
export async function peekEmbeddings(values: readonly string[]) {
  if (!values.length) return [];
  const stored = await getRedis().mget(...values.map(key));
  return stored.map((s) => (s === null ? null : vector.parse(JSON.parse(s))));
}

/** Vectors for every value; the missing ones are embedded together in one batch call. */
export async function cachedEmbeddings(
  values: readonly string[],
  ctx: Context,
) {
  const found = await peekEmbeddings(values);
  const missing = values.filter((_, i) => !found[i]);
  if (missing.length) {
    const fresh = await embedTexts(missing, ctx);
    const write = getRedis().multi();
    for (const [i, value] of missing.entries())
      write.set(key(value), JSON.stringify(fresh[i]), "EX", ttlSeconds);
    await write.exec();
    const byValue = new Map(missing.map((value, i) => [value, fresh[i]]));
    for (const [i, value] of values.entries())
      found[i] ??= byValue.get(value) ?? null;
  }
  return found.map((v) => {
    if (!v) throw new Error("MISSING_EMBEDDING");
    return v;
  });
}
