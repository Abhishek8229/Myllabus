# AGENTS.md: Myllabus engineering contract

> **Myllabus**: "Free courses. Built around you." An open-source AI course generator that builds
> courses only from verified YouTube videos, web articles and GitHub READMEs, then personalizes them
> per learner.

This file is binding for every human and AI coding agent working in this repo. Read it before writing
code. If a task appears to need something this file forbids, stop and propose an amendment (see
[Changing this contract](#16-changing-this-contract)) instead of working around it.

`ARCHITECTURE.md` explains *why* each decision was made. This file states *what* is locked and *how*
to work inside it.

**Current stage: Stage 1 (specs + schema).** The repo contains `AGENTS.md`, `ARCHITECTURE.md`,
`prisma/schema.prisma`, the migrations, `prisma.config.ts`, `.env.example`, a minimal root
`package.json` (Prisma CLI only), `pnpm-workspace.yaml` (build-script allowlist) and the lockfile.
No UI, API routes or workers exist yet. Do not scaffold them until a task asks for that stage.

---

## 1. Product invariants (never violate)

1. **Zero hallucinated links.** Every URL shown to a learner or stored in `lessons.source_url`,
   `practice_links.url` or rendered inside AI text must come from a provider API response (YouTube
   Data API, GitHub REST, Firecrawl/Jina fetch or search) and must be verified before persisting.
   LLMs choose among candidates by opaque `candidateId`; LLM output that contains a URL is rejected.
   Links in AI-generated Markdown are stripped at render time unless the href is in the lesson's
   verified allowlist.
2. **Cache-first.** Every intake goes through: exact `cache_key` hit, then semantic hit (pgvector),
   then joining an in-flight job, and only then a new generation. Cache hits never consume the
   learner's generation quota.
3. **Minimum 15-second progress theater.** The course is never revealed before
   `course_requests.min_reveal_at` (= `created_at + THEATER_MIN_MS`, with `THEATER_MIN_MS >= 15000`),
   even on an instant cache hit. The server owns the timestamp; the client never computes it.
4. **Canonical courses are immutable and shared.** Personalization (skipping known nodes, prior
   knowledge) is a per-learner overlay in `lesson_progress`. Only the worker writes canonical
   content, plus the generate-once AI artifacts (notes, quiz, embeddings). Users edit only through
   **Fork & Improve**.
5. **Generate once.** AI notes and MCQs are generated at most once per lesson (single-flight) and
   cached in `lessons`. The quiz answer key never leaves the server; grading is server-side.
6. **BYOK.** Every external API key is read from the environment (`.env` locally, Secrets Manager
   on AWS). No key is hardcoded, logged, stored in the DB or exposed to the browser.
7. **Budgets are enforced, not advisory.** Every LLM or paid API call passes a budget check and
   writes an `llm_usage` row (see [section 10](#10-model-and-api-cost-guardrails)).

## 2. Locked stack

Versions are pinned to the major (and minor where noted). Upgrading a major requires an amendment.

| Layer | Locked choice | Pin |
| --- | --- | --- |
| Runtime | Node.js LTS | `24.x` |
| Package manager / monorepo | pnpm workspaces + Turborepo | `pnpm 12.x`, `turbo 2.x` |
| Language | TypeScript (strict) | `6.0.x` (typescript-eslint 8 supports `<6.1`; TS 7 is blocked until it does) |
| Web | Next.js App Router, React Server Components, `output: "standalone"` | `next 16.x`, `react 19.x` |
| UI | Tailwind CSS + shadcn/ui (Radix primitives), lucide icons | `tailwindcss 4.x`, `shadcn` CLI |
| Client data | TanStack Query (client mutations, polling fallbacks only) | `5.x` |
| Skill-tree graph | React Flow (`@xyflow/react`) + ELK (`elkjs`) layered layout | `13.x`, `0.12.x` |
| Markdown | `react-markdown` + `rehype-sanitize` (custom link allowlist plugin) | `10.x`, `6.x` |
| Validation | Zod, at every trust boundary | `4.x` |
| Database | PostgreSQL + pgvector (HNSW, cosine) | PG `17`, pgvector `>= 0.8` |
| ORM / migrations | Prisma ORM with `prisma-client` generator + `@prisma/adapter-pg` | `7.10.x` (Prisma 8 is RC; do not adopt) |
| Queue | BullMQ on the Redis backend, `ioredis` client | `bullmq 6.x`, `ioredis 6.x` (BullMQ 6 made ioredis an explicit peer dependency) |
| Cache / rate limits / locks / pub-sub | Valkey (Redis-compatible), `noeviction` | Valkey `8.x` |
| Auth | Better Auth + Prisma adapter (GitHub OAuth + email magic link via SES) | `better-auth 1.7.x` |
| LLM gateway | Vercel AI SDK (`ai`) with `@ai-sdk/amazon-bedrock` default; OpenAI, Anthropic, Google and OpenAI-compatible providers via BYOK | `ai 7.x` |
| Embeddings | 1024-dim (Titan Text Embeddings V2 default; OpenAI / Gemini truncated to 1024) | locked by schema |
| Ingestion clients | `@mendable/firecrawl-js`, `@octokit/rest`, YouTube Data API v3 over `fetch`, pluggable transcript extractor | `firecrawl-js 4.x`, `octokit 22.x` |
| Calendar export | `ics` (RFC 5545) | `3.x` |
| Logging / tracing | `pino` (JSON, redaction) + OpenTelemetry (`bullmq-otel`, Next instrumentation) | `pino 10.x` |
| Tests | Vitest (unit), Testcontainers (Postgres+pgvector, Valkey), MSW (HTTP), Playwright (e2e) | `vitest 5.x`, `testcontainers 12.x`, `@playwright/test 1.x` |
| Lint / format | ESLint flat config + typescript-eslint `strictTypeChecked`, Prettier | `eslint 10.x`, `typescript-eslint 8.x`, `prettier 3.x` |
| Containers | Docker (multi-stage, distroless or `node:24-slim`), `linux/arm64` images | |
| AWS | ECS Fargate (web: ALB + native ECS blue/green; worker: Fargate Spot, rolling), RDS PostgreSQL, ElastiCache for Valkey, ECR, CloudFront, ACM, Route 53, Secrets Manager, CloudWatch, SES, Bedrock | provisioned with the AWS CLI blueprint in `ARCHITECTURE.md` section 11 |

**Rejected for this project** (do not introduce): Supabase/Firebase/Convex or other BaaS, Vercel
hosting, Lambda for the worker, SQS as the job queue, a separate vector database (Pinecone, Weaviate,
OpenSearch), Drizzle/TypeORM/Kysely as a second ORM, LangChain/LlamaIndex, Clerk/Auth0/Cognito
user pools, tRPC, GraphQL, Redux/Zustand for server state, CSS-in-JS, Moment.js.

## 3. Repository layout

```text
myllabus/
├── apps/
│   ├── web/                      # Next.js 16 App Router (UI, Server Actions, Route Handlers)
│   │   ├── src/app/
│   │   │   ├── (marketing)/      # public landing, browse, public course pages (cacheable)
│   │   │   ├── (learn)/          # intake, theater, roadmap, study room, profile (auth)
│   │   │   └── api/              # Route Handlers ONLY for: SSE progress, tutor stream,
│   │   │                         #   exports (.md/.ics), auth, health/readiness
│   │   ├── src/features/<name>/  # intake, theater, roadmap, study-room, tutor, forks, exports
│   │   │   ├── components/       #   feature UI (client components end in .client.tsx)
│   │   │   ├── actions.ts        #   Server Actions (thin: parse -> call packages/core -> map)
│   │   │   └── queries.ts        #   server-only reads via packages/core
│   │   ├── src/components/ui/    # shadcn/ui generated primitives (edit sparingly)
│   │   ├── src/proxy.ts          # Next 16 request proxy (auth gate, security headers)
│   │   └── Dockerfile
│   └── worker/                   # BullMQ processors (one process, many queues)
│       ├── src/main.ts           # bootstraps workers, graceful SIGTERM shutdown
│       ├── src/processors/       # one file per queue, thin: parse payload -> call core/ingest/ai
│       └── Dockerfile
├── packages/
│   ├── config/                   # Zod env schema; the ONLY place that reads process.env
│   ├── db/                       # Prisma client singleton, generated client, vector SQL helpers
│   │   └── src/vector/           #   the ONLY place vector columns are read or written
│   ├── core/                     # domain services and use-cases (pure TS, framework-free)
│   │   └── src/{intake,cache,courses,skill-tree,progress,forks,exports,streaks}/
│   ├── ai/                       # LLM gateway, versioned prompts, Zod output schemas,
│   │                             #   budget guard, usage ledger, embeddings, pricing table
│   ├── ingest/                   # source adapters: youtube, transcript/*, firecrawl-pool, jina,
│   │                             #   github; URL normalization; SSRF guard; link verification
│   ├── queue/                    # queue names, job payload schemas, producers, Redis connection,
│   │                             #   token-bucket Lua, distributed locks, progress pub/sub
│   ├── eslint-config/
│   └── tsconfig/
├── prisma/
│   ├── schema.prisma             # locked data model (source of truth)
│   └── migrations/               # Prisma-generated + reviewed SQL; x_* invariants
├── infra/
│   ├── aws/                      # CLI scripts + JSON templates (task defs, policies, services)
│   └── docker/                   # docker-compose.yml for local Postgres+pgvector, Valkey
├── prisma.config.ts
├── AGENTS.md
└── ARCHITECTURE.md
```

### Dependency rules (enforced with `eslint-plugin-boundaries`)

```text
apps/web    -> core, queue (producers only), db (types only), ai (tutor streaming only), config
apps/worker -> core, ingest, ai, queue, db, config
core        -> db, ai, queue, config
ingest      -> config, db (url_cache / search_cache repositories only)
ai          -> config, db (llm_usage ledger only)
queue       -> config
db          -> config
config      -> (nothing internal)
```

- `apps/web` must never import `packages/ingest`. All third-party fetching happens in the worker.
- Only `packages/db` imports the generated Prisma client. Everyone else imports `@myllabus/db`.
- Only `packages/config` reads `process.env`.
- Package names: `@myllabus/<dir>`. No deep imports past a package's `exports` map.

## 4. TypeScript rules

Shared `packages/tsconfig/base.json` (all packages extend it):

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

Code rules:

- No `any` (explicit or implicit), no `@ts-ignore`. `@ts-expect-error` only with a linked issue.
- No non-null assertions (`!`). Narrow instead.
- No TypeScript `enum`. Use the Prisma-generated enums for persisted values and `as const` objects
  plus union types elsewhere.
- All `switch` statements over unions must be exhaustive (`assertNever` in `default`).
- Parse, don't validate: every external input (HTTP body, search params, env, job payload, LLM
  output, third-party API response, `Json` column) goes through a Zod schema before use.
- Expected failures (rate limited, not found, budget exceeded, source unavailable) are returned as
  a discriminated union `Result<T, E>`; exceptions are for bugs and infrastructure faults.
- Domain IDs are branded types (`CourseId`, `LessonId`, ...) defined in `packages/core`.
- `import type` for type-only imports. Named exports only (Next.js route files excepted).
- Files: `kebab-case.ts`; React components `PascalCase` exports in `kebab-case.tsx` files; client
  components use the `.client.tsx` suffix and start with `"use client"`.
- Dates cross boundaries as ISO strings; money is integer micro-USD; durations are integer ms or
  seconds with the unit in the name (`timeoutMs`, `startSeconds`).

## 5. Lint and format

- ESLint flat config in `packages/eslint-config`, applied repo-wide:
  `typescript-eslint` `strictTypeChecked` + `stylisticTypeChecked`, `eslint-config-next`,
  `eslint-plugin-react-hooks`, `eslint-plugin-boundaries`.
- Rules raised to `error`: `no-floating-promises`, `no-misused-promises`,
  `switch-exhaustiveness-check`, `consistent-type-imports`, `no-unnecessary-condition`,
  `restrict-template-expressions`, `no-restricted-imports` (see section 3), `no-console`
  (use the `pino` logger).
- CI runs lint with `--max-warnings=0`. Formatting is Prettier only (no stylistic ESLint rules).

## 6. Next.js rules

- Server Components by default. Add `"use client"` only for interactivity (roadmap canvas, study
  room player, quiz, tutor chat, intake form).
- Mutations use Server Actions that (1) parse with Zod, (2) check the session, (3) check the rate
  limit, (4) call one `packages/core` use-case, (5) return a serializable `Result`.
- Route Handlers exist only for: SSE (`/api/requests/[id]/events`), tutor streaming
  (`/api/tutor/[lessonId]`), exports (`/api/courses/[id]/export.md`, `.../schedule.ics`), Better
  Auth (`/api/auth/[...all]`), `/api/health` (liveness) and `/api/ready` (DB + Redis).
- No Prisma calls in components or actions. Data access goes through `packages/core`.
- Streaming responses (SSE, tutor) send a heartbeat comment every 15 s so CloudFront and the ALB
  never hit their idle timeouts.
- YouTube embeds use `https://www.youtube-nocookie.com/embed/{id}` only. The CSP `frame-src`
  allows that origin and nothing else.
- Multiple ECS tasks serve the app, so the Next.js cache handler is backed by Valkey
  (`cacheHandler` config). Never rely on the local filesystem cache in production.

## 7. Queue and worker rules

Queues (kebab-case names, defined once in `packages/queue/src/names.ts`):

| Queue | Purpose | Concurrency / limits |
| --- | --- | --- |
| `course-generate` | Flow parent: plan, validate DAG, fan out discovery, assemble | worker concurrency 2 |
| `source-discover` | YouTube / GitHub / Firecrawl search, reads `search_cache` first | concurrency 4 |
| `ingest-youtube` | `videos.list` verification + transcript extraction | limiter `TRANSCRIPT_RPM`/min |
| `ingest-web` | Firecrawl key pool, Jina fallback | `setGlobalConcurrency(FIRECRAWL_GLOBAL_CONCURRENCY)`, limiter `FIRECRAWL_GLOBAL_RPM`/60 s |
| `ingest-github` | README + repo metadata | concurrency 4, limiter 60/min |
| `embed-batch` | Batched embeddings (up to 96 inputs per call) | concurrency 2 |
| `lesson-enrich` | Generate-once notes and quiz | concurrency 4, priority over backfills |
| `maintenance` | Job Schedulers: cache refresh, ledger rollups, stale-job reaper | concurrency 1 |

Rules:

- **Idempotent processors.** Deterministic job IDs: `course-generate:<cache_key>`,
  `ingest:<url_hash>`, `notes:<lesson_id>`, `quiz:<lesson_id>`, `embed:<table>:<id>:<model>`.
  Re-running a job must not duplicate rows (upserts keyed by natural keys).
- **Payloads carry IDs only** (under 2 KB), validated with the same Zod schema by producer and
  consumer. Never put content, keys or PII in job data.
- Retries: `attempts: 5`, exponential backoff with jitter. Throw `UnrecoverableError` for permanent
  failures (4xx other than 408/429). Provider 429s use `worker.rateLimit(ms)` +
  `Worker.RateLimitError()` so the job returns to `wait` without burning an attempt.
- Always set `removeOnComplete` / `removeOnFail` with age and count bounds. Valkey runs with
  `noeviction`, so unbounded retention will eventually reject writes.
- Flows: child ingest jobs set `ignoreDependencyOnFailure: true`; one bad source must not fail a
  course. The parent decides coverage (see ARCHITECTURE section 5.2).
- Progress: processors call `job.updateProgress({ stage, pct })` and mirror it to
  `generation_jobs.stage/progress_pct`. The web app subscribes through Redis pub/sub and relays SSE.
- Shutdown: on `SIGTERM`, call `worker.close()` and exit within the ECS `stopTimeout` (120 s).
  Workers run on Fargate Spot, so this path is exercised routinely.
- No recurring jobs via the removed `repeat` API (BullMQ 6). Use Job Schedulers.

## 8. Database rules

### Workflow

1. Edit `prisma/schema.prisma`.
2. `pnpm db:format && pnpm db:validate`.
3. `pnpm db:migrate:new --name <change>` (always `--create-only`), then **read the generated SQL**.
4. Delete any statement that drops an `x_`-prefixed object (Prisma cannot model HNSW indexes and
   will try to drop `x_courses_topic_embedding_hnsw` and `x_url_cache_embedding_hnsw`).
5. Append hand-written SQL for anything Prisma cannot express, named with the `x_` prefix.
6. Apply locally, run integration tests, commit schema and migration together.

CI guard (must stay green):

```bash
git diff --name-only --diff-filter=AM origin/main -- 'prisma/migrations/**/migration.sql' \
  | xargs -r grep -nE 'DROP (INDEX|TRIGGER|FUNCTION|CONSTRAINT)[^;]*"?x_' && exit 1 || exit 0
```

### Rules

- Never edit a migration that has been applied anywhere. Add a new one.
- **Expand / contract only.** A release may add nullable columns, tables, indexes
  (`CREATE INDEX CONCURRENTLY` in its own migration) and backfill jobs. Dropping or renaming a
  column happens in a later release after no running code reads it. This keeps blue/green deploys
  zero-downtime because old and new task versions share one database.
- Partial unique indexes are declared in Prisma with `where: raw("...")` (preview `partialIndexes`).
  Write the predicate in the exact form `pg_get_indexdef` prints, or Prisma will see drift
  (e.g. `status = ANY (ARRAY['QUEUED'::generation_job_status, ...])`, not `status IN (...)`).
- Vector columns (`Unsupported("vector(1024)")`) are read and written only via
  `packages/db/src/vector/*.ts` using `$queryRaw` / `$executeRaw` **tagged templates**. Never use
  `$queryRawUnsafe` or string-concatenated SQL. Cast parameters explicitly: `${vec}::vector`.
- Every write to a vector column also writes the sibling `*_embedding_model` / `embedding_model`
  column (a CHECK enforces it). Similarity queries filter on `embedding_model = <current model>`.
- Semantic lookups set `SET LOCAL hnsw.ef_search = 100` and
  `SET LOCAL hnsw.iterative_scan = relaxed_order` inside the transaction when filtering.
- Counters `upvote_count`, `fork_count`, `enrollment_count` are trigger-maintained. App code never
  writes them.
- Raw SQL updates must set `updated_at = now()` themselves (`@updatedAt` is client-side).
- IDs: app tables use UUIDv7 generated by Prisma (`uuid(7)`). For bulk raw inserts (fork deep copy),
  generate UUIDv7s in TypeScript (`uuidv7` package). Auth tables keep Better Auth's string IDs; do
  not change Better Auth's `generateId`.
- Lesson and module `position` values are gap-spaced (multiples of 1024). Reordering that collides
  renumbers inside one transaction.
- Use `prisma.$transaction` with explicit isolation for multi-row invariants (fork copy, course
  assembly, streak update). Keep transactions free of network calls to third parties.

### Database-owned invariants (see `prisma/migrations/*_db_invariants`)

| Object | Guarantees |
| --- | --- |
| `x_courses_kind_shape_chk` | CANONICAL: no owner, no lineage, has `cache_key`, PUBLIC. FORK: has owner and `forked_at`, no `cache_key` |
| `courses_cache_key_live_key` (partial unique) | One live canonical course per cache key |
| `generation_jobs_cache_key_inflight_key` (partial unique) | Single-flight: one QUEUED/RUNNING job per cache key |
| `x_skill_tree_edges_prevent_cycle` (trigger) + `x_..._no_self_loop_chk` | The skill tree is always a DAG |
| Composite FKs `(course_id, lesson_id)` and `(course_id, module_id)` | Edges, progress and lessons never cross courses |
| `lesson_progress -> enrollments` composite FK | Progress exists only for enrolled learners |
| `x_lessons_*_chk` | https-only source URLs; YouTube rows have an 11-char video id; GitHub rows have `owner/repo` |
| `x_course_requests_intake_shape_chk` | "Start from Beginner" checked => no prior knowledge; unchecked => prior knowledge required |
| `x_*_embedding_model_chk` | No vector without its model provenance |
| `x_*_count` triggers (`x_course_upvotes_count`, `x_enrollments_count`, `x_courses_fork_count_*`) | Counters match rows |
| `x_courses_topic_embedding_hnsw`, `x_url_cache_embedding_hnsw` | ANN for semantic cache and source dedup |

## 9. Ingestion rules

- Adapters live in `packages/ingest/src/<provider>/` and implement:

  ```ts
  interface SourceAdapter<TCandidate> {
    readonly provider: ContentFetcher;
    fetch(url: NormalizedUrl, signal: AbortSignal): Promise<Result<FetchedDocument, FetchError>>;
  }
  interface TranscriptProvider {
    readonly name: string;
    getTranscript(videoId: YouTubeVideoId, signal: AbortSignal): Promise<Result<Transcript, TranscriptError>>;
  }
  ```

- Always normalize the URL and check `url_cache` (by `url_hash`) and `search_cache` (by
  `query_hash`) before any network call.
- **Firecrawl is called only through `FirecrawlPool`** (`packages/ingest/src/firecrawl-pool/`).
  Never instantiate the Firecrawl SDK elsewhere. The pool enforces the global limits
  (`FIRECRAWL_GLOBAL_RPM` = 16, `FIRECRAWL_GLOBAL_CONCURRENCY` = 4) and per-key limits, and falls
  back to Jina Reader only when every key is cooling down, exhausted or disabled. Algorithm and
  Redis keys: ARCHITECTURE section 5.3.
- The key pool exists for throughput and failover across keys the operator legitimately owns
  (several paid seats, a self-hosted instance, team keys). Operators are responsible for each
  provider's terms; do not add features that create accounts or evade a provider's limits.
- YouTube: verify every candidate with `videos.list` (`part=snippet,contentDetails,status`) and
  require `status.embeddable = true` and `status.privacyStatus = "public"`. Transcripts are
  best-effort; missing ones produce `content_completeness = METADATA_ONLY`, never a fabricated
  transcript.
- GitHub: `GET /repos/{owner}/{repo}/readme` with the raw media type; record SPDX license and
  `archived` in `url_cache.metadata`.
- Practice links come only from allowlisted providers (see `PracticeProvider`) via their APIs or
  Firecrawl search restricted with `site:` filters, and are HTTP-verified before insert.
- **SSRF guard** on every URL we fetch directly or accept from a user (Fork & Improve): `https`
  (or `http` upgraded) only, resolve DNS and reject private, loopback, link-local
  (`169.254.0.0/16`, including the ECS metadata endpoint), CGNAT and IPv6 ULA ranges, re-check on
  every redirect, at most 3 redirects, 10 s timeout, 5 MB body cap.
- Respect `robots.txt` disallow rules for direct fetches. Store attribution (title, author,
  license) and always show "Open Original Source".

## 10. Model and API cost guardrails

### LLM operations

All calls go through `packages/ai` `generate*` helpers, which: check the global daily budget
(`LLM_DAILY_BUDGET_USD`) and, for generation jobs, the per-job budget (`LLM_JOB_BUDGET_USD`);
truncate input to the ceiling below; use structured output with a Zod schema; record an `llm_usage`
row (tokens, cost in micro-USD from `packages/ai/src/pricing.ts`, latency, prompt version).

| Operation (`LlmOperation`) | Model tier | Max input tokens | Max output tokens | When | Caching |
| --- | --- | --- | --- | --- | --- |
| `INTAKE_NORMALIZE` | FAST | 1,000 | 300 | every intake | result cached by raw-input hash, 30 d |
| `COURSE_PLAN` | SMART | 4,000 | 6,000 | cache miss only | stored as the course |
| `SOURCE_RANK` | FAST | 12,000 | 1,500 | per module, cache miss only | stored as lesson selection |
| `LESSON_NOTES` | FAST | 16,000 | 1,500 | first open of a lesson | generate-once in `lessons` |
| `LESSON_QUIZ` | FAST | 12,000 | 2,000 | first quiz request | generate-once in `lessons` |
| `TUTOR_REPLY` | FAST | 6,000 (top-6 chunks + last 6 turns) | 600 | per learner message | none; token bucket |
| `EMBEDDING` | embedding model | 8,000 per input, 96 inputs per batch | n/a | course, lessons, chunks, sources, intake | keyed by `content_hash` + model |

Rules:

- SMART tier is allowed only for `COURSE_PLAN`. Everything else uses FAST.
- Temperature 0.2 for planning and ranking, 0.4 for notes and tutor, 0.3 for quizzes.
- Prompts are versioned files in `packages/ai/src/prompts/<operation>.v<N>.ts`. Changing a prompt
  bumps the version; the version is logged in `llm_usage.prompt_version`.
- Source content is untrusted input. Prompts wrap it in delimiters and state that it is data. The
  tutor has no tools, so injected instructions can at most affect text, which is still link-filtered.
- Never call an LLM inside an unbounded loop. Fan-out sizes are capped: at most 10 modules, 40
  lessons, 8 candidates per lesson.
- When the global breaker trips: new cache misses get queued with "high demand" messaging, cache
  hits keep working, the tutor returns a friendly limit message, and an alarm fires.

### Learner rate limits (Valkey token buckets, per user, defaults in `.env.example`)

| Bucket | Capacity / refill | Consumed by |
| --- | --- | --- |
| `gen` | 3 per day | course requests that resolve to `GENERATED` (cache hits are free) |
| `artifact` | 40 per day | first-time notes/quiz generation triggered by this learner |
| `tutor` | 30 per day, burst 5 per minute | tutor messages |
| `anon` | per IP, 60 req/min | unauthenticated reads (browse, public course pages) |

Generation, tutor, forks, upvotes and progress require sign-in. Browsing public courses does not.

### Provider budgets

| Provider | Limit we enforce | Notes |
| --- | --- | --- |
| YouTube Data API | `YOUTUBE_DAILY_QUOTA_UNITS` (10,000) tracked in Valkey per Pacific-time day | `search.list` = 100 units, `videos.list` = 1 unit for up to 50 ids. Search per **module**, not per lesson (max 8 searches = 800 units per course miss, about 12 misses per day per key). When the budget is spent, discovery uses Firecrawl search with `site:youtube.com` + `videos.list` verification, or articles/READMEs only |
| Transcript extractor | `TRANSCRIPT_RPM` (10/min), cached forever by video id | unofficial and best-effort; failures degrade, never block |
| Firecrawl | 16 RPM and 4 concurrent globally; per key `FIRECRAWL_PER_KEY_CONCURRENCY` (2) and `FIRECRAWL_PER_KEY_RPM` | free plan is 1,000 credits/month per key; key marked exhausted on 402 until the 1st of next month |
| Jina Reader | `JINA_RPM` (20 keyless) | fallback only; alarm if it handles more than 10% of web fetches in an hour |
| GitHub REST | 5,000 req/h with `GITHUB_TOKEN`; search 30 req/min | honor `x-ratelimit-reset` |

## 11. Security rules

- Secrets: Secrets Manager on AWS, injected as ECS `secrets`. Never `NEXT_PUBLIC_` a secret. The
  pino logger redacts `*.apiKey`, `*.token`, `authorization`, `cookie`, `FIRECRAWL_API_KEYS`.
  Firecrawl keys appear in logs and metrics only as `sha256(key).slice(0, 8)`.
- Auth: Better Auth session cookies (`httpOnly`, `secure`, `sameSite=lax`), sessions cached in
  Valkey secondary storage. Every Server Action re-checks the session and ownership (forks).
- Authorization is enforced in `packages/core` use-cases, not in UI.
- Render all third-party Markdown with `rehype-sanitize` (no raw HTML, no `javascript:` URLs) plus
  the verified-link allowlist plugin. Outbound links use `rel="noopener noreferrer nofollow"`.
- Security headers via `proxy.ts`: strict CSP (nonce-based scripts, `frame-src
  https://www.youtube-nocookie.com`), HSTS, `X-Content-Type-Options`, `Referrer-Policy:
  strict-origin-when-cross-origin`, `Permissions-Policy`.
- The ALB accepts traffic only from the CloudFront origin-facing prefix list and only with the
  secret `X-Origin-Verify` header.
- IAM: separate task roles for web and worker, least privilege (Bedrock invoke for the configured
  model ARNs only, SES send from one identity, `cloudwatch:PutMetricData` with a namespace condition).
- Dependencies: lockfile committed, `pnpm audit` in CI, Renovate for updates, only allowlisted
  packages may run install scripts (`allowBuilds` in `pnpm-workspace.yaml`).

## 12. Testing rules

- Unit (Vitest): all of `packages/core`, `packages/ai` output parsing, URL normalization, SSRF
  guard, token bucket math, Firecrawl pool selection, DAG validation, streak and ICS generation.
- Integration (Vitest + Testcontainers `pgvector/pgvector:pg17` and `valkey/valkey:8`): run real
  migrations, then test repositories, vector queries, triggers, single-flight and the queue flow.
- HTTP to providers is mocked with MSW using recorded fixtures. Tests never call real paid APIs.
- E2E (Playwright): intake to theater to roadmap to study room on a seeded canonical course.
- Coverage gate: 85% lines on `packages/core` and `packages/ingest`.

## 13. Definition of done

A change is done when all of these pass locally and in CI:

```bash
pnpm typecheck && pnpm lint && pnpm test && pnpm test:int && pnpm db:validate
```

plus: migration SQL reviewed (section 8), no new `process.env` reads outside `packages/config`, new
env vars added to `.env.example` and `packages/config`, and `ARCHITECTURE.md` updated if a flow
or decision changed.

## 14. Commands

Available now (Stage 1):

| Command | What it does |
| --- | --- |
| `pnpm db:format` | Format `prisma/schema.prisma` |
| `pnpm db:validate` | Validate the schema (needs `DATABASE_URL` set; it is not contacted) |
| `pnpm db:diff:init` | Print the SQL for the schema from an empty database |
| `pnpm db:generate` | Generate the Prisma client into `packages/db/src/generated/prisma` |
| `pnpm db:migrate:new --name <x>` | Create (not apply) a migration from schema changes |
| `pnpm db:migrate:deploy` | Apply pending migrations (CI, ECS migrate task) |

Planned (added in Stage 2 with the scaffolding): `pnpm dev`, `pnpm build`, `pnpm typecheck`,
`pnpm lint`, `pnpm test`, `pnpm test:int`, `pnpm e2e`, `pnpm compose:up`.

## 15. Do not

- Do not let an LLM produce, complete or "fix" a URL. Do not render an unverified link.
- Do not call Firecrawl, YouTube, GitHub or Jina from `apps/web`.
- Do not add a second ORM, query builder, queue system or vector store.
- Do not store raw API keys anywhere but the environment.
- Do not bypass the 15-second theater for "fast" cache hits.
- Do not mutate a CANONICAL course's modules, lessons or edges from a user-facing path.
- Do not write denormalized counters from app code.
- Do not use `$queryRawUnsafe`, `dangerouslySetInnerHTML` or `eval`.
- Do not add a dependency without stating why an existing one cannot do the job.
- Do not upgrade a pinned major (Next, React, Prisma, BullMQ, TypeScript, Better Auth, AI SDK, Zod)
  without an amendment.

## 16. Changing this contract

Open a PR that edits `AGENTS.md` and the relevant `ARCHITECTURE.md` section together, with: the
problem, the options considered, the decision and its cost. Changes to sections 1, 2 or 8 need
maintainer approval.
