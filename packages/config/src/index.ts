export { accessConfig } from "./access.ts";
export { promoConfig, promoCodePattern, lifetimePacks } from "./promos.ts";
export * from "./billing.ts";
import { z } from "zod";

const httpOrigin = z
  .url({ protocol: /^https?$/ })
  .transform((url) => new URL(url).origin);
const optionalText = z
  .string()
  .trim()
  .transform((value) => value || undefined)
  .optional();

const databaseUrl = z.url({ protocol: /^postgres(?:ql)?$/ });
const redisUrl = z.url({ protocol: /^rediss?$/ });
const runtime = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  WORKER_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
});
const auth = z
  .object({
    APP_URL: httpOrigin.default("http://localhost:3000"),
    BETTER_AUTH_URL: httpOrigin.optional(),
    BETTER_AUTH_SECRET: optionalText,
    GOOGLE_OAUTH_CLIENT_ID: optionalText,
    GOOGLE_OAUTH_CLIENT_SECRET: optionalText,
  })
  .transform((values) => ({
    baseURL: values.BETTER_AUTH_URL ?? values.APP_URL,
    secret: values.BETTER_AUTH_SECRET,
    clientId: values.GOOGLE_OAUTH_CLIENT_ID,
    clientSecret: values.GOOGLE_OAUTH_CLIENT_SECRET,
  }));

export function getRuntimeConfig() {
  return runtime.parse(process.env);
}

export function getDatabaseUrl() {
  return databaseUrl.parse(process.env["DATABASE_URL"]);
}

export function getOptionalDatabaseUrl() {
  return databaseUrl.optional().parse(process.env["DATABASE_URL"]);
}

export function getRedisUrl() {
  return redisUrl.parse(process.env["REDIS_URL"]);
}

export function getOptionalRedisUrl() {
  return redisUrl.optional().parse(process.env["REDIS_URL"]);
}

export function getGoogleAuthConfig() {
  const config = auth.parse(process.env);
  if (!config.clientId || !config.clientSecret || !config.secret) {
    return undefined;
  }

  return {
    baseURL: config.baseURL,
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    secret: z.string().min(32).parse(config.secret),
  };
}
export {
  courseLessonLimit,
  generationConfig,
  llmCallTimeoutMs,
  supportedCourseLessonLimit,
  type GenerationConfig,
} from "./generation.ts";
export * from "./provider-caps.ts";
export * from "./build-failure.ts";
export { fallbackConfig, type FallbackConfig } from "./fallback.ts";
