import type {
  CapMeasure,
  CappedProvider,
  CapUsage,
  GenerationConfig,
} from "@myllabus/config";
import { setTimeout as delay } from "node:timers/promises";
import { digest, ProviderBusy, ProviderError, request } from "../document.ts";
import { withDependency } from "@myllabus/config";
export interface ProviderGuard {
  referenceBackoff?(host: string, retryMs?: number): Promise<boolean>;
  reserveArxiv?(): Promise<(() => Promise<void>) | null>;
  acquire(
    keys: string[],
    config: GenerationConfig,
    credits: number,
  ): Promise<"busy" | "fallback" | "exhausted" | { fp: string; lease: string }>;
  release(fp: string, lease: string, status: number, ms: number): Promise<void>;
  units(
    key: string,
    units: number,
    max: number,
    seconds: number,
  ): Promise<boolean>;
  paid<T>(
    name: string,
    cost: number,
    run: () => Promise<T>,
    admit?: () => Promise<void>,
  ): Promise<T>;
  /**
   * Runs one provider call inside the provider's shared per-minute, per-hour, daily and
   * concurrency caps. Throws ProviderBusy when a short window stays full and ProviderExhausted
   * when a 24-hour cap is spent.
   */
  capped<T>(
    provider: CappedProvider,
    usage: CapUsage,
    run: () => Promise<T>,
  ): Promise<T>;
  /** Adds usage the provider reports after a call (OpenAlex's USD cost header). */
  record(
    provider: CappedProvider,
    measure: CapMeasure,
    amount: number,
  ): Promise<void>;
  /** Marks a provider's daily budget spent, as reported by the provider itself. */
  exhaust(provider: CappedProvider, resetMs: number): Promise<void>;
}
class NoActiveKey extends Error {}

/** A transient Firecrawl failure after the pool's retry has finished or could not be admitted. */
export class FirecrawlUnavailable extends ProviderError {}

function transientStatus(error: unknown) {
  if (error instanceof ProviderError) {
    const { httpStatus } = error;
    return httpStatus === 408 || (httpStatus >= 500 && httpStatus < 600)
      ? httpStatus
      : undefined;
  }
  if (!(error instanceof Error)) return undefined;
  if (error.name === "TimeoutError" || error.name === "AbortError") return 408;
  // Node fetch wraps socket and connection errors in a TypeError with a coded cause.
  const cause: unknown = error.cause;
  const network = cause instanceof Error ? cause : error;
  if (!("code" in network) || typeof network.code !== "string")
    return undefined;
  if (/^(ETIMEDOUT|UND_ERR_(CONNECT|HEADERS|BODY)_TIMEOUT)$/.test(network.code))
    return 408;
  if (
    /^(ECONNRESET|ECONNREFUSED|EPIPE|EAI_AGAIN|UND_ERR_SOCKET)$/.test(
      network.code,
    )
  )
    return 503;
  return undefined;
}

export class FirecrawlPool {
  private readonly config: GenerationConfig;
  private readonly guard: ProviderGuard;
  private readonly http: typeof request;
  constructor(
    config: GenerationConfig,
    guard: ProviderGuard,
    http: typeof request = request,
  ) {
    this.config = config;
    this.guard = guard;
    this.http = http;
  }
  async call(operation: "search" | "scrape", input: string) {
    const c = this.config;
    const keys = new Map(
      c.FIRECRAWL_API_KEYS.map((key) => [digest(key).slice(0, 8), key]),
    );
    const credits = operation === "search" ? 2 : 1;
    const body =
      operation === "search"
        ? { query: input, limit: 8, sources: ["web"] }
        : {
            url: input,
            formats: ["markdown"],
            onlyMainContent: true,
            timeout: 8000,
          };
    let transientFailure: FirecrawlUnavailable | undefined;
    for (let rotations = 0; keys.size > 0 && rotations <= keys.size;) {
      let token = "";
      let slot: { fp: string; lease: string } | undefined;
      const admit = async () => {
        const reservation = await this.guard.acquire(
          [...keys.keys()],
          c,
          credits,
        );
        if (reservation === "busy") throw new ProviderBusy(4000);
        if (reservation === "fallback" || reservation === "exhausted")
          throw new NoActiveKey();
        slot = reservation;
        token = keys.get(reservation.fp) ?? "";
        if (!token) throw new Error("Unknown lease");
      };
      let status = 200,
        ms = 60000;
      try {
        const data = await this.guard.paid(
          "firecrawl",
          credits * c.FIRECRAWL_COST_MICRO_USD,
          async () => {
            try {
              return await withDependency("firecrawl", async () => {
                try {
                  return await this.http(
                    c.FIRECRAWL_API_URL.replace(/\/$/, "") + "/v2/" + operation,
                    {
                      method: "POST",
                      headers: {
                        Authorization: "Bearer " + token,
                        "Content-Type": "application/json",
                      },
                      body: JSON.stringify(body),
                    },
                  );
                } catch (error) {
                  const transient = transientStatus(error);
                  status =
                    error instanceof ProviderError
                      ? error.httpStatus
                      : (transient ?? 503);
                  ms = error instanceof ProviderError ? error.retryMs : 60000;
                  if (transient !== undefined)
                    throw new FirecrawlUnavailable(transient, ms);
                  throw error;
                }
              });
            } finally {
              if (slot)
                await this.guard.release(slot.fp, slot.lease, status, ms);
            }
          },
          admit,
        );
        return { provider: "FIRECRAWL" as const, data };
      } catch (error) {
        if (error instanceof FirecrawlUnavailable) {
          if (transientFailure) throw error;
          transientFailure = error;
          // The previous lease is released and its usage settled before retry admission.
          await delay(250);
          continue;
        }
        if (
          transientFailure &&
          (error instanceof ProviderBusy || error instanceof NoActiveKey)
        )
          throw transientFailure;
        if (error instanceof NoActiveKey) break;
        if (!(error instanceof ProviderError)) throw error;
        // A scrape refusal applies to this URL. Skip key rotation and try Jina.
        if (operation === "scrape" && error.httpStatus === 403) break;
        if (![401, 402, 429].includes(error.httpStatus)) throw error;
        rotations++;
      }
    }
    const url =
      operation === "search"
        ? "https://s.jina.ai/?q=" + encodeURIComponent(input)
        : "https://r.jina.ai/" + input;
    const headers: Record<string, string> = {
      Accept: "application/json",
      "X-Timeout": "8",
    };
    if (c.JINA_API_KEY) headers["Authorization"] = "Bearer " + c.JINA_API_KEY;
    const data = await this.guard.capped("jina", {}, () =>
      this.guard.paid("jina", c.JINA_COST_MICRO_USD, () =>
        withDependency("jina", () => this.http(url, { headers })),
      ),
    );
    return { provider: "JINA_READER" as const, data };
  }
}
