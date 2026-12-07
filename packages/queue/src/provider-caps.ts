import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import {
  cappedProviders,
  generationConfig,
  providerCap,
  withDependency,
} from "@myllabus/config";
import type {
  CapMeasure,
  CapScope,
  CapUsage,
  CappedProvider,
  CapWindow,
} from "@myllabus/config";
import { getRedis } from "./index.ts";

/**
 * Shared Redis caps for every external provider (AGENTS.md section 10). One Lua script checks
 * every window of a provider and charges them together, so concurrent web and worker processes
 * can never pass a cap between them. Minute and hour windows roll (sorted sets of weighted
 * entries); daily windows are counters keyed by the UTC or Pacific calendar day, matching how
 * each provider resets its own quota.
 */
export class ProviderCapExceeded extends Error {
  readonly provider: CappedProvider;
  readonly scope: CapScope | "concurrency" | "backoff";
  readonly retryMs: number;
  /** True when a 24-hour cap is spent; waiting minutes will not help. */
  readonly daily: boolean;
  constructor(
    provider: CappedProvider,
    scope: CapScope | "concurrency" | "backoff",
    retryMs: number,
  ) {
    super("PROVIDER_CAP_" + provider.toUpperCase());
    this.provider = provider;
    this.scope = scope;
    this.retryMs = retryMs;
    this.daily = scope === "utc-day" || scope === "pacific-day";
  }
}

/**
 * Concurrency leases (LLM_CONCURRENCY and the like) are short and renewed while their call runs,
 * so a crashed or restarted process frees its slot within `leaseTtlMs`. A fixed lease as long
 * as the call timeout held both LLM slots for three minutes after two calls stalled (request
 * 01a24d1e), and every other build waited behind them.
 */
export const leaseTtlMs = 30000;
const leaseHeartbeatMs = 10000;
const heartbeatScript =
  "local t=redis.call('TIME') local now=tonumber(t[1])*1000+math.floor(tonumber(t[2])/1000) if redis.call('ZSCORE',KEYS[1],ARGV[1]) then redis.call('ZADD',KEYS[1],now,ARGV[1]) redis.call('PEXPIRE',KEYS[1],ARGV[2]) end return 0";
const spans: Record<"minute" | "hour", number> = {
  minute: 60000,
  hour: 3600000,
};

/** Milliseconds until the next midnight in a time zone. */
export function msUntilMidnight(timeZone: string, now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const elapsed =
    (Number(parts["hour"]) * 3600 +
      Number(parts["minute"]) * 60 +
      Number(parts["second"])) *
      1000 +
    now.getMilliseconds();
  return Math.max(1000, 86400000 - elapsed);
}
function zoneOf(scope: CapScope) {
  return scope === "pacific-day" ? "America/Los_Angeles" : "UTC";
}
export function dayOf(scope: CapScope, now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: zoneOf(scope) }).format(
    now,
  );
}
/** The Redis key of one cap window. Firecrawl's key-pool script uses the same daily key. */
export function capKey(
  provider: CappedProvider,
  window: Pick<CapWindow, "id" | "scope">,
  now = new Date(),
) {
  const base = "cap:" + provider + ":" + window.id;
  return window.scope === "minute" || window.scope === "hour"
    ? base
    : base + ":" + dayOf(window.scope, now);
}
const stateKey = (provider: string) => "cap:" + provider + ":state";
const backoffKey = (provider: string) => "cap:" + provider + ":backoff";
const leaseKey = (provider: string) => "cap:" + provider + ":leases";

const acquireScript = `
local t=redis.call('TIME')
local now=tonumber(t[1])*1000+math.floor(tonumber(t[2])/1000)
local n=tonumber(ARGV[2])
local member=ARGV[1]
local b=redis.call('PTTL',KEYS[n+2])
if b>0 then return {0,b,0} end
local function rolling(k,span)
 redis.call('ZREMRANGEBYSCORE',k,'-inf',now-span)
 local sum=0
 for _,m in ipairs(redis.call('ZRANGE',k,0,-1)) do sum=sum+tonumber(string.match(m,':(%d+)$')) end
 return sum
end
for i=1,n do
 local o=2+(i-1)*4
 local kind=ARGV[o+1]; local span=tonumber(ARGV[o+2]); local limit=tonumber(ARGV[o+3]); local cost=tonumber(ARGV[o+4])
 local k=KEYS[i]
 local used
 if kind=='r' then used=rolling(k,span) else used=tonumber(redis.call('GET',k) or '0') end
 if (cost>0 and used+cost>limit) or (cost==0 and used>=limit) then
  local wait=span
  if kind=='r' then
   local oldest=redis.call('ZRANGE',k,0,0,'WITHSCORES')
   if oldest[2] then wait=tonumber(oldest[2])+span-now end
  else
   local ttl=redis.call('PTTL',k)
   if ttl>0 then wait=ttl end
  end
  return {0,math.max(wait,1),i}
 end
end
local lk=KEYS[n+1]
local llimit=tonumber(ARGV[3+n*4]); local lttl=tonumber(ARGV[4+n*4])
if llimit>0 then
 redis.call('ZREMRANGEBYSCORE',lk,'-inf',now-lttl)
 if redis.call('ZCARD',lk)>=llimit then return {0,250,n+1} end
end
for i=1,n do
 local o=2+(i-1)*4
 local kind=ARGV[o+1]; local span=tonumber(ARGV[o+2]); local cost=tonumber(ARGV[o+4])
 local k=KEYS[i]
 if cost>0 then
  if kind=='r' then
   redis.call('ZADD',k,now,member..':'..i..':'..cost); redis.call('PEXPIRE',k,span+1000)
  else
   redis.call('INCRBY',k,cost)
   if redis.call('PTTL',k)<0 then redis.call('PEXPIRE',k,span) end
  end
 end
end
if llimit>0 then redis.call('ZADD',lk,now,member); redis.call('PEXPIRE',lk,lttl+1000) end
return {1,0,0}`;

