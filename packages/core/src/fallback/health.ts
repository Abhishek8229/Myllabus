import {
  cappedProviders,
  essentialServices,
  generationConfig,
  infrastructureFailure,
  serviceLabel,
  withDependency,
} from "@myllabus/config";
import { pingDatabase } from "@myllabus/db";
import {
  markProviderExhausted,
  msUntilMidnight,
  pingRedis,
  providerStates,
} from "@myllabus/queue";
import type { ServiceStatus } from "./view.ts";

const essential = new Set<string>(essentialServices);

/**
 * Live status of PostgreSQL and Redis plus the recorded state of every capped provider. Each
 * check is isolated, so a database outage still reports Redis and the providers.
 */
export async function serviceHealth(): Promise<ServiceStatus[]> {
  const c = generationConfig();
  const [database, redis] = await Promise.allSettled([
    withDependency("postgres", pingDatabase),
    withDependency("redis", pingRedis),
  ]);
  const result: ServiceStatus[] = [
    {
      service: "postgres",
      label: serviceLabel("postgres", c),
      essential: true,
      state: database.status === "fulfilled" ? "ok" : "down",
      ...(database.status === "rejected"
        ? {
            code:
              infrastructureFailure(database.reason)?.code ?? "DATABASE_ERROR",
          }
        : {}),
    },
    {
      service: "redis",
      label: serviceLabel("redis", c),
      essential: true,
      state: redis.status === "fulfilled" ? "ok" : "down",
      ...(redis.status === "rejected"
        ? { code: infrastructureFailure(redis.reason)?.code ?? "REDIS_ERROR" }
        : {}),
    },
  ];
  let states: Awaited<ReturnType<typeof providerStates>> | null = null;
  // Without Redis the caps cannot be read; the Redis entry above already reports the outage.
  if (redis.status === "fulfilled")
    states = await providerStates().catch(() => null);
  if (!states) return result;
  for (const provider of cappedProviders) {
    const note = states.find((s) => s.provider === provider)?.state ?? null;
    result.push({
      service: provider,
      label: serviceLabel(provider, c),
      essential: essential.has(provider),
      state: note?.state ?? "ok",
      ...(note?.status !== undefined ? { status: note.status } : {}),
      ...(note?.state === "exhausted" ? { code: "PROVIDER_CAP_EXCEEDED" } : {}),
      ...(note?.window ? { window: note.window } : {}),
      ...(note?.scope ? { scope: note.scope } : {}),
      ...(note?.resetAt ? { resetAt: note.resetAt } : {}),
    });
  }
  return result;
}

/** Records that today's LLM budget (LLM_DAILY_BUDGET_USD) is spent, for the status banner. */
export async function noteLlmBudgetExhausted() {
  await markProviderExhausted(
    "llm",
    "utc-day",
    msUntilMidnight("UTC"),
    "budget",
  );
}
