import { DomUtils, parseDocument } from "htmlparser2";
import { z } from "zod";
import type { Candidate, SourceContext } from "../document.ts";
import {
  providerUrl,
  referenceCandidate,
  referenceDocument,
  referenceRequest,
  ReferenceUnavailable,
} from "../reference.ts";

const idPattern =
  /^(?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v[1-9]\d*)?$/;
const entryPath = /^\/abs\//;

async function entries(ctx: SourceContext, params: Record<string, string>) {
  const url = new URL("https://export.arxiv.org/api/query");
  url.search = new URLSearchParams(params).toString();
  if (await ctx.guard.referenceBackoff?.(url.hostname))
    throw new ReferenceUnavailable(429);
  const release = await ctx.guard.reserveArxiv?.();
  if (release === null) throw new ReferenceUnavailable(429);
  let xml: string;
  try {
    xml = z
      .string()
      .parse(await referenceRequest(ctx, "arxiv", url, { raw: true }));
  } finally {
    await release?.();
  }
  const feeds = DomUtils.getElementsByTagName(
    "feed",
    parseDocument(xml, { xmlMode: true }),
  );
  if (!feeds.length) throw new ReferenceUnavailable(502);
  return DomUtils.getElementsByTagName("entry", feeds).flatMap((entry) => {
    const values = (tag: string) =>
      DomUtils.getElementsByTagName(tag, entry).map((node) =>
        DomUtils.textContent(node).trim(),
      );
    const rawId = values("id")[0] ?? "";
    if (/^https?:\/\/arxiv\.org\/api\/errors\b/.test(rawId))
      throw new ReferenceUnavailable(502);
    const url = providerUrl(rawId, "arxiv.org", entryPath);
    const id = url ? new URL(url).pathname.slice("/abs/".length) : "";
    if (!idPattern.test(id)) return [];
    const [candidate] = referenceCandidate(
      "ARXIV_ABSTRACT",
      id,
      url,
      values("title")[0] ?? "",
    );
    return candidate
      ? [
          {
            candidate,
            text: (values("summary")[0] ?? "").replace(/\s+/g, " "),
            author: values("name").join(", "),
          },
        ]
      : [];
  });
}

export async function searchArxiv(ctx: SourceContext, query: string) {
  // Quote individual words and join them explicitly so search syntax cannot
  // change the query constructed from the module outline.
  const words = query.match(/[\p{L}\p{N}]+/gu)?.slice(0, 8) ?? [];
  if (!words.length) return [];
  const results = await entries(ctx, {
    search_query: words.map((word) => 'all:"' + word + '"').join(" AND "),
    max_results: "8",
  });
  return results.map(({ candidate }) => candidate);
}

export async function fetchArxiv(ctx: SourceContext, candidate: Candidate) {
  const id = z.string().regex(idPattern).parse(candidate.externalId);
  const results = await entries(ctx, { id_list: id, max_results: "1" });
  const result = results.find((entry) => entry.candidate.externalId === id);
  if (!result) throw new ReferenceUnavailable(404);
  return referenceDocument(candidate, result.candidate, {
    fetcher: "ARXIV_API",
    author: result.author,
    text: result.text,
    license: "CC0-1.0",
    completeness: "METADATA_ONLY",
  });
}
