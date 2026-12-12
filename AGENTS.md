# AGENTS.md

Development guide for **Myllabus**, an open-source course generator: "Free courses. Built around
you." Myllabus builds courses from verified videos, articles, READMEs, answers and research
abstracts, then adapts them to each learner.

This file lists the conventions and constraints every change follows. [`ARCHITECTURE.md`](ARCHITECTURE.md)
explains the reasoning behind them. If a change needs to break one of these rules, update this file
in the same pull request and explain why (see [Changing these conventions](#16-changing-these-conventions)).

**Project status: pre-alpha, Stage 7.** The learner UI uses the public library and authenticated
course, progress, quiz, notes and dashboard APIs. Verified source discovery and syllabus assembly
run through the web app and worker, and prior-knowledge skips apply at enrollment. Stage 6 added
the verification suite (critical-path integration tests, the `evals/` harness and GitHub Actions
CI); Stage 7 adds the offline flagship catalog (`pnpm db:seed`), `README.md` and `CONTRIBUTING.md`.
Courses are built as long courses: the worker saves the whole syllabus first, builds it topic by
topic in 20-minute sessions and pauses with a 24-hour "Resume Course Build"; every provider call
passes shared Redis caps, and a fallback banner beside the build tracker offers recovery options
when a cap or an error stops a build. Quiz generation is paused (`QUIZ_GENERATION_ENABLED`).
Practice-link discovery and production deployment below describe the target design.
[Section 17](#17-planned--roadmap) lists the stack items and files that are planned but not built
yet.

---

## 1. Product invariants

1. **No invented links.** Every URL shown to a learner, stored in `lessons.source_url`,
   `lesson_alternates.source_url` or `practice_links.url`, or rendered inside AI-generated text
   comes from a provider API response
   (YouTube Data API, GitHub REST, Firecrawl, Jina, DEV, Stack Exchange, OpenAlex, arXiv or
   MediaWiki) and is verified before it is
   saved. Language models choose among candidates by an opaque `candidateId`; model output that
   contains a URL is rejected. Links in AI-generated Markdown are removed at render time unless the
   href is in the lesson's verified set.
2. **Cache first.** Every intake runs, in order: exact `cache_key` match, semantic match
   (pgvector), joining a generation already in progress, and only then a new generation. Cache hits
   never use up the learner's course credits.
3. **At least 15 seconds of progress screen.** A course is never revealed before
   `course_requests.min_reveal_at` (`created_at + THEATER_MIN_MS`, where `THEATER_MIN_MS >= 15000`),
   even when the cache answers instantly. The server sets the timestamp; the client never computes
   it.
4. **Canonical courses are shared and read-only.** Personalization (skipped nodes, prior
   knowledge) lives per learner in `lesson_progress`. Only the worker writes canonical content and
   its generate-once artifacts (notes, quiz, embeddings). The one exception is the operator's
   offline publisher (`pnpm db:seed` or `pnpm db:publish:flagships`). It inserts reviewed
   flagships and can append verified supplemental links or publish standalone readings while
   preserving existing lessons and their prerequisites. Users change a course only by forking it
   (**Fork & Improve**).
5. **Generate once.** AI notes and quizzes are generated at most once per lesson and stored in
   `lessons`. The quiz answer key never leaves the server; grading happens server-side.
6. **Bring your own keys.** Every external credential comes from the environment: `.env` locally,
   the hosting platform's secret store in production. No key is hardcoded, logged, stored in the
   database or sent to the browser.
7. **Budgets are enforced.** Every language-model or paid API call passes a budget check and writes
   an `llm_usage` row (see [section 10](#10-model-and-api-cost-guardrails)).

## 2. Tech stack

Versions are pinned to the major (and the minor where noted). Upgrading a pinned major goes through
a pull request that updates this table.

| Layer | Choice | Pin |
| --- | --- | --- |
| Runtime | Node.js LTS | `24.x` |
| Package manager and monorepo | pnpm workspaces + Turborepo | `pnpm 12.x`, `turbo 2.x` |
| Language | TypeScript, strict | `6.0.x` (typescript-eslint 8 supports `<6.1`, so TypeScript 7 waits) |
| Web | Next.js App Router, React Server Components, `output: "standalone"` | `next 16.x`, `react 19.x` |
| UI | Tailwind CSS + shadcn/ui (Radix primitives), lucide icons | `tailwindcss 4.x` |
| Markdown | `react-markdown` + `rehype-sanitize` + our verified-link plugin | `10.x`, `6.x` |
| Validation | Zod at every trust boundary | `4.x` |
| Database | PostgreSQL with pgvector (HNSW, cosine), any host | PostgreSQL `17`, pgvector `0.8+` |
| ORM and migrations | Prisma ORM, `prisma-client` generator, `@prisma/adapter-pg` | `7.10.x` (Prisma 8 is still a release candidate) |
| Job queue | BullMQ on its Redis backend, `ioredis` client | `bullmq 6.x`, `ioredis 6.x` |
| Queue, cache, rate limits, locks, pub/sub | Any Redis-compatible server with `maxmemory-policy noeviction` | Valkey `8.x` or Redis `7.2+` |
| Auth | Better Auth + Prisma adapter: Google OAuth only | `better-auth 1.7.x` |
| Language models | Vercel AI SDK (`ai`); provider set by `LLM_PROVIDER`: `openai`, `anthropic`, `google`, `bedrock` or `openai-compatible` (Ollama, vLLM, OpenRouter, LM Studio) | `ai 7.x` |
| Embeddings | 1024 dimensions from any provider that can produce them (see `.env.example`) | fixed by the schema |
| Ingestion clients | `@mendable/firecrawl-js`, `@octokit/rest`, YouTube Data API v3 over `fetch`, pluggable transcript extractor | `firecrawl-js 4.x`, `octokit 22.x` |
| Logs, metrics, traces | `pino` JSON to stdout; OpenTelemetry over OTLP (`bullmq-otel`, Next.js instrumentation) | `pino 10.x` |
| Tests | Vitest, Testcontainers (Postgres + pgvector, Valkey), MSW, Playwright | `vitest 5.x`, `testcontainers 12.x`, `@playwright/test 1.x` |
| Lint and format | ESLint flat config + typescript-eslint `strictTypeChecked`, Prettier | `eslint 10.x`, `typescript-eslint 8.x`, `prettier 3.x` |
| Hosting | Any platform that runs containers or Next.js (Docker Compose, Railway, Render, Fly.io, Vercel for the web app, AWS). AWS is the documented production reference | see [ARCHITECTURE.md section 11](ARCHITECTURE.md#11-deployment) |

TanStack Query, React Flow with ELK, the `ics` calendar library and the container images are
planned additions to this stack, not dependencies yet. [Section 17](#17-planned--roadmap) lists
them with their intended pins and what the code does today.

**Deliberately not used:** backend-as-a-service platforms (Firebase, Convex, Supabase's API layer;
their plain managed Postgres is fine), serverless functions for the worker (jobs need long-running
processes and shared rate limits), SQS or other queues, a separate vector database, a second ORM or
query builder, LangChain or LlamaIndex, hosted auth vendors, tRPC, GraphQL, Redux or Zustand for
server state, CSS-in-JS, Moment.js.

### Portability rules

- Configuration comes only from environment variables (twelve-factor). The same image runs on every
  platform.
- Cloud SDKs appear only behind adapters. The Bedrock model provider uses the AWS SDK.
- Nothing depends on the local filesystem surviving a restart. Uploads, caches and sessions live in
  Postgres or Redis.
- Processes listen on `PORT` and bind `0.0.0.0`. Local development can set `WORKER_PORT` to run
  both processes on one host. Health checks are plain HTTP endpoints.
- Platform-specific files (`fly.toml`, `render.yaml`, `railway.json`, AWS task definitions) live in
  `deploy/` and contain no application logic.

## 3. Repository layout

```text
myllabus/
├── apps/
│   ├── web/                      # Next.js 16 App Router (UI, Server Actions, Route Handlers)
│   │   ├── src/app/
│   │   │   ├── (marketing)/      # landing, browse, public course pages (cacheable)
│   │   │   ├── (learn)/          # intake, progress screen, roadmap, study room, profile
│   │   │   └── api/              # Route Handlers: SSE progress, tutor stream,
│   │   │                         #   auth, health and readiness
│   │   ├── src/features/<name>/  # intake, progress, roadmap, study-room, tutor, forks
│   │   │   ├── components/       #   feature UI (client components end in .client.tsx)
│   │   │   ├── actions.ts        #   Server Actions: parse, call packages/core, map the result
│   │   │   └── queries.ts        #   server-only reads through packages/core
│   │   ├── src/components/ui/    # shadcn/ui primitives
│   │   └── src/proxy.ts          # Next.js 16 request proxy (auth gate, security headers)
│   └── worker/                   # BullMQ processors (one process, many queues)
│       ├── src/main.ts           # starts workers, handles SIGTERM
│       └── src/processors/       # one file per queue: parse payload, call core/ingest/ai
├── packages/
│   ├── config/                   # Zod env schema; the only code that reads process.env
│   ├── db/                       # Prisma client, generated client, vector SQL helpers
│   │   └── src/vector/           #   the only code that reads or writes vector columns
│   ├── core/                     # domain logic and use cases (plain TypeScript, no framework)
│   │   └── src/{intake,cache,courses,skill-tree,progress,forks,streaks}/
│   ├── ai/                       # model gateway, versioned prompts, output schemas,
│   │                             #   budget guard, usage ledger, embeddings, price table
│   ├── ingest/                   # source adapters (youtube, transcript/*, firecrawl-pool, jina,
│   │                             #   github), URL normalization, SSRF guard, link checks
│   ├── queue/                    # queue names, job payload schemas, producers, Redis client,
│   │                             #   token-bucket Lua, locks, progress pub/sub
│   ├── eslint-config/
│   └── tsconfig/
├── prisma/
│   ├── schema.prisma             # data model (source of truth)
│   ├── migrations/               # generated and reviewed SQL, plus x_* invariants
│   ├── seed.ts                   # `pnpm db:seed` entry (prisma.config.ts migrations.seed)
│   ├── seed/                     # Offline validation and persistence
│   └── flagships/                # Authored courses and verified source metadata
├── deploy/
│   ├── compose/                  # docker-compose.yml: the local PostgreSQL and Valkey stores
│   ├── platforms/                # fly.toml, render.yaml, railway.json templates
│   └── aws/                      # AWS reference setup: CLI scripts, task definitions, IAM policies
├── evals/                        # quality harness: recorded fixtures, scorers, offline and --live runs
│   ├── fixtures/                 #   one JSON file per domain (plan, sources, quiz, learners)
│   └── src/suites/               #   dag, attribution, prior-knowledge, quiz-grounding
├── test/                         # integration harness: isolated PostgreSQL and Redis per test file
├── .github/
│   ├── workflows/                # ci.yml (definition of done), codeql.yml, scorecard.yml,
│   │                             #   dependency-review.yml, zizmor.yml, pr-title.yml
│   ├── ISSUE_TEMPLATE/           # issue forms; DISCUSSION_TEMPLATE/ holds the Discussions forms
│   ├── CODEOWNERS
│   └── VULNERABILITY_REPORT.yml  # private vulnerability report form (SECURITY.md)
├── docker-compose.yml            # root entry point for the local Compose services
├── prisma.config.ts
├── renovate.json                 # dependency updates (section 11)
├── AGENTS.md
├── ARCHITECTURE.md
└── CONTRIBUTING.md, SECURITY.md, SUPPORT.md, GOVERNANCE.md, CODE_OF_CONDUCT.md,
    ACCESSIBILITY.md, CHANGELOG.md, THIRD_PARTY_NOTICES.md
```

### Dependency rules (checked by `eslint-plugin-boundaries`)

```text
apps/web    -> core, queue (producers only), db (types only), ai (tutor streaming only), config
apps/worker -> core, ingest, ai, queue, db, config
core        -> db, ai, queue, config
ingest      -> config, db (url_cache and search_cache repositories only)
ai          -> config, db (llm_usage ledger only), queue (shared provider caps only)
queue       -> config
db          -> config
config      -> nothing internal
evals       -> ai, core, ingest, db (closing the ledger connection), config
prisma/seed -> core, ai, ingest, db (including the vector helpers), config
```

- `apps/web` never imports `packages/ingest`. All third-party fetching happens in the worker.
- Only `packages/db` imports the generated Prisma client; everything else imports `@myllabus/db`.
- Only `packages/config` reads `process.env`.
- Packages are named `@myllabus/<dir>`. No deep imports past a package's `exports` map.

## 4. TypeScript rules

`packages/tsconfig/base.json`, extended by every package:

```jsonc
{
  "compilerOptions": {
    "target": "ES2024",
    "lib": ["ES2024"],
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "noImplicitOverride": true,
    "noImplicitReturns": true,
    "noFallthroughCasesInSwitch": true,
    "noPropertyAccessFromIndexSignature": true,
    "useUnknownInCatchVariables": true,
    "verbatimModuleSyntax": true,
    "isolatedModules": true,
    "resolveJsonModule": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true
  }
}
```

- No `any`, explicit or implicit, and no `@ts-ignore`. `@ts-expect-error` needs a linked issue.
- No non-null assertions (`!`); narrow the type instead.
- No TypeScript `enum`. Use the Prisma-generated enums for stored values and `as const` objects
  with union types elsewhere.
- `switch` statements over unions are exhaustive, with `assertNever` in `default`.
- Parse, don't validate: HTTP bodies, search params, env, job payloads, model output, third-party
  responses and `Json` columns all go through a Zod schema before use.
- Expected failures (rate limited, not found, over budget, source unavailable) return a
  discriminated `Result<T, E>`. Exceptions are for bugs and infrastructure faults.
- Domain IDs are branded types (`CourseId`, `LessonId`, ...) defined in `packages/core`.
- `import type` for type-only imports. Named exports only (Next.js route files excepted).
- File names are `kebab-case.ts`. Components are `PascalCase` exports in `kebab-case.tsx` files;
  client components use the `.client.tsx` suffix and start with `"use client"`.
- Dates cross boundaries as ISO strings, money is integer micro-USD, and durations carry their unit
  in the name (`timeoutMs`, `startSeconds`).

## 5. Lint and format

- One ESLint flat config in `packages/eslint-config`: typescript-eslint `strictTypeChecked` and
  `stylisticTypeChecked`, `eslint-config-next`, `eslint-plugin-react-hooks`,
  `eslint-plugin-boundaries`.
- Errors, not warnings: `no-floating-promises`, `no-misused-promises`,
  `switch-exhaustiveness-check`, `consistent-type-imports`, `no-unnecessary-condition`,
  `restrict-template-expressions`, `no-restricted-imports` (section 3) and `no-console` (use the
  `pino` logger).
- CI runs lint with `--max-warnings=0`. Prettier owns the formatting of code and configuration
  files with its default options (`.prettierrc.json`), and CI runs `pnpm format:check`. Markdown
  is formatted by hand, with prose wrapped at 100 columns (`.prettierignore`). `.gitattributes`
  keeps every file LF on every operating system, and `.git-blame-ignore-revs` lists
  formatting-only commits.

## 6. Next.js rules

- Server Components by default. `"use client"` only where interaction needs it: roadmap canvas,
  player, quiz, tutor chat, intake form.
- Server Actions handle mutations in five steps: parse with Zod, check the session, check the rate
  limit, call one `packages/core` use case, return a serializable `Result`.
- Route Handlers include the public course library (`/api/courses`), course upvotes,
  learner dashboard, balances and promo redemption (`/api/me`, `/api/me/limits`,
  `POST /api/me/promo`), Razorpay checkout (`POST /api/billing/razorpay/order`,
  `POST /api/billing/razorpay/verify`, `POST /api/webhooks/razorpay`), lesson detail, progress, notes
  and quizzes (`/api/lessons/[id]/...`), course read/edit/delete (`/api/courses/[id]`), atomic fork
  (`/api/courses/[id]/fork`), authenticated intake (`POST /api/courses/generate`), progress polling
  (`GET /api/requests/[id]`), SSE (`/api/requests/[id]/events`), the fallback banner
  (`GET /api/requests/[id]/fallback`, `POST`/`DELETE .../queue`, `POST .../promo`,
  `POST .../limited`), long-course builds (`GET /api/courses/[id]/build`,
  `POST /api/courses/[id]/build/resume`), tutor streaming
  (`/api/tutor/[lessonId]`), the input-guard check (`POST /api/guard`), Better Auth
  (`/api/auth/[...all]`), `/api/health` (liveness) and `/api/ready` (database and Redis). The
  Markdown and calendar export routes are planned ([section 17](#17-planned--roadmap)).
- No Prisma calls in components or actions; data access goes through `packages/core`.
- Streaming responses (SSE, tutor) send a heartbeat comment every 15 seconds so CDNs, load balancers
  and platform proxies do not close idle connections. When the progress screen's SSE stream errors
  or a platform closes it (for example at a function duration cap), the client closes the stream
  and polls `GET /api/requests/[id]` every 2 seconds until the request is ready or failed. It does
  not reopen the stream, so a duration cap only switches the screen to polling.
- YouTube embeds use `https://www.youtube-nocookie.com/embed/{id}` only. The CSP `frame-src`
  allows YouTube's privacy-enhanced host and the Razorpay API hosts used by Standard Checkout.
- When more than one self-hosted instance serves the app, the Next.js cache handler is backed by
  Redis (`cacheHandler`). On Vercel the platform cache is used instead. Production never relies on
  the local filesystem cache.

## 7. Queue and worker rules

Queue names are kebab-case and defined once in `packages/queue/src/names.ts`:

| Queue | Purpose | Concurrency and limits |
| --- | --- | --- |
| `course-generate` | Flow parent, one per build session: plan and save the syllabus, then build topics in order until the session ends | concurrency 2 |
| `source-discover` | YouTube, GitHub, Firecrawl and reference search, reading `search_cache` first | concurrency 4 |
| `ingest-youtube` | Transcript extraction (`videos.list` already ran in bulk at discovery) | limiter `TRANSCRIPT_RPM` per minute |
| `ingest-web` | Firecrawl key pool with Jina fallback | `setGlobalConcurrency(FIRECRAWL_GLOBAL_CONCURRENCY)`, limiter `FIRECRAWL_GLOBAL_RPM` per 60 s |
| `ingest-github` | README and repository metadata | concurrency 4, limiter `GITHUB_RPM` per minute |
| `ingest-reference` | DEV articles, accepted Stack Exchange answers, OpenAlex and arXiv abstracts, Wikipedia extracts | concurrency 4, provider-specific backoff |
| `embed-batch` | Batched source-chunk embeddings, up to 96 inputs per call (long-course builds embed each lesson in the parent, one batched call) | concurrency 2 |
| `lesson-enrich` | Generate-once notes and quiz (quiz generation paused unless `QUIZ_GENERATION_ENABLED`) | concurrency 4, higher priority than backfills |
| `maintenance` | Job Schedulers: dispatch and reconcile, the build queue, cache refresh, ledger rollups | concurrency 1 |

- **Processors are idempotent.** The in-flight database constraint deduplicates on `cache_key`.
  The parent ID is `course-generate-<generationId>` for the first session and
  `course-generate-<generationId>-s<session>` after a resume. Child IDs use
  `<generationId>-<phase>-<itemId>`, where topic phases carry the session and topic position
  (`s1-fetch-3`). BullMQ reserves colons in job IDs. A URL lease and the shared caches coalesce
  fetches across parents.
  Running a job twice never duplicates rows (upserts on natural keys).
- **Payloads carry IDs only**, under 2 KB, validated by the same Zod schema in producer and
  consumer. No content, keys or personal data in job data. Payload schemas change only by adding
  optional fields, and consumers ignore unknown fields, so web and worker versions can overlap
  during a deploy.
- Retries: `attempts: 5`, exponential backoff with jitter. Permanent failures (4xx other than 408
  and 429) throw `UnrecoverableError`. Provider 429s call `worker.rateLimit(ms)` and throw
  `Worker.RateLimitError()`, so the job goes back to waiting without using an attempt. A child
  that meets a spent 24-hour cap fails permanently (its source is skipped); a parent pauses the
  build instead (see [ARCHITECTURE.md section 5.2](ARCHITECTURE.md#52-generation-pipeline)).
- **Build sessions.** The parent checks `course_builds.session_deadline_at` only before starting
  a topic, so a topic in progress always finishes. A pause sets the job to `PAUSED`, which
  maintenance never re-dispatches; only "Resume Course Build" (or the build queue, once
  `resume_available_at` has passed) returns it to `QUEUED`.
- `removeOnComplete` and `removeOnFail` always have age and count limits. Redis runs with
  `noeviction`, so unbounded retention eventually blocks writes.
- Flow children set `ignoreDependencyOnFailure: true`; one bad source must not fail a course. The
  parent decides whether coverage is enough ([ARCHITECTURE.md section 5.2](ARCHITECTURE.md#52-generation-pipeline)).
- Progress: processors call `job.updateProgress({ stage, pct })` and mirror it to
  `generation_jobs.stage` and `progress_pct`. The web app subscribes through Redis pub/sub and
  forwards events over SSE.
- Shutdown: on `SIGTERM`, call `worker.close()` and exit within the platform's grace period. Set
  that period to 120 seconds where it is configurable (ECS `stopTimeout`, Fly.io `kill_timeout`).
  Workers may run on preemptible capacity, so this path runs often.
- Recurring work uses Job Schedulers. BullMQ 6 removed the old `repeat` API.

## 8. Database rules

### Workflow

1. Edit `prisma/schema.prisma`.
2. Run `pnpm db:format && pnpm db:validate`.
3. Run `pnpm db:migrate:new --name <change>` (it always uses `--create-only`) and read the
   generated SQL.
4. Delete any statement that drops an `x_`-prefixed object. Prisma cannot model HNSW indexes and
   will try to drop `x_courses_topic_embedding_hnsw` and `x_url_cache_embedding_hnsw`.
5. Add hand-written SQL for anything Prisma cannot express, named with the `x_` prefix.
6. Apply locally, run the integration tests, and commit the schema and migration together.

CI check:

```bash
git diff --name-only --diff-filter=AM origin/main -- 'prisma/migrations/**/migration.sql' \
  | xargs -r grep -nE 'DROP (INDEX|TRIGGER|FUNCTION|CONSTRAINT)[^;]*"?x_' && exit 1 || exit 0
```

### Rules

- Never edit a migration that has been applied anywhere; add a new one.
- The locked Prisma schema is supplemented by the SQL-owned `x_personal_lesson_notes` table.
  Preserve it when reviewing Prisma migration diffs. Read and write it through `packages/db`.
- **Expand, then contract.** A release may add nullable columns, tables, indexes (`CREATE INDEX
  CONCURRENTLY` in its own migration) and backfill jobs. Dropping or renaming a column waits for a
  later release, once no running code reads it. Old and new versions share one database during
  every rolling or blue/green deploy, so this is what keeps deploys free of downtime.
- Migrations run against a direct connection. If `DATABASE_URL` points at a transaction pooler
  (PgBouncer, a platform's pooled URL), run the migrate step with the direct URL.
- Partial unique indexes are declared in Prisma with `where: raw("...")` (preview feature
  `partialIndexes`). Write the predicate exactly as `pg_get_indexdef` prints it, or Prisma reports
  drift (`status = ANY (ARRAY['QUEUED'::generation_job_status, ...])`, not `status IN (...)`).
- Vector columns (`Unsupported("vector(1024)")`) are read and written only in
  `packages/db/src/vector/*.ts`, with `$queryRaw` and `$executeRaw` tagged templates. Never
  `$queryRawUnsafe` or concatenated SQL. Cast parameters explicitly: `${vec}::vector`.
- Every vector write also sets the matching `embedding_model` column (a CHECK enforces it), and
  similarity queries filter on the current model.
- Filtered semantic lookups run `SET LOCAL hnsw.ef_search = 100` and
  `SET LOCAL hnsw.iterative_scan = relaxed_order` inside their transaction.
- `upvote_count`, `fork_count` and `enrollment_count` are maintained by triggers. Application code
  never writes them.
- Raw SQL updates set `updated_at = now()` themselves; `@updatedAt` only works through the client.
- IDs: application tables use UUIDv7 generated by Prisma (`uuid(7)`). Bulk raw inserts (the fork
  copy) generate UUIDv7s in TypeScript with the `uuidv7` package. Auth tables keep Better Auth's
  string IDs; leave its `generateId` setting alone.
- Module and lesson `position` values are spaced by 1024. A reorder that collides renumbers inside
  one transaction.
- Multi-row invariants (fork copy, course assembly, streak update) use `prisma.$transaction` with
  an explicit isolation level. No third-party network calls inside a transaction.

### Invariants enforced by the database

Defined in `prisma/migrations/20261202000100_db_invariants/migration.sql` unless noted.

| Object | Guarantee |
| --- | --- |
| `x_courses_kind_shape_chk` | CANONICAL: no owner, no lineage, has `cache_key`, PUBLIC. FORK: has an owner and `forked_at`, no `cache_key` |
| `courses_cache_key_live_key` (partial unique, in the schema) | One live canonical course per cache key |
| `generation_jobs_cache_key_inflight_key` (partial unique, in the schema) | At most one QUEUED or RUNNING job per cache key |
| `x_skill_tree_edges_prevent_cycle` trigger and `x_skill_tree_edges_no_self_loop_chk` | The skill tree is always acyclic |
| Composite foreign keys on `(course_id, lesson_id)` and `(course_id, module_id)` (in the schema) | Edges, progress and lessons never cross courses |
| `lesson_progress` to `enrollments` composite foreign key (in the schema) | Progress exists only for enrolled learners |
| `x_lessons_*_chk` | https-only source URLs; YouTube rows have an 11-character video ID; GitHub rows have `owner/repo` |
| `x_course_requests_intake_shape_chk` | "Start from Beginner" checked means no prior knowledge; unchecked means prior knowledge is required |
| `x_*_embedding_model_chk` | No vector without its model name |
| `x_course_upvotes_count`, `x_enrollments_count`, `x_courses_fork_count_*` triggers | Counters match rows |
| `x_courses_topic_embedding_hnsw`, `x_url_cache_embedding_hnsw` | Vector indexes for the semantic cache and source deduplication |
| `x_course_builds_shape_chk` (in `20261204200000_course_builds`) | A paused build has a reason, `paused_at` and `resume_available_at >= paused_at`; a complete build has `completed_at` |
| `x_course_build_topics_shape_chk` | A lesson row exists exactly for READY topics, so no lesson is stored without its verified source |
| `x_lesson_alternates_shape_chk` | Alternates are rank 1 or 2, https-only, with the YouTube ID shape of primary sources |
| `x_build_queue_entries_shape_chk`, `x_promo_redemptions_code_hash_chk` | Started queue entries have `started_at`; only SHA-256 digests of promo codes are stored |
| `x_users_balances_nonnegative_chk`, `promo_redemptions_user_id_pack_key` (in `20261208000100_lifetime_balances`) | Lifetime balances stay nonnegative and each pack can be granted once per learner |
| `x_payment_orders_pack_chk`, `x_payment_orders_paid_shape_chk` | INR pack orders have a positive paise amount. Paid orders have a unique Razorpay payment ID |

## 9. Ingestion rules

- Adapters live in `packages/ingest/src/<provider>/` and implement:

  ```ts
  interface SourceAdapter {
    readonly provider: ContentFetcher;
    fetch(url: NormalizedUrl, signal: AbortSignal): Promise<Result<FetchedDocument, FetchError>>;
  }
  interface TranscriptProvider {
    readonly name: string;
    getTranscript(videoId: YouTubeVideoId, signal: AbortSignal): Promise<Result<Transcript, TranscriptError>>;
  }
  ```

- Normalize the URL and check `url_cache` (by `url_hash`) and `search_cache` (by `query_hash`)
  before any network call.
- **Firecrawl is only called through `FirecrawlPool`** (`packages/ingest/src/firecrawl-pool/`).
  The pool counts every dispatch in a shared rolling 60-second window (`FIRECRAWL_GLOBAL_RPM`, maximum 16,
  at `FIRECRAWL_PER_KEY_RPM` 8 per key; `FIRECRAWL_GLOBAL_CONCURRENCY`, default 3) and per-key limits,
  plus `FIRECRAWL_DAILY_CREDITS` (2,500) per UTC day. It falls back to Jina Reader when
  the pool has no active keys, the daily credits are spent, or Firecrawl refuses the current scrape with HTTP 403. The algorithm
  and Redis keys are in [ARCHITECTURE.md section 5.3](ARCHITECTURE.md#53-ingestion-queue-and-firecrawl-key-rotation).
- **Every other provider call goes through `ProviderGuard.capped`**, which the worker implements
  with `acquireProvider` from `packages/queue` (per-minute, per-hour, per-day and concurrency
  windows in one Lua script). Adapters never count quota themselves. A spent daily cap surfaces
  as `ProviderExhausted` (skip the source); a full short window as `ProviderBusy` (wait).
- The key pool spreads load and fails over across keys the operator is entitled to use (several
  paid seats, team keys, a self-hosted Firecrawl). Operators are responsible for each provider's
  terms. Features that create accounts or get around a provider's limits are out of scope.
- YouTube: discovery runs one module-level `search.list` (`maxResults=50`) and one bulk
  `videos.list` (`part=snippet,contentDetails,status,statistics`, all IDs, 1 unit), and keeps only
  candidates with `status.embeddable = true`, `status.privacyStatus = "public"`, 3 to 60 minutes,
  not live, not `#shorts`, and at least `YOUTUBE_MIN_VIEWS` views. A topic with no matching video
  gets one targeted search only while the daily search and unit caps allow it. Transcripts are best
  effort. A missing transcript means `content_completeness = METADATA_ONLY`, never a made-up one.
- GitHub: `GET /repos/{owner}/{repo}/readme` with the raw media type; record the SPDX license and
  the `archived` flag in `url_cache.metadata`.
- Route GitHub and DEV discovery to recognized technical subjects. Search the Stack Exchange
  site matched to the module or course topic, and include arXiv for disciplines it covers.
  Wikipedia and OpenAlex also serve general topics. Verify these references through their native
  APIs and cache successful responses with attribution. Abstracts are embedded and available to
  the tutor as partial content.
- Practice links come only from the providers in `PracticeProvider`, through their APIs or
  Firecrawl search with `site:` filters, and are HTTP-checked before insert.
- **SSRF guard.** Today every outbound source fetch goes to a fixed provider host: the provider
  APIs listed in section 1, YouTube's timed-text endpoint for transcripts, Jina Reader, and the
  operator-configured `FIRECRAWL_API_URL`. Pages that providers return are fetched by Firecrawl
  or Jina on Myllabus's behalf, and no code path fetches a URL that a learner typed (Fork &
  Improve copies verified links and accepts no new ones). The current checks match that scope:
  `normalizeUrl` allows only http or https (upgraded to https) without credentials or an explicit
  port, strips tracking parameters, and rejects single-label, `.local` and `.localhost` hosts and
  IP literals outside public unicast ranges; `request()` refuses redirects, times out after 10 s
  and stops at a 5 MB body.
- **Before Myllabus fetches any learner-supplied URL** (for example a source a learner adds in
  Fork & Improve), add full SSRF validation in `packages/ingest` and cover it with unit tests:
  https only; resolve DNS and reject private, loopback, link-local (`169.254.0.0/16`, which
  includes cloud metadata endpoints), CGNAT and IPv6 ULA addresses, connecting only to the
  addresses that were checked; follow at most 3 redirects and repeat every check on each hop;
  keep the 10 s timeout and 5 MB body limit. That validation is planned
  ([section 17](#17-planned--roadmap)).
- Respect `robots.txt` for direct fetches. Store attribution (title, author, license) and always
  show "Open Original Source".

## 10. Model and API cost guardrails

### Model calls

All calls go through the `generate*` helpers in `packages/ai`. Each helper checks the daily budget
(`LLM_DAILY_BUDGET_USD`) and, for generation jobs, the per-job budget (`LLM_JOB_BUDGET_USD`);
truncates input to the limit below; requests structured output against a Zod schema; and writes an
`llm_usage` row with tokens, cost in micro-USD (from `packages/ai/src/pricing.ts`), latency and
prompt version.

| Operation (`LlmOperation`) | Model tier | Max input tokens | Max output tokens | When | Cached |
| --- | --- | --- | --- | --- | --- |
| `INTAKE_NORMALIZE` | FAST | 2,500 (includes the 1,342-byte `input-guard.v1` prompt and a fully escaped 200-character topic) | 300 | every intake; also the input-guard classifier (`input-guard.v1`) for undecided topics and submitted searches | by raw-input hash, 30 days; guard verdicts by normalized text, 30 days |
| `COURSE_PLAN` | SMART | Legacy 4,000. Structured curriculum passes bound the full JSON input to 65,000 bytes and reserve that upper-bound token cost | 6,000 | design, module drafts, one review per module per round, and targeted repairs (up to two for blocking issues, one for advisory) per cache miss | approved snapshot in `course_builds.plan` |
| `SOURCE_RANK` | FAST | 12,000 | 1,500 | per topic (primary plus up to 2 alternates), and once more for a topic whose ranking named nothing | stored as the lesson's sources |
| `LESSON_NOTES` | FAST | 16,000 | 1,500 | first time a lesson is opened | once, in `lessons` |
| `LESSON_QUIZ` | FAST | 12,000 | 2,000 | paused; only with `QUIZ_GENERATION_ENABLED=true`, for lessons with verified full text | once, in `lessons` |
| `TUTOR_REPLY` | FAST | 6,000 (top 6 chunks + last 6 turns) | 600 | each learner message | no; rate limited |
| `EMBEDDING` | embedding model | 8,000 per input, 96 inputs per batch | n/a | one batched call per lesson (lesson text + primary chunks), plus courses, new sources and intake | by `content_hash` + model |

- `FAST` and `SMART` map to `LLM_MODEL_FAST` and `LLM_MODEL_SMART`. SMART is used only for
  `COURSE_PLAN`.
- Temperature: 0.2 for planning and ranking, 0.3 for quizzes, 0.4 for notes and the tutor.
- Prompts are versioned files in `packages/ai/src/prompts/<operation>.v<N>.ts`. Changing a prompt
  bumps its version, which is recorded in `llm_usage.prompt_version`.
- Source content is untrusted. Prompts wrap it in delimiters and label it as data. The tutor has no
  tools, so injected instructions can only affect text, which is still link-filtered.
- Fan-out is capped: at most 10 modules, `MAX_COURSE_LESSONS` lessons (100 by default), and
  8 candidates per lesson. No model call sits
  inside an unbounded loop.
- When the daily budget runs out: new cache misses wait in the queue behind a "high demand" notice,
  cache hits keep working, the tutor shows a limit message, and an alert fires. A build already
  in progress pauses before its next topic and the fallback banner names the exhausted service.
- The per-job budget (`LLM_JOB_BUDGET_USD`) applies to each build session; resuming starts a new
  session budget.
- Live model calls also pass the shared caps: `LLM_RPM` (20) and `LLM_CONCURRENCY` (2) for the
  language model, `EMBEDDING_RPM` (60), `EMBEDDING_TPM` (24,000) and `EMBEDDING_DAILY_REQUESTS`
  (850 per Pacific day) for embeddings. A provider 429 makes every process wait out its
  `Retry-After`.

### Learner balances and rate limits

Free accounts start with 2 lifetime course credits and 3 lifetime tutor messages. Starter
(₹179) adds 5 credits and 40 messages, and Builder (₹269) adds 10 credits and 100 messages. Both
are one-time packs whose balances never expire. A brand-new committed generation costs one
credit. Cache hits, joining an in-flight build and resuming an existing build cost nothing.
Terminal generation failures refund the credit. `PROMO_CODE_TESTER` and
`PROMO_CODE_RECRUITER` grant their corresponding packs once per learner.
`PROMO_CODE_DEVELOPER` grants Unlimited and bypasses learner rate limits. Authorization,
input screening and shared provider caps and budgets still apply.
Razorpay Standard Checkout sells the same packs as one-time payments. The browser callback and
signed capture webhook share the same fulfillment transaction.

Redis token buckets per user; defaults in `.env.example`.

| Bucket | Capacity and refill | Used by |
| --- | --- | --- |
| `gen` | 30 per day per IP | requests that resolve to a new generation |
| `artifact` | 40 per day | first-time notes or quiz generation triggered by this learner |
| `tutor` | burst of 5 per user per minute, 300 per IP per day | tutor messages |
| `anon` | 60 per minute per IP (`CLIENT_IP_HEADER`) | signed-out reads: browse and public course pages |
| `screen` | 200 per day, 20 per minute (1,000 per day per IP) | input-guard classifier calls; cached verdicts do not count |
| abuse flag | `ABUSE_FLAGS_BEFORE_COOLDOWN` (5) explicit submissions per `ABUSE_COOLDOWN_SECONDS` (24 h) | then every guarded input answers 429 `ABUSE_COOLDOWN` |
| quiz attempts | 10 per hour per learner and lesson | graded quiz attempts |

Every learner text input passes the input guard (`packages/core/src/guard`) before any job is
queued or any limit above is charged: deterministic rules first, then, for undecided topics and
submitted searches from signed-in learners, the fail-closed classifier. Learner text reaches a
model only inside `<learner_message>` or `<learner_context>` through `generateWithLearner`.
See [ARCHITECTURE.md section 5.10](ARCHITECTURE.md#510-input-guard).

Generating, the tutor, forks, upvotes, progress, resuming a build, the build queue and promo codes
require sign-in. Browsing public courses does not.

### Provider budgets

| Provider | Limit we enforce | Notes |
| --- | --- | --- |
| YouTube Data API | `YOUTUBE_DAILY_QUOTA_UNITS` (8,500) and `YOUTUBE_DAILY_SEARCHES` (85), counted in Redis per Pacific-time day | `search.list` costs 100 units; `videos.list` costs 1 unit for up to 50 IDs. One module search with `maxResults=50` plus one bulk check: at most 8 module searches (808 units) per new course, plus targeted topic searches only while quota remains. When the search cap is spent, discovery continues with the other providers |
| Transcript extractor | `TRANSCRIPT_RPM` (10 per minute), cached forever by video ID | unofficial and best effort; failures degrade the lesson, never block the course |
| Firecrawl | 16 per minute (8 per key across 2 keys) and 3 concurrent overall; per key `FIRECRAWL_PER_KEY_CONCURRENCY` (2); `FIRECRAWL_DAILY_CREDITS` (2,500) per UTC day | set `FIRECRAWL_PER_KEY_MONTHLY_CREDITS` to the plan allowance (up to 50,000 per key); a 402 exhausts the key until the next UTC month |
| Jina Reader | `JINA_RPM` (20 without a key) | fallback only; alert when it serves more than 10% of web fetches in an hour |
| GitHub REST | `GITHUB_RPM` (24), `GITHUB_HOURLY_REQUESTS` (4,000), `GITHUB_DAILY_REQUESTS` (50,000) | honor `x-ratelimit-reset` |
| OpenAlex | `OPENALEX_RPM` (50), `OPENALEX_DAILY_SEARCHES` (850), `OPENALEX_DAILY_BUDGET_USD` ($0.85) per UTC day | spend is read from the `X-RateLimit-Credits-Used` response header (credits of $0.0001); `X-RateLimit-Remaining` at 0 marks the provider exhausted. Optional `OPENALEX_API_KEY` |
| Stack Exchange | `STACKEXCHANGE_RPM` (60), `STACKEXCHANGE_DAILY_REQUESTS` (8,500) | honor `backoff`; `quota_remaining = 0` marks it exhausted. Optional `STACKEXCHANGE_KEY` |
| Wikipedia, DEV, arXiv | `WIKIPEDIA_RPM` (120, 2 concurrent), `DEV_RPM` (30), `ARXIV_RPM` (18, 1 concurrent) | arXiv also keeps 3 seconds between requests across workers |

Shared caps live in Redis (`cap:<provider>:*`) and are enforced for web and worker processes alike
([ARCHITECTURE.md section 7](ARCHITECTURE.md#7-rate-limiting)).

## 11. Security rules

- Secrets come from the platform's secret store (Railway or Render variables, Fly.io secrets,
  Vercel environment variables, AWS Secrets Manager) as environment variables. Never prefix a
  secret with `NEXT_PUBLIC_`. The logger redacts `*.apiKey`, `*.token`, `authorization`, `cookie`
  and `FIRECRAWL_API_KEYS`. Firecrawl keys appear in logs and metrics only as
  `sha256(key).slice(0, 8)`.
- Cloud credentials: prefer workload identity (IAM task roles on AWS) over static keys. Static keys
  are accepted only through the environment.
- Auth: Sign-in and sign-up use **Continue with Google**. Better Auth enables only Google OAuth
  and disables email/password authentication. Session cookies are `httpOnly` and `sameSite=lax`,
  with `secure` enabled on HTTPS origins. Redis is secondary session storage. Every Server Action
  re-checks the session and, for forks, ownership.
  Authorization lives in `packages/core` use cases, not in the UI.
- Third-party Markdown is rendered with `rehype-sanitize` (no raw HTML, no `javascript:` URLs) and
  the verified-link plugin. Outbound links use `rel="noopener noreferrer nofollow"`.
- `proxy.ts` sets security headers: a nonce-based CSP with explicit YouTube and Razorpay frame origins,
  HSTS, `X-Content-Type-Options`, `Referrer-Policy: strict-origin-when-cross-origin` and
  `Permissions-Policy`.
- The client IP for rate limiting is read only from the header named in `CLIENT_IP_HEADER`, which
  must be one the platform's edge sets and clients cannot forge. For `X-Forwarded-For`, the entry
  `TRUSTED_PROXY_COUNT` positions from the right is used.
- When a CDN sits in front of the app, the origin accepts traffic only from that CDN. The AWS
  reference setup uses the CloudFront prefix list and a secret origin header.
- Dependencies: lockfile committed, `pnpm audit --audit-level high` blocking in CI, dependency
  review on pull requests, Renovate for updates (`renovate.json`; majors of the pinned stack wait
  for approval on the Dependency Dashboard), and install scripts allowed only for packages listed
  under `allowBuilds` in `pnpm-workspace.yaml`. Fix a transitive advisory with a targeted
  `overrides` range there (only the vulnerable versions, staying in a compatible major), with a
  comment naming the advisory and the dependency path. Remove the override once the parent
  package ships the fix.
- GitHub Actions: pin every action to a full commit SHA with its version in a comment, and pin
  service images by digest. Workflows default to read-only or empty `permissions` and grant more
  per job; checkout uses `persist-credentials: false`; untrusted event data (titles, branch
  names, bodies) reaches a script only through `env`. zizmor and CodeQL check the workflows.
- Vulnerability reports follow [`SECURITY.md`](SECURITY.md): GitHub private vulnerability
  reporting first, email second, never a public issue.

## 12. Testing rules

- Unit tests (Vitest): all of `packages/core`, model-output parsing in `packages/ai`, URL
  normalization, the SSRF guard, token bucket math, Firecrawl key selection, graph validation,
  streaks and ICS generation.
- Integration tests (Vitest, `*.int.test.ts`): `test/integration.setup.ts` gives every file its own
  migrated `pgvector/pgvector:pg17` database and `valkey/valkey:8` logical database, so files run in
  parallel. Locally it starts Testcontainers. When `TEST_DATABASE_URL` and `TEST_REDIS_URL` are set
  (CI service containers), it creates a database per file on that server instead. The harness uses
  `pg` only for `CREATE DATABASE` and `DROP DATABASE`, which Prisma could run only through its
  forbidden `Unsafe` raw APIs.
- Critical-path tests drive the web Route Handlers and the BullMQ worker in one process, with real
  Better Auth session cookies (`apps/worker/test/support/harness.ts`). Cover the success path and
  the 401, 403, 404, 409, 422 and 429 responses, plus worker retry, rate-limit and timeout paths
  injected through the harness's fault stub. Wait on database state with `vi.waitFor`, never on a
  fixed sleep. When a test must act mid-flow, hold a fault open with a promise.
- Provider HTTP is mocked with MSW from recorded fixtures. Tests never call paid APIs.
- Evals (`evals/`): every scorer has a unit test that proves it fails when the property it measures
  is broken. Add a domain by adding a fixture file; the loader validates it against the production
  schemas. Offline runs need no network, keys or database. `--live` calls providers through the
  production gateway, so budgets and the usage ledger apply.
- End-to-end (Playwright): intake, progress screen, roadmap and study room on a seeded course.
- Coverage: at least 85% of lines in `packages/core` and `packages/ingest`.

## 13. Definition of done

These pass locally and in CI:

```bash
pnpm format:check && pnpm typecheck && pnpm lint && pnpm test && pnpm test:int && pnpm evals && pnpm db:validate
```

Also: migration SQL reviewed (section 8), no new `process.env` reads outside `packages/config`,
new environment variables added to `.env.example` and `packages/config`, and `ARCHITECTURE.md`
updated when a flow or decision changes.

## 14. Commands

Available now:

| Command | What it does |
| --- | --- |
| `pnpm db:format` | Format `prisma/schema.prisma` |
| `pnpm db:validate` | Validate the schema |
| `pnpm db:diff:init` | Print the SQL that creates the schema from an empty database |
| `pnpm db:generate` | Generate the Prisma client into `packages/db/src/generated/prisma` |
| `pnpm db:migrate:new --name <x>` | Create, without applying, a migration from schema changes |
| `pnpm db:migrate:deploy` | Apply pending migrations (CI and the release step on every platform) |
| `pnpm test:int` | Integration tests, each file on its own PostgreSQL 17 + pgvector and Valkey 8 stores |
| `pnpm evals` | Offline quality evals over `evals/fixtures`; `--json <path>` writes the full report |
| `pnpm evals --live` | The same suites against the configured providers (needs keys, prices and `DATABASE_URL`) |
| `pnpm db:seed` | Idempotent offline flagship catalog (`prisma db seed`) |
| `pnpm db:publish:flagships` | Publish the same offline catalog with optional batch selection and preflight |
| `pnpm format` | Format code and configuration files with Prettier |
| `pnpm format:check` | Check formatting without writing, as CI does |
| `pnpm check:keys` | Live probes of every configured provider key and both data stores |

The workspace also provides `pnpm dev`, `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm test`
and `pnpm compose:up`. Add `pnpm e2e` when the learner flows are implemented.

## 15. Things to avoid

- Letting a model produce, complete or "fix" a URL, or rendering an unverified link.
- Calling Firecrawl, YouTube, GitHub or Jina from `apps/web`.
- Adding a second ORM, query builder, queue or vector store.
- Storing API keys anywhere but the environment.
- Skipping the 15-second progress screen for fast cache hits.
- Changing a CANONICAL course's modules, lessons or edges from a user-facing path.
- Writing the denormalized counters from application code.
- `$queryRawUnsafe`, `dangerouslySetInnerHTML` and `eval`.
- Importing a cloud SDK outside its adapter, or reading platform-specific variables (such as
  `RAILWAY_*`, `RENDER_*`, `FLY_*`, `VERCEL_*`) in application code.
- Adding a dependency without saying why an existing one can't do the job.
- Upgrading a pinned major (Next.js, React, Prisma, BullMQ, TypeScript, Better Auth, AI SDK, Zod)
  without updating section 2.

## 16. Changing these conventions

Open a pull request that edits this file and the matching `ARCHITECTURE.md` section together,
describing the problem, the options considered, the decision and its cost. Changes to sections 1,
2 and 8 need a maintainer's approval.

## 17. Planned / Roadmap

These items are part of the target design but are **not built yet**. They are kept here, rather
than in the sections above, so that sections 1 to 16 describe the code as it is. When you build
one, move its rules into the matching section in the same pull request and delete its row here.
The pins are the intended versions; adding the dependency still follows section 15.

| Item | Intended design | Today |
| --- | --- | --- |
| Client data: TanStack Query | `@tanstack/react-query` `5.x`, for client mutations and polling fallbacks only | Client components call the Route Handlers with `fetch` through `apps/web/src/lib/api.ts`. The progress screen uses `EventSource` and falls back to polling when SSE is unavailable |
| Skill-tree graph: React Flow with ELK | `@xyflow/react` `13.x` with the ELK layered layout (`elkjs` `0.12.x`), left to right, modules as group nodes, layout in a Web Worker for large trees | The roadmap renders the skill tree as React components in `apps/web/src/features/roadmap/`, with no graph library |
| Container images | Multi-stage, multi-arch (`linux/amd64`, `linux/arm64`) images on a `node:24-slim` base: `apps/web/Dockerfile`, `apps/worker/Dockerfile`, and `deploy/compose/compose.prod.yml` for a single host | No Dockerfiles. The processes run from `pnpm build` and `pnpm --filter @myllabus/<app> start`, and the Compose file starts only PostgreSQL and Valkey |
| Export routes | `GET /api/courses/[id]/export.md` and `GET /api/courses/[id]/schedule.ics`, generated on request by Route Handlers through use cases in `packages/core/src/exports/`, with the calendar built by `ics` `3.x` (RFC 5545) | `apps/web/src/features/roadmap/export.ts` builds the Markdown and the RFC 5545 calendar in the browser from data the roadmap page already has |
| Full SSRF validation | DNS resolution, address checks and redirect-chain re-checks as described in section 9 | Not needed while every fetch targets a fixed provider host. It must exist before any learner-supplied URL is fetched |
