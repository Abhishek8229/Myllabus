import { z } from "zod";
import type { Candidate, SourceContext } from "../document.ts";
import {
  providerUrl,
  referenceCandidate,
  referenceDocument,
  referenceRequest,
} from "../reference.ts";

const article = z.object({
  id: z.number().int().positive(),
  title: z.string(),
  url: z.string(),
});
const detail = article.extend({
  body_markdown: z.string(),
  user: z.object({ name: z.string(), username: z.string() }),
});

const candidateFor = (item: z.infer<typeof article>) =>
  referenceCandidate(
    "DEV_ARTICLE",
    String(item.id),
    providerUrl(item.url, "dev.to", /^\/[^/]+\/[^/]+\/?$/),
    item.title,
  );

export async function searchDev(
  ctx: SourceContext,
  query: string,
  tag: string,
) {
  const url = new URL("https://dev.to/api/articles");
  const siteTag = z
    .string()
    .regex(/^[a-z0-9]{1,30}$/)
    .parse(tag);
  url.search = new URLSearchParams({ tag: siteTag, per_page: "24" }).toString();
  const items = z
    .array(z.unknown())
    .parse(await referenceRequest(ctx, "dev", url));
  const terms = new Set(query.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []);
  return items
    .flatMap((item) => {
      const parsed = article.safeParse(item);
      return parsed.success ? candidateFor(parsed.data) : [];
    })
    .map((candidate) => ({
      candidate,
      overlap: (
        candidate.title.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []
      ).filter((term) => terms.has(term)).length,
    }))
    .sort((a, b) => b.overlap - a.overlap)
    .slice(0, 8)
    .map(({ candidate }) => candidate);
}

export async function fetchDev(ctx: SourceContext, candidate: Candidate) {
  const id = z.string().regex(/^\d+$/).parse(candidate.externalId);
  const url = new URL("https://dev.to/api/articles/" + id);
  const item = detail.parse(await referenceRequest(ctx, "dev", url));
  const [verified] = item.id.toString() === id ? candidateFor(item) : [];
  return referenceDocument(candidate, verified, {
    fetcher: "DEV_API",
    author: item.user.name || item.user.username,
    license: null,
    text: item.body_markdown
      .replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "")
      .replace(/{%[\s\S]*?%}/g, ""),
  });
}
