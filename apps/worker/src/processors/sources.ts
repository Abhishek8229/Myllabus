import { generationConfig } from "@myllabus/config";
import { getDatabase, indexSource } from "@myllabus/db";
import { cachedEmbedding } from "@myllabus/core";
import { providerRequest, vectorModelName } from "@myllabus/ai";
import {
  Sources,
  contentIdentity,
  digest,
  fixtureTransport,
  candidateSchema,
  documentSchema,
  normalizeUrl,
} from "@myllabus/ingest";
import type { Candidate, SearchProvider } from "@myllabus/ingest";
import {
  acquireFirecrawl,
  releaseFirecrawl,
  takeUnits,
  getRedis,
} from "@myllabus/queue";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { ProviderBusy } from "@myllabus/ingest";

import type { request } from "@myllabus/ingest";
export type Transport = typeof request;
function sources(generationJobId: string, transport?: Transport) {
  const c = generationConfig();
  return new Sources(
    c,
    {
      acquire: acquireFirecrawl,
      release: releaseFirecrawl,
      units: takeUnits,
      paid: (name, cost, run, admit) =>
        providerRequest(name, cost, { generationJobId }, run, admit),
    },
    transport ??
      (c.GENERATION_MODE === "fixture" ? fixtureTransport : undefined),
  );
}
export const providers = [
  "YOUTUBE_SEARCH",
  "GITHUB_SEARCH",
  "FIRECRAWL_SEARCH",
] as const;
const ttl = 86400000;
export async function discover(
  id: string,
  provider: SearchProvider,
  query: string,
  transport?: Transport,
) {
  const db = getDatabase();
  const queryHash = digest(
    JSON.stringify([
      generationConfig().GENERATION_MODE,
      provider,
      query.toLowerCase(),
    ]),
  );
  const cached = await db.searchCache.findUnique({ where: { queryHash } });
  if (cached && cached.expiresAt > new Date()) return cached.id;
  const results = z
    .array(candidateSchema)
    .max(8)
    .parse(await sources(id, transport).search(provider, query));
  const fields = {
    query,
    provider,
    resultsJson: results.map(({ externalId, ...source }) =>
      externalId ? { ...source, externalId } : source,
    ),
    resultCount: results.length,
    expiresAt: new Date(Date.now() + (results.length ? ttl : 600000)),
    quotaCost: provider === "YOUTUBE_SEARCH" ? 100 : 0,
  };
  return (
    await db.searchCache.upsert({
      where: { queryHash },
      create: { queryHash, ...fields },
      update: fields,
    })
  ).id;
}
export async function ingest(
  id: string,
  candidate: Candidate,
  transport?: Transport,
) {
  const url = normalizeUrl(candidate.url),
    urlHash = digest(url);
  const db = getDatabase();
  const lock = "ingest:lock:" + urlHash;
  const token = randomUUID();
  const redis = getRedis();
  if (!(await redis.set(lock, token, "PX", 120000, "NX")))
    throw new ProviderBusy(2000);
  try {
    const cached = await db.urlCache.findUnique({ where: { urlHash } });
    if (
      cached &&
      cached.expiresAt > new Date() &&
      cached.status === "OK" &&
      cached.embeddingModel === vectorModelName() &&
      // Before contentIdentity, distinct transcript-less videos were merged. Refetch to repair.
      !(cached.contentCompleteness === "METADATA_ONLY" && cached.duplicateOfId)
    )
      return cached.duplicateOfId ?? cached.id;
    const doc = documentSchema.parse(
      await sources(id, transport).fetch(candidate),
    );
    const identity = contentIdentity(doc);
    const contentHash = identity.hash;
    const vector = await cachedEmbedding(doc.text, { generationJobId: id });
    const fields = {
      normalizedUrl: url,
      sourceType: doc.type,
      fetcher: doc.fetcher,
      status: "OK" as const,
      title: doc.title,
      author: doc.author,
      contentMarkdown: doc.text,
      contentCompleteness: doc.completeness,
      contentHash,
      contentTokenCount: Math.ceil(Buffer.byteLength(doc.text) / 4),
      httpStatus: 200,
      fetchedAt: new Date(),
      expiresAt: new Date(Date.now() + ttl * 7),
      metadata: {
        minutes: doc.minutes,
        license: doc.license,
        externalId: doc.externalId ?? null,
        archived: doc.archived ?? false,
        durationSeconds: doc.durationSeconds ?? null,
      },
    };
    return await db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(138331918)`;
        const row = await tx.urlCache.upsert({
          where: { urlHash },
          create: { urlHash, ...fields },
          update: fields,
        });
        const duplicate = await indexSource(
          tx,
          row.id,
          contentHash,
          vector,
          vectorModelName(),
          generationConfig().SOURCE_DEDUP_MAX_DISTANCE,
          identity.comparable,
        );
        return duplicate ?? row.id;
      },
      { isolationLevel: "ReadCommitted" },
    );
  } finally {
    await redis.eval(
      "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0",
      1,
      lock,
      token,
    );
  }
}
export const sourceMetadata = z.object({
  minutes: z.number().int().positive(),
  license: z.string().nullable(),
  externalId: z.string().nullable(),
  durationSeconds: z.number().nullable(),
});
export async function loadSource(id: string) {
  const row = await getDatabase().urlCache.findUniqueOrThrow({ where: { id } });
  if (
    row.status !== "OK" ||
    !row.fetchedAt ||
    !row.contentHash ||
    !row.contentMarkdown ||
    !row.title ||
    !row.contentCompleteness ||
    row.duplicateOfId
  )
    throw new Error("UNVERIFIED_SOURCE");
  return {
    ...row,
    contentMarkdown: row.contentMarkdown,
    title: row.title,
    fetchedAt: row.fetchedAt,
    contentHash: row.contentHash,
    contentCompleteness: row.contentCompleteness,
    metadata: sourceMetadata.parse(row.metadata),
  };
}
export type VerifiedSource = Awaited<ReturnType<typeof loadSource>>;
