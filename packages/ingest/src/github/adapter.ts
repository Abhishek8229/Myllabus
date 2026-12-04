import { z } from "zod";
import type { Candidate, Document, SourceContext } from "../document.ts";
import {
  documentSchema,
  repoName,
  normalizeUrl,
  ProviderError,
} from "../document.ts";
import { fetchWeb } from "../firecrawl-pool/web.ts";
import type { FirecrawlPool } from "../firecrawl-pool/pool.ts";
const githubMeta = z.object({
  full_name: z.string().regex(repoName),
  html_url: z.url(),
  archived: z.boolean(),
  license: z.object({ spdx_id: z.string() }).nullable(),
  description: z.string().nullable(),
});
async function github(ctx: SourceContext, path: string, raw = false) {
  const headers: Record<string, string> = {
    Accept: raw
      ? "application/vnd.github.raw+json"
      : "application/vnd.github+json",
  };
  if (ctx.config.GITHUB_TOKEN)
    headers["Authorization"] = "Bearer " + ctx.config.GITHUB_TOKEN;
  // Search and REST share the per-minute, hourly and daily caps (AGENTS.md section 10).
  return ctx.guard.capped("github", {}, () =>
    ctx.guard.paid("github", 0, () =>
      ctx.http("https://api.github.com/" + path, { headers }, raw),
    ),
  );
}
export async function searchGithub(
  ctx: SourceContext,
  query: string,
): Promise<Candidate[]> {
  const data = z
    .object({ items: z.array(githubMeta) })
    .parse(
      await github(
        ctx,
        "search/repositories?" +
          new URLSearchParams({ q: query, per_page: "4" }).toString(),
      ),
    );
  return data.items
    .filter((i) => !i.archived)
    .map((i) => ({
      url: normalizeUrl(i.html_url),
      type: "GITHUB_README",
      externalId: i.full_name,
      title: i.description?.slice(0, 300) ?? i.full_name,
    }));
}
export async function fetchGithub(
  ctx: SourceContext,
  candidate: Candidate,
  pool: FirecrawlPool,
): Promise<Document> {
  const url = normalizeUrl(candidate.url);
  const name = z.string().regex(repoName).parse(candidate.externalId);
  const meta = githubMeta.parse(await github(ctx, "repos/" + name));
  if (
    meta.archived ||
    normalizeUrl(meta.html_url) !== url ||
    meta.full_name.toLowerCase() !== name.toLowerCase()
  )
    throw new ProviderError(422);
  const path = "repos/" + name + "/readme";
  let content: string,
    fetcher: Document["fetcher"] = "GITHUB_REST";
  try {
    content = z
      .string()
      .trim()
      .min(1)
      .parse(await github(ctx, path, true));
  } catch (error) {
    if (
      !(error instanceof ProviderError) ||
      (error.status < 500 && error.status !== 415)
    )
      throw error;
    const info = z
      .object({
        type: z.literal("file"),
        name: z.string().regex(/^readme(?:\..*)?$/i),
        html_url: z.url(),
      })
      .parse(await github(ctx, path));
    const readme = new URL(normalizeUrl(info.html_url));
    if (
      readme.hostname !== "github.com" ||
      !readme.pathname.startsWith("/" + meta.full_name + "/blob/")
    )
      throw new ProviderError(422);
    const page = await fetchWeb(pool, { ...candidate, url: readme.href });
    content = page.text;
    fetcher = page.fetcher;
  }
  return documentSchema.parse({
    ...candidate,
    url,
    title: meta.description ?? name,
    author: name.split("/")[0],
    minutes: Math.max(1, Math.ceil(content.split(/\s+/).length / 200)),
    text: content.slice(0, 100000),
    completeness: "FULL_TEXT",
    license: meta.license?.spdx_id ?? null,
    archived: meta.archived,
    fetcher,
  });
}
