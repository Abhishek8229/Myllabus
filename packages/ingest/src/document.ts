import { createHash } from "node:crypto";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";
import { z } from "zod";
import type { GenerationConfig } from "@myllabus/config";
import type { ProviderGuard } from "./firecrawl-pool/pool.ts";
export interface SourceContext {
  config: GenerationConfig;
  guard: ProviderGuard;
  http: typeof request;
}
export const repoName = /^[a-zA-Z0-9-]+\/[a-zA-Z0-9._-]+$/;
export const sourceTitle = z
  .string()
  .min(1)
  .transform((s) => s.slice(0, 300));
export const digest = (s: string) =>
  createHash("sha256").update(s).digest("hex");
export function normalizeUrl(raw: string) {
  const u = new URL(raw);
  if (
    !["http:", "https:"].includes(u.protocol) ||
    u.username ||
    u.password ||
    u.port
  )
    throw new Error("Invalid source URL");
  u.protocol = "https:";
  u.hash = "";
  const host = u.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (
    !host.includes(".") ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    (isIP(host) && ipaddr.process(host).range() !== "unicast")
  )
    throw new Error("Invalid source host");
  for (const key of [...u.searchParams.keys()])
    if (/^(utm_|fbclid$|gclid$)/i.test(key)) u.searchParams.delete(key);
  u.searchParams.sort();
  return u.href;
}
export const candidateSchema = z.object({
  url: z.string().max(4096),
  title: z.string().min(1).max(300),
  type: z.enum([
    "WEB_ARTICLE",
    "YOUTUBE_VIDEO",
    "GITHUB_README",
    "DEV_ARTICLE",
    "STACKEXCHANGE_ANSWER",
    "OPENALEX_ABSTRACT",
    "ARXIV_ABSTRACT",
    "WIKIPEDIA_ARTICLE",
  ]),
  externalId: z.string().max(160).optional(),
  /**
   * YouTube metadata from the bulk videos.list check made at discovery time. Ingestion reuses it
   * instead of spending another quota unit, while it is fresh.
   */
  video: z
    .object({
      durationSeconds: z.number().int().positive(),
      channel: z.string().max(200),
      description: z.string().max(5000),
      checkedAt: z.iso.datetime(),
    })
    .optional(),
});
export type Candidate = z.infer<typeof candidateSchema>;
export const documentSchema = candidateSchema.extend({
  fetcher: z.enum([
    "YOUTUBE_DATA_API",
    "FIRECRAWL",
    "JINA_READER",
    "GITHUB_REST",
    "DEV_API",
    "STACKEXCHANGE_API",
    "OPENALEX_API",
    "ARXIV_API",
    "MEDIAWIKI_API",
  ]),
  text: z.string().trim().min(1).max(100000),
  author: z.string().max(200).nullable(),
  minutes: z.number().int().positive(),
  completeness: z.enum(["FULL_TEXT", "METADATA_ONLY"]),
  license: z.string().nullable(),
  archived: z.boolean().optional(),
  durationSeconds: z.number().int().positive().optional(),
});
export type Document = z.infer<typeof documentSchema>;
/**
 * How a fetched document takes part in duplicate detection (ARCHITECTURE.md section 5.2).
 * Only full text identifies content. A video without a transcript is stored with its description,
 * and channels reuse one generic description across many videos, so similar metadata says
 * nothing about the videos themselves. Metadata-only documents are therefore never merged with
 * another document, and never serve as the original another document is merged into.
 */
export function contentIdentity(doc: Pick<Document, "text" | "completeness">) {
  return {
    hash: digest(doc.text.normalize("NFKC").replace(/\s+/g, " ").trim()),
    comparable: doc.completeness === "FULL_TEXT",
  };
}
export class ProviderError extends Error {
  readonly status: number;
  readonly retryMs: number;
  readonly httpStatus: number;
  constructor(status: number, retryMs = 60000, httpStatus = status) {
    super("Provider status " + status.toString());
    this.status = status;
    this.retryMs = retryMs;
    this.httpStatus = httpStatus;
  }
}
export class ProviderBusy extends Error {
  readonly retryMs: number;
  constructor(retryMs: number) {
    super("Provider capacity unavailable");
    this.retryMs = retryMs;
  }
}
/** A provider's 24-hour cap is spent. The call is skipped, not retried, until the reset. */
export class ProviderExhausted extends Error {
  readonly provider: string;
  readonly resetMs: number;
  constructor(provider: string, resetMs: number) {
    super("Provider daily cap reached");
    this.provider = provider;
    this.resetMs = resetMs;
  }
}
export async function request(
  url: string,
  options: RequestInit = {},
  raw = false,
  /** Receives the response headers of a successful call, for providers that report usage. */
  observe?: (headers: Headers) => void,
): Promise<unknown> {
  const res = await fetch(url, {
    ...options,
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    const retry = res.headers.get("retry-after");
    const reset = res.headers.get("x-ratelimit-reset");
    const ms = retry
      ? Number.isFinite(Number(retry))
        ? Number(retry) * 1000
        : Date.parse(retry) - Date.now()
      : reset
        ? Number(reset) * 1000 - Date.now()
        : 60000;
    await res.body?.cancel();
    throw new ProviderError(
      res.status === 403 &&
        (retry || res.headers.get("x-ratelimit-remaining") === "0")
        ? 429
        : res.status,
      Number.isFinite(ms) ? Math.max(1000, ms) : 60000,
      res.status,
    );
  }
  const reader = res.body?.getReader();
  if (!reader) throw new ProviderError(502);
  observe?.(res.headers);
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    const chunk: unknown = part.value;
    if (!(chunk instanceof Uint8Array)) throw new ProviderError(502);
    size += chunk.length;
    if (size > 5 * 1024 * 1024) {
      await reader.cancel();
      throw new ProviderError(413);
    }
    parts.push(chunk);
  }
  const body = Buffer.concat(parts).toString("utf8");
  return raw ? body : (JSON.parse(body) as unknown);
}
