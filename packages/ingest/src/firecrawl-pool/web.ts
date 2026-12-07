import { z } from "zod";
import { withDependency } from "@myllabus/config";
import {
  sourceTitle as title,
  repoName,
  ProviderError,
  documentSchema,
  candidateSchema,
  normalizeUrl,
} from "../document.ts";
import type { Candidate, Document } from "../document.ts";
import type { FirecrawlPool } from "./pool.ts";
const searchItem = z.object({ url: z.url(), title });
export async function searchWeb(
  pool: FirecrawlPool,
  query: string,
): Promise<Candidate[]> {
  const result = await pool.call("search", query);
  return withDependency(
    result.provider === "FIRECRAWL" ? "firecrawl" : "jina",
    () => {
      const items =
        result.provider === "FIRECRAWL"
          ? z
              .object({
                success: z.literal(true),
                data: z.object({ web: z.array(searchItem) }),
              })
              .parse(result.data).data.web
          : z
              .object({ code: z.literal(200), data: z.array(searchItem) })
              .parse(result.data).data;
      return items.slice(0, 8).flatMap((i) => {
        try {
          const url = normalizeUrl(i.url);
          const host = new URL(url).hostname;
          if (
            [
              "youtube.com",
              "www.youtube.com",
              "youtu.be",
              "dev.to",
              "openalex.org",
              "arxiv.org",
              "www.arxiv.org",
              "stackoverflow.com",
              "superuser.com",
              "serverfault.com",
              "askubuntu.com",
            ].includes(host) ||
            /\.(?:wikipedia\.org|stackexchange\.com)$/.test(host)
          )
            return [];
          if (host === "github.com") {
            const name = new URL(url).pathname.split("/").slice(1, 3).join("/");
            if (repoName.test(name))
              return [
                candidateSchema.parse({
                  type: "GITHUB_README",
                  url: "https://github.com/" + name,
                  externalId: name,
                  title: i.title,
                }),
              ];
            return [];
          }
          return [
            candidateSchema.parse({ type: "WEB_ARTICLE", url, title: i.title }),
          ];
        } catch {
          return [];
        }
      });
    },
  );
}
export async function fetchWeb(
  pool: FirecrawlPool,
  candidate: Candidate,
): Promise<Document> {
  const url = normalizeUrl(candidate.url);
  const result = await pool.call("scrape", url);
  return withDependency(
    result.provider === "FIRECRAWL" ? "firecrawl" : "jina",
    () => {
      let content: string,
        sourceTitle: string,
        author: string | null = null;
      if (result.provider === "FIRECRAWL") {
        const d = z
          .object({
            success: z.literal(true),
            data: z.object({
              markdown: z.string().trim().min(1),
              metadata: z.object({
                title,
                statusCode: z.literal(200),
                sourceURL: z.url(),
                url: z.url().optional(),
                author: z.string().optional(),
              }),
            }),
          })
          .parse(result.data).data;
        if (
          normalizeUrl(d.metadata.sourceURL) !== url ||
          normalizeUrl(d.metadata.url ?? url) !== url
        )
          throw new ProviderError(422);
        content = d.markdown;
        sourceTitle = d.metadata.title;
        author = d.metadata.author ?? null;
      } else {
        const d = z
          .object({
            code: z.literal(200),
            data: z.object({
              content: z.string().trim().min(1),
              title,
              url: z.url(),
              warning: z.string().optional(),
            }),
          })
          .parse(result.data).data;
        if (d.warning || normalizeUrl(d.url) !== url)
          throw new ProviderError(422);
        content = d.content;
        sourceTitle = d.title;
      }
      return documentSchema.parse({
        ...candidate,
        url,
        title: sourceTitle,
        author,
        minutes: Math.max(1, Math.ceil(content.split(/\s+/).length / 200)),
        text: content.slice(0, 100000),
        completeness: "FULL_TEXT",
        license: null,
        fetcher: result.provider,
      });
    },
  );
}
