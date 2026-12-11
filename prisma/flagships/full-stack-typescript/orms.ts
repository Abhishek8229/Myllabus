import { lesson } from "./material.ts";

export const orms = [
  lesson(
    "prisma",
    "Prisma ORM, typed queries and controlled migrations",
    65,
    "Use generated Prisma 7 types, narrow projections and a PostgreSQL driver adapter.",
    [
      "Write a scoped Prisma query",
      "Separate generation, migrations and app startup",
    ],
    "A Prisma schema drives generated client types and reviewed migration files. Use a PostgreSQL driver adapter and generate to an explicit server import. Reuse a client per process. Project only fields the caller needs, and look at query count for repeated relation loads. Apply reviewed migrations once in a release step, with a direct connection when a pooler is unsuitable. Avoid remote I/O in interactive transactions. Database types and app contracts should both tolerate an expand-and-contract release sequence.",
    `\`\`\`ts
import type { PrismaClient } from "./generated/prisma/client";

export function listProjects(db: PrismaClient, tenantId: string) {
  return db.project.findMany({
    where: { tenantId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, title: true, createdAt: true },
    take: 30,
  });
}
\`\`\``,
    "Configure the Prisma generator output to match the import and add a Project model with these fields. Generate the client, run the reviewed migration in a scratch database and seed two tenants. Verify only one tenant's projection is returned. Turn on query logs locally, remove sensitive values from shared traces, and compare the SQL with the next lesson.",
    "Compare a generated relation API with a SQL-shaped query builder. Discuss pool sizes when old and new web replicas overlap, and how to stop deployment on a migration failure.",
    [
      [
        "What prevents returning irrelevant columns?",
        "Explicit select",
        [
          "A generated client by itself",
          "Increasing the pool",
          "A cache timeout",
        ],
        "Prisma select makes the projection explicit.",
      ],
      [
        "When should reviewed schema changes be applied?",
        "In a separate release step",
        [
          "On every replica's concurrent boot",
          "In React mount",
          "Whenever a learner reloads",
        ],
        "A release job coordinates migration execution outside normal traffic.",
      ],
      [
        "What initializes this PostgreSQL baseline?",
        "The generated client and PostgreSQL driver adapter",
        [
          "A browser schema import",
          "A React Context reducer",
          "A plain migration folder alone",
        ],
        "Prisma 7 uses an appropriate driver adapter with the generated client.",
      ],
      [
        "How should the query establish scope?",
        "Use the authenticated tenant in the predicate",
        [
          "Trust any tenant from a hidden field",
          "Read everything then filter in JSX",
          "Infer a role from the title",
        ],
        "Filtering by an authorized scope avoids leaking rows.",
      ],
      [
        "What must stay out of a database transaction?",
        "Slow third-party network calls",
        [
          "Required local writes",
          "A version check",
          "The staging verification query",
        ],
        "External calls hold locks and can be repeated unsafely during retry.",
      ],
    ],
  ),
  lesson(
    "drizzle",
    "Drizzle SQL-shaped queries and Drizzle Kit",
    95,
    "Build the same projection using Drizzle and compare its migration and query ergonomics.",
    [
      "Model a PostgreSQL table in TypeScript",
      "Review generated migration SQL and run it in isolation",
    ],
    "Drizzle represents the database schema in TypeScript and exposes SQL-shaped operators. Drizzle Kit can generate migration SQL and a journal, which should be reviewed and versioned. Use a direct production migration step and reserve schema push for disposable exploration. Inspect parameterization and cardinality when introducing joins. Use bound values for data and allowlist any dynamic identifiers. Keep a single migration authority per schema. Compare ORMs using two scratch databases with equivalent data and query contracts.",
    `\`\`\`ts
import { desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

const projects = pgTable("projects", {
  id: uuid("id").primaryKey(),
  tenantId: uuid("tenant_id").notNull(),
  title: text("title").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
});

export function listProjects(db: ReturnType<typeof drizzle>, tenantId: string) {
  return db.select({ id: projects.id, title: projects.title })
    .from(projects).where(eq(projects.tenantId, tenantId))
    .orderBy(desc(projects.createdAt), desc(projects.id)).limit(30);
}
\`\`\``,
    "Export projects from the schema module for Drizzle Kit. Create a distinct PostgreSQL training database, generate and review a migration, and connect through the node-postgres adapter. Compare toSQL output and the query plan with Prisma. Add a membership join and verify that one-to-many matches do not duplicate the desired project rows.",
    "Where does a SQL-shaped API improve query control? Where can Prisma reduce boilerplate? Explain why both migration tools writing the same schema makes drift and recovery ambiguous.",
    [
      [
        "Which tool generates this ORM's reviewed migrations?",
        "Drizzle Kit",
        ["React Compiler", "Playwright", "The queue worker"],
        "Drizzle Kit generates SQL migration files.",
      ],
      [
        "How many authorities should manage one schema history?",
        "One",
        [
          "One per route",
          "One per app replica",
          "Two whenever both ORMs are installed",
        ],
        "A single migration authority prevents conflicting journals and schema drift.",
      ],
      [
        "Why bind values separately from SQL syntax?",
        "It protects the data boundary",
        [
          "It avoids constraints",
          "It makes any identifier safe without an allowlist",
          "It disables prepared execution",
        ],
        "Parameters represent values and do not replace an allowlist for identifiers.",
      ],
      [
        "Which evidence supports a performance comparison?",
        "Matching workload, statement count and PostgreSQL plan",
        [
          "The number of helper functions",
          "The logo",
          "A benchmark with different table sizes",
        ],
        "Query shape and actual plans matter more than abstraction alone.",
      ],
      [
        "Where is schema push suitable in this course?",
        "A disposable exploration database",
        [
          "A live instance without change review",
          "A client component",
          "A Redis session store",
        ],
        "A disposable environment can accept unversioned experimentation.",
      ],
    ],
  ),
  lesson(
    "migrations",
    "ORM repository lab and zero-downtime schema evolution",
    70,
    "Compare official TypeScript PostgreSQL examples and rehearse a compatible schema rollout.",
    [
      "Audit migration ownership in an example repository",
      "Verify expand, backfill and contract with overlapping releases",
    ],
    "Find the Prisma and Drizzle PostgreSQL examples in the repository and compare generated client, connection and query boundaries. To migrate title to displayName, add the nullable column, ship compatibility reads and dual writes, backfill old records in resumable batches, verify completeness, switch readers and later remove title after old binaries drain. Keep an image rollback viable against expanded schema. Set a lock budget and rehearse on a representative staging dataset.",
    `\`\`\`ts
type ProjectRow = { title: string; displayName: string | null };

export function readName(row: ProjectRow): string {
  return row.displayName ?? row.title;
}
export function writeName(name: string) {
  return { title: name, displayName: name };
}
\`\`\``,
    "Try each adapter in its own scratch database. Seed old-only rows and test the compatibility reader. Backfill a small range by stable key, interrupt and resume, validate null counts, then test old and new images concurrently. Record the point after which an image-only rollback is no longer safe.",
    "Give an example of a migration that passes locally and fails with a rolling deployment. Present the changes as independently releasable steps and specify what evidence gates the destructive step.",
    [
      [
        "Which change starts a rolling rename?",
        "Add the new nullable column",
        [
          "Remove the old column",
          "Rename everything immediately",
          "Rewrite rows on every request",
        ],
        "Additive expansion permits old and new versions to coexist.",
      ],
      [
        "How should a large backfill run?",
        "In resumable bounded batches",
        [
          "Without progress checkpoints",
          "As a browser interaction",
          "With all constraints removed indefinitely",
        ],
        "Bounded backfills manage lock time and restart safely.",
      ],
      [
        "When should the old column be removed?",
        "After old binaries and readers stop using it",
        [
          "Before dual writes",
          "As soon as code compiles",
          "Before testing compatibility",
        ],
        "Contraction waits until active versions no longer depend on the old column.",
      ],
      [
        "What should the two ORM trials share?",
        "Domain behavior and contract tests",
        [
          "Competing migration history",
          "A committed credential",
          "An unreviewed production rollout",
        ],
        "A shared contract permits comparison without schema ownership conflicts.",
      ],
      [
        "Why can image rollback work during expansion?",
        "The original read and write shape still exists",
        [
          "Containers contain database snapshots",
          "A rolling deploy reverts migrations automatically",
          "A rollback drops every newly added record",
        ],
        "Expanded schema still satisfies the old binary's requirements.",
      ],
    ],
  ),
];
