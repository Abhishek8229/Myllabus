import { z } from "zod";
import { generationConfig } from "@myllabus/config";
import { boundedText, embedTexts, vectorModelName } from "@myllabus/ai";
import { digest } from "@myllabus/ingest";
import { getRedis } from "@myllabus/queue";
import type { VerifiedSource } from "./sources.ts";

export function sourceChunks(text: string) {
  const chunks: string[] = [];
  for (let rest = text.trim(); rest;) {
    let chunk = boundedText(rest, 3200);
    if (chunk.length < rest.length) {
      const boundary = Math.max(
        chunk.lastIndexOf("\n"),
        chunk.lastIndexOf(" "),
      );
      if (boundary > chunk.length / 2) chunk = chunk.slice(0, boundary);
    }
    chunks.push(chunk);
    rest = rest.slice(chunk.length).trimStart();
  }
  return chunks;
}
const vector = z.array(z.number()).length(1024);
const key = (text: string) =>
  "chunk-embedding:v1:" + digest(vectorModelName() + "|" + text);
export async function embedChunks(
  source: VerifiedSource,
  generationId: string,
) {
  const texts = [...new Set(sourceChunks(source.contentMarkdown))];
  const redis = getRedis();
  const cached = await redis.mget(...texts.map(key));
  const missing = texts.filter((_, i) => !cached[i]);
  for (let offset = 0; offset < missing.length; offset += 96) {
    const batch = missing.slice(offset, offset + 96);
    const embeddings = await embedTexts(batch, {
      generationJobId: generationId,
    });
    const write = redis.multi();
    for (const [index, text] of batch.entries())
      write.set(key(text), JSON.stringify(embeddings[index]), "EX", 30 * 86400);
    const result = await write.exec();
    if (!result || result.some(([error]) => error))
      throw new Error("EMBEDDING_CACHE_UNAVAILABLE");
  }
}
export async function readChunkVectors(source: VerifiedSource) {
  const texts = sourceChunks(source.contentMarkdown);
  const values = await getRedis().mget(...texts.map(key));
  return texts.map((text, i) => ({
    text,
    vector: vector.parse(JSON.parse(values[i] ?? "null")),
  }));
}

const tokens = (text: string) => Math.ceil(Buffer.byteLength(text) / 4);

/**
 * One batched embedding call per lesson: the lesson text (title and objectives) plus the primary
 * source's chunks. Chunks are kept while the batch fits inside the embeddings TPM window and the
 * 96-input batch limit; the full source text still backs the reader, notes and summary.
 */
export async function embedLesson(
  lessonText: string,
  source: VerifiedSource,
  generationId: string,
) {
  const budget = Math.floor(generationConfig().EMBEDDING_TPM * 0.9);
  const chunks: string[] = [];
  let used = tokens(lessonText);
  for (const chunk of [...new Set(sourceChunks(source.contentMarkdown))]) {
    if (chunks.length >= 95) break;
    if (chunks.length && used + tokens(chunk) > budget) break;
    chunks.push(chunk);
    used += tokens(chunk);
  }
  const texts = [lessonText, ...chunks.filter((c) => c !== lessonText)];
  const redis = getRedis();
  const cached = await redis.mget(...texts.map(key));
  const missing = texts.filter((_, i) => !cached[i]);
  const fresh = new Map<string, number[]>();
  if (missing.length) {
    const embeddings = await embedTexts(missing, {
      generationJobId: generationId,
    });
    const write = redis.multi();
    for (const [index, text] of missing.entries()) {
      const values = vector.parse(embeddings[index]);
      fresh.set(text, values);
      write.set(key(text), JSON.stringify(values), "EX", 30 * 86400);
    }
    const result = await write.exec();
    if (!result || result.some(([error]) => error))
      throw new Error("EMBEDDING_CACHE_UNAVAILABLE");
  }
  const lookup = (text: string) => {
    const i = texts.indexOf(text);
    return fresh.get(text) ?? vector.parse(JSON.parse(cached[i] ?? "null"));
  };
  return {
    embedding: lookup(lessonText),
    chunks: chunks.map((text) => ({ text, vector: lookup(text) })),
  };
}
