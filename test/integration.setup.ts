// Loaded by the Vitest "integration" project before every *.int.test.ts file. Each file gets its
// own migrated PostgreSQL database and Redis logical database, so files can run in parallel.
// Application code reads DATABASE_URL and REDIS_URL lazily through @myllabus/config.
import { afterAll, beforeAll, vi } from "vitest";
import { provisionStores } from "./stores.ts";
import type { Stores } from "./stores.ts";

let stores: Stores | undefined;

beforeAll(async () => {
  stores = await provisionStores();
  vi.stubEnv("DATABASE_URL", stores.databaseUrl);
  vi.stubEnv("REDIS_URL", stores.redisUrl);
}, 180_000);

// Vitest runs after-hooks in reverse order, so each file closes its clients before this runs.
afterAll(async () => {
  await stores?.release();
}, 60_000);
