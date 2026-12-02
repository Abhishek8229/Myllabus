# Myllabus architecture

> "Free courses. Built around you."
> Status: Stage 1 design, locked. The data model in `prisma/schema.prisma` and the migrations are
> implemented and validated. Everything else in this document is the blueprint that later stages
> build. `AGENTS.md` holds the binding rules; this document explains the reasoning.

## Contents

1. [Summary](#1-summary)
2. [Goals, non-goals and quality attributes](#2-goals-non-goals-and-quality-attributes)
3. [System context](#3-system-context)
4. [Stack decisions and trade-offs](#4-stack-decisions-and-trade-offs)
5. [Core flows](#5-core-flows)
6. [Data model](#6-data-model)
7. [Rate limiting](#7-rate-limiting)
8. [Caching layers](#8-caching-layers)
9. [Failure modes](#9-failure-modes)
10. [Security model](#10-security-model)
11. [AWS deployment blueprint (CLI)](#11-aws-deployment-blueprint-cli)
12. [Observability](#12-observability)
13. [Local development](#13-local-development)
14. [Known limitations and next steps](#14-known-limitations-and-next-steps)
15. [Design review cheat sheet](#15-design-review-cheat-sheet)

---

## 1. Summary

A learner types a topic, optionally steers it ("for embedded systems") and either starts from the
beginning or describes what they already know. Myllabus first looks for an existing verified course
(exact key, then vector similarity, then a generation already in flight). Only on a miss does a
background worker plan a skill tree with an LLM, discover real sources through the YouTube Data API,
GitHub REST and Firecrawl search, fetch and verify them under strict rate limits, and assemble a
course. The learner watches at least 15 seconds of staged progress either way, then gets an
interactive DAG roadmap and a split-screen study room with AI notes, a cached quiz, practice links
and a rate-limited tutor grounded in the lesson's transcript.

Shape of the system:

- **Two deployables from one TypeScript monorepo**: a Next.js 16 web app and a BullMQ worker.
- **Two stateful services**: PostgreSQL 17 with pgvector (system of record, vector search, durable
  caches) and Valkey (queues, token buckets, locks, pub/sub, session and render caches).
- **AWS**: CloudFront, ALB, ECS Fargate (web blue/green, worker on Spot), RDS, ElastiCache, all
  provisioned with the AWS CLI.

## 2. Goals, non-goals and quality attributes

### Goals

| Goal | How it is met |
| --- | --- |
| Every link is real | LLMs never emit URLs; they pick candidate IDs returned by provider APIs. DB checks enforce https and provider shape. Render-time link allowlist. |
| Near-zero marginal cost per learner | Canonical courses are shared; personalization is an overlay. Cache hits cost one embedding call. Notes and quizzes are generated once per lesson. |
| Predictable spend | Per-operation token ceilings, per-job and per-day budget breakers, `llm_usage` ledger, provider quota accounting. |
| Respect provider limits | Global and per-key token buckets plus lease-based concurrency for Firecrawl; YouTube quota-unit accounting; BullMQ global rate limiter. |
| Zero-downtime deploys | Expand/contract migrations, ECS native blue/green for web, rolling deploys for idempotent workers. |
| Self-hostable, BYOK | Every provider is behind an adapter selected and keyed by env vars. |

### Non-goals (Stage 1 to 3)

- Hosting video or mirroring copyrighted media. Video plays through the YouTube embed.
- Real-time collaboration on forks, or pull-request-style merges back to a parent course.
- Multi-region active/active. One region, Multi-AZ data stores.
- Native mobile apps.

### Quality attributes, in priority order

1. **Correctness of content provenance** (no fabricated links, no fabricated transcripts).
2. **Cost control** (a free product must survive popularity).
3. **Operability** (one person can run it: few services, clear alarms, CLI-reproducible).
4. **Perceived latency** (staged progress, streaming tutor, edge-cached public pages).

## 3. System context

```mermaid
flowchart LR
  learner([Learner browser])
  subgraph aws[AWS account]
    cf[CloudFront]
    alb[ALB<br/>CloudFront prefix list + secret header]
    subgraph ecs[ECS Fargate]
      web[web: Next.js 16<br/>RSC, Server Actions, SSE, tutor stream]
      worker[worker: BullMQ processors]
    end
    rds[(RDS PostgreSQL 17<br/>+ pgvector)]
    valkey[(ElastiCache Valkey 8<br/>queues, buckets, locks, pub/sub)]
    bedrock[Amazon Bedrock<br/>LLM + embeddings]
    ses[Amazon SES<br/>magic links]
    sm[Secrets Manager]
  end
  yt[YouTube Data API v3<br/>+ transcript extractor]
  fc[Firecrawl<br/>key pool]
  jina[Jina Reader<br/>fallback]
  gh[GitHub REST]
  byok[Optional BYOK LLMs<br/>OpenAI, Anthropic, Google,<br/>OpenAI-compatible]

  learner -->|HTTPS| cf --> alb --> web
  learner -.->|iframe| ytembed[youtube-nocookie.com]
  web --> rds
  web --> valkey
  web -->|tutor stream| bedrock
  web --> ses
  worker --> rds
  worker --> valkey
  worker --> bedrock
  worker --> yt
  worker --> fc
  worker --> jina
  worker --> gh
  web -.-> byok
  worker -.-> byok
  sm -.->|injected at task start| web
  sm -.-> worker
```

The web tier never calls ingestion providers. That boundary keeps provider rate limits in one place
(the worker), keeps request latency independent of third parties, and means a provider outage cannot
take the website down.

## 4. Stack decisions and trade-offs

Each row is a lightweight ADR: the choice, what it was compared against, why it won, and what it
costs us.

| Decision | Chosen | Alternatives considered | Why | Cost we accept |
| --- | --- | --- | --- | --- |
| Web framework | **Next.js 16 App Router**, RSC, Server Actions, `standalone` output | Remix/React Router 7, SPA + separate API | RSC keeps data access on the server with no client bundle cost; Server Actions give typed mutations without an API layer; streaming fits SSE and the tutor; largest hiring pool | Framework churn; self-hosting needs a shared cache handler (Valkey) across tasks |
| Background work | **Dedicated worker service on BullMQ** | Lambda, Step Functions, Inngest/Trigger.dev, in-process jobs | Ingestion needs global rate limits across replicas, long-lived connections, flows (fan-out/fan-in) and retries with backoff. BullMQ gives global concurrency, a global limiter and flows over the Redis we already run | We operate the queue; Valkey must be `noeviction` and sized |
| Queue backend | **BullMQ Redis backend on Valkey** | SQS, BullMQ 6 PostgreSQL backend | SQS has no global rate limiter, no flows and no per-queue global concurrency. The Postgres backend would add queue churn to the system-of-record database; Redis is already needed for token buckets and pub/sub | One more stateful service |
| Database | **PostgreSQL 17 + pgvector** | Postgres + Pinecone/OpenSearch, MongoDB | Relational integrity for the DAG, forks and progress, plus vector search in the same transaction (semantic cache check and insert are atomic). Vector volume is small (thousands of courses, a few million chunks at most) | HNSW tuning is ours; vector columns need raw SQL |
| ORM | **Prisma 7.10** (`prisma-client` generator, `@prisma/adapter-pg`) | Drizzle, Kysely | Declarative schema file as the reviewable contract; mature migrations with drift detection; Prisma 7 drops the Rust query engine (smaller images, faster cold start); partial indexes supported (preview) | No native vector type or HNSW in the schema: vectors are `Unsupported`, accessed through a small typed raw-SQL module; HNSW lives in an `x_` migration with a CI guard |
| Auth | **Better Auth** (GitHub OAuth + SES magic link) | Auth.js, Cognito, Clerk | TypeScript-first, Prisma adapter, sessions in our DB with Valkey secondary storage, no per-MAU cost, portable for self-hosters | We own auth security updates |
| LLM access | **Vercel AI SDK** with Bedrock default | Provider SDKs directly, LangChain | One interface for structured output (Zod), streaming and provider switching (BYOK). Bedrock default means IAM-role auth on AWS and no key to leak | Abstraction lags new provider features |
| Embeddings | **1024 dims, model recorded per row** | 1536/3072 dims | 1024 is native for Titan Text Embeddings V2 and a supported truncation for OpenAI and Gemini embeddings, so BYOK providers stay interchangeable; smaller HNSW indexes | Re-embed backfill if the model changes (tracked by `embedding_model`) |
| Compute | **ECS Fargate** (web on-demand, worker Spot with on-demand base) | EKS, EC2 ASG, App Runner, Lambda | No cluster to patch, per-task IAM roles, native blue/green with ALB listener rules, Spot fits idempotent jobs | Higher per-vCPU price than EC2; no SSH (ECS Exec instead) |
| Deploy strategy | **ECS native blue/green** (web), rolling (worker) | CodeDeploy blue/green, rolling for both | Test traffic hits green before production; bake time with alarm rollback; no CodeDeploy resources since ECS added built-in blue/green in July 2025 ([AWS blog](https://aws.amazon.com/blogs/aws/accelerate-safe-software-releases-with-new-built-in-blue-green-deployments-in-amazon-ecs/)) | Two target groups and listener rules to manage |
| Cache engine | **ElastiCache for Valkey 8**, node-based | ElastiCache Serverless, Redis OSS | Node-based lets us set `maxmemory-policy=noeviction` in a parameter group, which BullMQ requires ([BullMQ docs](https://docs.bullmq.io/guide/going-to-production)); Valkey is cheaper than Redis OSS on ElastiCache | Capacity planning is ours |
| Edge | **CloudFront** in front of ALB | ALB only | Edge-cached `/_next/static/*` and public course pages, TLS 1.3, HTTP/3, WAF attach point, origin lock via prefix list + header | SSE and tutor streams need heartbeats under CloudFront's origin read timeout |
| Monorepo | **pnpm workspaces + Turborepo** | Nx, polyrepo | Web and worker share domain code, Zod schemas and queue contracts with one version; cached builds | Boundary rules must be linted |
| Provisioning | **AWS CLI blueprint** (project requirement) | CDK, Terraform | Transparent, copy-pasteable, teaches every resource; no tool lock-in | No drift detection or plan step; [section 14](#14-known-limitations-and-next-steps) records the CDK port as the next step |

### Why not a no-code / BaaS stack

A BaaS would ship a demo faster but would hide exactly the parts that matter here: cross-replica
rate limiting, single-flight generation, DAG integrity, vector search inside transactions, and cost
accounting. Each of those is a few hundred lines in this design, tested, and observable.

## 5. Core flows

### 5.1 Intake, cache-first lookup and the 15-second theater

**Intake form contract** (enforced by `x_course_requests_intake_shape_chk`):

- "Start from Beginner" is checked by default and shows an optional **Steer Direction** box.
- Unchecking it reveals **"What Have You Learned So Far?"**, which is then required. Steer
  Direction stays available.

**Normalization.** `INTAKE_NORMALIZE` (FAST model, 300 output tokens) turns free text into a
canonical topic label, a level and a short steer phrase, and rejects topics that violate the content
policy (weapons, self-harm and similar). Level is bucketed to three values on purpose: finer levels
would fragment the cache.

```text
level     = startFromBeginner ? BEGINNER : classify(priorKnowledge) in {INTERMEDIATE, ADVANCED}
cache_key = sha256("v1|" + lower(topic) + "|" + level + "|" + lower(steer ?? ""))
```

Prior knowledge is **not** part of the key. It only drives the per-learner overlay (auto-skipped
nodes), so two learners with different backgrounds share one canonical course.

**Lookup order.**

1. **Exact**: `courses.cache_key = $key` among live canonical courses (partial unique index).
2. **Semantic**: embed `"topic: …; level: …; focus: …"`, then HNSW search on
   `courses.topic_embedding` filtered to the same level, language and current embedding model.
   Accept when cosine distance is at most `SEMANTIC_CACHE_MAX_DISTANCE`. The distance is stored on
   the request so the threshold can be tuned from real data.
3. **Join in flight**: `INSERT INTO generation_jobs … ON CONFLICT` on the partial unique index
   `(cache_key) WHERE status IN (QUEUED, RUNNING)`. If the insert conflicts, the request attaches to
   the existing job. Ten learners asking for "Rust basics" at once produce one generation.
4. **Generate**: consume one `gen` token (refunded if the job fails), enqueue
   `course-generate:<cache_key>`.

```mermaid
sequenceDiagram
  autonumber
  actor L as Learner
  participant W as web (Server Action)
  participant DB as Postgres + pgvector
  participant R as Valkey
  participant Q as worker

  L->>W: submit intake
  W->>W: Zod parse, session, rate-limit check
  W->>W: INTAKE_NORMALIZE + embed intake
  W->>DB: INSERT course_requests (min_reveal_at = now + 15 s)
  W->>DB: exact cache_key hit?
  alt exact or semantic hit
    W->>DB: resolve request (EXACT/SEMANTIC_CACHE_HIT, course_id)
  else miss
    W->>DB: INSERT generation_jobs ON CONFLICT (in-flight key)
    alt conflict
      W->>DB: resolve request as JOINED_IN_FLIGHT
    else new job
      W->>R: consume gen token, enqueue course-generate:cache_key
    end
  end
  W-->>L: redirect to /requests/{id} (theater)
  L->>W: GET /api/requests/{id}/events (SSE)
  W->>R: SUBSCRIBE progress:{jobId}
  Q-->>R: PUBLISH stage + pct
  R-->>W: progress events
  W-->>L: event: stage (heartbeat every 15 s)
  W-->>L: event: ready {slug, revealAt}
  L->>L: reveal at max(revealAt, ready)
```

**The theater.** The server sends `min_reveal_at` as an absolute timestamp with the first SSE
event. The client never reveals before it, whatever the cache outcome.

- On a miss, the stages shown are the real job stages from `generation_jobs.stage`.
- On a hit, the client plays truthful stages over the remaining time: "Matching your goal to a
  verified course", "Applying what you already know", "Preparing your first lesson". During that
  time the server applies the prior-knowledge overlay and enqueues notes for the first two
  lessons, so they are usually ready when the roadmap opens.
- A side benefit: response time no longer reveals whether someone else already requested a topic.
- If SSE fails (corporate proxies), TanStack Query polls `GET /api/requests/{id}` every 2 s.

**Prior-knowledge overlay.** On enrollment, "What Have You Learned So Far?" is split into up to 20
statements and embedded in one batch call. Each lesson's embedding is compared with an exact scan
(a course has at most 40 lessons). Lessons within the skip threshold get
`lesson_progress.status = SKIPPED, skip_reason = PRIOR_KNOWLEDGE_MATCH` and appear on the roadmap
as "Looks like you know this" with an undo control. No LLM call is involved.

### 5.2 Generation pipeline (BullMQ flow)

```mermaid
flowchart TD
  A[course-generate<br/>PLANNING: COURSE_PLAN, SMART model,<br/>Zod CoursePlan, no URL fields] --> B[VALIDATING_DAG<br/>Kahn topological sort, drop back-edges,<br/>transitive reduction, caps]
  B --> C{fan out per module}
  C --> D1[source-discover<br/>YouTube search.list per module]
  C --> D2[source-discover<br/>GitHub repo search]
  C --> D3[source-discover<br/>Firecrawl search: articles, practice]
  D1 --> E1[ingest-youtube<br/>videos.list verify + transcript]
  D2 --> E3[ingest-github<br/>README + license]
  D3 --> E2[ingest-web<br/>FirecrawlPool, Jina fallback]
  E1 & E2 & E3 --> F[embed-batch<br/>content embeddings, semantic dedup]
  F --> G[RANKING: SOURCE_RANK per module<br/>LLM returns candidateId per lesson]
  G --> H{coverage check}
  H -->|at least 70% of lessons and at least 5| I[ASSEMBLING: one transaction<br/>course, modules, lessons, edges, practice links]
  H -->|too few verified sources| X[FAILED: NO_VERIFIED_SOURCES<br/>refund gen token, notify]
  I --> J[EMBEDDING: lesson + chunk embeddings]
  J --> K[prefetch notes for first 2 lessons]
```

Details that matter:

- **Plan schema has no URL fields.** `CoursePlan` contains modules, lessons (stable `key`, title,
  objectives, search queries, preferred source types) and edges by lesson key. The Zod schema is
  strict and a post-check rejects any string matching `https?://`.
- **DAG repair before anything is fetched.** Kahn's algorithm finds a topological order; edges
  closing a cycle are dropped (lowest model confidence first); transitive reduction removes
  redundant edges so the roadmap stays readable. The DB trigger is the backstop, not the primary
  check.
- **Discovery is quota-aware.** One YouTube `search.list` per module (100 units each, at most 8
  per course), results cached in `search_cache`. Candidate pools are capped at 8 per lesson.
- **Ingest jobs are shared across courses.** Job ID `ingest:<url_hash>` dedupes concurrent fetches
  of the same URL from different generations, and `url_cache` dedupes across time.
- **Semantic source dedup.** After embedding, a candidate within `SOURCE_DEDUP_MAX_DISTANCE` of an
  existing document gets `duplicate_of_id` and is dropped, so a course never assigns two mirrors of
  the same article.
- **Ranking by ID.** `SOURCE_RANK` sees, per candidate, an opaque `candidateId`, title,
  channel/site, duration, views, publish date, chapters and the first 1,500 tokens of content. It
  returns `{ lessonKey, candidateId, startSeconds?, endSeconds? }`, and segment bounds must match
  chapter markers or transcript timestamps it was given. Heuristic prefilters run first:
  embeddable, public, duration between 3 and 60 minutes, transcript preferred.
- **Coverage rule.** A lesson without a verified source is removed and its predecessors are wired
  to its successors so reachability is preserved. Below 70% coverage or 5 lessons, the job fails
  honestly instead of shipping a thin course.
- **Assembly is atomic.** The topic embedding is computed before the transaction (no network calls
  inside transactions). One transaction archives any previous canonical course for the key, inserts
  the new course as `PUBLISHED`, writes modules, lessons (content snapshots copied from
  `url_cache`), edges and practice links, marks the job `SUCCEEDED` and resolves every attached
  `course_request`.
- Flow children use `ignoreDependencyOnFailure` so one dead link cannot fail the parent.

### 5.3 Ingestion queue and multi-key Firecrawl rotation

Requirements: at most **16 requests per minute** and **4 concurrent** Firecrawl calls across all
worker replicas and all keys, rotation across `FIRECRAWL_API_KEYS`, and a rare Jina Reader
fallback.

**Two layers of limiting.**

1. **Queue layer (BullMQ):** `ingest-web` has `setGlobalConcurrency(4)` and a worker `limiter` of
   `{ max: 16, duration: 60_000 }`. Both are global across replicas because they live in Valkey.
2. **Pool layer (`FirecrawlPool`):** Firecrawl is also called from `source-discover` (search), so
   the queue limiter alone is not enough. The pool enforces the same global budget for every caller,
   plus per-key limits, with atomic Lua scripts.

**Valkey keys** (`fp` = first 8 hex chars of `sha256(apiKey)`; raw keys never reach Valkey):

| Key | Type | Meaning |
| --- | --- | --- |
| `fc:global:bucket` | hash `{tokens, ts}` | Global token bucket, capacity 16, refill 16/min |
| `fc:global:leases` | ZSET `leaseId -> expiresAtMs` | Global concurrency semaphore (max 4) |
| `fc:key:{fp}:bucket` | hash | Per-key bucket, `FIRECRAWL_PER_KEY_RPM` |
| `fc:key:{fp}:leases` | ZSET | Per-key semaphore, `FIRECRAWL_PER_KEY_CONCURRENCY` (default 2, matching the free plan's concurrent browser limit) |
| `fc:key:{fp}:state` | hash | `status` (ACTIVE, COOLDOWN, EXHAUSTED, DISABLED), `until`, `lastUsedAt`, `failures` |
| `fc:keys` | ZSET `fp -> lastUsedAt` | LRU order for rotation |

Leases expire (TTL = request timeout + 5 s), so a worker killed mid-request (Spot interruption)
cannot leak a concurrency slot.

```mermaid
flowchart TD
  start([fetch url]) --> cache{url_cache fresh?}
  cache -->|yes| hit([return cached doc])
  cache -->|no| acquire["Lua acquire:<br/>purge expired leases<br/>check global bucket and global leases under 4<br/>walk fc:keys in LRU order<br/>pick first ACTIVE key under its lease max with a per-key token<br/>take tokens and leases atomically"]
  acquire -->|got key fp| scrape[Firecrawl scrape<br/>formats: markdown, onlyMainContent]
  acquire -->|none, all COOLDOWN, wait up to 30 s| ratelimit[worker.rateLimit wait<br/>throw RateLimitError<br/>job back to waiting, attempt not burned]
  acquire -->|none for more than 30 s, or all EXHAUSTED or DISABLED| jina[Jina Reader<br/>own bucket JINA_RPM]
  scrape --> outcome{response}
  outcome -->|200| ok[release lease, failures = 0<br/>upsert url_cache OK]
  outcome -->|429| cool[key COOLDOWN until Retry-After or 60 s<br/>release lease, retry with another key]
  outcome -->|402| exh[key EXHAUSTED until 1st of next month UTC<br/>alarm]
  outcome -->|401 or 403| dis[key DISABLED, alarm]
  outcome -->|5xx or timeout| fail[failures + 1, 3 in 5 min means<br/>COOLDOWN 2 min, circuit breaker]
  outcome -->|target page 404 or blocked| bad[url_cache FAILED<br/>exponential backoff via expires_at]
  jina -->|200| ok
  jina -->|429 or error| ratelimit
```

Properties worth calling out:

- **Effective concurrency** is `min(4, sum of per-key concurrency)`. With one free-plan key that is
  2; with two or more keys it reaches 4. Adding keys raises throughput only up to the global cap.
- **Scaling workers does not raise scraping throughput.** The global limits live in Valkey, so the
  worker autoscaling signal excludes `ingest-web` backlog (see section 11.10).
- **Key health is shared state.** One replica's 429 cools the key for every replica immediately.
- **Fallback is visible.** A CloudWatch metric counts Jina fetches; an alarm fires above 10% of web
  fetches in an hour, because steady fallback usually means keys need attention.

**YouTube and transcripts.** `videos.list` (1 unit for up to 50 IDs) verifies embeddability, privacy
status, duration and chapters. Transcript extraction goes through the `TranscriptProvider`
interface. The built-in extractor is free and best-effort, limited to `TRANSCRIPT_RPM`, and cached
forever by video ID. Video hosts often throttle cloud IP ranges, so an optional egress proxy is
configurable. When no transcript is available the lesson is stored as `METADATA_ONLY` (description
and chapters) and the study room says so.

**GitHub.** `GET /repos/{owner}/{repo}/readme` with the raw media type, plus repo metadata (stars,
SPDX license, archived flag). Relative links and images in the README are rewritten to absolute
`raw.githubusercontent.com` / `github.com` URLs at ingest so the reader view does not break.

### 5.4 Study room

Split screen on desktop, stacked on mobile.

- **Left pane, the source.** YouTube via `https://www.youtube-nocookie.com/embed/{id}?start=…&end=…`,
  or a clean Markdown reader (sanitized, images lazy-loaded) for articles and READMEs. An **Open
  Original Source** button is always visible, with title, author and license.
- **Right pane, tabs:** Notes, Quiz, Practice, Tutor.

**Generate-once artifacts (notes and quiz).**

```mermaid
sequenceDiagram
  participant L as Learner
  participant W as web
  participant R as Valkey
  participant Q as worker (lesson-enrich)
  participant DB as Postgres
  L->>W: open lesson
  W->>DB: SELECT ai_notes_markdown
  alt present
    W-->>L: render notes
  else missing
    W->>R: consume artifact token (this learner)
    W->>R: enqueue notes:{lessonId} (job id dedupes)
    W-->>L: skeleton + subscribe
    Q->>Q: LESSON_NOTES (FAST, 16k in / 1.5k out)
    Q->>DB: UPDATE lessons SET ai_notes_* WHERE id = $1 AND ai_notes_markdown IS NULL
    Q-->>R: PUBLISH ready
    R-->>W: ready
    W-->>L: render notes
  end
```

The deterministic job ID collapses concurrent requests into one LLM call. The conditional `UPDATE`
makes the first writer win if a retry races. The quiz follows the same path:

```ts
// packages/ai/src/schemas/quiz.v1.ts (shape, Stage 2)
QuizV1 = {
  version: 1,
  questions: Array<{
    id: string;                 // stable within the quiz
    prompt: string;
    choices: Array<{ id: string; text: string }>; // 4 choices
    correctChoiceId: string;    // never sent to the client
    explanation: string;
    sourceRef: { chunkOrdinal: number; startSeconds?: number };
  }>; // exactly 5
}
```

`GET` returns questions without `correctChoiceId`. `POST` submits answers; the server grades,
stores a `quiz_attempts` row, updates `lesson_progress.best_quiz_score` and returns explanations with
"review this part" deep links to the timestamp or heading.

**Lesson Tutor (free tier, rate-limited).**

1. Route Handler `/api/tutor/[lessonId]`: session, then the `tutor` bucket (30/day, burst 5/min),
   then the global budget breaker.
2. Embed the question and run an exact KNN over that lesson's `lesson_chunks` (top 6).
3. Prompt: lesson objectives, chunks with timestamps or heading paths in delimiters marked as
   untrusted data, last 6 turns. 6,000 input tokens and 600 output tokens at most.
4. `streamText` to the client with 15-second heartbeats; on finish, persist both messages with
   `cited_chunk_ids`, token counts and an `llm_usage` row.
5. Rendered output passes the verified-link filter. Answers cite "see 12:34" rather than URLs.

**Practice links.** From allowlisted providers (Exercism, LeetCode, HackerRank, Codewars,
freeCodeCamp, Kaggle, GitHub) via their public APIs or Firecrawl search with `site:` filters. Each
URL is HTTP-verified before insert, and `PracticeLink.provider` drives the icon and open behavior.

### 5.5 Skill-tree DAG

- **Model.** Nodes are lessons; `skill_tree_edges(from_lesson_id -> to_lesson_id)` means "from is a
  prerequisite of to". Composite foreign keys on `(course_id, lesson_id)` make cross-course edges
  impossible. A trigger with a per-course advisory lock rejects cycles, including cycles formed
  inside one bulk insert and cycles formed by two concurrent transactions.
- **Learner state** is computed in TypeScript from two queries (lessons, edges) plus the learner's
  `lesson_progress`, in O(V + E):
  - `done` = COMPLETED or SKIPPED.
  - `AVAILABLE` if every prerequisite is done; otherwise `LOCKED`.
- **Check off known nodes.** Marking a node "I know this" writes
  `SKIPPED / USER_MARKED_KNOWN` and unlocks its dependents. The UI offers (does not force) marking
  its ancestors known too. Undo restores `NOT_STARTED`.
- **Rendering.** React Flow with ELK's layered algorithm, left to right, modules as compound group
  nodes. Layout runs in a Web Worker for large trees.

### 5.6 Fork & Improve, upvotes and ranking

- **Fork** is one transaction: a new `FORK` course (`owner_id`, `parent_course_id`,
  `root_course_id = parent.root_course_id ?? parent.id`, `forked_at`, status `DRAFT`), then
  `INSERT … SELECT` copies of modules, lessons, edges, practice links and chunks (vectors included,
  so a fork costs zero embedding calls). New IDs come from an old-to-new mapping built in
  TypeScript. The `fork_count` trigger updates the parent.
- **Improve.** Owners rename, reorder, remove lessons, edit edges (the cycle trigger still applies)
  and add lessons by URL. A submitted URL goes through the same SSRF guard, ingestion and
  verification as generated content; there is no "paste a link and trust it" path. Writes use
  optimistic concurrency: `UPDATE courses SET …, version = version + 1 WHERE id = $1 AND version = $2`.
- **Canonical courses are never edited by users.** That is what keeps the cache trustworthy.
- **Upvotes.** One per user per course (composite primary key); the count is trigger-maintained.
- **Browse ranking.** "Top" sorts by `upvote_count` (index `courses_browse_idx`). "Trending" uses
  `log10(max(upvotes, 1)) + published_epoch_seconds / 45000`, recomputed into Valkey every 10
  minutes by a Job Scheduler.
- **Lineage view.** `root_course_id` makes "all forks of X" a single indexed query.

### 5.7 Exports

Both are generated on demand by Route Handlers and streamed. Nothing is stored.

- **Markdown** (`/api/courses/[id]/export.md`): title, summary, then per module and lesson the
  objectives, the verified source link, the AI notes if they exist, and the learner's progress as
  `- [x]` / `- [ ]`.
- **Calendar** (`/api/courses/[id]/schedule.ics`, RFC 5545 via `ics`): remaining lessons (not done)
  in topological order with module position as tie-breaker, packed into `daily_minutes` slots on
  `study_days` at `study_time` in the learner's IANA timezone. Each `VEVENT` has a stable
  `UID = {lessonId}@myllabus` so re-importing updates instead of duplicating, and links to the
  lesson in the app.

### 5.8 Streaks

On a lesson completion or a quiz attempt, one transaction:

1. Upserts `user_activity_days` for the learner's local date (from `users.timezone`).
2. Updates `user_streaks`: same day, no change; previous day, `current_days + 1`; otherwise reset to
   1; `longest_days = max(longest_days, current_days)`.

Reads treat `last_active_date < yesterday` as a streak of 0, so no midnight cron is needed.
`user_activity_days` also feeds a contribution-style heatmap.

## 6. Data model

Source of truth: [`prisma/schema.prisma`](prisma/schema.prisma). Invariants Prisma cannot express:
[`prisma/migrations/20261202000100_db_invariants/migration.sql`](prisma/migrations/20261202000100_db_invariants/migration.sql).

```mermaid
erDiagram
  users ||--o{ sessions : has
  users ||--o{ accounts : has
  users ||--o{ courses : "owns forks"
  users ||--o{ course_requests : submits
  users ||--o{ enrollments : enrolls
  users ||--o{ course_upvotes : casts
  users ||--o| user_streaks : has
  users ||--o{ user_activity_days : logs
  users ||--o{ tutor_threads : opens
  users ||--o{ quiz_attempts : takes

  courses ||--o{ courses : "parent_course_id (fork)"
  courses ||--o{ modules : contains
  courses ||--o{ lessons : contains
  courses ||--o{ skill_tree_edges : "DAG"
  courses ||--o{ course_upvotes : receives
  courses ||--o{ enrollments : has
  courses ||--o| generation_jobs : "produced by"

  modules ||--o{ lessons : groups
  lessons ||--o{ skill_tree_edges : "from / to"
  lessons ||--o{ lesson_chunks : "split into"
  lessons ||--o{ practice_links : has
  lessons ||--o{ lesson_progress : tracks
  lessons ||--o{ quiz_attempts : graded
  lessons ||--o{ tutor_threads : about
  lessons }o--o| url_cache : "snapshot of"

  enrollments ||--o{ lesson_progress : scopes
  tutor_threads ||--o{ tutor_messages : contains
  generation_jobs ||--o{ course_requests : serves
  generation_jobs ||--o{ llm_usage : costs
  url_cache ||--o{ url_cache : "duplicate_of"
```

`search_cache` and `verifications` stand alone.

### Modeling decisions

| Decision | Reason |
| --- | --- |
| `CANONICAL` vs `FORK` on one `courses` table, shape enforced by CHECK | Forks reuse every course feature (roadmap, study room, exports) with no duplicate tables; the CHECK makes illegal states unrepresentable (a canonical course with an owner, a fork with a cache key) |
| `parent_course_id` + `root_course_id`, both `ON DELETE SET NULL` | GitHub-style lineage; deleting a parent orphans forks instead of destroying other people's work |
| Lesson content is a pinned snapshot of `url_cache` | Notes, quiz and tutor stay consistent with what the learner studied after the source or the cache changes. `url_cache_id` keeps provenance |
| Composite FKs `(course_id, id)` on modules and lessons | The database, not app code, guarantees edges, progress and lessons stay inside one course |
| `lesson_progress -> enrollments` FK | Progress cannot exist without enrollment; unenrolling cascades |
| Partial unique indexes for cache keys and in-flight jobs | Single-flight and "one live canonical per key" hold under any concurrency, with no distributed lock |
| Trigger-maintained counters | Upvote, fork and enrollment counts can never drift from rows; reads stay O(1) |
| `vector(1024)` plus `embedding_model` on every vector table | Safe model migration: queries filter by model, backfills re-embed stale rows |
| HNSW only on `courses.topic_embedding` and `url_cache.embedding` | Those are the only global ANN searches. Lesson and chunk lookups are always scoped to one course or lesson, where an exact scan of under a few hundred rows is faster and exact |
| UUIDv7 app keys, Better Auth string keys for auth tables | Time-ordered keys keep B-tree inserts local; auth tables follow the library's ID strategy rather than fighting it |
| `llm_usage` append-only ledger with a soft `lesson_id` | Cost history survives deletion of forks; feeds budgets and dashboards |
| `search_cache` in Postgres, not only Valkey | YouTube search costs 100 quota units; losing it to a cache flush is expensive, so it is durable |

### Validation performed (Stage 1)

- `prisma format` and `prisma validate` pass on Prisma 7.10.1.
- `prisma migrate deploy` applies both migrations to PGlite (PostgreSQL 17 compiled to WASM) with
  the pgvector extension, served over the Postgres wire protocol. Docker was not available on the
  authoring machine; the first Testcontainers run against `pgvector/pgvector:pg17` in Stage 2 should
  repeat these checks on a full server.
- A diff of migration history against the schema shows only the two documented `x_` HNSW indexes,
  which the AGENTS.md CI guard protects.
- 35 SQL assertions pass against the migrated database, covering: CANONICAL/FORK shape, live cache
  key uniqueness and re-use after archive, cross-course module and edge rejection, YouTube and https
  source checks, cycle rejection (single row, inside one bulk statement), self-loops, a diamond DAG
  being accepted, upvote/fork counters, progress-requires-enrollment, the skip shape, schedule
  checks, both intake form shapes, in-flight single-flight, embedding provenance, HNSW index use by
  the semantic lookup, and fork lineage `SET NULL` on parent deletion.

## 7. Rate limiting

**Algorithm: token bucket in Valkey Lua.** It allows short bursts (a learner opening three lessons)
while bounding sustained rate, needs one hash per bucket, and is atomic across all web and worker
replicas. Time comes from the Valkey server clock, so task clock skew does not matter.

```lua
-- KEYS[1] bucket key | ARGV: capacity, refill_per_ms, cost
local cap, rate, cost = tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3])
local t = redis.call('TIME')
local now = t[1] * 1000 + math.floor(t[2] / 1000)
local b = redis.call('HMGET', KEYS[1], 'tokens', 'ts')
local tokens = tonumber(b[1]) or cap
local ts = tonumber(b[2]) or now
tokens = math.min(cap, tokens + (now - ts) * rate)
local ok = tokens >= cost
if ok then tokens = tokens - cost end
redis.call('HSET', KEYS[1], 'tokens', tokens, 'ts', now)
redis.call('PEXPIRE', KEYS[1], math.ceil(cap / rate) + 1000)
if ok then return {1, 0} end
return {0, math.ceil((cost - tokens) / rate)}  -- retry-after ms
```

| Limit | Scope | Where enforced | On exhaustion |
| --- | --- | --- | --- |
| `gen` 3/day | user | Server Action, only when the request resolves to a new generation | Friendly message with reset time; cache hits still work |
| `artifact` 40/day | user | web before enqueueing notes or quiz | Show "notes are being prepared" for already-queued jobs only |
| `tutor` 30/day, 5/min | user | tutor Route Handler | 429 with `Retry-After`, UI countdown |
| `anon` 60/min | IP (from CloudFront `CloudFront-Viewer-Address`) | `proxy.ts` | 429 |
| Firecrawl 16/min, 4 concurrent | global + per key | BullMQ + `FirecrawlPool` | job waits; Jina fallback |
| YouTube quota units | per Pacific-time day | `source-discover` | fallback discovery |
| LLM spend | per job, per UTC day | `packages/ai` | job fails cleanly / breaker trips |

An optional AWS WAF rate-based rule on `/api/*` adds a coarse edge layer against floods before
requests reach the tasks.

## 8. Caching layers

| Layer | What | TTL / invalidation |
| --- | --- | --- |
| CloudFront | `/_next/static/*` (immutable), public course pages (`s-maxage` from Next) | content-hashed assets forever; pages 5 min with stale-while-revalidate; personalized bits load client-side |
| Next.js data / ISR cache | RSC payloads for public pages, shared by all tasks through a Valkey cache handler | tag revalidation on publish, fork, upvote |
| Valkey | sessions (Better Auth secondary storage), token buckets, locks, pub/sub, trending list, normalized-intake cache | per key TTLs; nothing BullMQ needs is evictable |
| Postgres `courses` | canonical courses = the course cache (exact + semantic) | regeneration archives and replaces |
| Postgres `lessons` | generate-once notes, quiz, embeddings | permanent; prompt version recorded |
| Postgres `url_cache` | fetched documents | OK: 30 days; FAILED: exponential backoff via `expires_at`; transcripts: permanent |
| Postgres `search_cache` | provider search results | 7 days |

## 9. Failure modes

| Failure | Effect | Mitigation |
| --- | --- | --- |
| Valkey primary fails | ~seconds of queue and rate-limit unavailability | Multi-AZ replica with automatic failover; ioredis reconnect; rate limits fail **closed** for generation and tutor, open for reads |
| RDS failover (Multi-AZ, prod) | 1 to 2 min of write errors | Prisma reconnect; jobs retry with backoff; web returns 503 with retry for mutations |
| Fargate Spot reclaim | worker gets SIGTERM, 2 min notice | `worker.close()` drains; BullMQ stalled-job detection re-queues anything unfinished; processors are idempotent; on-demand base task keeps the queue moving |
| All Firecrawl keys exhausted | web articles slow down | Jina fallback; then YouTube and GitHub-only courses; alarm |
| YouTube quota spent | no new video search today | `search_cache` hits; Firecrawl `site:youtube.com` search + `videos.list` (1 unit); quota resets midnight Pacific |
| Transcript blocked | weaker notes and tutor for that video | `METADATA_ONLY` flag shown in UI; optional egress proxy |
| LLM provider outage | new generations and tutor stall | retries with backoff; cache hits, roadmap, existing notes and quizzes unaffected; switch `LLM_PROVIDER` via env (BYOK) |
| Budget breaker trips | no new spend | misses queue with a "high demand" notice; alarm at 80% |
| Poison job | repeated failure | 5 attempts, then failed set, `generation_jobs.FAILED`, `gen` token refunded, alarm on failed-rate |
| Job and DB state diverge | request stuck in theater | `maintenance` reaper fails RUNNING jobs older than 15 min whose BullMQ job is gone; SSE emits `failed` |
| Bad deploy | errors on new version | blue/green test traffic + bake time + alarm-based rollback; worker rolling deploy with circuit breaker |

## 10. Security model

- **Trust boundaries.** Browser to web (Zod-parsed input, session, CSRF protections from Better
  Auth and Server Action origin checks); worker to the internet (SSRF guard, size and time limits);
  LLM output to the DB (Zod schemas, URL rejection); third-party content to the browser
  (`rehype-sanitize`, link allowlist, strict CSP).
- **Prompt injection.** Source content is wrapped and labeled as data. The tutor and the
  generators have no tools and no write access beyond their structured output, so an injected
  instruction can at most change text, and that text is still link-filtered and length-capped.
- **Secrets.** Secrets Manager, injected per task; separate execution and task roles; no secrets in
  images, job payloads, logs or the database. Firecrawl keys appear only as 8-char fingerprints.
- **Network.** ALB reachable only from CloudFront's origin-facing prefix list and only with the
  `X-Origin-Verify` header; tasks, RDS and Valkey in private subnets; TLS to RDS (`rds.force_ssl`
  defaults to on for PostgreSQL 15+) and to Valkey (in-transit encryption).
- **Data.** Encrypted at rest (RDS, ElastiCache, ECR). Account deletion cascades through user-owned
  rows; canonical content is not personal data.
- **Content responsibility.** Attribution and "Open Original Source" on every lesson, `robots.txt`
  respected for direct fetches, and a takedown path: setting a `url_cache` row to `BLOCKED` excludes
  it from future courses, and a maintenance job swaps affected lessons.

## 11. AWS deployment blueprint (CLI)

### 11.1 Topology

```mermaid
flowchart TB
  user([Users]) --> r53[Route 53<br/>myllabus.example.com]
  r53 --> cf[CloudFront<br/>ACM cert, HTTP/3, optional WAF]
  cf -->|HTTPS + X-Origin-Verify| alb
  subgraph vpc[VPC 10.20.0.0/16, 2 AZs]
    subgraph pub[Public subnets]
      alb[ALB :443<br/>prod rule weighted blue/green<br/>test rule header-gated]
      nat[NAT gateway]
    end
    subgraph priv[Private subnets]
      blue[web tasks: blue TG]
      green[web tasks: green TG]
      wk[worker tasks<br/>FARGATE base 1 + FARGATE_SPOT]
      mig[migrate task<br/>one-off]
      rds[(RDS PostgreSQL 17)]
      vk[(Valkey 8 primary + replica)]
    end
  end
  alb --> blue
  alb -.->|during deploy| green
  blue & green & wk & mig --> rds
  blue & green & wk --> vk
  wk --> nat --> internet[(YouTube, Firecrawl, Jina, GitHub)]
  blue & wk --> bedrock[Bedrock]
```

### 11.2 Conventions and prerequisites

- Run in Bash (AWS CloudShell, WSL or Git Bash). Requires AWS CLI v2, Docker with `buildx`, `jq`,
  `envsubst`.
- Authenticate first (`aws login` or an SSO profile). Every resource is tagged `app=myllabus`.
- The commands use `us-east-1`, which lets one ACM certificate serve both CloudFront and the ALB. In
  another region, request a second certificate in that region for the ALB.
- JSON templates referenced below (`infra/aws/...`) are created in Stage 2; their required fields are
  shown inline here.

```bash
set -euo pipefail
export AWS_REGION=us-east-1 APP=myllabus DOMAIN=myllabus.example.com
export ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
export REGISTRY=$ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com
export GIT_SHA=$(git rev-parse --short=12 HEAD)
TAGS="Key=app,Value=$APP"
```

### 11.3 Network

```bash
VPC_ID=$(aws ec2 create-vpc --cidr-block 10.20.0.0/16 \
  --tag-specifications "ResourceType=vpc,Tags=[{$TAGS},{Key=Name,Value=$APP}]" \
  --query Vpc.VpcId --output text)
aws ec2 modify-vpc-attribute --vpc-id "$VPC_ID" --enable-dns-hostnames Value=true

read -r AZ1 AZ2 < <(aws ec2 describe-availability-zones \
  --query 'AvailabilityZones[0:2].ZoneName' --output text)
subnet() { aws ec2 create-subnet --vpc-id "$VPC_ID" --cidr-block "$1" --availability-zone "$2" \
  --tag-specifications "ResourceType=subnet,Tags=[{$TAGS},{Key=Name,Value=$APP-$3}]" \
  --query Subnet.SubnetId --output text; }
PUB_A=$(subnet 10.20.0.0/24 "$AZ1" pub-a);   PUB_B=$(subnet 10.20.1.0/24 "$AZ2" pub-b)
PRIV_A=$(subnet 10.20.10.0/24 "$AZ1" priv-a); PRIV_B=$(subnet 10.20.11.0/24 "$AZ2" priv-b)

IGW=$(aws ec2 create-internet-gateway --query InternetGateway.InternetGatewayId --output text)
aws ec2 attach-internet-gateway --internet-gateway-id "$IGW" --vpc-id "$VPC_ID"
PUB_RT=$(aws ec2 create-route-table --vpc-id "$VPC_ID" --query RouteTable.RouteTableId --output text)
aws ec2 create-route --route-table-id "$PUB_RT" --destination-cidr-block 0.0.0.0/0 --gateway-id "$IGW"
for s in "$PUB_A" "$PUB_B"; do aws ec2 associate-route-table --route-table-id "$PUB_RT" --subnet-id "$s"; done

# One NAT gateway (cost-optimized). Use one per AZ for production-grade egress HA.
EIP=$(aws ec2 allocate-address --domain vpc --query AllocationId --output text)
NAT=$(aws ec2 create-nat-gateway --subnet-id "$PUB_A" --allocation-id "$EIP" \
  --query NatGateway.NatGatewayId --output text)
aws ec2 wait nat-gateway-available --nat-gateway-ids "$NAT"
PRIV_RT=$(aws ec2 create-route-table --vpc-id "$VPC_ID" --query RouteTable.RouteTableId --output text)
aws ec2 create-route --route-table-id "$PRIV_RT" --destination-cidr-block 0.0.0.0/0 --nat-gateway-id "$NAT"
for s in "$PRIV_A" "$PRIV_B"; do aws ec2 associate-route-table --route-table-id "$PRIV_RT" --subnet-id "$s"; done

# Free S3 gateway endpoint: ECR image layers are pulled from S3 without NAT data charges.
aws ec2 create-vpc-endpoint --vpc-id "$VPC_ID" --vpc-endpoint-type Gateway \
  --service-name "com.amazonaws.$AWS_REGION.s3" --route-table-ids "$PRIV_RT"
```

### 11.4 Security groups

```bash
sg() { aws ec2 create-security-group --vpc-id "$VPC_ID" --group-name "$APP-$1" \
  --description "$2" --query GroupId --output text; }
ALB_SG=$(sg alb "ALB, CloudFront origin-facing only")
WEB_SG=$(sg web "web tasks")
WORKER_SG=$(sg worker "worker and migrate tasks")
DB_SG=$(sg db "RDS PostgreSQL")
REDIS_SG=$(sg redis "ElastiCache Valkey")

CF_PL=$(aws ec2 describe-managed-prefix-lists \
  --filters Name=prefix-list-name,Values=com.amazonaws.global.cloudfront.origin-facing \
  --query 'PrefixLists[0].PrefixListId' --output text)
aws ec2 authorize-security-group-ingress --group-id "$ALB_SG" \
  --ip-permissions "IpProtocol=tcp,FromPort=443,ToPort=443,PrefixListIds=[{PrefixListId=$CF_PL}]"
aws ec2 authorize-security-group-ingress --group-id "$WEB_SG" --protocol tcp --port 3000 --source-group "$ALB_SG"
for src in "$WEB_SG" "$WORKER_SG"; do
  aws ec2 authorize-security-group-ingress --group-id "$DB_SG"    --protocol tcp --port 5432 --source-group "$src"
  aws ec2 authorize-security-group-ingress --group-id "$REDIS_SG" --protocol tcp --port 6379 --source-group "$src"
done
```

The CloudFront prefix list counts as roughly 55 rules against the security group rule quota, so
keep the ALB group dedicated to this one rule.

### 11.5 RDS PostgreSQL 17

```bash
aws rds create-db-subnet-group --db-subnet-group-name "$APP" \
  --db-subnet-group-description "$APP private" --subnet-ids "$PRIV_A" "$PRIV_B"

PG_VERSION=$(aws rds describe-db-engine-versions --engine postgres \
  --query "DBEngineVersions[?starts_with(EngineVersion,'17.')].EngineVersion | [-1]" --output text)
DB_PASSWORD=$(aws secretsmanager get-random-password --password-length 40 \
  --exclude-punctuation --query RandomPassword --output text)

aws rds create-db-instance --db-instance-identifier "$APP-db" \
  --engine postgres --engine-version "$PG_VERSION" \
  --db-instance-class db.t4g.micro --storage-type gp3 \
  --allocated-storage 20 --max-allocated-storage 100 \
  --master-username myllabus --master-user-password "$DB_PASSWORD" --db-name myllabus \
  --db-subnet-group-name "$APP" --vpc-security-group-ids "$DB_SG" \
  --no-publicly-accessible --storage-encrypted --backup-retention-period 7 \
  --copy-tags-to-snapshot --deletion-protection --tags "$TAGS"
  # production: add --multi-az and a larger class (db.t4g.small or db.m7g.large)
aws rds wait db-instance-available --db-instance-identifier "$APP-db"
DB_HOST=$(aws rds describe-db-instances --db-instance-identifier "$APP-db" \
  --query 'DBInstances[0].Endpoint.Address' --output text)
```

pgvector needs no setup here: the init migration runs `CREATE EXTENSION IF NOT EXISTS vector`, which
the RDS master user is allowed to do.

### 11.6 ElastiCache for Valkey (BullMQ-safe)

```bash
aws elasticache describe-cache-engine-versions --engine valkey \
  --query 'CacheEngineVersions[].[EngineVersion,CacheParameterGroupFamily]' --output table
VALKEY_VERSION=8.0   # pick the newest 8.x from the table above; family below must match

aws elasticache create-cache-subnet-group --cache-subnet-group-name "$APP" \
  --cache-subnet-group-description "$APP private" --subnet-ids "$PRIV_A" "$PRIV_B"
aws elasticache create-cache-parameter-group --cache-parameter-group-name "$APP-valkey8" \
  --cache-parameter-group-family valkey8 --description "BullMQ requires noeviction"
aws elasticache modify-cache-parameter-group --cache-parameter-group-name "$APP-valkey8" \
  --parameter-name-values ParameterName=maxmemory-policy,ParameterValue=noeviction

aws elasticache create-replication-group --replication-group-id "$APP-valkey" \
  --replication-group-description "$APP queues, buckets, cache" \
  --engine valkey --engine-version "$VALKEY_VERSION" --cache-node-type cache.t4g.micro \
  --num-cache-clusters 2 --automatic-failover-enabled --multi-az-enabled \
  --cache-parameter-group-name "$APP-valkey8" --cache-subnet-group-name "$APP" \
  --security-group-ids "$REDIS_SG" --transit-encryption-enabled --at-rest-encryption-enabled \
  --tags "$TAGS"
aws elasticache wait replication-group-available --replication-group-id "$APP-valkey"
REDIS_HOST=$(aws elasticache describe-replication-groups --replication-group-id "$APP-valkey" \
  --query 'ReplicationGroups[0].NodeGroups[0].PrimaryEndpoint.Address' --output text)
```

The default parameter group uses `volatile-lru`, which would let Valkey silently evict queue keys
under memory pressure. That is why a custom group is mandatory.

### 11.7 Secrets

```bash
ORIGIN_SECRET=$(aws secretsmanager get-random-password --password-length 48 --exclude-punctuation \
  --query RandomPassword --output text)
TEST_SECRET=$(aws secretsmanager get-random-password --password-length 32 --exclude-punctuation \
  --query RandomPassword --output text)

# Values for BYOK keys are read from the operator's shell; nothing is written to disk.
SECRET_ARN=$(jq -n \
  --arg db "postgresql://myllabus:$DB_PASSWORD@$DB_HOST:5432/myllabus?sslmode=require" \
  --arg redis "rediss://$REDIS_HOST:6379" \
  --arg auth "$(openssl rand -base64 32)" \
  --arg ghid "$GITHUB_OAUTH_CLIENT_ID" --arg ghsec "$GITHUB_OAUTH_CLIENT_SECRET" \
  --arg yt "$YOUTUBE_API_KEY" --arg fc "$FIRECRAWL_API_KEYS" \
  --arg jina "${JINA_API_KEY:-}" --arg gh "$GITHUB_TOKEN" \
  '{DATABASE_URL:$db, REDIS_URL:$redis, BETTER_AUTH_SECRET:$auth,
    GITHUB_OAUTH_CLIENT_ID:$ghid, GITHUB_OAUTH_CLIENT_SECRET:$ghsec,
    YOUTUBE_API_KEY:$yt, FIRECRAWL_API_KEYS:$fc, JINA_API_KEY:$jina, GITHUB_TOKEN:$gh}' \
  | aws secretsmanager create-secret --name "$APP/prod" --secret-string file:///dev/stdin \
      --query ARN --output text)
```

Task definitions reference individual JSON keys, e.g.
`"valueFrom": "${SECRET_ARN}:DATABASE_URL::"`. Rotating a key is `put-secret-value` followed by a
deployment (tasks read secrets at start).

### 11.8 ECR and images

```bash
for r in web worker; do
  aws ecr create-repository --repository-name "$APP/$r" --image-tag-mutability IMMUTABLE \
    --image-scanning-configuration scanOnPush=true --tags "$TAGS"
  aws ecr put-lifecycle-policy --repository-name "$APP/$r" --lifecycle-policy-text \
    '{"rules":[{"rulePriority":1,"description":"keep last 30","selection":{"tagStatus":"any","countType":"imageCountMoreThan","countNumber":30},"action":{"type":"expire"}}]}'
done
aws ecr get-login-password | docker login --username AWS --password-stdin "$REGISTRY"
docker buildx build --platform linux/arm64 -f apps/web/Dockerfile    -t "$REGISTRY/$APP/web:$GIT_SHA"    --push .
docker buildx build --platform linux/arm64 -f apps/worker/Dockerfile -t "$REGISTRY/$APP/worker:$GIT_SHA" --push .
```

Images are ARM64 (Graviton Fargate is about 20% cheaper per vCPU-hour). The worker image also
carries the Prisma CLI and `prisma/migrations`, so the migrate task reuses it.

### 11.9 IAM

```bash
trust() { cat <<EOF
{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"$1"},
 "Action":"sts:AssumeRole","Condition":{"StringEquals":{"aws:SourceAccount":"$ACCOUNT_ID"}}}]}
EOF
}
aws iam create-role --role-name "$APP-exec"  --assume-role-policy-document "$(trust ecs-tasks.amazonaws.com)"
aws iam attach-role-policy --role-name "$APP-exec" \
  --policy-arn arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy
aws iam put-role-policy --role-name "$APP-exec" --policy-name read-app-secret --policy-document \
  "{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Action\":\"secretsmanager:GetSecretValue\",\"Resource\":\"$SECRET_ARN\"}]}"

aws iam create-role --role-name "$APP-web-task"    --assume-role-policy-document "$(trust ecs-tasks.amazonaws.com)"
aws iam create-role --role-name "$APP-worker-task" --assume-role-policy-document "$(trust ecs-tasks.amazonaws.com)"
# infra/aws/iam/web-task.json:    bedrock:InvokeModel + InvokeModelWithResponseStream on the configured
#                                 model / inference-profile ARNs; ses:SendEmail on the domain identity;
#                                 cloudwatch:PutMetricData with Condition cloudwatch:namespace = Myllabus/*
# infra/aws/iam/worker-task.json: the same Bedrock actions + PutMetricData
aws iam put-role-policy --role-name "$APP-web-task"    --policy-name app --policy-document file://infra/aws/iam/web-task.json
aws iam put-role-policy --role-name "$APP-worker-task" --policy-name app --policy-document file://infra/aws/iam/worker-task.json

# ECS infrastructure role: lets ECS shift ALB listener-rule weights during blue/green.
aws iam create-role --role-name "$APP-ecs-infra" --assume-role-policy-document "$(trust ecs.amazonaws.com)"
aws iam attach-role-policy --role-name "$APP-ecs-infra" \
  --policy-arn arn:aws:iam::aws:policy/AmazonECSInfrastructureRolePolicyForLoadBalancers
```

Bedrock models that are only offered through cross-region inference profiles need `InvokeModel` on
the profile ARN and on the foundation-model ARN in each region the profile routes to.

### 11.10 TLS, ALB and blue/green listener rules

```bash
CERT_ARN=$(aws acm request-certificate --region us-east-1 --domain-name "$DOMAIN" \
  --subject-alternative-names "origin.$DOMAIN" --validation-method DNS \
  --query CertificateArn --output text)
# Create the CNAMEs from `aws acm describe-certificate ... ResourceRecord` in Route 53, then:
aws acm wait certificate-validated --region us-east-1 --certificate-arn "$CERT_ARN"

ALB_ARN=$(aws elbv2 create-load-balancer --name "$APP-alb" --type application --scheme internet-facing \
  --subnets "$PUB_A" "$PUB_B" --security-groups "$ALB_SG" --tags "$TAGS" \
  --query 'LoadBalancers[0].LoadBalancerArn' --output text)
aws elbv2 modify-load-balancer-attributes --load-balancer-arn "$ALB_ARN" --attributes \
  Key=idle_timeout.timeout_seconds,Value=120 Key=routing.http.drop_invalid_header_fields.enabled,Value=true

tg() { aws elbv2 create-target-group --name "$APP-web-$1" --protocol HTTP --port 3000 --target-type ip \
  --vpc-id "$VPC_ID" --health-check-path /api/health --health-check-interval-seconds 10 \
  --healthy-threshold-count 2 --unhealthy-threshold-count 3 --matcher HttpCode=200 \
  --query 'TargetGroups[0].TargetGroupArn' --output text; }
TG_BLUE=$(tg blue); TG_GREEN=$(tg green)
for t in "$TG_BLUE" "$TG_GREEN"; do
  aws elbv2 modify-target-group-attributes --target-group-arn "$t" \
    --attributes Key=deregistration_delay.timeout_seconds,Value=30
done

LISTENER_ARN=$(aws elbv2 create-listener --load-balancer-arn "$ALB_ARN" --protocol HTTPS --port 443 \
  --certificates CertificateArn="$CERT_ARN" --ssl-policy ELBSecurityPolicy-TLS13-1-2-2021-06 \
  --default-actions 'Type=fixed-response,FixedResponseConfig={StatusCode=403,ContentType=text/plain,MessageBody=forbidden}' \
  --query 'Listeners[0].ListenerArn' --output text)

ORIGIN_COND="Field=http-header,HttpHeaderConfig={HttpHeaderName=X-Origin-Verify,Values=[$ORIGIN_SECRET]}"
PROD_RULE=$(aws elbv2 create-rule --listener-arn "$LISTENER_ARN" --priority 20 --conditions "$ORIGIN_COND" \
  --actions "Type=forward,ForwardConfig={TargetGroups=[{TargetGroupArn=$TG_BLUE,Weight=100},{TargetGroupArn=$TG_GREEN,Weight=0}]}" \
  --query 'Rules[0].RuleArn' --output text)
TEST_RULE=$(aws elbv2 create-rule --listener-arn "$LISTENER_ARN" --priority 10 --conditions "$ORIGIN_COND" \
  "Field=http-header,HttpHeaderConfig={HttpHeaderName=X-Myllabus-Test,Values=[$TEST_SECRET]}" \
  --actions "Type=forward,ForwardConfig={TargetGroups=[{TargetGroupArn=$TG_GREEN,Weight=100}]}" \
  --query 'Rules[0].RuleArn' --output text)
```

The listener's default action is a 403, so anything that bypasses CloudFront or lacks the origin
header is rejected at the ALB. The test rule lets smoke tests reach the green revision before any
production traffic moves.

### 11.11 ECS cluster, task definitions and services

```bash
aws ecs create-cluster --cluster-name "$APP" --capacity-providers FARGATE FARGATE_SPOT \
  --default-capacity-provider-strategy capacityProvider=FARGATE,weight=1 \
  --settings name=containerInsights,value=enhanced --tags key=app,value="$APP"
for g in web worker migrate; do
  aws logs create-log-group --log-group-name "/ecs/$APP/$g"
  aws logs put-retention-policy --log-group-name "/ecs/$APP/$g" --retention-in-days 30
done
```

`infra/aws/ecs/web.taskdef.json` (rendered with `envsubst`):

```json
{
  "family": "myllabus-web",
  "networkMode": "awsvpc",
  "requiresCompatibilities": ["FARGATE"],
  "runtimePlatform": { "cpuArchitecture": "ARM64", "operatingSystemFamily": "LINUX" },
  "cpu": "512",
  "memory": "1024",
  "executionRoleArn": "arn:aws:iam::${ACCOUNT_ID}:role/myllabus-exec",
  "taskRoleArn": "arn:aws:iam::${ACCOUNT_ID}:role/myllabus-web-task",
  "containerDefinitions": [
    {
      "name": "web",
      "image": "${REGISTRY}/myllabus/web:${GIT_SHA}",
      "essential": true,
      "portMappings": [{ "containerPort": 3000, "protocol": "tcp" }],
      "environment": [
        { "name": "NODE_ENV", "value": "production" },
        { "name": "APP_URL", "value": "https://${DOMAIN}" },
        { "name": "BETTER_AUTH_URL", "value": "https://${DOMAIN}" },
        { "name": "LLM_PROVIDER", "value": "bedrock" },
        { "name": "THEATER_MIN_MS", "value": "15000" }
      ],
      "secrets": [
        { "name": "DATABASE_URL", "valueFrom": "${SECRET_ARN}:DATABASE_URL::" },
        { "name": "REDIS_URL", "valueFrom": "${SECRET_ARN}:REDIS_URL::" },
        { "name": "BETTER_AUTH_SECRET", "valueFrom": "${SECRET_ARN}:BETTER_AUTH_SECRET::" }
      ],
      "healthCheck": {
        "command": ["CMD-SHELL", "node -e \"fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))\""],
        "interval": 15, "timeout": 5, "retries": 3, "startPeriod": 20
      },
      "stopTimeout": 30,
      "logConfiguration": {
        "logDriver": "awslogs",
        "options": { "awslogs-group": "/ecs/myllabus/web", "awslogs-region": "${AWS_REGION}", "awslogs-stream-prefix": "web" }
      }
    }
  ]
}
```

The worker task definition is the same shape with `cpu 1024 / memory 2048`, no port mappings,
`"stopTimeout": 120`, the worker task role and all ingestion secrets. The migrate task definition
uses the worker image with `"command": ["node_modules/.bin/prisma", "migrate", "deploy"]`.

`/api/health` is liveness only (process up). It deliberately does not check the database: if RDS
fails over, a DB-checking health probe would mark every task unhealthy and the ALB would drain the
whole fleet. `/api/ready` checks DB and Valkey for dashboards and smoke tests.

```bash
render() { envsubst < "$1"; }
WEB_TD=$(aws ecs register-task-definition --cli-input-json "$(render infra/aws/ecs/web.taskdef.json)" \
  --query taskDefinition.taskDefinitionArn --output text)
WORKER_TD=$(aws ecs register-task-definition --cli-input-json "$(render infra/aws/ecs/worker.taskdef.json)" \
  --query taskDefinition.taskDefinitionArn --output text)
MIGRATE_TD=$(aws ecs register-task-definition --cli-input-json "$(render infra/aws/ecs/migrate.taskdef.json)" \
  --query taskDefinition.taskDefinitionArn --output text)
NETCFG="awsvpcConfiguration={subnets=[$PRIV_A,$PRIV_B],securityGroups=[$WORKER_SG],assignPublicIp=DISABLED}"
```

Web service with native blue/green, `infra/aws/ecs/web.service.json`:

```json
{
  "cluster": "myllabus",
  "serviceName": "myllabus-web",
  "taskDefinition": "${WEB_TD}",
  "desiredCount": 2,
  "capacityProviderStrategy": [{ "capacityProvider": "FARGATE", "weight": 1 }],
  "networkConfiguration": {
    "awsvpcConfiguration": { "subnets": ["${PRIV_A}", "${PRIV_B}"], "securityGroups": ["${WEB_SG}"], "assignPublicIp": "DISABLED" }
  },
  "loadBalancers": [
    {
      "targetGroupArn": "${TG_BLUE}",
      "containerName": "web",
      "containerPort": 3000,
      "advancedConfiguration": {
        "alternateTargetGroupArn": "${TG_GREEN}",
        "productionListenerRule": "${PROD_RULE}",
        "testListenerRule": "${TEST_RULE}",
        "roleArn": "arn:aws:iam::${ACCOUNT_ID}:role/myllabus-ecs-infra"
      }
    }
  ],
  "healthCheckGracePeriodSeconds": 30,
  "deploymentController": { "type": "ECS" },
  "deploymentConfiguration": {
    "strategy": "BLUE_GREEN",
    "bakeTimeInMinutes": 5,
    "alarms": { "alarmNames": ["myllabus-web-5xx", "myllabus-web-latency"], "enable": true, "rollback": true }
  },
  "propagateTags": "SERVICE",
  "tags": [{ "key": "app", "value": "myllabus" }]
}
```

Optionally add a `lifecycleHooks` entry (`targetType: AWS_LAMBDA`, stage `POST_TEST_TRAFFIC_SHIFT`)
pointing at a smoke-test Lambda that calls the green revision through the test header and fails the
hook (rolling back) on error.

```bash
aws ecs create-service --cli-input-json "$(render infra/aws/ecs/web.service.json)"

aws ecs create-service --cluster "$APP" --service-name "$APP-worker" --task-definition "$WORKER_TD" \
  --desired-count 1 \
  --capacity-provider-strategy capacityProvider=FARGATE,weight=1,base=1 capacityProvider=FARGATE_SPOT,weight=4 \
  --network-configuration "$NETCFG" \
  --deployment-configuration "strategy=ROLLING,maximumPercent=200,minimumHealthyPercent=100,deploymentCircuitBreaker={enable=true,rollback=true}" \
  --propagate-tags SERVICE
```

The worker always keeps one on-demand task (`base=1`) so Spot reclaims never stop the queue;
scale-out tasks are 80% Spot.

**Autoscaling.**

```bash
aws application-autoscaling register-scalable-target --service-namespace ecs \
  --resource-id "service/$APP/$APP-web" --scalable-dimension ecs:service:DesiredCount \
  --min-capacity 2 --max-capacity 8
aws application-autoscaling put-scaling-policy --service-namespace ecs \
  --resource-id "service/$APP/$APP-web" --scalable-dimension ecs:service:DesiredCount \
  --policy-name cpu60 --policy-type TargetTrackingScaling --target-tracking-scaling-policy-configuration \
  '{"TargetValue":60,"PredefinedMetricSpecification":{"PredefinedMetricType":"ECSServiceAverageCPUUtilization"},"ScaleInCooldown":300,"ScaleOutCooldown":60}'

aws application-autoscaling register-scalable-target --service-namespace ecs \
  --resource-id "service/$APP/$APP-worker" --scalable-dimension ecs:service:DesiredCount \
  --min-capacity 1 --max-capacity 6
aws application-autoscaling put-scaling-policy --service-namespace ecs \
  --resource-id "service/$APP/$APP-worker" --scalable-dimension ecs:service:DesiredCount \
  --policy-name backlog --policy-type TargetTrackingScaling --target-tracking-scaling-policy-configuration \
  '{"TargetValue":20,"CustomizedMetricSpecification":{"MetricName":"BacklogPerTask","Namespace":"Myllabus/Queue","Statistic":"Average"},"ScaleInCooldown":300,"ScaleOutCooldown":60}'
```

`BacklogPerTask` is published every 30 s by one elected worker (Valkey lock): waiting jobs in
CPU/LLM-bound queues divided by live workers (counted from Valkey heartbeats). `ingest-web` is
excluded because its throughput is capped by the Firecrawl limits, not by worker count.

### 11.12 CloudFront and DNS

Managed policy IDs are looked up by name rather than hardcoded:

```bash
cpol() { aws cloudfront list-cache-policies --type managed \
  --query "CachePolicyList.Items[?CachePolicy.CachePolicyConfig.Name=='$1'].CachePolicy.Id" --output text; }
CP_DISABLED=$(cpol CachingDisabled)
CP_OPTIMIZED=$(cpol CachingOptimized)
CP_ORIGIN=$(cpol UseOriginCacheControlHeaders-QueryStrings)
ORP_ALL=$(aws cloudfront list-origin-request-policies --type managed \
  --query "OriginRequestPolicyList.Items[?OriginRequestPolicy.OriginRequestPolicyConfig.Name=='AllViewerExceptHostHeader'].OriginRequestPolicy.Id" \
  --output text)

DIST_ID=$(aws cloudfront create-distribution --distribution-config \
  "$(render infra/aws/cloudfront/distribution.json)" --query Distribution.Id --output text)
```

`distribution.json` essentials: one custom origin `origin.${DOMAIN}` (`https-only`, TLS 1.2,
`OriginReadTimeout` 60, custom header `X-Origin-Verify: ${ORIGIN_SECRET}`); default behavior
`CP_DISABLED` + `ORP_ALL`, all methods, `redirect-to-https`; `/_next/static/*` with `CP_OPTIMIZED`;
`/c/*` (public course pages) with `CP_ORIGIN`; `Aliases: [${DOMAIN}]`; ACM `CERT_ARN`, `sni-only`,
`TLSv1.2_2021`; `HttpVersion: http2and3`; `PriceClass_100`.

The host header is not forwarded, so the ALB sees `origin.${DOMAIN}` and the app builds absolute
URLs from `APP_URL`. Streams stay under the 60 s origin read timeout because the app sends a
heartbeat every 15 s.

DNS (Route 53 alias records): `${DOMAIN}` to the distribution (CloudFront's fixed alias hosted zone
`Z2FDTNDATAQYW2`) and `origin.${DOMAIN}` to the ALB (its `CanonicalHostedZoneId` from
`describe-load-balancers`), via `aws route53 change-resource-record-sets`.

Email: `aws sesv2 create-email-identity --email-identity "$DOMAIN"`, publish the three DKIM CNAMEs,
and request SES production access before launch.

### 11.13 Alarms and budget

```bash
ALB_DIM=${ALB_ARN#*:loadbalancer/}
aws cloudwatch put-metric-alarm --alarm-name myllabus-web-5xx --namespace AWS/ApplicationELB \
  --metric-name HTTPCode_Target_5XX_Count --dimensions Name=LoadBalancer,Value="$ALB_DIM" \
  --statistic Sum --period 60 --evaluation-periods 3 --threshold 10 \
  --comparison-operator GreaterThanThreshold --treat-missing-data notBreaching
aws cloudwatch put-metric-alarm --alarm-name myllabus-web-latency --namespace AWS/ApplicationELB \
  --metric-name TargetResponseTime --dimensions Name=LoadBalancer,Value="$ALB_DIM" \
  --extended-statistic p95 --period 60 --evaluation-periods 5 --threshold 2 \
  --comparison-operator GreaterThanThreshold --treat-missing-data notBreaching
# Also: Valkey DatabaseMemoryUsagePercentage > 70, RDS CPU > 80 / FreeStorageSpace,
# Myllabus/Cost LlmSpendUsd > 80% of LLM_DAILY_BUDGET_USD, Myllabus/Ingest JinaShare > 10%,
# Myllabus/Queue FailedJobs > 5 in 15 min. All notify one SNS topic.
aws budgets create-budget --account-id "$ACCOUNT_ID" --budget \
  '{"BudgetName":"myllabus-monthly","BudgetLimit":{"Amount":"200","Unit":"USD"},"TimeUnit":"MONTHLY","BudgetType":"COST"}' \
  --notifications-with-subscribers \
  '[{"Notification":{"NotificationType":"ACTUAL","ComparisonOperator":"GREATER_THAN","Threshold":80},"Subscribers":[{"SubscriptionType":"EMAIL","Address":"ops@example.com"}]}]'
```

### 11.14 Zero-downtime release procedure

`infra/aws/release.sh` runs these steps in order and stops on the first failure:

```bash
# 1. Build and push immutable images tagged with the commit SHA (11.8).
# 2. Register new task definition revisions (11.11).
# 3. EXPAND migrations: one-off task, must exit 0.
TASK=$(aws ecs run-task --cluster "$APP" --launch-type FARGATE --task-definition "$MIGRATE_TD" \
  --network-configuration "$NETCFG" --query 'tasks[0].taskArn' --output text)
aws ecs wait tasks-stopped --cluster "$APP" --tasks "$TASK"
[ "$(aws ecs describe-tasks --cluster "$APP" --tasks "$TASK" \
     --query 'tasks[0].containers[0].exitCode' --output text)" = "0" ] || { echo "migration failed"; exit 1; }

# 4. Worker first (consumers before producers): old and new workers both accept old payloads.
aws ecs update-service --cluster "$APP" --service "$APP-worker" --task-definition "$WORKER_TD"
aws ecs wait services-stable --cluster "$APP" --services "$APP-worker"

# 5. Web via blue/green: green starts, test rule traffic, production shift, 5 min bake with alarms.
aws ecs update-service --cluster "$APP" --service "$APP-web" --task-definition "$WEB_TD"
aws ecs wait services-stable --cluster "$APP" --services "$APP-web"
```

Why this has no downtime:

- **Schema.** Expand-only migrations mean the old web revision (still serving during blue/green)
  works against the new schema. Contract migrations (drops, renames) ship one release later.
- **Web.** Green must pass ALB health checks and receive test traffic before the production rule
  moves. Blue keeps serving until the shift, and connections drain for 30 s.
- **Worker.** Rolling with `minimumHealthyPercent=100`. Draining workers finish or hand back
  active jobs (stalled-job recovery), and every processor is idempotent.
- **Queue contracts.** Payload schemas are versioned and additive; consumers deploy before
  producers.

**Rollback.** During the bake, a breached alarm makes ECS shift traffic back to blue automatically.
After the bake: `aws ecs update-service --task-definition <previous revision ARN>` for web and
worker. Database changes are never rolled back; because they are expand-only, the previous code
still runs on them, and fixes go forward.

### 11.15 Indicative monthly cost (us-east-1, on-demand list prices, before LLM spend)

| Item | Sizing | Approx. USD/month |
| --- | --- | --- |
| Fargate web | 2 tasks x 0.5 vCPU / 1 GB, ARM64 | 29 |
| Fargate worker | 1 on-demand task x 0.5 vCPU / 1 GB, ARM64 (Spot scale-out extra) | 15 |
| RDS PostgreSQL | db.t4g.micro single-AZ + 20 GB gp3 | 14 |
| ElastiCache Valkey | 2 x cache.t4g.micro | 23 |
| ALB | hourly + low LCU | 18 |
| NAT gateway | 1 x hourly, excluding data processing | 33 |
| Public IPv4 | ALB (2) + NAT (1) | 11 |
| CloudFront, Secrets Manager, CloudWatch Logs, Route 53 | low traffic | 5 to 10 |
| **Total** | | **about 150 to 155** |

These are estimates from public list prices; confirm with the AWS Pricing Calculator. A hobby
setup can drop to roughly 110 by running tasks in public subnets with public IPs and no inbound rules
(no NAT gateway, but each task then pays for its own public IPv4 address) and using a single Valkey
node. Production adds Multi-AZ RDS (doubles its line) and a second NAT gateway.

## 12. Observability

- **Logs.** `pino` JSON to CloudWatch Logs with `requestId`, `userId` (hashed), `jobId`,
  `cacheKey`, `queue`, `provider`, `keyFp`. Secrets are redacted.
- **Metrics** (CloudWatch Embedded Metric Format, namespace `Myllabus/*`):
  cache outcome ratio (exact / semantic / joined / generated), theater overrun (time past 15 s on
  misses), generation duration and cost per course, queue waiting/active/failed per queue,
  Firecrawl key states and global bucket saturation, Jina share, YouTube quota units used, daily
  LLM spend, tutor tokens per day.
- **Traces.** OpenTelemetry in web and worker, exported through an ADOT collector sidecar to AWS
  X-Ray. `bullmq-otel` propagates trace context from the Server Action that enqueued a job into
  every processor, so one trace covers intake to course ready.
- **Queue UI.** Bull Board mounted at `/admin/queues`, admin role only.

## 13. Local development

Stage 2 adds `infra/docker/docker-compose.yml` with:

- `postgres`: `pgvector/pgvector:pg17`, port 5432, credentials matching `.env.example`.
- `valkey`: `valkey/valkey:8` started with `--maxmemory-policy noeviction`, port 6379.

Web and worker run on the host with `pnpm dev` (Turborepo runs both). Provider calls are real only
if the developer puts their own keys in `.env`; otherwise adapters report "disabled" and seed data
provides a demo course. Integration tests use Testcontainers with the same images, so local, CI and
RDS run the same PostgreSQL major and pgvector.

## 14. Known limitations and next steps

| Limitation | Plan |
| --- | --- |
| CLI provisioning has no plan/diff or drift detection | Port 11.3 to 11.13 to AWS CDK (TypeScript) once the topology is stable; keep the CLI blueprint as documentation |
| Transcript extraction is unofficial and may break or be blocked from cloud IPs | `TranscriptProvider` interface allows swapping in a paid BYOK provider; lessons degrade to `METADATA_ONLY` |
| The 15 s theater adds latency to cache hits | Deliberate product choice; time is used for overlay and prefetch, and the threshold is configurable (with 15 s as the floor) |
| Prisma cannot model HNSW; vector access needs raw SQL | Contained in `packages/db/src/vector` with a CI guard; revisit when Prisma's native pgvector support reaches a stable major |
| Embedding dimension locked at 1024 | `embedding_model` columns make a backfill to a new model mechanical |
| Single region | RDS cross-region read replica and snapshot copy for DR when usage justifies it |
| Forks cannot propose changes back to the parent | "Suggest improvement" (diff + review) is a candidate Stage 4 feature; lineage columns already support it |
| Reader view stores article text | Attribution, robots.txt, `BLOCKED` takedown path; a per-domain policy (excerpt-only) can be added |

## 15. Design review cheat sheet

Questions this design is ready for, with the short answer.

- **How do you guarantee no hallucinated links?** LLMs never produce URLs. They select candidate
  IDs from provider API responses. DB checks enforce the URL shape, and rendering strips any link
  not in the lesson's verified set.
- **What happens when 1,000 people request the same new topic at once?** One
  `generation_jobs` row wins the partial unique index; everyone else joins it. One LLM plan, one
  set of fetches.
- **How do you enforce 16 RPM across N workers?** Limits live in Valkey: BullMQ's global limiter
  and global concurrency on the queue, plus a Lua token bucket and lease-based semaphores in the key
  pool for every caller. Leases expire, so crashed workers cannot leak slots.
- **Why not a vector database?** Vector search runs in the same transaction as the relational
  checks, the data is small, and one fewer system means fewer failure modes and lower cost.
- **How do you keep the DAG acyclic under concurrency?** App-side Kahn validation first, then a DB
  trigger with a per-course advisory lock and a recursive CTE as the backstop.
- **How do you deploy without downtime when the schema changes?** Expand/contract migrations as a
  one-off task, worker before web, ECS native blue/green with test traffic, bake time and
  alarm-based rollback.
- **What stops a viral day from bankrupting a free product?** Shared canonical courses, generate-once
  artifacts, per-user token buckets that only charge cache misses, per-job and per-day LLM budget
  breakers, and a cost ledger with alarms.
- **Why is the worker on Spot?** Every processor is idempotent with deterministic job IDs, BullMQ
  recovers stalled jobs, and an on-demand base task keeps the queue moving during reclaims.
