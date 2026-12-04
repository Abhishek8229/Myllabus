import { DomUtils, parseDocument } from "htmlparser2";
import { z } from "zod";
import { documentSchema, normalizeUrl, ProviderError } from "./document.ts";
import type { Candidate, Document, SourceContext } from "./document.ts";

export class ReferenceUnavailable extends Error {
  readonly status: number;
  constructor(status: number) {
    super("Reference provider unavailable");
    this.status = status;
  }
}

export async function readReference<T>(result: Promise<T>) {
  try {
    return await result;
  } catch (error) {
    if (error instanceof z.ZodError) throw new ReferenceUnavailable(422);
    throw error;
  }
}

export async function referenceRequest(
  ctx: SourceContext,
  url: URL,
  options?: RequestInit,
  raw = false,
  metering?: { provider: string; costMicroUsd: number },
) {
  if (await ctx.guard.referenceBackoff?.(url.hostname))
    throw new ReferenceUnavailable(429);
  const dispatch = async () => {
    try {
      return await ctx.http(url.href, options, raw);
    } catch (error) {
      const status = error instanceof ProviderError ? error.status : 502;
      if (status === 429 && error instanceof ProviderError)
        await ctx.guard.referenceBackoff?.(url.hostname, error.retryMs);
      throw new ReferenceUnavailable(status);
    }
  };
  return metering
    ? ctx.guard.paid(metering.provider, metering.costMicroUsd, dispatch)
    : dispatch();
}

export function providerUrl(raw: string, host: string, path: RegExp) {
  try {
    const url = normalizeUrl(raw);
    const parsed = new URL(url);
    if (parsed.hostname === host && path.test(parsed.pathname)) return url;
  } catch {
    // An invalid result can be skipped while other results from the page are used.
  }
  return undefined;
}

export function referenceCandidate(
  type: Candidate["type"],
  id: string,
  url: string | undefined,
  title: string,
): Candidate[] {
  const cleaned = title.replace(/\s+/g, " ").trim().slice(0, 300);
  return url && cleaned ? [{ type, externalId: id, url, title: cleaned }] : [];
}

export function referenceDocument(
  candidate: Candidate,
  verified: Candidate | undefined,
  details: Pick<Document, "fetcher" | "author" | "license" | "text"> &
    Partial<Pick<Document, "completeness">>,
) {
  if (verified?.url !== normalizeUrl(candidate.url))
    throw new ReferenceUnavailable(422);
  const body = details.text.trim().slice(0, 100000);
  if (body.replace(/\s+/g, " ").length < 60)
    throw new ReferenceUnavailable(422);
  const author = (details.author ?? "").trim().slice(0, 200);
  const license = (details.license ?? "").trim().slice(0, 64);
  return documentSchema.parse({
    ...verified,
    ...details,
    text: body,
    author: author || null,
    license: license || null,
    minutes: Math.max(1, Math.ceil(body.split(/\s+/).length / 200)),
    completeness: details.completeness ?? "FULL_TEXT",
  });
}

export function htmlText(html: string) {
  const dom = parseDocument(html);
  for (const node of DomUtils.findAll(
    (element) => ["script", "style", "iframe", "svg"].includes(element.name),
    dom.children,
  ))
    DomUtils.removeElement(node);
  const blocks = DomUtils.findAll(
    (element) =>
      ["p", "pre", "li", "blockquote", "h1", "h2", "h3", "div"].includes(
        element.name,
      ),
    dom.children,
  );
  for (const block of blocks) {
    const [lineBreak] = parseDocument("\n\n").children;
    if (lineBreak) DomUtils.append(block, lineBreak);
  }
  return DomUtils.innerText(dom.children)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
