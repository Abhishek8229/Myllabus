import { z } from "zod";
import type { Candidate, SourceContext } from "../document.ts";
import {
  htmlText,
  providerUrl,
  referenceCandidate,
  referenceDocument,
  referenceRequest,
} from "../reference.ts";

const workId = /^\/W\d+$/;
const work = z.object({ id: z.string(), title: z.string() });
const detail = work.extend({
  abstract_inverted_index: z
    .record(z.string(), z.array(z.number().int().min(0).max(19999)))
    .nullable(),
  authorships: z.array(
    z.object({ author: z.object({ display_name: z.string() }) }),
  ),
  primary_location: z.object({ license: z.string().nullable() }).nullish(),
  is_retracted: z.literal(false),
});

function candidateFor(item: z.infer<typeof work>) {
  const url = providerUrl(item.id, "openalex.org", workId);
  return url
    ? referenceCandidate(
        "OPENALEX_ABSTRACT",
        new URL(url).pathname.slice(1),
        url,
        htmlText(item.title),
      )
    : [];
}

/** Search cost when the response carries no cost header ($0.001 per search). */
const searchCostMicroUsd = 1000;
async function get(ctx: SourceContext, url: URL, search: boolean) {
  const key = ctx.config.OPENALEX_API_KEY;
  let used: number | undefined,
    remaining: number | undefined,
    reset: number | undefined;
  const result = await referenceRequest(ctx, "openalex", url, {
    ...(key
      ? { options: { headers: { Authorization: "Bearer " + key } } }
      : {}),
    ...(search
      ? {
          metering: { provider: "openalex", costMicroUsd: searchCostMicroUsd },
          usage: { searches: 1 },
        }
      : {}),
    // Every response reports its USD cost and what is left of the daily budget.
    observe: (headers) => {
      const number = (name: string) => {
        const value = Number(headers.get(name) ?? NaN);
        return Number.isFinite(value) ? value : undefined;
      };
      used = number("x-ratelimit-credits-used");
      remaining = number("x-ratelimit-remaining");
      reset = number("x-ratelimit-reset");
    },
  });
  const cost =
    used !== undefined
      ? Math.round(used * 1e6)
      : search
        ? searchCostMicroUsd
        : 0;
  await ctx.guard.record("openalex", "microUsd", cost);
  if (remaining !== undefined && remaining <= 0)
    await ctx.guard.exhaust("openalex", Math.max(1000, (reset ?? 3600) * 1000));
  return result;
}

export async function searchOpenAlex(ctx: SourceContext, query: string) {
  const url = new URL("https://api.openalex.org/works");
  url.search = new URLSearchParams({
    search: query,
    filter: "has_abstract:true,is_retracted:false",
    select: "id,title",
    "per-page": "8",
  }).toString();
  // Searches draw from the OpenAlex account's API budget. Work lookups are free.
  const { results } = z
    .object({ results: z.array(z.unknown()) })
    .parse(await get(ctx, url, true));
  return results.flatMap((item) => {
    const parsed = work.safeParse(item);
    return parsed.success ? candidateFor(parsed.data) : [];
  });
}

export async function fetchOpenAlex(ctx: SourceContext, candidate: Candidate) {
  const id = z
    .string()
    .regex(/^W\d+$/)
    .parse(candidate.externalId);
  const url = new URL("https://api.openalex.org/works/" + id);
  const item = detail.parse(await get(ctx, url, false));
  const tokens: string[] = [];
  for (const [word, positions] of Object.entries(
    item.abstract_inverted_index ?? {},
  ))
    for (const position of positions) tokens[position] = word;
  return referenceDocument(candidate, candidateFor(item)[0], {
    fetcher: "OPENALEX_API",
    author: item.authorships
      .map(({ author }) => author.display_name)
      .join(", "),
    license: item.primary_location?.license ?? null,
    text: htmlText(tokens.join(" ")),
    completeness: "METADATA_ONLY",
  });
}
