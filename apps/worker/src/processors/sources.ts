import { generationConfig, withDependency } from "@myllabus/config";
import type {
  CappedProvider,
  CapUsage,
  DependencyService,
} from "@myllabus/config";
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
  FirecrawlUnavailable,
  ProviderError,
  ProviderExhausted,
} from "@myllabus/ingest";
import type { Candidate, SearchProvider } from "@myllabus/ingest";
import {
  acquireFirecrawl,
  releaseFirecrawl,
  takeUnits,
  getRedis,
  acquireProvider,
  backoffProvider,
  markProviderExhausted,
  recordProviderUsage,
  reportProviderError,
  reportProviderSuccess,
  ProviderCapExceeded,
} from "@myllabus/queue";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { ProviderBusy } from "@myllabus/ingest";
import { dependencyDiagnostic, rememberDependencyFailure } from "./failure.ts";
import { logger } from "../logger.ts";

import type { request } from "@myllabus/ingest";
export type Transport = typeof request;

const searchServices = {
  YOUTUBE_SEARCH: "youtube",
  GITHUB_SEARCH: "github",
  FIRECRAWL_SEARCH: "firecrawl",
  DEV_SEARCH: "dev",
  STACKEXCHANGE_SEARCH: "stackexchange",
  OPENALEX_SEARCH: "openalex",
  ARXIV_SEARCH: "arxiv",
  WIKIPEDIA_SEARCH: "wikipedia",
} satisfies Record<SearchProvider, CappedProvider>;

const fetchServices = {
  YOUTUBE_VIDEO: "youtube",
  GITHUB_README: "github",
  WEB_ARTICLE: "firecrawl",
  DEV_ARTICLE: "dev",
  STACKEXCHANGE_ANSWER: "stackexchange",
  OPENALEX_ABSTRACT: "openalex",
  ARXIV_ABSTRACT: "arxiv",
  WIKIPEDIA_ARTICLE: "wikipedia",
} satisfies Record<Candidate["type"], CappedProvider>;

async function trackSource<T>(
  id: string,
  service: DependencyService,
  run: () => Promise<T>,
) {
  try {
    return await withDependency(service, run);
  } catch (error) {
    const diagnostic = dependencyDiagnostic(error);
    await rememberDependencyFailure(id, diagnostic);
    if (error instanceof FirecrawlUnavailable)
      logger.warn(
        { generationId: id, diagnostic },
        "Temporary Firecrawl failure, skipping source lookup",
      );
    throw error;
  }
}

async function reserveArxiv() {
  const redis = getRedis();
  const key = "reference:arxiv:lease";
  const token = randomUUID();
  // One connection across workers, with at least three seconds between calls.
  // Stop waiting after a bounded number of attempts so other sources can cover the module.
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt > 0) await delay(3000);
    if (await redis.set(key, token, "PX", 15000, "NX"))
      return async () => {
        await redis.eval(
          "if redis.call('GET',KEYS[1])==ARGV[1] then redis.call('PEXPIRE',KEYS[1],3000) end",
          1,
          key,
          token,
        );
      };
  }
  return null;
}

function sources(generationJobId: string, transport?: Transport) {
  const c = generationConfig();
  return new Sources(
    c,
    {
      acquire: acquireFirecrawl,
      release: releaseFirecrawl,
      units: takeUnits,
      ...(c.GENERATION_MODE === "fixture" ? {} : { reserveArxiv }),
      referenceBackoff: async (host, retryMs) => {
        const key = "reference:backoff:" + host;
        const redis = getRedis();
        if (retryMs === undefined) return (await redis.exists(key)) > 0;
        await redis.eval(
          "if redis.call('PTTL',KEYS[1])<tonumber(ARGV[1]) then redis.call('SET',KEYS[1],'1','PX',ARGV[1]) end",
          1,
          key,
          Math.ceil(retryMs),
        );
        return true;
      },
      paid: (name, cost, run, admit) =>
        providerRequest(name, cost, { generationJobId }, run, admit),
      capped: cappedCall,
      record: recordProviderUsage,
      exhaust: (provider, resetMs) =>
        markProviderExhausted(provider, "utc-day", resetMs),
    },
    transport ??
      (c.GENERATION_MODE === "fixture" ? fixtureTransport : undefined),
  );
}
/**
 * The worker side of ProviderGuard.capped: shared Redis caps around one provider call, with
 * cap errors translated to the ingest package's ProviderBusy (wait and retry) and
 * ProviderExhausted (skip until the daily reset).
 */
async function cappedCall<T>(
  provider: CappedProvider,
  usage: CapUsage,
  run: () => Promise<T>,
) {
  let release: () => Promise<void>;
  try {
    release = await acquireProvider(provider, usage);
  } catch (error) {
    if (error instanceof ProviderCapExceeded)
      throw error.daily
        ? new ProviderExhausted(provider, error.retryMs)
        : new ProviderBusy(error.retryMs);
    throw error;
  }
  try {
    const result = await run();
    await reportProviderSuccess(provider).catch(() => undefined);
    return result;
  } catch (error) {
    if (error instanceof ProviderError) {
      if (error.status === 429) await backoffProvider(provider, error.retryMs);
      else if (error.httpStatus >= 500 || [401, 403].includes(error.httpStatus))
        await reportProviderError(provider, error.httpStatus);
    }
    throw error;
  } finally {
    await release();
  }
}
const ttl = 86400000;
export async function discover(
  id: string,
  provider: SearchProvider,
  query: string,
  scope: string,
  transport?: Transport,
) {
  const db = getDatabase();
  const queryHash = digest(
    JSON.stringify([
      generationConfig().GENERATION_MODE,
      provider,
      query.toLowerCase(),
      ...(scope ? [scope] : []),
    ]),
  );
  const cached = await db.searchCache.findUnique({ where: { queryHash } });
  if (cached && cached.expiresAt > new Date()) return cached.id;
  const results = await trackSource(id, searchServices[provider], async () =>
    z
      .array(candidateSchema)
      .max(50)
      .parse(await sources(id, transport).search(provider, query, scope)),
  );
  const fields = {
    query,
    provider,
    resultsJson: results.map(({ externalId, ...source }) =>
      externalId ? { ...source, externalId } : source,
    ),
    resultCount: results.length,
    expiresAt: new Date(Date.now() + (results.length ? ttl : 600000)),
    // search.list (100 units) plus the bulk videos.list check (1 unit).
    quotaCost: provider === "YOUTUBE_SEARCH" ? 101 : 0,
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
    const doc = await trackSource(id, fetchServices[candidate.type], async () =>
      documentSchema.parse(await sources(id, transport).fetch(candidate)),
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
