import { lesson } from "./material.ts";

export const postgres = [
  lesson(
    "normalization",
    "Relational modeling, normalization and tenant keys",
    65,
    "Model SaaS workspaces with normalized relations and database-enforced integrity.",
    [
      "Derive keys from business invariants",
      "Prevent cross-tenant relations with composite foreign keys",
    ],
    "Tenant 1→many Membership ←many-to-1 User. Tenant 1→many Project 1→many Task. Put role on the membership because role depends on the tenant-user pair. Copying mutable facts like the organization name to every row creates update anomalies. Use unique and foreign-key constraints for durable correctness. Give Project a unique tenant-id and project-id pair and have Task reference both. Use a denormalized read model only for a measured need, with a rebuild and reconciliation path.",
    `\`\`\`ts
type Project = { tenantId: string; id: string; title: string };
type Task = { tenantId: string; projectId: string; id: string };

export function sameProject(task: Task, project: Project): boolean {
  return task.tenantId === project.tenantId && task.projectId === project.id;
}
\`\`\``,
    "Draw the composite unique key, foreign key and delete behavior. Create a local schema and try adding a task under a project from another tenant. The helper illustrates the identity tuple, while the database constraint prevents bad rows. Make project slugs unique per tenant and test collisions in parallel.",
    "Explain the update anomaly from storing a user display name on every membership. Compare a normalized write model with a materialized reporting view and give a consistency objective after a rename.",
    [
      [
        "Where does a tenant-specific role belong?",
        "On the membership relation",
        [
          "On the global user record",
          "In CSS variables",
          "On every project title",
        ],
        "The role depends on the combined tenant and user membership key.",
      ],
      [
        "What prevents a task linking to another tenant's project?",
        "A composite tenant and project foreign key",
        ["A UI filter", "A global title constraint", "A page redirect only"],
        "A composite foreign key enforces tenant consistency in storage.",
      ],
      [
        "What can duplicated mutable data cause?",
        "Update anomalies",
        [
          "Automatic partitioning",
          "Stronger uniqueness",
          "Mandatory static rendering",
        ],
        "Copying a mutable fact can make writes leave contradictory values.",
      ],
      [
        "When is a denormalized view justified?",
        "A measured read need and a consistency or rebuild plan",
        [
          "Whenever an ORM supports it",
          "When no keys exist",
          "To avoid every transaction",
        ],
        "Denormalization trades write and reconciliation work for read performance.",
      ],
      [
        "What enforces slug uniqueness during a race?",
        "A database unique constraint",
        [
          "The browser's loading state",
          "A TypeScript string alias",
          "An earlier GET alone",
        ],
        "The database arbitrates competing inserts with its unique constraint.",
      ],
    ],
  ),
  lesson(
    "query-plans",
    "Indexing, execution plans and keyset pagination",
    95,
    "Use PostgreSQL execution plans to improve a realistic multi-tenant feed.",
    [
      "Match an index to the predicate and ordering",
      "Interpret estimates, buffers and actual execution",
    ],
    "Filter by tenant, order by created_at DESC and id DESC and return 30 rows. Index the equality prefix and sort tuple. Ensure a cursor preserves full timestamp precision and both sort columns. EXPLAIN estimates while EXPLAIN ANALYZE runs the statement. Inspect estimates versus actual rows, loops, sort operations and buffers. A sequential scan can be best for a small table or low selectivity. Batch repeated queries and measure before introducing more indexes because every index adds write and storage overhead.",
    `\`\`\`ts
import type { Pool } from "pg";

export function listProjects(pool: Pool, tenantId: string, cursor: { at: string; id: string }) {
  return pool.query<{ id: string; title: string }>(
    "SELECT id, title FROM projects WHERE tenant_id = $1 " +
    "AND (created_at, id) < ($2::timestamptz, $3::uuid) " +
    "ORDER BY created_at DESC, id DESC LIMIT 30",
    [tenantId, cursor.at, cursor.id],
  );
}
\`\`\``,
    "Create a scratch table with skewed tenants and thousands of rows. Compare EXPLAIN with EXPLAIN ANALYZE and buffers before and after adding tenant_id, created_at DESC, id DESC. Only analyze the read query in the lab. Watch the reference's explanation of plan nodes and actual timings. Keep the start-of-feed query separate when no cursor is present.",
    "Explain why PostgreSQL may ignore an existing index. Compare two workloads with different write rates and describe the measurements that justify keeping the index for each.",
    [
      [
        "Which index matches the feed?",
        "tenant_id, created_at DESC, id DESC",
        ["title only", "id and then title", "A text index on created_at"],
        "Equality scope and the full ordered cursor tuple support this query.",
      ],
      [
        "What does EXPLAIN ANALYZE do?",
        "Executes and measures the statement",
        [
          "Parses SQL only",
          "Forces index usage",
          "Always rolls back side effects",
        ],
        "EXPLAIN ANALYZE actually runs its statement.",
      ],
      [
        "Why include id in the cursor?",
        "It resolves timestamp ties",
        [
          "It hides tenant identity",
          "It authorizes a read",
          "It changes transaction isolation",
        ],
        "A unique tie-breaker gives stable ordering for equal timestamps.",
      ],
      [
        "When can a sequential scan be appropriate?",
        "When reading much of a small or low-selectivity table",
        [
          "Only when the optimizer is disabled",
          "Never when an index exists",
          "For every unique-key lookup on a huge table",
        ],
        "Reading a large fraction of rows can make a sequential scan cheaper.",
      ],
      [
        "What is a cost of more indexes?",
        "Extra write maintenance and storage",
        [
          "Fewer schema checks",
          "A browser origin change",
          "A weaker type system",
        ],
        "PostgreSQL maintains affected indexes on writes.",
      ],
    ],
  ),
  lesson(
    "transactions",
    "Transactions, isolation levels and the outbox",
    80,
    "Make a versioned write and its downstream event atomic under concurrency.",
    [
      "Compare Read Committed with Serializable",
      "Test a conditional write and outbox rollback",
    ],
    "Conditional update → durable outbox insert → commit → relay later. Read Committed uses a new snapshot for each command, so a separate read and write can race. Use a condition on a single-row update, or use row locks or Serializable isolation for larger invariants. Retry a serialization failure by rerunning the entire transaction with a limit and jitter. Keep payment and notification I/O out of the transaction. The outbox records the intent together with the write, and downstream consumers still need idempotency.",
    `\`\`\`ts
import type { PoolClient } from "pg";

export async function rename(tx: PoolClient, tenantId: string, id: string, expected: number, title: string) {
  const result = await tx.query<{ version: number }>(
    "UPDATE projects SET title = $1, version = version + 1 " +
    "WHERE tenant_id = $2 AND id = $3 AND version = $4 RETURNING version",
    [title, tenantId, id, expected],
  );
  const changed = result.rows[0];
  if (!changed) return { kind: "conflict" } as const;
  await tx.query(
    "INSERT INTO outbox (tenant_id, project_id, project_version) VALUES ($1, $2, $3)",
    [tenantId, id, changed.version],
  );
  return { kind: "saved", version: changed.version } as const;
}
\`\`\``,
    "Wrap rename with BEGIN, COMMIT and rollback on the same client and release it in finally. Run two writers with the same expected version and assert one commits. Force an outbox constraint failure and assert no project change persists. Force SQLSTATE 40001 in a separate Serializable exercise and rerun the entire unit of work.",
    "Describe a two-writer history that overbooks seats. Choose among a locked aggregate row, an atomic condition and Serializable isolation. State the concurrency and retry trade-off.",
    [
      [
        "Why write an outbox row in the same transaction?",
        "Intent and state commit atomically",
        [
          "It gives the queue exactly-once delivery",
          "It sends the event before commit",
          "It replaces consumer idempotency",
        ],
        "Atomic commit preserves the intent exactly when its source change lands.",
      ],
      [
        "What must a serialization retry rerun?",
        "The whole transaction in a new attempt",
        [
          "The last statement only",
          "The browser request automatically forever",
          "The database migration",
        ],
        "SQLSTATE 40001 requires retrying the entire transaction.",
      ],
      [
        "What snapshots can Read Committed use across statements?",
        "Different committed snapshots",
        [
          "One fixed snapshot by definition",
          "Uncommitted rows only",
          "The RSC cache",
        ],
        "Read Committed normally takes a new snapshot per statement.",
      ],
      [
        "Where should payment provider I/O run?",
        "Outside the transaction via a durable worker path",
        [
          "While holding database locks",
          "Before authorization",
          "In the version predicate",
        ],
        "Keeping external work out of a transaction bounds lock hold time.",
      ],
      [
        "What prevents a stale rename?",
        "A version predicate in the UPDATE",
        [
          "A SELECT without locking before unconditional UPDATE",
          "A spinner",
          "A longer TTL",
        ],
        "The database compares the expected version atomically with the write.",
      ],
    ],
  ),
];