const reply = z.tuple([z.number(), z.number(), z.number()]);

function windowArgs(window: CapWindow, cost: number, now: Date) {
  if (window.scope === "minute" || window.scope === "hour") {
    // A single batch larger than a rolling cap fills the window instead of waiting forever.
    return [
      "r",
      spans[window.scope],
      window.limit,
      Math.min(cost, window.limit),
    ];
  }
  // Daily keys outlive the day by an hour so late readers still see the final count.
  return [
    "f",
    msUntilMidnight(zoneOf(window.scope), now) + 3600000,
    window.limit,
    cost,
  ];
}

/**
 * Takes one slot of a provider. Short windows (minute, hour, concurrency, provider backoff) are
 * waited out in-process up to PROVIDER_WAIT_MS; a spent daily cap fails at once and marks the
 * provider exhausted until its reset. The returned function releases the concurrency lease.
 */
export async function acquireProvider(
  provider: CappedProvider,
  usage: CapUsage = {},
  options: { waitMs?: number } = {},
) {
  const c = generationConfig();
  const leaseMs = leaseTtlMs;
  const cap = providerCap(provider, c);
  const deadline = Date.now() + (options.waitMs ?? c.PROVIDER_WAIT_MS);
  const member = randomUUID();
  const cost = (w: CapWindow) =>
    usage[w.measure] ?? (w.measure === "requests" ? 1 : 0);
  // A call is checked against the windows it uses (a videos.list call spends units, not a
  // search) and against post-charged windows, which only refuse once already spent.
  const windows = cap.windows.filter(
    (w) => cost(w) > 0 || w.measure === "microUsd",
  );
  for (;;) {
    const now = new Date();
    const keys = [
      ...windows.map((w) => capKey(provider, w, now)),
      leaseKey(provider),
      backoffKey(provider),
    ];
    const args = windows.flatMap((w) => windowArgs(w, cost(w), now));
    const [ok, wait, index] = reply.parse(
      await withDependency("redis", () =>
        getRedis().eval(
          acquireScript,
          keys.length,
          ...keys,
          member,
          windows.length,
          ...args,
          cap.concurrency ?? 0,
          leaseMs,
        ),
      ),
    );
    if (ok === 1) {
      let released = false;
      // Renew the lease while the call runs; a missed beat only shortens the lease.
      const heartbeat = cap.concurrency
        ? setInterval(() => {
            getRedis()
              .eval(
                heartbeatScript,
                1,
                leaseKey(provider),
                member,
                leaseMs + 1000,
              )
              .catch(() => undefined);
          }, leaseHeartbeatMs).unref()
        : undefined;
      return async () => {
        if (released || !cap.concurrency) return;
        released = true;
        clearInterval(heartbeat);
        await withDependency("redis", () =>
          getRedis().zrem(leaseKey(provider), member),
        );
      };
    }
    const window = index > 0 ? windows[index - 1] : undefined;
    const scope =
      index === 0 ? "backoff" : window ? window.scope : "concurrency";
    if (scope === "utc-day" || scope === "pacific-day") {
      // The daily counter outlives its day by an hour (see windowArgs), so its TTL is not the
      // reset. The provider resets at midnight in the window's zone.
      const resetMs = msUntilMidnight(zoneOf(scope), new Date());
      await markProviderExhausted(provider, scope, resetMs, window?.id);
      throw new ProviderCapExceeded(provider, scope, resetMs);
    }
    if (Date.now() + wait > deadline)
      throw new ProviderCapExceeded(provider, scope, wait);
    await delay(wait + Math.floor(Math.random() * 100));
  }
}

