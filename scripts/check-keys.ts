import { getDatabaseUrl, getRedisUrl } from "@myllabus/config";
import { loadKeyCheckConfig } from "@myllabus/config/key-check";
import { Redis } from "ioredis";
import pg from "pg";
import { apiChecks } from "./key-probes.ts";
import type { CheckResult } from "./key-probes.ts";

async function postgres() {
  const client = new pg.Client({
    connectionString: getDatabaseUrl(),
    connectionTimeoutMillis: 5000,
    query_timeout: 5000,
  });
  client.on("error", () => undefined);
  try {
    await client.connect();
    await client.query("SELECT 1");
    return { passed: true };
  } finally {
    await client.end();
  }
}

async function redis() {
  const client = new Redis(getRedisUrl(), {
    lazyConnect: true,
    connectTimeout: 5000,
    commandTimeout: 5000,
    maxRetriesPerRequest: 0,
    retryStrategy: () => null,
  });
  client.on("error", () => undefined);
  try {
    await client.connect();
    const reply: unknown = await client.ping();
    return { passed: reply === "PONG" };
  } finally {
    client.disconnect();
  }
}

interface Row extends CheckResult {
  label: string;
  skipped?: boolean;
}

async function report(
  label: string,
  run?: () => Promise<CheckResult>,
): Promise<Row> {
  if (!run) return { label, passed: false, skipped: true, detail: "Key unset" };
  try {
    return { label, ...(await run()) };
  } catch {
    return {
      label,
      passed: false,
      detail: "Connection or configuration failed",
    };
  }
}

function print(rows: Row[]) {
  const table = [
    ["Provider", "Result", "HTTP", "Quota", "Detail"],
    ...rows.map((row) => [
      row.label,
      row.skipped ? "SKIP" : row.passed ? "PASS" : "FAIL",
      row.status === undefined ? "-" : String(row.status),
      row.quota?.length ? row.quota : "-",
      row.detail ?? "-",
    ]),
  ];
  const widths =
    table[0]?.map((_, index) =>
      Math.max(...table.map((line) => (line[index] ?? "").length)),
    ) ?? [];
  process.stdout.write(
    table
      .map((line) =>
        line
          .map((value, index) => value.padEnd(widths[index] ?? 0))
          .join("  ")
          .trimEnd(),
      )
      .join("\n") + "\n",
  );
  if (rows.some((row) => !row.passed && !row.skipped)) process.exitCode = 1;
}

async function main() {
  const { config, undocumentedCount } = loadKeyCheckConfig();
  // A few requests at once keep the command responsive without bursting the key pool.
  const checks = [
    { label: "PostgreSQL", run: postgres },
    { label: "Redis", run: redis },
    ...apiChecks(config),
  ];
  const rows: Row[] = [
    {
      label: ".env names",
      passed: undocumentedCount === 0,
      ...(undocumentedCount
        ? { detail: String(undocumentedCount) + " undocumented names" }
        : {}),
    },
  ];
  for (let index = 0; index < checks.length; index += 4) {
    rows.push(
      ...(await Promise.all(
        checks
          .slice(index, index + 4)
          .map(({ label, run }) => report(label, run)),
      )),
    );
  }
  print(rows);
}

try {
  await main();
} catch {
  print([
    {
      label: "Configuration",
      passed: false,
      detail: "Could not load probe settings",
    },
  ]);
} finally {
  // The store probes have their own connections. Release the ledger's pool too.
  await import("@myllabus/db")
    .then(({ closeDatabase }) => closeDatabase())
    .catch(() => undefined);
}
