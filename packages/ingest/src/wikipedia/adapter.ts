import { z } from "zod";
import type { Candidate, SourceContext } from "../document.ts";
import {
  providerUrl,
  referenceCandidate,
  referenceDocument,
  referenceRequest,
  ReferenceUnavailable,
} from "../reference.ts";

const host = "en.wikipedia.org";
const path = /^\/wiki\/[^/]+$/;
const pageSchema = z.object({
  pageid: z.number().int().positive(),
  title: z.string(),
  fullurl: z.string(),
  index: z.number().optional(),
  extract: z.string().optional(),
  pageprops: z.object({ disambiguation: z.string().optional() }).optional(),
});

async function pages(ctx: SourceContext, params: Record<string, string>) {
  const url = new URL("https://" + host + "/w/api.php");
  url.search = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    inprop: "url",
    ppprop: "disambiguation",
    ...params,
  }).toString();
  const response = z
    .object({
      error: z.unknown().optional(),
      query: z.object({ pages: z.array(z.unknown()).default([]) }).optional(),
    })
    .parse(
      await referenceRequest(ctx, "wikipedia", url, {
        options: {
          headers: {
            "User-Agent":
              "Myllabus/0.1 (https://github.com/Abhishek8229/Myllabus)",
          },
        },
      }),
    );
  if (response.error) throw new ReferenceUnavailable(502);
  return (response.query?.pages ?? []).flatMap((item) => {
    const parsed = pageSchema.safeParse(item);
    return parsed.success && parsed.data.pageprops?.disambiguation === undefined
      ? [parsed.data]
      : [];
  });
}

const candidateFor = (page: z.infer<typeof pageSchema>) =>
  referenceCandidate(
    "WIKIPEDIA_ARTICLE",
    String(page.pageid),
    providerUrl(page.fullurl, host, path),
    page.title,
  );

export async function searchWikipedia(ctx: SourceContext, query: string) {
  const results = await pages(ctx, {
    generator: "search",
    gsrsearch: query,
    gsrnamespace: "0",
    gsrlimit: "8",
    prop: "info|pageprops",
  });
  return results
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .flatMap(candidateFor);
}

export async function fetchWikipedia(ctx: SourceContext, candidate: Candidate) {
  const id = z.string().regex(/^\d+$/).parse(candidate.externalId);
  const results = await pages(ctx, {
    pageids: id,
    prop: "info|pageprops|extracts",
    explaintext: "1",
    exsectionformat: "plain",
  });
  const page = results.find((item) => String(item.pageid) === id);
  if (!page) throw new ReferenceUnavailable(404);
  return referenceDocument(candidate, candidateFor(page)[0], {
    fetcher: "MEDIAWIKI_API",
    author: "Wikipedia contributors",
    license: "CC BY-SA 4.0",
    text: page.extract ?? "",
  });
}
