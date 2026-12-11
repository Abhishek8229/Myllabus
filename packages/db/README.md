# @myllabus/db

The database package. It owns the Prisma client for PostgreSQL with pgvector and the raw SQL that
Prisma cannot express: vector reads and writes, the fork copy, personal notes and the usage ledger.

## Responsibilities

- Create the Prisma client (`prisma-client` generator, `@prisma/adapter-pg` driver adapter) and
  share one lazily created instance per process.
- Hold every read and write of the `vector(1024)` columns in `src/vector/`.
- Copy a course's curriculum, vectors included, when a learner forks it.
- Read and write the SQL-owned `x_personal_lesson_notes` table.
- Reserve and settle model spend in `usage_reservations` and `llm_usage`, enforcing
  `LLM_DAILY_BUDGET_USD` and `LLM_JOB_BUDGET_USD`.

## Layout

```text
packages/db/
├── src/
│   ├── index.ts              # client factory and singleton, readiness ping, re-exports
│   ├── notes.ts              # raw SQL for x_personal_lesson_notes
│   ├── ledger/
│   │   └── usage.ts          # usage reservations, llm_usage rows and budget checks
│   ├── vector/
│   │   ├── generation.ts     # embedding writes, semantic lookups, tutor and evidence ranking
│   │   ├── fork.ts           # fork copy of the curriculum, including vector columns
│   │   └── database-invariants.int.test.ts   # x_ invariants on a real database
│   └── generated/prisma/     # generated client (pnpm db:generate), not committed
├── package.json
└── tsconfig.json
```

## Public API

`@myllabus/db` (`src/index.ts`):

- `createDatabase(connectionString?)` returns a new `PrismaClient` on `PrismaPg` with a 2-second
  connection timeout. The connection string defaults to `getDatabaseUrl()` from
  `@myllabus/config`, which parses `DATABASE_URL`.
- `getDatabase()` returns the shared client and `closeDatabase()` disconnects it.
  `pingDatabase()` runs `SELECT 1` for `checkReadiness()` in `@myllabus/core`.
- The types `Prisma`, `PaymentOrder` and `SourceType` from the generated client.
- `findPersonalNote`, `putPersonalNote` and `deletePersonalNote` take a transaction client and run
  tagged-template SQL against `x_personal_lesson_notes`.
- `indexCourse` and `indexLesson` write `courses.topic_embedding`, `lessons.embedding` and
  `lesson_chunks.embedding`, each with its `embedding_model`.
- `indexSource` writes `url_cache.embedding` and sets `duplicate_of_id` when another full-text
  entry has the same content hash or lies within the distance threshold.
- `nearestCourse` returns the closest published canonical course within a threshold, filtered by
  level, language, compatibility key and embedding model. It backs the semantic cache.
- `lessonEmbeddings` returns one course's lesson vectors for exact matching in process.
- `tutorChunks` returns the 6 lesson chunks nearest to a query vector, for the tutor.
- `rankEvidence` orders up to 4 verified `url_cache` candidates by reciprocal rank fusion of the
  PostgreSQL full-text rank and the vector rank.
- `copyCurriculum(tx, source, target)` copies modules, lessons, alternates, practice links, lesson
  chunks, skill-tree edges and the topic embedding into a fork with new UUIDv7 IDs. No learner
  table takes part.

`@myllabus/db/ledger` (`src/ledger/usage.ts`), which the ESLint config lets only `packages/ai`
import:

- `reserveUsage(charge, maximum)` takes a transaction-scoped advisory lock and checks the maximum
  cost against the current UTC day's `llm_usage` plus open reservations, and against the
  generation job's running cost. It throws `BudgetExceeded("daily")` or `BudgetExceeded("job")`
  when a budget would be exceeded, and otherwise stores a reservation.
- `settleUsage` replaces the reservation with an `llm_usage` row (tokens, cost in micro-USD,
  latency, success) and corrects the generation job's running cost.
- `settleAbandonedUsage` settles reservations older than 10 minutes at their maximum charge. The
  worker calls it through `@myllabus/ai`.

## Generated client

`pnpm db:generate` runs `prisma generate` at the repository root and writes the client to
`src/generated/prisma`, which `.gitignore` excludes. Turborepo runs `@myllabus/db#db:generate`
before `build`, `dev`, `typecheck` and `lint`, and `pnpm test:int` and `pnpm evals` run it first.
Run it yourself after editing `prisma/schema.prisma`.

## Rules that apply here

- Only this package imports the generated Prisma client; everything else imports `@myllabus/db`.
  This package depends only on `@myllabus/config`. See
  [AGENTS.md section 3](../../AGENTS.md#3-repository-layout).
- Vector columns are read and written only in `src/vector/*.ts`, with `$queryRaw` and
  `$executeRaw` tagged templates and explicit casts (`${vec}::vector`). Never use
  `$queryRawUnsafe` or concatenated SQL.
- Every vector write also sets the matching `embedding_model` column, and similarity queries
  filter on the current model. `vectorLiteral` rejects anything but 1024 finite numbers with at
  least one nonzero value.
- Filtered semantic lookups run `SET LOCAL hnsw.ef_search = 100` and
  `SET LOCAL hnsw.iterative_scan = relaxed_order` inside their transaction.
- Raw SQL updates set `updated_at = now()` themselves, because `@updatedAt` only works through
  the client.
- Bulk raw inserts, such as the fork copy, generate UUIDv7s in TypeScript with `uuidv7`.
- Multi-row invariants use `prisma.$transaction` with an explicit isolation level, and no
  third-party network call runs inside a transaction. See
  [AGENTS.md section 8](../../AGENTS.md#8-database-rules).

## Tests

`src/vector/database-invariants.int.test.ts` checks the database invariants: the CANONICAL and
FORK shape, live cache key uniqueness, cross-course rejection, https, YouTube and GitHub source
checks, cycle rejection, counter triggers, progress requiring enrollment, job deduplication,
embedding provenance and HNSW index use. Run it from the root with `pnpm test:int`. The file gets
its own migrated PostgreSQL 17 and pgvector database.

## Related docs

- [prisma/README.md](../../prisma/README.md): schema, migrations and the flagship catalog
- [ARCHITECTURE.md section 6: Data model](../../ARCHITECTURE.md#6-data-model)
- [AGENTS.md section 8: Database rules](../../AGENTS.md#8-database-rules)
- [AGENTS.md section 10: Cost guardrails](../../AGENTS.md#10-model-and-api-cost-guardrails)
