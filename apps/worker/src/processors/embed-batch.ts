import { z } from "zod";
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
