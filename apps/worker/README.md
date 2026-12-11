# @myllabus/worker

The BullMQ worker that builds courses. One Node.js process runs a BullMQ `Worker` for every queue.
Together they plan and save the syllabus, discover and verify sources, rank them, and write lessons
topic by topic in build sessions.

## Responsibilities

- Long-course builds on `course-generate`. Each parent job is one build session: it plans and
  saves the syllabus in the first session, builds topics in order until the session deadline, and
  then pauses or finishes the build.
- Child jobs: `source-discover` runs provider searches; `ingest-youtube`, `ingest-web`,
  `ingest-github` and `ingest-reference` fetch and verify candidates; `embed-batch` embeds source
  chunks in batches of up to 96; `lesson-enrich` generates a lesson's summary and quiz, only when
  `QUIZ_GENERATION_ENABLED` is true and the primary source has full text.
- Maintenance: the `dispatch-generations` Job Scheduler runs a reconcile pass every 30 seconds and
  once at startup. It settles usage reservations left by a worker that died mid-call, re-enqueues
  generation jobs whose BullMQ job is missing, runs `failCourse` for those whose BullMQ job failed,
  refunds failed generations, and dispatches the build queue.
- Failure handling: a source whose provider spent its daily cap is skipped, a provider 429
  rate-limits the queue without using an attempt, and other errors retry or fail. If the parent's
  last attempt fails, a build with saved lessons pauses with `BUILD_ERROR`; a build with none
  removes the empty course, fails the job and refunds the generation.

| Queue | Concurrency and limiter set in `workers.ts` |
| --- | --- |
| `course-generate`, `embed-batch` | 2 |
| `source-discover`, `ingest-reference`, `lesson-enrich` | 4 |
| `ingest-web` | `FIRECRAWL_GLOBAL_CONCURRENCY` (also the queue's global concurrency), `FIRECRAWL_GLOBAL_RPM` per 60 s |
| `ingest-youtube` | 2, `TRANSCRIPT_RPM` per 60 s |
| `ingest-github` | 4, `GITHUB_RPM` per 60 s |
| `maintenance` | 1 |

## Layout

```text
apps/worker/
├── src/
│   ├── main.ts                 # starts the workers and the health server; handles shutdown
│   ├── logger.ts               # pino JSON logger with redaction; silent when NODE_ENV=test
│   └── processors/
│       ├── workers.ts          # one Worker per queue, failure routing, reconcile pass
│       ├── course-generate.ts  # build session (parent) and child job processors
│       ├── curriculum.ts       # planning: evidence, design, module drafts, review, repairs
│       ├── sources.ts          # discovery and ingestion under the shared provider caps
│       ├── assembly.ts         # build writes: syllabus, topic lessons, pause, finish, fail
│       ├── embed-batch.ts      # source chunking and batched embeddings
│       └── failure.ts          # pure error classification: skip, rate limit, retry or fail
├── test/
│   ├── *.int.test.ts           # critical-path integration tests (web routes and worker)
│   └── support/harness.ts      # sessions, requests, SSE reader, MSW provider stub
└── tsconfig.build.json         # compiles src/ to dist/
```

## Running it

From the repository root, with `.env` in place, the local stores up (`pnpm compose:up`) and
migrations applied (`pnpm db:migrate:deploy`):

```bash
pnpm dev                                # web on http://localhost:3000, worker on :3001
pnpm --filter @myllabus/worker dev      # the worker alone, restarted on file changes
pnpm build                              # turbo build; the worker step emits dist/ with tsc
pnpm --filter @myllabus/worker start    # runs dist/main.js; start it before the web app
```

- `dev` loads the repository's `.env` through `@myllabus/config/local-env`. `start` reads
  `../../.env` when it exists; otherwise set the variables in the environment.
- The Prisma client is generated, not committed. Turbo runs `db:generate` before `dev` and
  `build`; on a fresh clone, run `pnpm db:generate` before the `--filter` commands.
- The health server binds `0.0.0.0` on `WORKER_PORT` when it is set (3001 in `.env.example`),
  otherwise on `PORT`. `GET /health` always answers `{"status":"ok"}`. `GET /ready` checks
  PostgreSQL and Redis and answers 503 when either is unavailable.

## Rules that apply here

- The worker may import `core`, `ingest`, `ai`, `queue`, `db` and `config`. See
  [AGENTS.md section 3](../../AGENTS.md#3-repository-layout).
- Processors are idempotent, and payloads carry IDs only (under 2 KB), checked by the same Zod
  schema in producer and consumer. The parent ID is `course-generate-<generationId>`, with
  `-s<session>` after a resume; child IDs are `<generationId>-<phase>-<itemId>`, never with
  colons. Running a job twice never duplicates rows.
- Permanent failures throw `UnrecoverableError`. Provider 429s call `rateLimit` and throw
  `Worker.RateLimitError()`. A child at a spent 24-hour cap fails permanently; a parent pauses the
  build instead. See [AGENTS.md section 7](../../AGENTS.md#7-queue-and-worker-rules).
- The parent checks `course_builds.session_deadline_at` only before it starts a topic, so a topic
  in progress always finishes. Maintenance never re-dispatches a job set to `PAUSED`.
- Firecrawl is called only through `FirecrawlPool`, every other provider call passes the shared
  Redis caps, and every model call goes through the `packages/ai` helpers that check budgets and
  write `llm_usage`. Models choose sources by `candidateId`, never by URL. See
  [AGENTS.md section 9](../../AGENTS.md#9-ingestion-rules) and
  [section 10](../../AGENTS.md#10-model-and-api-cost-guardrails).
- On `SIGTERM` the worker closes its BullMQ workers, Redis and database connections and exits
  within the platform's grace period. Set that period to 120 seconds where it is configurable.

## Tests

- Unit tests sit next to the code in `src/processors/` and run from the root with `pnpm test`.
- Integration tests in `test/*.int.test.ts` drive the web Route Handlers and the BullMQ workers in
  one process with real Better Auth session cookies. `test/support/harness.ts` signs users in,
  builds requests, reads SSE events and serves provider fixtures through MSW;
  `providerStub().inject` replaces chosen calls with faults. Run them from the root with
  `pnpm test:int`. Each file gets its own migrated PostgreSQL with pgvector and Valkey store, from
  Testcontainers (needs Docker) or from the servers in `TEST_DATABASE_URL` and `TEST_REDIS_URL`.

## Related docs

- [ARCHITECTURE.md section 5.2: Generation pipeline](../../ARCHITECTURE.md#52-generation-pipeline)
- [ARCHITECTURE.md section 5.3: Ingestion queue and Firecrawl key rotation](../../ARCHITECTURE.md#53-ingestion-queue-and-firecrawl-key-rotation)
- [ARCHITECTURE.md section 7: Rate limiting](../../ARCHITECTURE.md#7-rate-limiting)
- [ARCHITECTURE.md section 14.1: Verification](../../ARCHITECTURE.md#141-verification-tests-evals-and-ci)
- [AGENTS.md](../../AGENTS.md) and [CONTRIBUTING.md](../../CONTRIBUTING.md)
