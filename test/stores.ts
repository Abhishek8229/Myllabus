import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { getIntegrationStores } from "@myllabus/config/testing";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { Redis } from "ioredis";
import pg from "pg";
import { GenericContainer, Wait } from "testcontainers";

export interface Stores {
  databaseUrl: string;
  redisUrl: string;
  release(): Promise<void>;
}

const root = resolve(import.meta.dirname, "..");

/** Applies the real migration history, exactly as the release step does. */
export function migrate(databaseUrl: string) {
  execFileSync(
    process.execPath,
    [resolve(root, "node_modules/prisma/build/index.js"), "migrate", "deploy"],
    { cwd: root, env: { DATABASE_URL: databaseUrl }, stdio: "pipe" },
  );
}

async function containers(): Promise<Stores> {
  const [postgres, valkey] = await Promise.all([
    new PostgreSqlContainer("pgvector/pgvector:pg17").start(),
    new GenericContainer("valkey/valkey:8")
      .withCommand(["valkey-server", "--maxmemory-policy", "noeviction"])
      .withExposedPorts(6379)
      .withWaitStrategy(Wait.forLogMessage(/Ready to accept connections/))
      .start(),
  ]);
  return {
    databaseUrl: postgres.getConnectionUri(),
    redisUrl:
      "redis://" +
      valkey.getHost() +
      ":" +
      valkey.getMappedPort(6379).toString(),
    async release() {
      await Promise.all([postgres.stop(), valkey.stop()]);
    },
  };
}

// A fresh database per test file on a shared server. The name is generated here, never input.
async function database(adminUrl: string) {
  const name = "myllabus_it_" + randomBytes(6).toString("hex");
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    await admin.query('CREATE DATABASE "' + name + '"');
  } finally {
    await admin.end();
  }
  const url = new URL(adminUrl);
  url.pathname = "/" + name;
  return {
    url: url.href,
    async drop() {
      const client = new pg.Client({ connectionString: adminUrl });
      await client.connect();
      try {
        await client.query(
          'DROP DATABASE IF EXISTS "' + name + '" WITH (FORCE)',
        );
      } finally {
        await client.end();
      }
    },
  };
}

// BullMQ queue names are fixed, so parallel files need separate Redis logical databases.
// Database 0 holds short-lived leases that hand out indexes 1..n-1.
async function redisDatabase(serverUrl: string) {
  const base = new URL(serverUrl);
  base.pathname = "/0";
  const control = new Redis(base.href, { maxRetriesPerRequest: 1 });
  const token = randomUUID();
  try {
    const reply: unknown = await control.config("GET", "databases");
    const total = Array.isArray(reply) ? Number((reply as unknown[])[1]) : NaN;
    if (!Number.isInteger(total) || total < 2)
      throw new Error("The Redis server needs at least two logical databases");
    const deadline = Date.now() + 120_000;
    for (;;) {
      for (let index = 1; index < total; index++) {
        const lease = "myllabus:test:redis-db:" + index.toString();
        if (await control.set(lease, token, "EX", 3600, "NX")) {
          const url = new URL(serverUrl);
          url.pathname = "/" + index.toString();
          const scoped = new Redis(url.href, { maxRetriesPerRequest: 1 });
          await scoped.flushdb();
          scoped.disconnect();
          return {
            url: url.href,
            async free() {
              const cleanup = new Redis(url.href, { maxRetriesPerRequest: 1 });
              try {
                await cleanup.flushdb();
              } finally {
                cleanup.disconnect();
              }
              await control.eval(
                "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0",
                1,
                lease,
                token,
              );
              control.disconnect();
            },
          };
        }
      }
      if (Date.now() > deadline)
        throw new Error("No free Redis logical database for this test file");
      await delay(250);
    }
  } catch (error) {
    control.disconnect();
    throw error;
  }
}

async function shared(urls: {
  databaseUrl: string;
  redisUrl: string;
}): Promise<Stores> {
  const [db, redis] = await Promise.all([
    database(urls.databaseUrl),
    redisDatabase(urls.redisUrl),
  ]);
  return {
    databaseUrl: db.url,
    redisUrl: redis.url,
    async release() {
      await Promise.all([db.drop(), redis.free()]);
    },
  };
}

/** Isolated PostgreSQL 17 + pgvector and Valkey stores with all migrations applied. */
export async function provisionStores(): Promise<Stores> {
  const configured = getIntegrationStores();
  const stores = configured ? await shared(configured) : await containers();
  try {
    migrate(stores.databaseUrl);
  } catch (error) {
    await stores.release();
    throw error;
  }
  return stores;
}
