# prisma

The data model, the migration history and the offline flagship catalog. `schema.prisma` is the
source of truth for the PostgreSQL schema; the client generated from it lives in
[`@myllabus/db`](../packages/db/README.md).

## Responsibilities

- Define the data model: auth tables, courses and their curriculum, sources and caches, course
  requests and builds, learner state, billing and usage.
- Keep the migration history, including hand-written `x_` SQL for what Prisma cannot model.
- Publish the Deep Mastery courses offline (`pnpm db:seed`, `pnpm db:publish:flagships`).

## Layout

```text
prisma.config.ts                # (repository root) schema path, migrations path, seed command
prisma/
├── schema.prisma               # data model; the client is generated into packages/db
├── migrations/
│   ├── 20261202000000_init/            # tables, enums, keys and Prisma-modeled indexes
│   ├── 20261202000100_db_invariants/   # x_ CHECKs, triggers and HNSW indexes
│   └── <timestamp>_<name>/             # later changes; some add their own x_ objects
├── seed.ts                     # entry point for both seed commands
├── publish-flagships.ts        # flagship registry and the --check and --course options
├── seed/
│   ├── courses.ts              # SeedCourse, SeedLesson, SeedSource and SeedQuestion types
│   ├── seed.ts                 # validateSeedCourse, buildQuiz and seedCourse
│   └── seed.test.ts, seed.int.test.ts
└── flagships/
    ├── catalog.ts              # validateFlagship and the source snapshot schemas
    ├── catalog.int.test.ts
    └── <course>/               # one folder per Deep Mastery course
        ├── course.ts           # assembles the SeedCourse
        ├── sources.json        # verified source metadata, parsed with a catalog.ts schema
        └── *.ts                # lesson material per module: outlines, study notes, quizzes
```

`prisma.config.ts` loads `.env` through `dotenv/config`, reads `DATABASE_URL` with
`getOptionalDatabaseUrl()` and adds the datasource only when it is set. The seed command is
`node prisma/seed.ts`.

## Rules that apply here

- Never edit a migration that has been applied anywhere; add a new one.
- Never drop an `x_` object. Prisma cannot model `x_courses_topic_embedding_hnsw`,
  `x_url_cache_embedding_hnsw` or the SQL-owned `x_personal_lesson_notes` table, and a generated
  migration tries to drop them. CI fails a new migration that drops an `x_` object.
- Expand, then contract. A release may add nullable columns, tables, indexes
  (`CREATE INDEX CONCURRENTLY` in its own migration) and backfill jobs. Dropping or renaming a
  column waits for a later release.
- Migrations run against a direct connection, never through a transaction pooler.
- Partial unique indexes use `where: raw("...")`, with the predicate written exactly as
  `pg_get_indexdef` prints it.
- Application tables use UUIDv7 IDs (`uuid(7)`); auth tables keep Better Auth's string IDs.
  Module and lesson `position` values are spaced by 1024. See
  [AGENTS.md section 8](../AGENTS.md#8-database-rules).
- The seed may import `core`, `ai`, `ingest`, `db` (including the vector helpers) and `config`
  ([section 3](../AGENTS.md#3-repository-layout)). Besides the worker, it is the only writer of
  canonical content ([section 1](../AGENTS.md#1-product-invariants)).

## Changing the schema

1. Edit `prisma/schema.prisma`, then run `pnpm db:format && pnpm db:validate`.
2. Run `pnpm db:migrate:new --name <change>`. It uses `--create-only`, so nothing is applied.
3. Read the generated SQL and delete any statement that drops an `x_`-prefixed object.
4. Add hand-written SQL, named with the `x_` prefix, for anything Prisma cannot express.
5. Apply it locally with `pnpm db:migrate:deploy`, run `pnpm test:int`, and commit the schema and
   the migration together.

CI also applies every migration to a fresh database and fails when the result differs from
`schema.prisma` in anything other than the SQL-owned `x_` objects.

## Flagship catalog

`pnpm db:seed` runs `prisma db seed`, and `pnpm db:publish:flagships` runs the same entry point
with `--flagships`, which `seed.ts` strips. Both call `publishFlagships`:

- With no options it publishes every course in the registry in `publish-flagships.ts`.
  `--course <slug>`, repeatable, selects a batch, and an unknown slug is an error.
- `pnpm db:publish:flagships --check` runs `validateFlagship` on each selected course and writes
  nothing, so it needs no database.
- Otherwise `seedCourse` writes each course in one transaction, under the cache-key advisory lock
  that intake and assembly also take, and prints `created`, `supplemented`, `promoted`,
  `unchanged` or `taken`. `taken` means a course the seed may not touch holds the slug or the
  cache key, and it sets exit code 1.
- A published flagship stays pinned. A rerun can append verified non-video sources to unused
  alternate slots and add listed standalone readings after their video anchor. Existing lessons,
  prerequisite edges and learner progress stay as they are. Run a batch again to resume it after
  an error. Publication makes no language-model, embedding or discovery calls.

`validateFlagship` requires a `seed-flagship-` slug, at most 10 nonempty modules, prerequisite
edges that follow syllabus order, videos for most primary sources, metadata-only lessons with
authored study notes and no links, at most two unique supplements per lesson, and a verification
date on every source. It then runs `validateSeedCourse`, the checks a generated course must pass.
To add a course, follow the authoring steps in
[ARCHITECTURE.md section 14](../ARCHITECTURE.md#offline-flagship-catalog), then add it to the
registry in `publish-flagships.ts`.

## Tests

- `seed/seed.test.ts` (`pnpm test`) checks the catalog against the generated-course invariants,
  source category coverage and quiz answer keys, and that validation rejects cycles, invented
  quotes and non-canonical links.
- `seed/seed.int.test.ts`, `flagships/catalog.int.test.ts` and the `course.int.test.ts` files in
  some course folders (`pnpm test:int`) publish flagships into a migrated database. The seed test
  checks that selected and full batches never rewrite published courses.
- The `x_` invariants are tested in `packages/db/src/vector/database-invariants.int.test.ts`.

## Related docs

- [ARCHITECTURE.md section 6: Data model](../ARCHITECTURE.md#6-data-model)
- [ARCHITECTURE.md section 14: Flagship catalog](../ARCHITECTURE.md#offline-flagship-catalog)
- [AGENTS.md section 8: Database rules](../AGENTS.md#8-database-rules)
