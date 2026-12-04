import { randomUUID } from "node:crypto";
import { getRedis } from "./index.ts";
import type { GenerationConfig } from "@myllabus/config";
import {
  capKey,
  markProviderExhausted,
  msUntilMidnight,
} from "./provider-caps.ts";
// Redis TIME and sorted sets enforce a hard ceiling in every rolling minute across workers.
const acquire = `
local clock=redis.call('TIME')
local now=tonumber(clock[1])*1000+math.floor(tonumber(clock[2])/1000)
local function available(k,cap,span)
 redis.call('ZREMRANGEBYSCORE',k,'-inf',now-span)
 return redis.call('ZCARD',k)<tonumber(cap)
end
local function add(k,span)
 redis.call('ZADD',k,now,ARGV[1]); redis.call('PEXPIRE',k,span+1000)
end
local best=nil
local last=math.huge
local active=false
for i=1,#KEYS do
 local k='fc:key:'..KEYS[i]
 local blocked=redis.call('EXISTS',k..':blocked')==1
 local credits=tonumber(redis.call('GET',k..':credits') or '0')
 if not blocked and credits+tonumber(ARGV[8])<=tonumber(ARGV[7]) then
  active=true
  if available(k..':rpm',ARGV[4],60000) and available(k..':leases',ARGV[5],15000) then
   local used=tonumber(redis.call('GET',k..':used') or '0')
   if used<last then best=KEYS[i]; last=used end
  end
 end
end
if not active then return 'fallback' end
local today=tonumber(redis.call('GET',ARGV[9]) or '0')
if today+tonumber(ARGV[8])>tonumber(ARGV[10]) then return 'exhausted' end
if not best or not available('fc:global:rpm',ARGV[2],60000) or not available('fc:global:leases',ARGV[3],15000) then return 'busy' end
local k='fc:key:'..best
add('fc:global:rpm',60000);add('fc:global:leases',15000);add(k..':rpm',60000);add(k..':leases',15000)
redis.call('SET',k..':used',redis.call('INCR','fc:sequence'))
redis.call('INCRBY',k..':credits',ARGV[8]);redis.call('PEXPIREAT',k..':credits',ARGV[6])
redis.call('INCRBY',ARGV[9],ARGV[8]); if redis.call('PTTL',ARGV[9])<0 then redis.call('PEXPIRE',ARGV[9],ARGV[11]) end
return best`;
/**
 * Reserves one Firecrawl call. "fallback" means no key is active (send the call to Jina),
 * "exhausted" means today's FIRECRAWL_DAILY_CREDITS are spent, and "busy" means a minute or
 * concurrency window is full.
 */
export async function acquireFirecrawl(
  fingerprints: string[],
  c: GenerationConfig,
  credits: number,
) {
  const lease = randomUUID();
  const now = new Date();
  const reset = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  const daily = { id: "credits", scope: "utc-day" } as const;
  const result = await getRedis().eval(
    acquire,
    fingerprints.length,
    ...fingerprints,
    lease,
    c.FIRECRAWL_GLOBAL_RPM,
    c.FIRECRAWL_GLOBAL_CONCURRENCY,
    c.FIRECRAWL_PER_KEY_RPM,
    c.FIRECRAWL_PER_KEY_CONCURRENCY,
    reset,
    c.FIRECRAWL_PER_KEY_MONTHLY_CREDITS,
    credits,
    capKey("firecrawl", daily, now),
    c.FIRECRAWL_DAILY_CREDITS,
    msUntilMidnight("UTC", now) + 3600000,
  );
  if (result === "exhausted") {
    await markProviderExhausted(
      "firecrawl",
      "utc-day",
      msUntilMidnight("UTC", now),
      "credits",
    );
    return result;
  }
  if (result === "busy" || result === "fallback") return result;
  if (typeof result !== "string" || !fingerprints.includes(result))
    throw new Error("Invalid lease response");
  return { fp: result, lease };
}
export async function releaseFirecrawl(
  fp: string,
  lease: string,
  status: number,
  delayMs: number,
) {
  const now = new Date();
  const reset =
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1) - now.getTime();
  const k = "fc:key:" + fp;
  const tx = getRedis()
    .multi()
    .zrem("fc:global:leases", lease)
    .zrem(k + ":leases", lease);
  // Concurrent requests for the same key can finish out of order.
  // A late cooldown must never re-enable a disabled or exhausted key.
  if (status === 401) tx.set(k + ":blocked", "disabled");
  else if (status === 402 || status === 429)
    tx.eval(
      `
      local state=redis.call('GET',KEYS[1])
      if state=='disabled' or (state=='exhausted' and ARGV[1]~='exhausted') then return 0 end
      local ms=tonumber(ARGV[2])
      if state==ARGV[1] then ms=math.max(ms,redis.call('PTTL',KEYS[1])) end
      return redis.call('SET',KEYS[1],ARGV[1],'PX',ms)
    `,
      1,
      k + ":blocked",
      status === 402 ? "exhausted" : "cooldown",
      status === 402 ? Math.max(1, reset) : Math.max(1000, delayMs),
    );
  const results = await tx.exec();
  if (!results || results.some(([error]) => error))
    throw new Error("Lease release failed");
}
export async function takeUnits(
  key: string,
  units: number,
  maximum: number,
  ttlSeconds: number,
) {
  return (
    (await getRedis().eval(
      "local n=tonumber(redis.call('GET',KEYS[1]) or '0'); if n+tonumber(ARGV[1])>tonumber(ARGV[2]) then return 0 end; redis.call('INCRBY',KEYS[1],ARGV[1]);redis.call('EXPIRE',KEYS[1],ARGV[3],'NX');return 1",
      1,
      key,
      units,
      maximum,
      ttlSeconds,
    )) === 1
  );
}
export async function chargeGeneration(
  userId: string,
  jobId: string,
  capacity: number,
) {
  return (
    (await getRedis().eval(
      `local now=tonumber(redis.call('TIME')[1])
 redis.call('ZREMRANGEBYSCORE',KEYS[1],'-inf',now-86400)
 if redis.call('ZSCORE',KEYS[1],ARGV[1]) then return 1 end
 if redis.call('ZCARD',KEYS[1])>=tonumber(ARGV[2]) then return 0 end
 redis.call('ZADD',KEYS[1],now,ARGV[1]);redis.call('EXPIRE',KEYS[1],86401);return 1`,
      1,
      "gen:user:" + userId,
      jobId,
      capacity,
    )) === 1
  );
}
