import { z } from "zod";
import type { Candidate, SourceContext } from "../document.ts";
import {
  htmlText,
  providerUrl,
  referenceCandidate,
  referenceDocument,
  referenceRequest,
  ReferenceUnavailable,
} from "../reference.ts";

const siteParam = z.string().regex(/^[a-z][a-z0-9]{0,39}$/);
const question = z.object({
  question_id: z.number().int().positive(),
  accepted_answer_id: z.number().int().positive(),
  link: z.string(),
  title: z.string(),
});
const answer = z.object({
  answer_id: z.number().int().positive(),
  question_id: z.number().int().positive(),
  is_accepted: z.literal(true),
  body: z.string(),
  content_license: z.string().nullish(),
  owner: z.object({ display_name: z.string() }).optional(),
});
const envelope = z.object({
  items: z.array(z.unknown()).optional(),
  backoff: z.number().int().positive().optional(),
  error_id: z.number().optional(),
  quota_remaining: z.number().int().nonnegative().optional(),
});
// Stack Exchange quotas reset at midnight UTC.
function msUntilUtcMidnight(now = new Date()) {
  return (
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) -
    now.getTime()
  );
}

async function items(
  ctx: SourceContext,
  site: string,
  method: string,
  params: Record<string, string> = {},
) {
  const url = new URL("https://api.stackexchange.com/2.3/" + method);
  url.search = new URLSearchParams({ site, ...params }).toString();
  if (ctx.config.STACKEXCHANGE_KEY)
    url.searchParams.set("key", ctx.config.STACKEXCHANGE_KEY);
  const data = envelope.parse(
    await referenceRequest(ctx, "stackexchange", url),
  );
  if (data.quota_remaining === 0)
    await ctx.guard.exhaust("stackexchange", msUntilUtcMidnight());
  if (data.backoff || data.quota_remaining === 0)
    await ctx.guard.referenceBackoff?.(
      url.hostname,
      data.quota_remaining === 0 ? 60000 : (data.backoff ?? 60) * 1000,
    );
  if (data.error_id !== undefined || !data.items)
    throw new ReferenceUnavailable(502);
  return data.items;
}

function candidateFor(site: string, item: z.infer<typeof question>) {
  const host = [
    "stackoverflow",
    "superuser",
    "serverfault",
    "askubuntu",
  ].includes(site)
    ? site + ".com"
    : site + ".stackexchange.com";
  const path = new RegExp(
    "^/questions/" + String(item.question_id) + "(?:/|$)",
  );
  return referenceCandidate(
    "STACKEXCHANGE_ANSWER",
    site + "/" + String(item.question_id),
    providerUrl(item.link, host, path),
    htmlText(item.title),
  );
}

export async function searchStackExchange(
  ctx: SourceContext,
  query: string,
  site: string,
) {
  const name = siteParam.parse(site);
  const results = await items(ctx, name, "search/advanced", {
    q: query,
    accepted: "true",
    closed: "false",
    sort: "relevance",
    pagesize: "8",
  });
  return results.flatMap((item) => {
    const parsed = question.safeParse(item);
    return parsed.success ? candidateFor(name, parsed.data) : [];
  });
}

export async function fetchStackExchange(
  ctx: SourceContext,
  candidate: Candidate,
) {
  const [rawSite, id] = z
    .tuple([siteParam, z.string().regex(/^\d+$/)])
    .parse(candidate.externalId?.split("/"));
  const [data] = await items(ctx, rawSite, "questions/" + id);
  const post = question.parse(data);
  const [verified] =
    String(post.question_id) === id ? candidateFor(rawSite, post) : [];
  if (!verified) throw new ReferenceUnavailable(422);
  const [accepted] = await items(
    ctx,
    rawSite,
    "answers/" + String(post.accepted_answer_id),
    {
      filter: "withbody",
    },
  );
  const result = answer.parse(accepted);
  if (
    result.question_id !== post.question_id ||
    result.answer_id !== post.accepted_answer_id
  )
    throw new ReferenceUnavailable(422);
  return referenceDocument(candidate, verified, {
    fetcher: "STACKEXCHANGE_API",
    author: result.owner ? htmlText(result.owner.display_name) : null,
    license: result.content_license ?? null,
    text: htmlText(result.body),
  });
}