/** Adds usage known only after the response, such as OpenAlex's per-request USD cost header. */
export async function recordProviderUsage(
  provider: CappedProvider,
  measure: CapMeasure,
  amount: number,
) {
  if (!(amount > 0)) return;
  const now = new Date();
  for (const window of providerCap(provider, generationConfig()).windows) {
    if (window.measure !== measure) continue;
    const key = capKey(provider, window, now);
    if (window.scope === "minute" || window.scope === "hour") {
      await getRedis()
        .multi()
        .zadd(key, Date.now(), randomUUID() + ":0:" + String(Math.ceil(amount)))
        .pexpire(key, spans[window.scope] + 1000)
        .exec();
    } else {
      const ttl = msUntilMidnight(zoneOf(window.scope), now) + 3600000;
      await getRedis().eval(
        "redis.call('INCRBY',KEYS[1],ARGV[1]); if redis.call('PTTL',KEYS[1])<0 then redis.call('PEXPIRE',KEYS[1],ARGV[2]) end",
        1,
        key,
        Math.ceil(amount),
        ttl,
      );
    }
  }
}

export const providerStateSchema = z.object({
  state: z.enum(["exhausted", "throttled", "error"]),
  scope: z.string().optional(),
  window: z.string().optional(),
  status: z.number().int().optional(),
  resetAt: z.iso.datetime().optional(),
  at: z.iso.datetime(),
});
export type ProviderState = z.infer<typeof providerStateSchema>;

// Exhausted is the strongest state; a later error or throttle never replaces it.
const setState = `
local cur=redis.call('GET',KEYS[1])
if cur and ARGV[3]~='exhausted' and string.find(cur,'"state":"exhausted"',1,true) then return 0 end
redis.call('SET',KEYS[1],ARGV[1],'PX',ARGV[2])
return 1`;

/** Marks a provider as out of its 24-hour quota until the window resets. */
export async function markProviderExhausted(
  provider: CappedProvider,
  scope: CapScope,
  resetMs: number,
  window?: string,
) {
  const at = new Date();
  const value: ProviderState = {
    state: "exhausted",
    scope,
    ...(window ? { window } : {}),
    resetAt: new Date(at.getTime() + resetMs).toISOString(),
    at: at.toISOString(),
  };
  await getRedis().eval(
    setState,
    1,
    stateKey(provider),
    JSON.stringify(value),
    Math.max(1000, Math.ceil(resetMs)),
    "exhausted",
  );
}

/** Honors a provider 429: every process waits until `retryMs` passes. */
export async function backoffProvider(
  provider: CappedProvider,
  retryMs: number,
) {
  const ms = Math.max(1000, Math.ceil(retryMs));
  const at = new Date();
  await getRedis().eval(
    "if redis.call('PTTL',KEYS[1])<tonumber(ARGV[1]) then redis.call('SET',KEYS[1],'1','PX',ARGV[1]) end",
    1,
    backoffKey(provider),
    ms,
  );
  const value: ProviderState = {
    state: "throttled",
    status: 429,
    resetAt: new Date(at.getTime() + ms).toISOString(),
    at: at.toISOString(),
  };
  await getRedis().eval(
    setState,
    1,
    stateKey(provider),
    JSON.stringify(value),
    Math.max(ms, 60000),
    "throttled",
  );
}

/** Records a provider failure (5xx, timeout, authentication) for ten minutes. */
export async function reportProviderError(
  provider: CappedProvider,
  status: number,
) {
  const value: ProviderState = {
    state: "error",
    status,
    at: new Date().toISOString(),
  };
  await getRedis().eval(
    setState,
    1,
    stateKey(provider),
    JSON.stringify(value),
    600000,
    "error",
  );
}

/** Clears an error or throttle note after a successful call. Exhaustion stays until reset. */
export async function reportProviderSuccess(provider: CappedProvider) {
  await getRedis().eval(
    "local cur=redis.call('GET',KEYS[1]) if cur and not string.find(cur,'\"state\":\"exhausted\"',1,true) then redis.call('DEL',KEYS[1]) end return 0",
    1,
    stateKey(provider),
  );
}

/** The recorded state of every capped provider; providers without a note are healthy. */
export async function providerStates() {
  const raw = await withDependency("redis", () =>
    getRedis().mget(...cappedProviders.map(stateKey)),
  );
  return cappedProviders.map((provider, i) => {
    const text = raw[i];
    let state: ProviderState | null = null;
    if (text) {
      try {
        const parsed = providerStateSchema.safeParse(JSON.parse(text));
        if (parsed.success) state = parsed.data;
      } catch {
        state = null;
      }
    }
    return { provider, state };
  });
}

/** What is left in one window right now. */
export async function providerRemaining(
  provider: CappedProvider,
  windowId: string,
) {
  const window = providerCap(provider, generationConfig()).windows.find(
    (w) => w.id === windowId,
  );
  if (!window) throw new Error("Unknown cap window");
  const key = capKey(provider, window);
  if (window.scope === "minute" || window.scope === "hour") {
    const redis = getRedis();
    await redis.zremrangebyscore(key, "-inf", Date.now() - spans[window.scope]);
    const members = await redis.zrange(key, 0, -1);
    const used = members.reduce(
      (sum, m) => sum + Number(/:(\d+)$/.exec(m)?.[1] ?? 0),
      0,
    );
    return Math.max(0, window.limit - used);
  }
  return Math.max(0, window.limit - Number((await getRedis().get(key)) ?? 0));
}
