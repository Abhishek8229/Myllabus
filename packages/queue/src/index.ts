import { getRedisUrl } from "@myllabus/config";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { queueNames } from "./names.ts";

let redis: Redis | undefined;

export function getRedis() {
  redis ??= new Redis(getRedisUrl(), {
    lazyConnect: true,
    connectTimeout: 2_000,
    commandTimeout: 2_000,
    maxRetriesPerRequest: 1,
  });
  return redis;
}

export async function pingRedis() {
  await getRedis().ping();
}

export function createMaintenanceQueue() {
  return new Queue(queueNames.maintenance, {
    connection: getRedis(),
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: "exponential", delay: 1_000, jitter: 0.5 },
      removeOnComplete: { age: 86_400, count: 1_000 },
      removeOnFail: { age: 604_800, count: 5_000 },
    },
  });
}

export async function incrementWithExpiry(key: string, ttlSeconds: number) {
  const count = await getRedis().eval(
    `local count = redis.call('INCR', KEYS[1])
     if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
     return count`,
    1,
    key,
    ttlSeconds,
  );
  if (typeof count !== "number") {
    throw new Error("Redis did not return a counter value");
  }
  return count;
}

export function closeRedis() {
  redis?.disconnect();
  redis = undefined;
}
export {
  acquireFirecrawl,
  releaseFirecrawl,
  takeUnits,
  chargeGeneration,
} from "./limits.ts";
export * from "./generation.ts";
export { admit, RateLimited } from "./access-limits.ts";
export {
  ProviderCapExceeded,
  acquireProvider,
  recordProviderUsage,
  markProviderExhausted,
  backoffProvider,
  reportProviderError,
  reportProviderSuccess,
  providerStates,
  providerRemaining,
  capKey,
  msUntilMidnight,
} from "./provider-caps.ts";
export type { ProviderState } from "./provider-caps.ts";
