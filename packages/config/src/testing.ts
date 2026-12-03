import { z } from "zod";

const optionalUrl = (protocol: RegExp) =>
  z
    .string()
    .trim()
    .transform((value) => value || undefined)
    .pipe(z.url({ protocol }).optional())
    .optional();

const schema = z.object({
  TEST_DATABASE_URL: optionalUrl(/^postgres(?:ql)?$/),
  TEST_REDIS_URL: optionalUrl(/^rediss?$/),
});

/**
 * Shared PostgreSQL and Redis servers for integration tests (CI service containers).
 * Returns undefined when neither is set, so the harness starts Testcontainers instead.
 * Each test file still gets its own database and Redis logical database.
 */
export function getIntegrationStores() {
  const { TEST_DATABASE_URL, TEST_REDIS_URL } = schema.parse(process.env);
  if (!TEST_DATABASE_URL && !TEST_REDIS_URL) return undefined;
  if (!TEST_DATABASE_URL || !TEST_REDIS_URL)
    throw new Error(
      "Set both TEST_DATABASE_URL and TEST_REDIS_URL, or neither.",
    );
  return { databaseUrl: TEST_DATABASE_URL, redisUrl: TEST_REDIS_URL };
}
