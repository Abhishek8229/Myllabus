# Myllabus architecture

> "Free courses. Built around you."

**Status:** Stage 7 packages Myllabus for open source and self-hosting: the idempotent offline flagship
catalog (`pnpm db:seed`, [section 14](#14-local-development)), `README.md` and `CONTRIBUTING.md`.
It also applies prior-knowledge skips at enrollment ([section 5.1](#51-intake-cache-lookup-and-the-progress-screen))
and keeps transcript-less videos out of content deduplication ([section 5.2](#52-generation-pipeline)).
This builds on Stage 6's verification suite ([section 14.1](#141-verification-tests-evals-and-ci))
and Stage 5's learner UI, library, progress, notes and quiz grading. Practice-link discovery,
container images and production deployment below describe the target design.
[`AGENTS.md`](AGENTS.md) lists the conventions that follow from it.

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
11. [Deployment](#11-deployment)
12. [Production Architecture (AWS Reference)](#12-production-architecture-aws-reference)
13. [Observability](#13-observability)
14. [Local development](#14-local-development)
15. [Known limitations and next steps](#15-known-limitations-and-next-steps)
16. [Design FAQ](#16-design-faq)

---

## 1. Summary

A learner types a topic, optionally steers it ("for embedded systems"), and either starts from the
beginning or describes what they already know. Myllabus first looks for an existing verified course:
an exact key match, then vector similarity, then a generation already in progress. Only on a miss
does a background worker plan a skill tree with a language model, discover real sources through the
YouTube Data API, GitHub REST and Firecrawl search, fetch and verify them under strict rate limits,
and save the whole syllabus before building it lesson by lesson in 20-minute sessions. Either way
the learner sees at least 15 seconds of progress, then gets an interactive roadmap and a
split-screen study room with each lesson's verified source and two alternates, AI notes, practice
links and a rate-limited tutor grounded in the lesson's transcript.

The system has:

- **Two processes from one TypeScript monorepo:** a Next.js 16 web app and a BullMQ worker, each
  shipped as a container image.
- **Two backing services:** PostgreSQL 17 with pgvector (system of record, vector search, durable
  caches) and a Redis-compatible server (queues, token buckets, locks, pub/sub, session and render
  caches).
- **External providers:** Google OAuth for authentication, the ingestion APIs, and a configurable
  language model (OpenAI, Anthropic, Gemini, Bedrock or any OpenAI-compatible endpoint).

It runs anywhere those two images and two services can run: Docker Compose on one machine, Railway,
Render, Fly.io, Vercel (web app only), or AWS. [Section 11](#11-deployment) covers each option, and
[section 12](#12-production-architecture-aws-reference) documents the AWS setup we recommend for
production.

## 2. Goals, non-goals and quality attributes

### Goals

| Goal | How it is met |
| --- | --- |
| Every link is real | Models never write URLs; they pick candidate IDs returned by provider APIs. Database checks enforce https and provider shape. Rendering strips links outside the lesson's verified set. |
| Near-zero cost per extra learner | Canonical courses are shared and personalization is an overlay. A cache hit costs one embedding call. Notes and quizzes are generated once per lesson. |
| Predictable spend | Per-operation token limits, per-job and per-day budgets, the `llm_usage` ledger, provider quota accounting. |
| Respect provider limits | Global and per-key token buckets plus lease-based concurrency for Firecrawl; YouTube quota accounting; BullMQ's global rate limiter. |
| Deploys without downtime | Expand-then-contract migrations, health-checked rolling or blue/green deploys, idempotent workers. |
| Portable and self-hostable | Twelve-factor configuration, standard container images, providers behind adapters, no platform-specific code paths. |

### Non-goals (for now)

- Hosting video or mirroring copyrighted media. Video plays through the YouTube embed.
- Real-time collaboration on forks, or merging a fork's changes back into its parent.
- Multi-region active/active. One region with replicated data stores.
- Native mobile apps.

### Quality attributes, in priority order

1. **Trustworthy content provenance:** no invented links, no invented transcripts.
2. **Cost control:** a free product has to survive being popular.
3. **Operability:** one person can run it, with few moving parts and clear alerts.
4. **Perceived speed:** staged progress, a streaming tutor, cached public pages.

## 3. System context

```mermaid
flowchart LR
  learner([Learner browser])
  edge[CDN or platform edge<br/>optional]
  subgraph app[Myllabus]
    web[web: Next.js 16<br/>RSC, Server Actions, SSE, tutor stream]
    worker[worker: BullMQ processors]
  end
  pg[(PostgreSQL 17<br/>+ pgvector)]
  redis[(Redis-compatible server<br/>queues, buckets, locks, pub/sub)]
  llm[Model provider<br/>OpenAI, Anthropic, Gemini,<br/>Bedrock, OpenAI-compatible]
  google[Google OAuth]
  yt[YouTube Data API v3<br/>+ transcript extractor]
  fc[Firecrawl<br/>key pool]
  jina[Jina Reader<br/>fallback]
  gh[GitHub REST]
  ytembed[youtube-nocookie.com]

  learner -->|HTTPS| edge --> web
  learner -.->|iframe| ytembed
  web --> pg
  web --> redis
  web -->|tutor stream| llm
  web --> google
  worker --> pg
  worker --> redis
  worker --> llm
  worker --> yt
  worker --> fc
  worker --> jina
  worker --> gh
```

The web app never calls the ingestion providers. Keeping that work in the worker puts every
provider rate limit in one place, keeps page latency independent of third parties, and means a
provider outage cannot take the site down.

## 4. Stack decisions and trade-offs

Each row records the choice, what it was compared with, why it won and what it costs.

| Decision | Chosen | Alternatives considered | Why | Cost we accept |
| --- | --- | --- | --- | --- |
| Web framework | **Next.js 16 App Router**, React Server Components, Server Actions, `standalone` output | Remix / React Router 7, SPA + separate API | Server Components keep data access on the server at no bundle cost; Server Actions give typed mutations without an API layer; streaming suits SSE and the tutor; runs on Vercel or as a plain Node server | Framework churn; several self-hosted instances need a shared cache handler (Redis) |
| Background work | **Dedicated worker on BullMQ** | Serverless functions, Step Functions, Inngest / Trigger.dev, in-process jobs | Ingestion needs global rate limits across instances, long-lived connections, fan-out/fan-in flows and retries with backoff. BullMQ provides global concurrency, a global limiter and flows on the Redis we already run | We operate the queue; Redis must use `noeviction` and be sized for it |
| Queue backend | **BullMQ's Redis backend** | SQS, BullMQ 6's PostgreSQL backend | SQS has no global rate limiter, flows or per-queue global concurrency, and ties us to one cloud. The Postgres backend would put queue churn on the system-of-record database, and Redis is needed anyway for token buckets and pub/sub | One more stateful service |
| Database | **PostgreSQL 17 + pgvector** | Postgres plus a vector database, MongoDB | Relational integrity for the skill tree, forks and progress, with vector search in the same transaction (the semantic cache check and insert are atomic). Vector volume is small: thousands of courses, at most a few million chunks. Available from nearly every managed Postgres host | HNSW tuning is ours; vector columns need raw SQL |
| ORM | **Prisma 7.10** (`prisma-client` generator, `@prisma/adapter-pg`) | Drizzle, Kysely | A declarative schema file that reviews well; mature migrations with drift detection; Prisma 7 drops the Rust query engine (smaller images, faster cold starts, works on serverless); partial indexes supported (preview) | No native vector type or HNSW index in the schema: vectors are `Unsupported` columns behind a small raw-SQL module, and HNSW indexes live in an `x_` migration protected by a CI check |
| Redis server | **Any Redis-compatible server with `noeviction`** (Valkey 8 or Redis 7.2+) | Memcached, platform KV stores | One service covers queues, rate limits, locks, pub/sub and caches. BullMQ requires `noeviction` ([BullMQ docs](https://docs.bullmq.io/guide/going-to-production)) | Servers billed per command are expensive with BullMQ, which polls and holds blocking connections |
| Auth | **Better Auth** (Google OAuth only) | Auth.js, hosted auth vendors | TypeScript-first, Prisma adapter, sessions in our database with Redis as secondary storage, no per-user fees, one Google OAuth web application per deployment | We own auth security updates |
| Model access | **Vercel AI SDK**, provider chosen by `LLM_PROVIDER` | Provider SDKs directly, LangChain | One interface for structured output (Zod), streaming and switching providers. Self-hosters can use a local OpenAI-compatible server; the AWS reference uses Bedrock with IAM-role auth and no key to leak | The abstraction lags new provider features |
| Embeddings | **1024 dimensions, model recorded per row** | 1536 or 3072 dimensions | 1024 is native for Titan Text Embeddings V2 and common local models (mxbai-embed-large), and a supported truncation for OpenAI and Gemini embeddings, so providers stay interchangeable; smaller HNSW indexes | Switching models means re-embedding (tracked by `embedding_model`) |
| Packaging and hosting | **Multi-arch container images**; AWS ECS Fargate as the production reference | Kubernetes, VMs, serverless-only | The same images run on Compose, Railway, Render, Fly.io and ECS; the web app also builds natively on Vercel | Autoscaling and blue/green features differ by platform; [section 11](#11-deployment) covers each |
| Observability | **pino JSON on stdout + OpenTelemetry over OTLP** | Vendor agents, CloudWatch-only metrics | Every platform collects stdout; OTLP works with any backend (Grafana, Honeycomb, Datadog, CloudWatch through ADOT) | A collector to run where the platform has none |
| Monorepo | **pnpm workspaces + Turborepo** | Nx, separate repos | Web and worker share domain code, Zod schemas and queue contracts at one version; cached builds | Package boundaries must be linted |
| AWS provisioning | **AWS CLI scripts** for the reference setup | CDK, Terraform | Readable, copy-pasteable, shows every resource, needs no extra tooling | No plan step or drift detection; [section 15](#15-known-limitations-and-next-steps) lists the move to infrastructure as code |

### Why not a backend-as-a-service

A BaaS would ship a demo sooner but hide the parts that matter here: cross-instance rate limiting,
deduplicated generation, graph integrity, vector search inside transactions and cost accounting.
Each of those is a few hundred tested, observable lines in this design. Using a provider's plain
managed Postgres is fine; building on its proprietary API layer is not.

## 5. Core flows

### 5.1 Intake, cache lookup and the progress screen

**Intake form** (enforced by `x_course_requests_intake_shape_chk`):

- A **Course Type** selector sits between the heading and the topic box. **Crash Course** is
  selected by default (and is the server default when `courseType` is omitted), then
  **Essentials** and **Deep Mastery**.
- "Start from Beginner" is checked by default and shows an optional **Steer Direction** box.
- Unchecking it reveals **"What Have You Learned So Far?"**, which is then required. Steer
  Direction stays available.
- The sidebar holds one card pointing to `/explore` for free, ready-made courses.
- An eligible arrival opens a popup first. With `?topic=`, the page runs `findCourseMatch` (the public
  library search: a whole-phrase hit, else a title sharing two thirds of the topic's words; no
  model call, no quota). A match shows the light-green "Congratulations" popup linking to that
  course; otherwise the free-library popup links to `/explore`. Both popups share a limit of three
  displays per learner per rolling 24 hours in browser storage. After the limit, when storage is
  unavailable, or when a learner dismisses either popup, focus moves to the topic box.

**Where sign-in lands.** An explicit `returnTo` wins (a course page, `/new?topic=…` from the
landing-page search, or `/explore` from the landing page's Sign in, Start learning and
signed-out CTAs). Without one, Google returns to `/welcome`, which sends learners with no
enrollment, intake request or fork to `/explore` and everyone else to `/me`.

**Course types.** Each type sets a whole-course study window (`studyWindows` in
`packages/core/src/build/session.ts`): Crash Course 60 to 180 minutes (1 to 3 hours), Essentials
240 to 420 (4 to 7 hours), Deep Mastery none. No type caps the topic count;
`MAX_COURSE_LESSONS` (100 by default, configurable from 1 to 100) applies to all. New
generation requests freeze this ceiling in their brief, and new forks and catalog writes check
the current setting. Published courses and in-progress plans remain readable after a reduction.
Existing deployments can transfer their `COURSE_MAX_TOPICS` override to `MAX_COURSE_LESSONS`.

- Crash Course and Essentials put `studyBudget` (type and window) in the planning brief. The
  planner then uses the `backward-design.v7` and `backward-module.v9` prompts, which treat the
  window as a soft target and ask for lighter depth per topic (tighter objectives and
  activities, concise resources) instead of fewer topics. Both bounds are soft: a course under
  `minMinutes` is never padded or rejected, and after approval `fitStudyTime` leaves a total up
  to 20% over `maxMinutes` alone and scales anything longer down to that soft ceiling, without
  dropping, merging or reordering topics. Lesson durations shown to learners still come from
  the verified sources' own lengths.
- A Deep Mastery brief has no `studyBudget`: no upper limit and no minimum. It uses the
  `backward-design.v8` and `backward-module.v10` prompts, which ask for the depth the subject
  warrants and forbid filler, and builds in 20-minute sessions and resumes after 24 hours. A
  finished Deep Mastery course under 240 minutes (the Essentials floor,
  `deepMasteryShortMinutes`) is flagged by `readCourse` as `shortForTrack`, and the course page
  shows a notice that the subject is narrow and nothing was cut.
- Module drafts are scoped to their module. Every drafting prompt asks for only the named
  module's topics, never a key from the earlier-topic inventory, and an activity with role
  `integration` before the transfer task of a topic that builds on earlier capabilities.
  Over-long prose in a design or draft (a summary, a title) is cut at a word boundary instead
  of failing the pass. `scopeModuleDraft` enforces the scoping on every answer: it drops topics
  labelled with another module of the design, keys already in use and citations of evidence the
  planner was not given, and keeps only claims into a kept topic. A draft with no topic of its
  own fails and is retried.
- The type is part of the normalization input and the compatibility key, so a Crash Course, an
  Essentials course and a Deep Mastery course on one subject never share a cache entry, an
  in-flight job or a revision family. Deep Mastery omits the field from both, so it keeps the
  pre-tier keys and still reaches canonical courses the same engine built earlier. Seeded
  flagships stay reachable from every type.

**Normalization.** `INTAKE_NORMALIZE` (FAST model, 300 output tokens) turns free text into a
canonical topic label, a level and a short steer phrase, and rejects topics that break the content
policy (weapons, self-harm and similar). Level has only three values on purpose; finer levels would
split the cache.

```text
level     = startFromBeginner ? BEGINNER : classify(priorKnowledge) in {INTERMEDIATE, ADVANCED}
cache_key = sha256("v1|" + lower(topic) + "|" + level + "|" + lower(steer ?? ""))
```

Prior knowledge is **not** part of the key. It only decides which nodes are skipped for that
learner, so two learners with different backgrounds share one canonical course.

**Lookup order.**

1. **Exact:** `courses.cache_key = $key` among live canonical courses (partial unique index).
2. **Semantic:** embed `"topic: …; level: …; focus: …"` and search `courses.topic_embedding` with
   HNSW, filtered to the same level, language and embedding model. Accept when cosine distance is at
   most `SEMANTIC_CACHE_MAX_DISTANCE`. The distance is saved on the request so the threshold can be
   tuned from real data.
3. **Join a running generation:** `INSERT INTO generation_jobs … ON CONFLICT` on the partial unique
   index `(cache_key) WHERE status IN (QUEUED, RUNNING)`. On conflict, the request attaches to the
   existing job, so ten learners asking for "Rust basics" at once cause one generation.
4. **Generate:** create the request and generation row under the cache-key lock. Dispatch
   `course-generate-<generationId>` after commit. Maintenance redelivers undispatched rows.
   Intake spends a credit and records the charge on the originating request in the same
   transaction as the new job. It checks the IP rate limit before commit. Terminal failures
   refund the recorded charge once and clear the IP reservation.

```mermaid
sequenceDiagram
  autonumber
  actor L as Learner
  participant W as web (intake endpoint)
  participant DB as Postgres + pgvector
  participant R as Redis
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
      W->>DB: spend one course credit and commit
      W->>R: enqueue generation ID
    end
  end
  W-->>L: 202 with requestId and minRevealAt
  L->>W: GET /api/requests/{id}/events (SSE)
  W->>R: SUBSCRIBE progress:{jobId}
  Q-->>R: PUBLISH stage + pct
  R-->>W: progress events
  W-->>L: event: stage (heartbeat every 15 s)
  W-->>L: event: ready {slug, revealAt}
  L->>L: reveal at max(revealAt, ready)
```

**The progress screen.** The first SSE event carries `min_reveal_at` as an absolute timestamp. The
client never reveals the course before it, whatever the cache outcome.

- On a miss, the stages shown are the job's real stages from `generation_jobs.stage`.
- On a hit, the client plays accurate stages over the remaining time: "Matching your goal to a
  verified course", "Applying what you already know", "Preparing your first lesson". Meanwhile the
  server applies the prior-knowledge skips and queues notes for the first two lessons, so they are
  usually ready when the roadmap opens.
- Response time no longer reveals whether someone else already asked for a topic.
- Live updates come from an `EventSource` on `GET /api/requests/{id}/events`. When the browser
  has no `EventSource`, or the stream errors (some corporate proxies block SSE, and some platforms
  close long connections), the client closes the stream and polls `GET /api/requests/{id}` every
  2 seconds with plain `fetch` (`fetchProgress` in `apps/web/src/lib/api.ts`) until the request
  is ready or failed. It does not reopen the stream. TanStack Query for this fallback is planned
  ([AGENTS.md section 17](AGENTS.md#17-planned--roadmap)).

**Prior-knowledge skips.** On enrollment, "What Have You Learned So Far?" is split into up to 20
statements (`splitPriorKnowledge`) and embedded in one batch call, reusing cached vectors. Each
lesson embedding is compared against them with an exact scan over the course's lessons.
Lessons within `PRIOR_KNOWLEDGE_SKIP_MAX_DISTANCE` get `lesson_progress.status = SKIPPED` with
`skip_reason = PRIOR_KNOWLEDGE_MATCH` and show on the roadmap as "Looks like you know this", with
undo. No chat model is involved.

- **Where it runs.** `submitCourse` embeds the statements before its transaction and applies the
  skips inside it when the intake resolves to an existing course. For a generation, the worker
  warms the same cached vectors before assembly and applies every requester's skips inside the
  assembly transaction, so a course is never revealed before its skips exist.
- **What it never overwrites.** Skips are inserted only for lessons with no progress row. A lesson
  the learner completed, started or un-skipped keeps its state, so a later intake can only add
  skips. Skips are not study activity and do not touch streaks; a course whose every lesson is
  known is marked complete.

**Calling the Stage 3 API.** With a Google session cookie, send a same-origin
`POST /api/courses/generate` with `Content-Type: application/json` and a body such as
`{"topic":"PostgreSQL","startFromBeginner":true,"courseType":"ESSENTIALS"}`. `courseType` is
`CRASH_COURSE` (the default), `ESSENTIALS` or `DEEP_MASTERY`. When `startFromBeginner` is false, supply
`priorKnowledge`. `/new` submits the checked course type in both cases. A blank `steerDirection`
is equivalent to omitting it. The worker uses the study budget from the persisted planning brief.
A 202 response contains `requestId` and `minRevealAt`. The session owner can poll
`GET /api/requests/{id}` or subscribe to
`GET /api/requests/{id}/events`. The server withholds the slug until the reveal timestamp.

**Running the slice locally.** Run `pnpm compose:up`, `pnpm db:migrate:deploy`, `pnpm db:seed`, then
`pnpm dev`. For live generation, configure Google OAuth, the selected language and embedding
models, their credentials and their `MODEL_PRICES_JSON` entries in the root environment.
Bedrock accepts a bearer token or the AWS SDK's lazy Node credential chain, including ECS task roles.
The price table uses `provider/model` keys and USD per million input and output tokens.
Set the per-request provider costs and both USD budgets to match your accounts. Each external
call reserves its maximum estimated cost under a database lock before dispatch. Settlement
atomically consumes the reservation and appends the measured usage. Maintenance charges the
reserved maximum when a process dies before settlement.

For a repeatable offline run, use `GENERATION_MODE=fixture` on both processes with a dedicated
database and Valkey instance. This mode exercises a small PostgreSQL syllabus, regardless of
topic, using deterministic model outputs and recorded-shape discovery responses. The API still
requires a session. `pnpm test:int` gives each test file fresh PostgreSQL 17/pgvector and Valkey 8
stores, applies the migrations, signs in test learners and exercises the HTTP handlers and
workers with provider HTTP intercepted by MSW.

### 5.2 Generation pipeline

Courses are built as **long courses**: the worker plans and saves the whole master syllabus
first, then builds it topic by topic (one topic is one planned lesson) in sessions of
`GENERATION_SESSION_MS` (20 minutes). The pipeline is a BullMQ flow with one parent job per
session and its children. The ingestion adapters use bounded native HTTP for each provider
operation so that retries and credit reservations are visible to the worker, and every
provider call passes the shared Redis caps of [section 7](#7-rate-limiting).

```mermaid
flowchart TD
  A[Freeze brief and retrieve attributable evidence] --> B[Design exit tasks and capabilities, fit scope,<br/>compile hard edges, audit and repair up to twice]
  B --> S[Save the syllabus: canonical course, every module,<br/>one PENDING topic per lesson, course_builds row,<br/>enrollments; the request points at the course]
  S --> T{next topic in order}
  T -->|session deadline passed| P[PAUSED: SESSION_TIMEOUT<br/>resume unlocks after BUILD_RESUME_DELAY_MS]
  T -->|LLM or embeddings at a 24-hour cap| Q[PAUSED: PROVIDER_EXHAUSTED]
  T -->|topic starts| D[First topic of a module: one search per provider<br/>YouTube search.list maxResults 50 + one bulk videos.list]
  D --> E[Assign canonical resources across pending topics<br/>maximize primary coverage before alternates]
  E -->|no matching video and quota left| Y[Targeted topic search.list]
  E --> F[ingest-* children verify, content hash and pgvector dedup]
  Y --> F
  F --> G[SOURCE_RANK for this topic:<br/>primary + up to 2 alternates by candidateId]
  G -->|nothing suitable| R[One targeted Firecrawl search, verify, rank again]
  G --> H[One batched embedding call:<br/>lesson text + primary chunks]
  R --> H
  R -->|still nothing| U[Topic UNAVAILABLE]
  H --> I[Save the lesson, alternates, chunks, vectors,<br/>edges and prior-knowledge skips]
  I --> T
  U --> T
  T -->|every topic READY or UNAVAILABLE| Z[COMPLETE, job SUCCEEDED<br/>no lesson at all: course removed, job FAILED, quota refunded]
```

- Intake freezes the normalized brief and topic ceiling on the generation job. Exact and semantic
  reuse require compatible language, edition, jurisdiction, scope, audience, entry capabilities,
  intended use, contract and budget. An explicit as-of date partitions historical requests.
  Expiry creates a new canonical revision under its own cache key. Existing enrollments retain
  their course IDs. Curated seed courses retain their default English intake path for 90 days.
  When the gateway calls Wiro's DeepSeek V4.1 Flash models, every request disables reasoning.
  Wiro counts reasoning against `max_tokens`, and the output caps in section 10 of AGENTS.md
  are sized for the structured answer alone: with reasoning on, a 6,000-token planning pass
  could end without an answer. A call that stops at its cap fails as `MODEL_OUTPUT_TRUNCATED`.
- The worker searches publisher documentation or standards where applicable, followed by scholarly
  reviews and a reference fallback. It verifies up to three candidates per lookup through the
  existing metered adapters and caches. PostgreSQL combines lexical and vector ranks with reciprocal
  rank fusion. The snapshot preserves the source ID, issuer, verified URL, section, edition,
  applicability, effective dates when supplied, retrieval time, content hash and passage.
  Revalidation is due after seven days for technical or edition-sensitive material and 30 days
  for surveys, subject to an earlier known expiry. Unsupported editions fail before publication.
- The SMART planner specifies outcomes, assessment criteria and capabilities before drafting each
  module. Dependency-closed scope fitting defers optional leaves and can co-teach adjacent
  prerequisites, retaining the activities and assessed transfer performance. The compiler uses
  Kahn ordering and identifies cyclic strongly connected components. Before fitting scope or
  compiling the graph, discard claims with missing endpoints or self-links. For a required claim,
  keep only the capabilities its source teaches and its target needs. The audit also derives
  dependencies from topic requirements and practice, and flags cycles and backwards dependencies
  in that graph. The snapshot retains recommendations and supported redundant claims.
- The course design records up to four short phrases for background knowledge learners need
  before the first lesson. The worker saves them with the course when it publishes the syllabus,
  and forks copy the list. The roadmap shows it in the hero when the list has entries.
- Planning evidence is optional. The grounding searches (publisher documentation, OpenAlex,
  Wikipedia) supply passages for the planner when they find any; an empty, failing or capped
  search is recorded as a diagnostic and planning continues without it. Lesson sources are
  searched and verified per topic later either way, so no course content depends on it. A
  requested edition still needs a grounding passage (`SYLLABUS_UNSUPPORTED_VERSION`).
- Structural checks and one lenient model review per module (`backward-audit.v4`, which covers
  alignment, cognitive demand, edge direction, sourcing and duplicate performances in a single
  call) examine the plan. The reviewer reports only defects that would make the course wrong,
  impossible to follow or impossible to source, never wording, length, labels or minute
  estimates. It sees the other modules' topics with their capabilities, so it does not report
  content taught elsewhere as missing. Findings are deduplicated by code and target, and those
  repeating a structural issue are dropped. An assessment task passes alignment when it runs in
  a topic after every capability it names is taught; before each audit, `placeAssessments` adds
  a task to the first topic that can run it and removes stale or premature tags. Entry
  capabilities count as available from the start. A prerequisite or practice reference
  does not count as teaching. The audit names each missing capability in a promised exit
  performance, an assessment or a lesson dependency. When several topics teach a capability,
  the first topic in course order keeps the introduction and the later topics record practice.
  Prerequisite claims for that capability follow the introducing topic. Claims that would point
  from the introducing topic to itself are dropped.
- Repairs are targeted (`repairScope` in `packages/core/src/build/repair-scope.ts`). Issues go
  to the modules they name (a module, a topic, or the topics carrying an assessment or
  capability), and only those modules are redrafted. The course design is revised only for a
  structural issue on an outcome, an assessment task, one of their capabilities or the whole
  course. The design repair receives the capabilities each module actually teaches and can
  revise the affected performances and tasks. A missing introduction goes to an outcome's
  module at or before its first consumer when possible. A prerequisite conflict involving several
  modules is routed to the dependent module and the modules that introduce the capabilities it
  depends on. Only targeted, changed or invalidated
  modules are redrafted. A review finding that names nothing in the
  course is not acted on. Blocking structural issues (broken or duplicate references, cycles and
  edge direction, unassessed outcomes, missing search intents, unsupported editions) get up to
  two repairs. A final pass can defer a whole unsupported outcome or assessment when the
  missing capability is unused by lessons, every module retains an outcome and the remaining
  syllabus passes the structural audit. Remaining blocking issues reject the syllabus
  (`SYLLABUS_<code>`). Advisory issues (a missing
  activity stage, a heavy topic, duplicate objectives, review findings) get at most one repair;
  whatever is left is logged and the syllabus is approved. Each repair pass sends at most 60
  deduplicated issues that keep its whole input inside the 65,000-byte curriculum bound; an
  input that still cannot fit fails the build at once as `SYLLABUS_CONTEXT_LIMIT`. A review
  answer that misses the issue schema is reshaped rather than failing the build: codes are
  matched in any style, unknown codes and repeats are dropped, over-long text is clipped and
  only the first 12 issues are kept. For every structured call, an answer the AI SDK rejects is
  still metered with its real token usage, and JSON wrapped in a code fence or prose is
  unwrapped before the strict schema decides. A remaining violation is logged, and recorded in
  the job  log, as schema paths only. Persistent issues stay on the
  private generation job. Every model call uses the budget ledger and Redis caps, and has a hard
  90-second deadline (`MODEL_TIMEOUT`, retried; 30 seconds for an embedding batch) that releases
  its slot even if the provider SDK never settles. Concurrency leases (`LLM_CONCURRENCY`) last
  30 seconds and are renewed every 10 seconds while the call runs, so a crashed or restarted
  process frees its slot within 30 seconds. Planning
  reports each step (evidence, design, each module, every audit and repair round) as a
  structured log and as progress between 4% and 11%. Only provider-derived evidence records
  carry URLs.
- **The syllabus is saved first.** One transaction writes the canonical course (`PUBLISHED`,
  holding the cache key), every module and one `course_build_topics` row per planned lesson,
  enrolls the requesters and points their requests at the course. A deferred PostgreSQL insert
  trigger sets the session clock during commit. A retried publication reads the existing window.
  Workers project version 2 and legacy snapshots into the same lesson-building interface. After the 15-second progress
  screen the learner opens the full tree while lessons keep building. A lesson row exists only
  for a `READY` topic (`x_course_build_topics_shape_chk`), so every stored lesson keeps its
  verified primary source. Explore lists a course once its build is `COMPLETE`.
- **Sessions pause cleanly.** The worker checks the session deadline only before starting a
  topic, so the topic in progress always finishes. It also pauses before a topic when the LLM or
  embeddings reached a 24-hour cap, when the per-session job budget is spent, or after a session
  exhausts its retries (`BUILD_ERROR`, only when some lessons exist; otherwise the job fails). A
  pause returns unbuilt topics to `PENDING`, keeps built lessons playable, sets the job to
  `PAUSED` and records `resume_available_at = paused_at + BUILD_RESUME_DELAY_MS` (24 hours).
  Any enrolled learner can then press "Resume Course Build": the job returns to `QUEUED` under
  BullMQ ID `course-generate-<id>-s<session>`, with a fresh 20-minute window and job budget.
  Later sessions read the plan from `course_builds.plan` and never re-plan.
- **Failed builds show which dependency stopped them.** The worker keeps a bounded set of service
  IDs and HTTP or application error codes for each build in Redis. Terminal failures and error
  pauses save the diagnostics with the generation job. The authenticated request tracker and
  fallback panel show those details and prefill a builder support email with the request ID.
- **YouTube is batched per module.** The first topic of a module runs that module's searches:
  one `search.list` with `maxResults=50` (100 units) and one `videos.list` for all 50 IDs
  (1 unit). The bulk check keeps public, embeddable, processed videos of 3 to 60 minutes with at
  least `YOUTUBE_MIN_VIEWS` views, dropping Shorts (`#shorts` or under 3 minutes), live streams
  and low-quality clips. Its metadata travels with the candidate, so verification spends no
  further unit. A topic gets a targeted `search.list` (`maxResults=10`) only when no offered
  video matches its title and the Pacific-day search and unit caps still allow one.
- **Discovery follows the subject.** GitHub and DEV (using a relevant Forem tag) are enabled for
  recognized technical subjects. Stack Exchange uses the matching site's API parameter, with
  that site included in the cache key. Wikipedia and OpenAlex are available across subjects,
  and arXiv is used for covered disciplines. A provider at its daily cap is skipped for the
  session; with limited sources ([section 5.9](#59-fallback-banner-and-build-queue)) failing or
  throttled providers are skipped too. The adapters use htmlparser2 for Stack Exchange HTML and
  arXiv Atom XML because Node has no built-in parser for either.
- Each discovery batch joins the rolling course pool. A residual bipartite matching assigns
  each canonical resource once across pending topics. Eligible primary coverage has first
  priority, primary alignment second and alternate alignment third. Verification failures
  and newly discovered mirrors cause reassignment. A build-row lock serializes final claims.
- **Ingestion is shared across courses.** Each flow owns its child jobs. A lease keyed by URL hash
  coalesces concurrent fetches, and `url_cache` reuses verified content across flows.
- **Duplicate sources are dropped.** After embedding, a full-text candidate with the same content
  hash as an existing full-text document, or within `SOURCE_DEDUP_MAX_DISTANCE` of one, gets
  `duplicate_of_id` and is skipped, so a course never uses two copies of the same article.
  Metadata-only documents (abstracts and videos without a transcript) are never merged in either
  direction. `contentIdentity` in `packages/ingest` makes that decision.
- **Ranking returns IDs.** `SOURCE_RANK` (prompt v4) ranks one topic's verified candidates by ID
  and returns up to three matches, best first: the primary source and two alternates. A single verified primary opens the lesson. The build API reports the alternate shortfall. Alternates are
  stored in `lesson_alternates` (rank 1 and 2) with the same https and attribution shape as the
  primary. If the ranking names nothing, one targeted Firecrawl search runs for that topic;
  otherwise the topic is `UNAVAILABLE`.
- **One embedding call per lesson.** The lesson text (title and objectives) and the primary
  source's chunks go into one batched call, trimmed to fit `EMBEDDING_TPM`. Source deduplication
  still embeds each newly fetched document once at ingestion.
- **Generated quizzes are paused by default.** With `QUIZ_GENERATION_ENABLED=false`, the worker
  skips `LESSON_QUIZ` and the Study Room shows the quiz tab only for curated quizzes. When
  generation is enabled, quiz evidence references select verbatim passages from chunk zero. A
  lesson whose enrichment fails publishes without a quiz.
- **Every write is short.** No provider call runs inside a transaction. The syllabus, each
  lesson, each pause and the finish are separate transactions under the course's cache-key
  advisory lock or the build row lock. A finish with no lesson removes the empty course, fails
  the job and refunds the generation quota.
- **One lock order for learner state.** Any transaction that writes a learner's progress next to
  a course takes the learner advisory locks (`hashtextextended(userId, 5)`, sorted when there
  are several) before it locks or updates the `courses` row (`lockLearners` in
  `packages/core/src/progress/learner-lock.ts`). Progress, note and quiz writes, intake cache
  hits that apply prior knowledge, and each topic's lesson transaction (which applies
  prior-knowledge skips) all follow it, so they cannot deadlock on each other.
- Flow children use `ignoreDependencyOnFailure`, so one dead link cannot fail the course.

### 5.3 Ingestion queue and Firecrawl key rotation

Requirements: at most **16 requests a minute** and **4 at once** to Firecrawl, across every worker
instance and every key; rotation across `FIRECRAWL_API_KEYS`; Jina Reader as a rare fallback.

**Limits are enforced twice.**

1. **In the queue:** `ingest-web` has `setGlobalConcurrency(4)` and a worker `limiter` of
   `{ max: 16, duration: 60_000 }`. Both apply across instances because BullMQ keeps them in Redis.
2. **In `FirecrawlPool`:** Firecrawl search is also called from `source-discover`, so the queue
   limiter is not enough on its own. The pool applies the same global budget to every caller, plus
   per-key limits, using atomic Lua scripts.

**Redis keys.** `fp` is the first 8 hex characters of `sha256(apiKey)`; raw keys never reach
Redis.

| Key | Type | Meaning |
| --- | --- | --- |
| `fc:global:rpm` | ZSET | Each admitted search or scrape stays in the rolling window for 60 seconds. Maximum 16 across all keys. |
| `fc:global:leases` | ZSET `leaseId -> expiresAtMs` | Global concurrency semaphore (max 4) |
| `fc:key:{fp}:rpm` | ZSET | Per-key rolling request window, `FIRECRAWL_PER_KEY_RPM` |
| `fc:key:{fp}:leases` | ZSET | Per-key semaphore, `FIRECRAWL_PER_KEY_CONCURRENCY` (default 2, the free plan's browser limit) |
| `fc:key:{fp}:blocked` | string with expiry for transient states | Cooldown, exhaustion and disabled keys |
| `fc:key:{fp}:credits` | counter | Monthly UTC allowance per key, configurable up to 50,000 |
| `fc:key:{fp}:used` | sequence number | Least recently admitted key wins the next lease |

Leases expire (request timeout plus 5 seconds), so a worker that dies mid-request cannot hold a slot
forever.

```mermaid
flowchart TD
  start([fetch url]) --> cache{url_cache fresh?}
  cache -->|yes| hit([return cached doc])
  cache -->|no| acquire["Lua acquire:<br/>purge expired leases<br/>check global bucket and global leases under 4<br/>walk fc:keys in LRU order<br/>pick first ACTIVE key under its lease max with a per-key token<br/>take tokens and leases atomically"]
  acquire -->|got key fp| scrape[Firecrawl scrape<br/>formats: markdown, onlyMainContent]
  acquire -->|active keys at capacity| ratelimit[worker.rateLimit wait<br/>throw RateLimitError<br/>job back to waiting, attempt not burned]
  acquire -->|no keys or all unavailable| jina[Jina Reader<br/>own bucket JINA_RPM]
  scrape --> outcome{response}
  outcome -->|200| ok[release lease<br/>upsert url_cache OK]
  outcome -->|429| cool[key COOLDOWN until Retry-After or 60 s<br/>release lease, retry with another key]
  outcome -->|402| exh[key EXHAUSTED until 1st of next month UTC<br/>alarm]
  outcome -->|401| dis[key DISABLED, alarm]
  outcome -->|scrape 403| jina
  outcome -->|5xx or timeout| fail[release lease<br/>normal job retry]
  outcome -->|target page 404 or blocked| bad[url_cache FAILED<br/>exponential backoff via expires_at]
  jina -->|200| ok
  jina -->|429 or error| ratelimit
```

- **Effective concurrency** is `min(4, sum of per-key concurrency)`: 2 with one free-plan key, 4
  with two or more. Extra keys raise throughput only up to the global cap.
- **More workers do not mean more scraping.** The limits live in Redis, so worker autoscaling
  ignores the `ingest-web` backlog (see [section 12.11](#1211-ecs-cluster-tasks-and-services)).
- **Key health is shared.** A Firecrawl HTTP 429 seen by one instance cools that key for all of
  them at once. A scrape HTTP 403 releases the lease and goes straight to Jina for that URL.
- **Fallback use is tracked.** A metric counts Jina fetches, and an alert fires when Jina serves
  more than 10% of web fetches in an hour, since steady fallback usually means the keys need
  attention.

**YouTube and transcripts.** `videos.list` (1 unit for up to 50 IDs) confirms each video is
embeddable and public and returns its duration and chapters. Transcripts go through the
`TranscriptProvider` interface. The built-in extractor is free and best effort, limited to
`TRANSCRIPT_RPM`, and cached forever by video ID. Video hosts often throttle datacenter IP ranges, so
an outbound proxy can be configured. Without a transcript, the lesson is stored as `METADATA_ONLY`
(description and chapters) and the study room says so.

**GitHub.** `GET /repos/{owner}/{repo}/readme` with the raw media type, plus repository metadata
(stars, SPDX license, archived flag). Relative links and images in the README are rewritten to
absolute `github.com` and `raw.githubusercontent.com` URLs at ingest so the reader view does not
break.

### 5.4 Study room

Split screen on desktop, stacked on mobile.

- **Left pane, the source:** YouTube through
  `https://www.youtube-nocookie.com/embed/{id}?start=…&end=…`, or a clean Markdown reader
  (sanitized, images lazy-loaded) for articles and READMEs. An **Open Original Source** button is
  always visible, with title, author and license.
- **Right pane, tabs:** Summary, Notes, Practice, Tutor, and Quiz for lessons with a curated
  quiz or when `QUIZ_GENERATION_ENABLED=true`. Both quiz API routes enforce the same policy.
  Up to two verified alternates open on their original sites and contribute to the course's
  Explore source filters.

**Generate-once notes and quiz.**

```mermaid
sequenceDiagram
  participant L as Learner
  participant W as web
  participant R as Redis
  participant Q as worker (lesson-enrich)
  participant DB as Postgres
  L->>W: open lesson
  W->>DB: SELECT ai_notes_markdown
  alt present
    W-->>L: render notes
  else missing
    W->>R: take artifact token (this learner)
    W->>R: enqueue notes:{lessonId} (job id dedupes)
    W-->>L: skeleton + subscribe
    Q->>Q: LESSON_NOTES (FAST, 16k in / 1.5k out)
    Q->>DB: UPDATE lessons SET ai_notes_* WHERE id = $1 AND ai_notes_markdown IS NULL
    Q-->>R: PUBLISH ready
    R-->>W: ready
    W-->>L: render notes
  end
```

The deterministic job ID turns concurrent requests into one model call, and the conditional
`UPDATE` lets the first writer win if a retry races. The quiz follows the same path. Its planned
schema:

```ts
// packages/ai/src/schemas/quiz.v1.ts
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

`GET` returns the questions without `correctChoiceId`. `POST` submits answers; the server grades
them, stores a `quiz_attempts` row, updates `lesson_progress.best_quiz_score`, and returns
explanations with "review this part" links to the timestamp or heading.

**Lesson Tutor (free, rate-limited).**

1. The Route Handler `/api/tutor/[lessonId]` checks the session, then the `tutor` bucket (30 a
   day, 5 a minute), then the daily budget.
2. It embeds the question and runs an exact nearest-neighbor search over that lesson's
   `lesson_chunks` (top 6).
3. The prompt includes the lesson objectives, excerpts with opaque chunk IDs, and the last six
   messages from the requesting learner's thread. The gateway caps input at 6,000 tokens and output at 600.
4. The SSE connection sends a heartbeat every 15 seconds. Before publishing the reply, the server
   checks its links and citations, rechecks course visibility, and saves the two messages together.
   The usage ledger records the model cost and tokens.
5. The reply event contains answer text and verified chunk IDs. The session is checked again
   before that event is sent.

**Practice links** come from the allowed providers (Exercism, LeetCode, HackerRank, Codewars,
freeCodeCamp, Kaggle, GitHub) through their public APIs or Firecrawl search with `site:` filters.
Every URL is HTTP-checked before insert, and `PracticeLink.provider` picks the icon.

### 5.5 Skill-tree graph

- **Model.** Nodes are lessons. `skill_tree_edges(from_lesson_id -> to_lesson_id)` means "from is
  a prerequisite of to". Composite foreign keys on `(course_id, lesson_id)` make cross-course edges
  impossible. A trigger with a per-course advisory lock rejects cycles, including cycles created
  within one bulk insert or by two concurrent transactions.
- **Learner state** is computed in the browser by `computeStates`
  (`apps/web/src/features/roadmap/node-state.ts`) in O(V + E) from the course's lessons and edges
  plus the learner's `lesson_progress`:
  - a node is done when COMPLETED or SKIPPED;
  - it is `available` when every prerequisite is done, otherwise `locked`;
  - a course without edges unlocks module by module: every lesson up to the first unfinished
    module is `available`.
- **Checking off known nodes.** Marking a node "I know this" writes `SKIPPED` with
  `USER_MARKED_KNOWN` and unlocks its dependents. The UI offers to mark its prerequisites known as
  well but does not force it. Undo restores `NOT_STARTED`.
- **Rendering.** The roadmap page (`apps/web/src/features/roadmap/`) draws the tree with plain
  React components and Tailwind CSS, without a graph library or layout engine. The **Skill tree**
  view is a vertical spine with one node per module, showing a done count, and the module's
  lessons grouped in a box that alternates sides of the spine. The **Outline** view lists the
  modules with numbered lessons. Topics a running build has not reached yet appear as
  placeholders with their build status. Selecting a lesson opens a drawer that lists the lessons
  it builds on. The owner of a fork also gets an **Edit** view. React Flow with ELK's layered
  layout (left to right, modules as group nodes, layout in a Web Worker for large trees) is
  planned ([AGENTS.md section 17](AGENTS.md#17-planned--roadmap)).

### 5.6 Fork & Improve, upvotes and ranking

**Stage 4 access rules.** `GET /api/courses/{id}` returns the published curriculum. Unlisted
courses are readable by direct ID. Private and draft courses return 404 to anyone except the
owner. Quiz answer keys are excluded from the response. Authenticated learners can fork a
readable course with `POST /api/courses/{id}/fork`. A fork starts as a private draft.
`PATCH /api/courses/{id}` accepts a version and one action: `update` for course metadata,
`rename`, `remove`, `reorder`, or `regenerate` for owned modules and lessons. Reorder supplies
the complete list of sibling IDs, and a module ID for lessons. Regeneration revises summaries
from the pinned source, preserving the original quiz and its answer key. `DELETE` accepts
`{"version":1}` and soft-deletes the fork. Versions advance on successful edits. Mutations
return 401 for a missing session, 403 for a non-owner and 409 for a stale version.
Server Actions for fork and edit use the same session verification and core permissions.

On a regular visit to a course the learner does not own, the roadmap offers **Fork & Improve**.
The progress screen passes a one-time arrival marker when it opens a roadmap. Arrivals from a
build offer **Check out syllabus** for that visit. Cache hits use the regular course controls.

Valkey atomically admits an operation against all applicable rolling windows. Daily limits
are configurable separately for a user and an IP. Tutor messages and anonymous reads also
have minute limits. HTTP quota failures include `Retry-After` in seconds. Missing or invalid
trusted IP headers share one quota. Health and readiness probes stay public. The auth handler
exposes Google OAuth initiation and callback, session lookup and sign-out. The tutor holds its
reply until citation and link validation and the final visibility check complete, sending SSE
heartbeats while it waits.

- **Forking** is one transaction: a new `FORK` course (`owner_id`, `parent_course_id`,
  `root_course_id = parent.root_course_id ?? parent.id`, `forked_at`, status `DRAFT`), then
  `INSERT … SELECT` copies of modules, lessons, edges, practice links and chunks. Vectors are copied
  too, so a fork costs no embedding calls. New IDs come from an old-to-new map built in TypeScript.
  The `fork_count` trigger updates the parent.
- **Improving.** Owners rename, reorder and remove lessons, edit edges (the cycle trigger still
  applies) and add lessons by URL. A submitted URL goes through the same SSRF guard, ingestion and
  checks as generated content; pasted links are never trusted as-is. Writes use optimistic
  concurrency: `UPDATE courses SET …, version = version + 1 WHERE id = $1 AND version = $2`.
- **Users never edit canonical courses.** That keeps the cache trustworthy.
- **Upvotes.** One per user per course (composite primary key), counted by a trigger.
- **Browse ranking.** `GET /api/courses` searches public published courses by title, topic,
  summary (the course description) and tags. Filters: `by` (`platform`, `community`, `mine`),
  `category` (a topic family from `packages/core/src/courses/library-topics.ts`, matched as whole
  keywords in the title, topic and tags; `other` is every course no family claims), `track`,
  `level` and `source`. A source filter matches any primary lesson in the selected category.
  `source=other` matches courses with a lesson whose source type has no named category.
  `source=readme` remains an alias for `source=repo`. A **platform** course (Ultimate, "Powered by
  Myllabus") is a canonical starter-catalog course (`seed-` slug); a fork of one is community.
  A course's **track** is the course type in its generation's planning brief (a fork uses its
  root's); no study budget, or no generation at all, is Deep Mastery. "Built by Me" is the viewer's
  forks plus canonical courses their own intake generated or joined.
  The order is strict, highest first, with and without a search: (1) platform before community;
  (2) with `track` unset, Deep Mastery, Essentials, Crash Course; (3) with `level` unset,
  Advanced, Intermediate, Beginner; (4) with `source` unset, more distinct named source kinds first.
  The sort breaks the remaining ties: "Top" by vote count, "New" by publication time, "Trending"
  by `log10(max(upvotes, 1)) + published_epoch_seconds / 45000`. PostgreSQL computes the rank
  tuple and applies a keyset cursor over it with the course ID as the last tie-breaker, and
  returns `total`, the match count across all pages. The `/new` course match keeps the plain sort
  order (`ranked: false`).
- **Fork network.** `root_course_id` turns "all forks of X" into one indexed query.

### 5.7 Exports

Both exports are built in the browser by `apps/web/src/features/roadmap/export.ts`, from the
course and progress data the roadmap page has already loaded, and downloaded as a file. No server
route is involved and nothing is stored. The roadmap's **Export** button opens a dialog with both.

- **Markdown** (`<course-slug>.md`): the title and summary, then for each module and lesson a
  checkbox (`- [x]` when the lesson is completed or skipped as known, `- [ ]` otherwise), the
  estimated minutes, the summary, the verified source link, any supplementary sources and a link
  to study the lesson. It ends with a link back to the course.
- **Calendar** (`<course-slug>-study-plan.ics`, RFC 5545 written directly, without a library):
  the lessons not yet done, in course order, packed into study slots. The learner picks the study
  days, minutes per day and start time in the dialog (weekdays, 30 minutes and 19:00 by default),
  in the browser's time zone. Each event has a stable `UID = {lessonId}@myllabus`, so importing
  again updates events instead of duplicating them, and links back to the lesson.

**Planned** ([AGENTS.md section 17](AGENTS.md#17-planned--roadmap)): the Route Handlers
`GET /api/courses/[id]/export.md` and `GET /api/courses/[id]/schedule.ics`, generating each file
on request through use cases in `packages/core/src/exports/`, with the calendar built by `ics`.
The server Markdown would add each lesson's objectives and its AI notes when they exist. The
server calendar would order lessons topologically, with module position breaking ties, and use
the enrollment's saved `study_days`, `daily_minutes` and `study_time` in `users.timezone`. Those
enrollment columns exist in the schema, but no application code uses them yet.

### 5.8 Streaks

Stage 5 records lesson progress and quiz attempts on the signed-in learner's enrollment.
A passing quiz completes the lesson in the same transaction. The course row protects the
authorization check from concurrent fork edits, and a per-user database lock serializes
activity and streak updates. Revisiting a lesson preserves any completion or skip state.

The dashboard reads enrollments, owned forks, requests, upvotes and activity from PostgreSQL.
Personal study notes live in `x_personal_lesson_notes`, an additive SQL migration beside the
locked Prisma schema. The table keys notes by user and lesson and cascades account or lesson
deletion. Forking copies shared course artifacts and leaves personal notes with their writer.
The study room reads pinned lesson text, cached AI notes and verified practice links. An absent
AI artifact produces the study room's unavailable state without contacting a model provider.

A completed lesson or a quiz attempt runs one transaction that:

1. upserts `user_activity_days` for the learner's local date (from `users.timezone`);
2. updates `user_streaks`: same day, no change; the next day, `current_days + 1`; otherwise reset
   to 1; and `longest_days = max(longest_days, current_days)`.

Reads treat `last_active_date` older than yesterday as a streak of 0, so no midnight job is needed.
`user_activity_days` also feeds a contribution-style heatmap.

### 5.9 Fallback banner and build queue

The progress screen renders a fallback banner beside the unchanged build tracker
(`GET /api/requests/[id]/fallback`, polled every 6 seconds). While the build is healthy the
banner is blurred, `inert` and readable, so learners see that options exist without being able
to click them. `fallbackView` in `packages/core` unblurs it when the request failed, when its
build paused on a cap or an error, or when a waiting build meets a provider that is exhausted,
erroring or down. The banner then lists each affected service with its state, the spent window
(for example YouTube `searches` or Firecrawl `credits`), the last HTTP status and a reset
countdown. Provider states come from the Redis cap notes ([section 7](#7-rate-limiting)), and
PostgreSQL and Redis are pinged live; when the API itself cannot answer, the 503 response still
carries the service list.

It offers three recovery options and one discouraged continuation:

1. **Explore existing courses**, filtered by the requested topic.
2. **Join the build queue** (`build_queue_entries`). The queue is persistent and first in, first
   out by UUIDv7 id, with a priority lane in front for promo holders. The banner shows the live
   position. Each 30-second maintenance tick starts up to `BUILD_QUEUE_DISPATCH_PER_TICK` waiting
   builds once no essential service fails and the provider that blocked an entry has reset: a
   live job simply continues, a failed request gets a new generation for the same intake, and a
   paused build resumes once its 24 hours have passed. The banner follows the new request.
3. **Ask the builder**: Gmail compose and LinkedIn links from `BUILDER_CONTACT_EMAIL` and
   `BUILDER_LINKEDIN_URL`, and a promo-code field. Codes come from `PROMO_CODES`
   (`CODE` or `CODE:maxRedemptions`), are compared as SHA-256 digests in constant time, work
   once per learner, and move the learner's queue entry into the priority lane. A new queue
   dispatch uses the same credit admission as intake. These queue codes and the lifetime pack
   codes share one redemption model (`packages/core/src/promos/redemption.ts`): the same input
   rule, normalization, constant-time match and `promo_redemptions` claim. Each catalog keeps its
   own digest namespace (`promo:v1:` and `lifetime-promo:v1:`), so redemptions recorded before
   the model was shared still count.

Below them, never numbered, sits **Continue with limited sources (not recommended)**. It warns
that quality drops, then sets `generation_jobs.limited_sources` on a live job or starts a new
limited build for a failed request; discovery then skips providers that are failing or throttled
as well as exhausted ones. It stays blurred and returns 423 `ESSENTIAL_SERVICE_DOWN` while an
essential service (the LLM proxy, Gemini embeddings, PostgreSQL or Redis) fails, because no
course can be built without them.

### 5.10 Input guard

Every text a learner types passes `packages/core/src/guard` before anything is queued, cached,
embedded or charged. A refused input creates no request or job, makes no model call (except a
step-2 classification) and uses no course credits, tutor messages or artifact allowance.

**Step 1: rules** (`rules.ts`, pure, about 0.01 ms per input). In order: explicit or harmful
content (after undoing leetspeak and letter-by-letter spacing; educational framings such as
"addiction recovery" are left to step 2), prompt injection (instruction overrides, prompt
extraction, role changes, forged `<system>`, `<learner_message>`, `[INST]` or `<|im_start|>`
tags), empty and one-character input, keyboard mash and other gibberish, and scope. Scope compares
the topic, stripped of "complete", "learn", "from scratch", "degree" and similar wrappers,
against a catalog of multi-year disciplines ("Complete Computer Science", "Complete Biology",
plain "math") that each carry four first-course suggestions, and an allowlist of deep single
subjects ("Complete DSA", "System Design from Scratch", "Rust for Embedded Systems").

**Step 2: classifier** (`classifyLearningInput`, prompt `input-guard.v1`, ledgered as
`INTAKE_NORMALIZE`). Only topics and submitted searches the rules leave undecided, and only for
signed-in learners. The strict Zod output names one of `BOUNDED_COURSE`, `TOO_BROAD`,
`UNSAFE_EXPLICIT` or `INVALID_OR_INJECTION`; `TOO_BROAD` needs 3 or 4 suggestions, each of which
must pass the topic rules itself. Any error or off-contract output fails closed with 503
`GUARD_UNAVAILABLE`. Verdicts are cached for 30 days by normalized text; only a cache miss uses the
`screen` limit.

| Field | Rules | Classifier | TOO_BROAD |
| --- | --- | --- | --- |
| Topic (`/new`, landing hero via `POST /api/guard`) | all | yes | blocks, with pills |
| Library search (`GET /api/courses`, keystrokes) | all; gibberish from 5 characters, no minimum length | no | advice; results still load |
| Library search submit (`POST /api/guard`) | same as above | yes | advice |
| "What have you learned so far?", steer direction | safety, injection, gibberish | no | not applied |
| Tutor message | safety, injection, gibberish | no (the tutor prompt anchors it) | not applied |
| Fork course, module and lesson titles | safety, injection | no | not applied |

**Abuse flag.** An explicit submission (never a page load or a keystroke search, never self-harm
wording) increments `abuse:user:<id>`, or `abuse:ip:<sha256>` when signed out. At
`ABUSE_FLAGS_BEFORE_COOLDOWN` flags within `ABUSE_COOLDOWN_SECONDS`, every guarded input answers
429 `ABUSE_COOLDOWN` until the window ends.

**Responses.** A refusal is 422 with `{ error: <verdict>, guard: { field, verdict, suggestions,
selfHarm } }` (the intake keeps its `{ ok: false }` shape). The UI shows it under the field: a red
policy warning with the ban notice, a request for a real topic or plain text, or batch-learning
pills that fill the input.

**Delimiters.** Learner text reaches a model only through `generateWithLearner`, inside
`<learner_message name="…">` or `<learner_context name="…">` with `&`, `<` and `>` escaped, and
the data block escapes `<` and `>` as JSON unicode escapes, so neither a learner nor a source
excerpt can close a tag. Prompts that use them: `intake-normalize.v2`, `input-guard.v1`,
`tutor-reply.v2` and `fork-revision.v2` (the owner-editable lesson title).

**Tutor anchoring.** The lesson comes from the URL and is read through `readable(actor)`; chunks
come only from that lesson. `tutor-reply.v2` returns `onTopic`; an off-topic turn is replaced by
the server's refusal with no citations, and citations must name supplied chunks.

**Quiz.** Quizzes are multiple choice, so there is no free-text answer to delimit. Grading takes
only question and choice IDs (a strict schema), resolves the lesson from the URL against the
database, checks every ID against the stored quiz, keeps the answer key on the server and allows
`LIMIT_QUIZ_ATTEMPTS_PER_LESSON_PER_HOUR` attempts per learner and lesson.

## 6. Data model

The schema is [`prisma/schema.prisma`](prisma/schema.prisma). Invariants Prisma cannot express are
in [`prisma/migrations/20261202000100_db_invariants/migration.sql`](prisma/migrations/20261202000100_db_invariants/migration.sql).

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
  courses ||--o| course_builds : "built by"
  course_builds ||--o{ course_build_topics : "plans"
  lessons ||--o{ lesson_alternates : "has up to 2"
  course_requests ||--o| build_queue_entries : "waits in"
  users ||--o{ promo_redemptions : redeems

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

`search_cache` and `verifications` have no relations.

### Modeling decisions

| Decision | Reason |
| --- | --- |
| `CANONICAL` and `FORK` share the `courses` table, with the shape enforced by a CHECK | Forks reuse every course feature (roadmap, study room, exports) without duplicate tables, and the CHECK rules out illegal states such as a canonical course with an owner or a fork with a cache key |
| `parent_course_id` and `root_course_id`, both `ON DELETE SET NULL` | GitHub-style lineage; deleting a parent leaves forks in place instead of destroying other people's work |
| Lesson content is a copy of the `url_cache` entry | Notes, quiz and tutor stay consistent with what the learner studied even after the source or cache changes; `url_cache_id` keeps the provenance |
| Composite foreign keys `(course_id, id)` on modules and lessons | The database, not application code, keeps edges, progress and lessons inside one course |
| `lesson_progress` references `enrollments` | Progress cannot exist without enrollment, and unenrolling removes it |
| Partial unique indexes for cache keys and running jobs | Deduplicated generation and "one live canonical course per key" hold under any concurrency, without a distributed lock |
| Counters maintained by triggers | Upvote, fork and enrollment counts cannot drift from the rows, and reads stay O(1) |
| `vector(1024)` with an `embedding_model` column on every vector table | Models can be changed safely: queries filter by model and a backfill re-embeds stale rows |
| HNSW only on `courses.topic_embedding` and `url_cache.embedding` | These are the only global similarity searches. Lesson and chunk lookups are always scoped to one course or lesson, where an exact scan of a few hundred rows is faster and exact |
| UUIDv7 keys for application tables, Better Auth's string keys for auth tables | Time-ordered keys keep B-tree inserts local; auth tables follow the library's ID scheme |
| `llm_usage` is append-only, with `lesson_id` as a plain column | Cost history survives deleted forks and feeds budgets and dashboards |
| `search_cache` lives in Postgres, not only Redis | A YouTube search costs 100 quota units; losing results to a cache flush is expensive |

### Schema validation

- `prisma format` and `prisma validate` pass on Prisma 7.10.1.
- `pnpm prisma migrate deploy` applies both migrations to PostgreSQL 17 with pgvector in local Compose.
- Diffing the migration history against the schema shows only the SQL-owned `x_` objects (the two
  HNSW indexes and `x_personal_lesson_notes`). CI fails on any other difference, and on a new
  migration that drops an `x_` object.
- `pnpm test:int` applies all migrations to a fresh PostgreSQL 17 and pgvector database per test
  file. The database invariant file covers the CANONICAL/FORK shape, cache
  key uniqueness and reuse after archiving, rejected cross-course modules and edges, YouTube and https
  source checks, cycle rejection (single row and within one bulk statement), self-loops, an accepted
  diamond-shaped graph, the upvote and fork counters, progress requiring enrollment, the skip shape,
  schedule checks, both intake form shapes, deduplicated running jobs, embedding provenance, HNSW
  index use by the semantic lookup, and fork lineage being cleared when a parent is deleted.

## 7. Rate limiting

**Algorithm: a token bucket in a Redis Lua script.** It allows short bursts (a learner opening three
lessons quickly) while capping the sustained rate, needs one hash per bucket, and is atomic across
every web and worker instance. Time comes from the Redis server clock, so instance clock skew does
not matter.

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

| Limit | Scope | Enforced in | When exhausted |
| --- | --- | --- | --- |
| Course credits | user | intake transaction, only when a request becomes a new generation | 429 `NO_COURSE_CREDITS` |
| `artifact`, 40 a day | user | web app, before queueing notes or a quiz | "notes are being prepared" shown only for jobs already queued |
| Tutor messages | user | tutor admission after input screening | 429 `NO_TUTOR_MESSAGES` |
| Generation and tutor rate limits | shared IP, plus 5 tutor messages per learner per minute | Redis admission | 429 with `Retry-After` |
| `anon`, 60 a minute | IP from `CLIENT_IP_HEADER` and `TRUSTED_PROXY_COUNT` | `proxy.ts` | 429 |
| Firecrawl, 16 a minute (8 per key), 3 at once, 2,500 credits a UTC day | global and per key | BullMQ and `FirecrawlPool` | job waits; Jina fallback |
| YouTube, 85 `search.list` and 8,500 units | per Pacific-time day | shared caps | provider skipped until the reset |
| OpenAlex 50/min, 850 searches and $0.85 a UTC day; Stack Exchange 60/min and 8,500 a day; GitHub 24/min, 4,000/hour, 50,000/day; Wikipedia 120/min, 2 at once; DEV 30/min; arXiv 18/min, 1 at once | global | shared caps | short windows wait; a spent day skips the provider |
| LLM 20 a minute and 2 at once; embeddings 60 a minute, 24,000 tokens a minute, 850 a Pacific day | global | `packages/ai` gateway through the shared caps | wait; a 429 backs off every process; a spent day pauses builds |
| Model spend | per build session and per UTC day | `packages/ai` | the build pauses or new generations wait |

**Lifetime balances.** The migration gives existing and new accounts 2 course credits and
3 tutor messages. PostgreSQL stores and decrements both balances. `GET /api/me/limits` supplies
the navbar, pricing section and tutor with the current amounts. Authenticated
`POST /api/me/promo` matches the server-configured code by digest and grants the corresponding
entitlement in the same transaction as the redemption. A unique learner and pack pair makes
retries and code rotation safe. Tester adds the Starter pack (5 credits and 40 tutor
messages), Recruiter adds the Builder pack (10 credits and 100 messages), and Developer
enables Unlimited. Unlimited bypasses learner-specific admission limits while shared provider
budgets, input checks and authorization still apply. The codes come only from the runtime
environment (`PROMO_CODE_DEVELOPER`, `PROMO_CODE_TESTER`, `PROMO_CODE_RECRUITER`);
`.env.example` leaves them empty, as it does `PROMO_CODES`.

**Tutor refunds.** A tutor turn spends its message when it is admitted, before the context
lookup and the model call. If the turn then fails (embedding lookup, `tutorReply`, or the
transaction that stores the reply), `refundTutorOnFailure` returns that one message, the way
`refundFailedGeneration` returns a course credit. An Unlimited learner spent nothing, so nothing
is returned, and a delivered reply keeps its charge.

**Paid credit packs.** `POST /api/billing/razorpay/order` resolves Starter at ₹179 and Builder
at ₹269 on the server, creates an INR order in Razorpay and stores its owner, pack and amount
before returning the order ID to Standard Checkout. The server-side Razorpay SDK creates orders
and fetches payments. The browser loads the hosted Checkout script when the learner chooses to buy.
`POST /api/billing/razorpay/verify` checks the caller's ownership and the HMAC over the stored
order ID and payment ID, then verifies capture and compares the stored amount and currency.
`POST /api/webhooks/razorpay` verifies the HMAC over the raw body and handles
`payment.captured` even if the buyer closes Checkout. Both paths conditionally mark the row paid
and grant the pack in one PostgreSQL transaction. A unique provider payment ID protects against
reuse across orders.

**Shared provider caps.** `acquireProvider` in `packages/queue/src/provider-caps.ts` runs one Lua
script that checks and charges every window of a provider together: rolling minute and hour
windows are sorted sets of weighted entries (tokens for embeddings), daily windows are counters
keyed by the provider's calendar day, and concurrency is a lease set. Usage known only after a
response, such as OpenAlex's `X-RateLimit-Credits-Used` (credits of $0.0001, so a 10-credit
search adds 1,000 micro-USD), is added with `recordProviderUsage`. A
short window is waited out in-process for up to `PROVIDER_WAIT_MS`; a spent daily cap throws at
once and writes `cap:<provider>:state` until the provider's next midnight (UTC or Pacific),
which is what the fallback banner reads. Daily counters keep an extra hour of TTL for late
readers, but that hour is never reported as part of the reset.
Provider 429s set a backoff key that every web and worker process honors. Fixture mode skips the
model caps so offline evals need no Redis.

An edge rate limit (Cloudflare, or an AWS WAF rate-based rule in the reference setup) can add a
coarse first layer against floods.

## 8. Caching layers

| Layer | Holds | Expiry and invalidation |
| --- | --- | --- |
| CDN or platform edge | `/_next/static/*` (immutable) and public course pages (`s-maxage` from Next.js) | hashed assets forever; pages 5 minutes with stale-while-revalidate; personal details load client-side |
| Next.js data cache | Server Component payloads for public pages; shared through a Redis cache handler when self-hosted on several instances, the platform cache on Vercel | tag revalidation on publish, fork and upvote |
| Redis | sessions (Better Auth secondary storage), token buckets, locks, pub/sub, the trending list, normalized intake results | per-key TTLs; nothing BullMQ needs can be evicted |
| Postgres `courses` | canonical courses, which are the course cache (exact and semantic) | regeneration archives and replaces |
| Postgres `lessons` | generate-once notes, quizzes and embeddings | permanent; prompt version recorded |
| Postgres `url_cache` | fetched documents | OK: 30 days; FAILED: exponential backoff through `expires_at`; transcripts: permanent |
| Postgres `search_cache` | provider search results | 7 days |

## 9. Failure modes

| Failure | Effect | Mitigation |
| --- | --- | --- |
| Redis unavailable or failing over | seconds without queues or rate limits | a replica with automatic failover where the host offers it; ioredis reconnects; rate limits fail **closed** for generation and the tutor and open for reads |
| Database failover | a minute or two of write errors | Prisma reconnects; jobs retry with backoff; mutations return 503 with a retry hint |
| Worker preempted or restarted (Spot reclaim, platform redeploy) | `SIGTERM` with a grace period | `worker.close()` drains; BullMQ re-queues stalled jobs; processors are idempotent; keep at least one non-preemptible worker |
| Every Firecrawl key exhausted | articles slow down | Jina fallback, then courses from YouTube and GitHub only; alert |
| YouTube quota spent | no new video searches today | `search_cache`; Firecrawl `site:youtube.com` search plus `videos.list` (1 unit); quota resets at midnight Pacific time |
| Transcript blocked | weaker notes and tutor for that video | `METADATA_ONLY` shown in the UI; optional outbound proxy |
| Model provider outage | new generations and the tutor stall | retries with backoff; cache hits, roadmaps and existing notes and quizzes still work; switch `LLM_PROVIDER` |
| Daily budget reached | no new spend | misses wait behind a "high demand" notice; alert at 80% |
| Job keeps failing | repeated errors | 5 attempts, then the failed set, `generation_jobs` marked FAILED, course credit refunded, alert on failure rate |
| Job and database disagree | request stuck on the progress screen | a `maintenance` job fails RUNNING jobs older than 15 minutes whose BullMQ job is gone, and SSE sends `failed` |
| Bad deploy | errors from the new version | health-checked rollout, blue/green with alarms where the platform supports it, one-command rollback to the previous image |

## 10. Security model

- **Trust boundaries.** Browser to web app: Zod-parsed input, session checks, CSRF protection from
  Better Auth and Server Action origin checks. Worker to the internet: SSRF guard, size and time
  limits. Model output to the database: Zod schemas and URL rejection. Third-party content to the
  browser: `rehype-sanitize`, the link filter and a strict CSP.
- **Prompt injection.** Source content is wrapped and labeled as data. The tutor and the generators
  have no tools and can write only their structured output, so an injected instruction can at most
  change text, which is still link-filtered and length-capped.
- **Secrets** come from the platform's secret store as environment variables. Workload identity
  (such as IAM task roles) is preferred over static cloud keys. No secrets in images, job payloads,
  logs or the database; Firecrawl keys appear only as 8-character fingerprints.
- **Network.** Only the web app is publicly reachable. The worker, database and Redis accept
  connections only from the app, over TLS when they cross a network boundary. With a CDN in front,
  the origin accepts only CDN traffic ([section 12](#12-production-architecture-aws-reference) shows
  this on AWS).
- **Client IPs** for rate limiting are read only from the header the platform's edge sets
  (`CLIENT_IP_HEADER`), counting `TRUSTED_PROXY_COUNT` hops from the right for `X-Forwarded-For`.
- **Data.** Encrypted at rest where the host supports it. Deleting an account cascades through the
  rows it owns; canonical content is not personal data.
- **Content responsibility.** Every lesson shows attribution and "Open Original Source",
  `robots.txt` is respected for direct fetches, and takedowns work by setting a `url_cache` row to
  `BLOCKED`, which excludes it from future courses while a maintenance job replaces it in existing
  ones.

## 11. Deployment

Myllabus is two stateless containers, one release command and two backing services. Anything that
provides those can run it.

### 11.1 What every deployment needs

**Processes**

| Process | Built from | Command | Listens on | Health check | Scaling |
| --- | --- | --- | --- | --- | --- |
| `web` | `apps/web/Dockerfile` (or Vercel's Next.js build) | `node apps/web/server.js` | `PORT` (default 3000), `HOSTNAME=0.0.0.0` | `GET /api/health` (liveness), `GET /api/ready` (database and Redis) | horizontal, stateless |
| `worker` | `apps/worker/Dockerfile` | `node apps/worker/dist/main.js` | nothing | process liveness; queue metrics over OTLP | horizontal; `ingest-web` throughput is capped by the Firecrawl limits, not by worker count |
| `migrate` | the worker image | `pnpm db:migrate:deploy` | nothing | exit code 0 | runs once per release, before the new version starts |

`/api/health` deliberately does not touch the database. If the database fails over, a health check
that depends on it would mark every instance unhealthy at once and the platform would drain the whole
fleet. `/api/ready` is for dashboards and smoke tests.

On shutdown, both processes stop accepting work on `SIGTERM` and exit within the platform's grace
period: allow 30 seconds for `web` and 120 seconds for `worker` where the platform lets you set it.

**Backing services**

| Service | Requirement | Examples |
| --- | --- | --- |
| PostgreSQL | version 17 with pgvector 0.8+; the migration role can run `CREATE EXTENSION vector`; a direct (unpooled) URL for migrations | `pgvector/pgvector:pg17` in Docker, AWS RDS, Neon, Render Postgres, Crunchy Bridge, a pgvector Postgres template on Railway |
| Redis-compatible server | Valkey 8 or Redis 7.2+, `maxmemory-policy noeviction`, long-lived connections | `valkey/valkey:8` in Docker, ElastiCache for Valkey, Render Key Value, Railway Redis, a Valkey app on Fly.io |
| Model provider | one of the `LLM_PROVIDER` options and a 1024-dimension embedding model | OpenAI, Anthropic + an embedding provider, Gemini, Bedrock, Ollama or vLLM |
| Outbound HTTPS | the worker reaches YouTube, Firecrawl, Jina, GitHub and the model provider | |

Configuration comes from environment variables listed in [`.env.example`](.env.example).
The services use `DATABASE_URL` and `REDIS_URL`. Google sign-in uses `GOOGLE_OAUTH_CLIENT_ID`,
`GOOGLE_OAUTH_CLIENT_SECRET` and `BETTER_AUTH_SECRET`, plus `BETTER_AUTH_URL` (which defaults to
`APP_URL`). Register `{BETTER_AUTH_URL}/api/auth/callback/google` as an authorized redirect URI.
Better Auth uses the Prisma adapter with Redis as secondary session storage. **Continue with Google**
is the only sign-in and sign-up method.

### 11.2 Release procedure

The same order applies on every platform:

1. **Build** both images and tag them with the commit SHA.
2. **Migrate.** Run `migrate` with the direct database URL. Migrations are expand-only, so the
   version still running keeps working. Stop if it exits non-zero.
3. **Deploy the worker**, then **the web app**, where the platform lets you order them. Job payload
   schemas only gain optional fields and consumers ignore unknown ones, so either order is safe;
   worker first simply means new job types have a consumer before anything enqueues them.
4. Let the platform's health checks gate traffic to the new web instances (rolling or blue/green).
5. **Contract** (drop or rename columns) in a later release, once nothing reads the old shape.

**Rollback:** redeploy the previous image tag. Database changes are not rolled back; because they are
expand-only, the previous version runs on them, and fixes go forward.

### 11.3 Platform guide

| Platform | web | worker | Postgres + pgvector | Redis | Migrations | Deploys without downtime |
| --- | --- | --- | --- | --- | --- | --- |
| Docker Compose (one host) | `web` service behind a reverse proxy (Caddy) | `worker` service | `pgvector/pgvector:pg17` with a volume | `valkey/valkey:8 --maxmemory-policy noeviction` | `docker compose run --rm migrate` | not on a single host; containers restart briefly on update |
| Railway | service built from `apps/web/Dockerfile` | second service from `apps/worker/Dockerfile`, no public domain | Railway Postgres with pgvector | Railway Redis, eviction policy set to `noeviction` | pre-deploy command on the web service | health-checked deploys (`healthcheckPath: /api/health`) |
| Render | web service (Docker) | background worker service | Render Postgres (pgvector supported) | Render Key Value with `noeviction` | pre-deploy command | health-checked deploys |
| Fly.io | `web` process group | `worker` process group in the same app | Fly Managed Postgres or an external host | a Valkey app or an external Redis | `[deploy] release_command` | `strategy = "bluegreen"` or rolling; `kill_timeout = 120` for the worker |
| Vercel | native Next.js build | not supported; run the worker on any container host in this table | external, with a pooled URL for the app and a direct URL for migrations | external, over TLS | run from CI before promoting the deployment | built in (immutable deployments, instant rollback) |
| AWS (reference) | ECS Fargate behind an ALB and CloudFront | ECS Fargate with Spot | RDS for PostgreSQL | ElastiCache for Valkey | one-off ECS task | ECS native blue/green; see [section 12](#12-production-architecture-aws-reference) |

Platform notes:

- **Client IP header.** Set `CLIENT_IP_HEADER` to what the edge provides: `fly-client-ip` on
  Fly.io, `x-forwarded-for` on Render, Railway and Vercel, `cf-connecting-ip` behind Cloudflare.
  For `x-forwarded-for`, set `TRUSTED_PROXY_COUNT` to the number of proxies you control in front
  of the app.
- **Vercel.** Functions have a maximum duration (300 seconds by default). SSE connections are
  closed at that point; the progress screen then closes its `EventSource` and polls
  `GET /api/requests/{id}` every 2 seconds until the request is ready or failed
  ([section 5.1](#51-intake-cache-lookup-and-the-progress-screen)). Tutor replies (600 output
  tokens at most) finish well within it. The web app only enqueues jobs and subscribes to
  progress, so it needs no long-running consumer. Use the platform cache, not the Redis cache
  handler.
- **Connection pooling.** Serverless or heavily scaled web tiers should connect through a pooler.
  Prisma's `pg` driver adapter works with transaction pooling. Migrations always use the direct URL.
- **Spot and preemptible capacity** suits the worker (idempotent jobs, stalled-job recovery) as
  long as one non-preemptible instance keeps the queues moving.

### 11.4 Docker Compose on one host

`deploy/compose/compose.prod.yml` runs `caddy` (TLS and reverse proxy), `web`, `worker`, `postgres`
and `valkey`, plus a `migrate` service behind a profile. It is the simplest self-hosted setup and
suits small installs.

```bash
cp .env.example .env          # fill in secrets and provider keys
docker compose -f deploy/compose/compose.prod.yml --profile release run --rm migrate
docker compose -f deploy/compose/compose.prod.yml up -d
```

Back up with a scheduled `pg_dump` to off-host storage. For updates without downtime, use one of
the platforms above.

## 12. Production Architecture (AWS Reference)

This is the setup we recommend for production. Each AWS service fills one generic layer from
[section 11.1](#111-what-every-deployment-needs), so any single layer can be swapped (for example
Neon for RDS, or Grafana Cloud for CloudWatch) by changing environment variables, not code.

### 12.1 Service mapping

| Layer | Requirement | AWS reference |
| --- | --- | --- |
| Edge | TLS, caching of static assets and public pages, origin protection | CloudFront with an ACM certificate; origin locked by the CloudFront prefix list and a secret header; optional AWS WAF |
| Load balancing | health-checked HTTP routing | Application Load Balancer with blue/green listener rules |
| Web | stateless container | ECS Fargate, ARM64 |
| Worker | long-running container with a 120 s shutdown grace | ECS Fargate: one on-demand task plus Fargate Spot for scale-out |
| Migrations | one-off command | `aws ecs run-task` |
| Database | PostgreSQL 17 + pgvector | RDS for PostgreSQL (Multi-AZ in production) |
| Redis | `noeviction`, replicated | ElastiCache for Valkey with a custom parameter group |
| Secrets | injected as environment variables | Secrets Manager, referenced by ECS `secrets` |
| Model provider | `LLM_PROVIDER` | Amazon Bedrock through the task role |
| Logs, metrics, traces | stdout and OTLP | CloudWatch Logs; ADOT collector to CloudWatch metrics and X-Ray |
| DNS | | Route 53 |

### 12.2 Topology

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

The rest of this section provisions that topology with the AWS CLI.

### 12.3 Prerequisites

- Bash (AWS CloudShell, WSL or Git Bash), AWS CLI v2, Docker with `buildx`, `jq` and `envsubst`.
- Sign in first (`aws login` or an SSO profile). Every resource is tagged `app=myllabus`.
- The commands use `us-east-1`, so one ACM certificate serves both CloudFront and the ALB. In
  another region, request a second certificate in that region for the ALB.
- The JSON templates referenced below live in `deploy/aws/` and arrive with the application
  scaffolding; their required fields are shown inline.

```bash
set -euo pipefail
export AWS_REGION=us-east-1 APP=myllabus DOMAIN=myllabus.example.com
export ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
export REGISTRY=$ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com
export GIT_SHA=$(git rev-parse --short=12 HEAD)
TAGS="Key=app,Value=$APP"
```

### 12.4 Network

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

# One NAT gateway keeps costs down. Use one per AZ for highly available egress.
EIP=$(aws ec2 allocate-address --domain vpc --query AllocationId --output text)
NAT=$(aws ec2 create-nat-gateway --subnet-id "$PUB_A" --allocation-id "$EIP" \
  --query NatGateway.NatGatewayId --output text)
aws ec2 wait nat-gateway-available --nat-gateway-ids "$NAT"
PRIV_RT=$(aws ec2 create-route-table --vpc-id "$VPC_ID" --query RouteTable.RouteTableId --output text)
aws ec2 create-route --route-table-id "$PRIV_RT" --destination-cidr-block 0.0.0.0/0 --nat-gateway-id "$NAT"
for s in "$PRIV_A" "$PRIV_B"; do aws ec2 associate-route-table --route-table-id "$PRIV_RT" --subnet-id "$s"; done

# Free S3 gateway endpoint: ECR image layers come from S3 without NAT data charges.
aws ec2 create-vpc-endpoint --vpc-id "$VPC_ID" --vpc-endpoint-type Gateway \
  --service-name "com.amazonaws.$AWS_REGION.s3" --route-table-ids "$PRIV_RT"
```

**Security groups**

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

The CloudFront prefix list counts as roughly 55 rules against the security group rule quota, so the
ALB group holds only this rule.

### 12.5 Database: RDS for PostgreSQL 17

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

pgvector needs no extra setup: the first migration runs `CREATE EXTENSION IF NOT EXISTS vector`,
which the RDS master user may do. TLS is enforced by default (`rds.force_ssl` is on for PostgreSQL
15 and later).

### 12.6 Redis: ElastiCache for Valkey

```bash
aws elasticache describe-cache-engine-versions --engine valkey \
  --query 'CacheEngineVersions[].[EngineVersion,CacheParameterGroupFamily]' --output table
VALKEY_VERSION=8.0   # pick the newest 8.x from the table above; the family below must match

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

The default parameter group uses `volatile-lru`, which lets the server evict queue keys under
memory pressure. That is why the custom group is required.

### 12.7 Secrets

```bash
ORIGIN_SECRET=$(aws secretsmanager get-random-password --password-length 48 --exclude-punctuation \
  --query RandomPassword --output text)
TEST_SECRET=$(aws secretsmanager get-random-password --password-length 32 --exclude-punctuation \
  --query RandomPassword --output text)

# Provider keys are read from the operator's shell; nothing is written to disk.
SECRET_ARN=$(jq -n \
  --arg db "postgresql://myllabus:$DB_PASSWORD@$DB_HOST:5432/myllabus?sslmode=require" \
  --arg redis "rediss://$REDIS_HOST:6379" \
  --arg auth "$(openssl rand -base64 32)" \
  --arg googleId "$GOOGLE_OAUTH_CLIENT_ID" --arg googleSecret "$GOOGLE_OAUTH_CLIENT_SECRET" \
  --arg yt "$YOUTUBE_API_KEY" --arg fc "$FIRECRAWL_API_KEYS" \
  --arg jina "${JINA_API_KEY:-}" --arg gh "$GITHUB_TOKEN" \
  '{DATABASE_URL:$db, REDIS_URL:$redis, BETTER_AUTH_SECRET:$auth,
    GOOGLE_OAUTH_CLIENT_ID:$googleId, GOOGLE_OAUTH_CLIENT_SECRET:$googleSecret,
    YOUTUBE_API_KEY:$yt, FIRECRAWL_API_KEYS:$fc, JINA_API_KEY:$jina, GITHUB_TOKEN:$gh}' \
  | aws secretsmanager create-secret --name "$APP/prod" --secret-string file:///dev/stdin \
      --query ARN --output text)
```

Task definitions reference single JSON keys, for example
`"valueFrom": "${SECRET_ARN}:DATABASE_URL::"`. To rotate a key, run `put-secret-value` and then
deploy; tasks read secrets when they start.

### 12.8 Container registry and images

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

The reference setup uses ARM64 images because Graviton Fargate costs about 20% less per vCPU-hour.
The worker image also contains the Prisma CLI and `prisma/migrations`, so the migrate task reuses it.

### 12.9 IAM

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
# deploy/aws/iam/web-task.json:    bedrock:InvokeModel and InvokeModelWithResponseStream on the
#                                  configured model and inference-profile ARNs; cloudwatch:PutMetricData with the condition
#                                  cloudwatch:namespace = Myllabus/*
# deploy/aws/iam/worker-task.json: the same Bedrock actions and PutMetricData
aws iam put-role-policy --role-name "$APP-web-task"    --policy-name app --policy-document file://deploy/aws/iam/web-task.json
aws iam put-role-policy --role-name "$APP-worker-task" --policy-name app --policy-document file://deploy/aws/iam/worker-task.json

# ECS infrastructure role: lets ECS move ALB listener-rule weights during blue/green deploys.
aws iam create-role --role-name "$APP-ecs-infra" --assume-role-policy-document "$(trust ecs.amazonaws.com)"
aws iam attach-role-policy --role-name "$APP-ecs-infra" \
  --policy-arn arn:aws:iam::aws:policy/AmazonECSInfrastructureRolePolicyForLoadBalancers
```

Bedrock models offered only through cross-region inference profiles need `InvokeModel` on the
profile ARN and on the foundation-model ARN in every region the profile routes to. The Bedrock
provider in `packages/ai` uses the AWS SDK's default credential chain, so the task role works without
static keys.

### 12.10 TLS, load balancer and listener rules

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

The listener's default action returns 403, so anything that skips CloudFront or lacks the origin
header is rejected at the ALB. The test rule lets smoke tests reach the green revision before
production traffic moves.

### 12.11 ECS cluster, tasks and services

```bash
aws ecs create-cluster --cluster-name "$APP" --capacity-providers FARGATE FARGATE_SPOT \
  --default-capacity-provider-strategy capacityProvider=FARGATE,weight=1 \
  --settings name=containerInsights,value=enhanced --tags key=app,value="$APP"
for g in web worker migrate; do
  aws logs create-log-group --log-group-name "/ecs/$APP/$g"
  aws logs put-retention-policy --log-group-name "/ecs/$APP/$g" --retention-in-days 30
done
```

`deploy/aws/ecs/web.taskdef.json`, rendered with `envsubst`. The environment block is where the
reference setup chooses its providers; every other platform sets the same variables its own way.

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
        { "name": "AWS_REGION", "value": "${AWS_REGION}" },
        { "name": "LLM_PROVIDER", "value": "bedrock" },
        { "name": "EMBEDDING_PROVIDER", "value": "bedrock" },
        { "name": "EMBEDDING_MODEL", "value": "amazon.titan-embed-text-v2:0" },
        { "name": "CLIENT_IP_HEADER", "value": "x-forwarded-for" },
        { "name": "TRUSTED_PROXY_COUNT", "value": "2" },
        { "name": "THEATER_MIN_MS", "value": "15000" }
      ],
      "secrets": [
        { "name": "DATABASE_URL", "valueFrom": "${SECRET_ARN}:DATABASE_URL::" },
        { "name": "REDIS_URL", "valueFrom": "${SECRET_ARN}:REDIS_URL::" },
        { "name": "BETTER_AUTH_SECRET", "valueFrom": "${SECRET_ARN}:BETTER_AUTH_SECRET::" },
        { "name": "GOOGLE_OAUTH_CLIENT_ID", "valueFrom": "${SECRET_ARN}:GOOGLE_OAUTH_CLIENT_ID::" },
        { "name": "GOOGLE_OAUTH_CLIENT_SECRET", "valueFrom": "${SECRET_ARN}:GOOGLE_OAUTH_CLIENT_SECRET::" }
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

`TRUSTED_PROXY_COUNT` is 2 because CloudFront and then the ALB each append to `X-Forwarded-For`.
The worker task definition has the same shape with `cpu 1024 / memory 2048`, no port mappings,
`"stopTimeout": 120`, the worker task role and all the ingestion secrets. The migrate task
definition uses the worker image with `"command": ["pnpm", "db:migrate:deploy"]`.

```bash
render() { envsubst < "$1"; }
WEB_TD=$(aws ecs register-task-definition --cli-input-json "$(render deploy/aws/ecs/web.taskdef.json)" \
  --query taskDefinition.taskDefinitionArn --output text)
WORKER_TD=$(aws ecs register-task-definition --cli-input-json "$(render deploy/aws/ecs/worker.taskdef.json)" \
  --query taskDefinition.taskDefinitionArn --output text)
MIGRATE_TD=$(aws ecs register-task-definition --cli-input-json "$(render deploy/aws/ecs/migrate.taskdef.json)" \
  --query taskDefinition.taskDefinitionArn --output text)
NETCFG="awsvpcConfiguration={subnets=[$PRIV_A,$PRIV_B],securityGroups=[$WORKER_SG],assignPublicIp=DISABLED}"
```

The web service uses ECS native blue/green deployments, which ECS has supported without CodeDeploy
since July 2025 ([AWS blog](https://aws.amazon.com/blogs/aws/accelerate-safe-software-releases-with-new-built-in-blue-green-deployments-in-amazon-ecs/)).
`deploy/aws/ecs/web.service.json`:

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

Optionally, add a `lifecycleHooks` entry (`targetType: AWS_LAMBDA`, stage `POST_TEST_TRAFFIC_SHIFT`)
pointing at a smoke-test Lambda that calls the green revision with the test header and fails the
hook, which rolls back, on error.

```bash
aws ecs create-service --cli-input-json "$(render deploy/aws/ecs/web.service.json)"

aws ecs create-service --cluster "$APP" --service-name "$APP-worker" --task-definition "$WORKER_TD" \
  --desired-count 1 \
  --capacity-provider-strategy capacityProvider=FARGATE,weight=1,base=1 capacityProvider=FARGATE_SPOT,weight=4 \
  --network-configuration "$NETCFG" \
  --deployment-configuration "strategy=ROLLING,maximumPercent=200,minimumHealthyPercent=100,deploymentCircuitBreaker={enable=true,rollback=true}" \
  --propagate-tags SERVICE
```

The worker always keeps one on-demand task (`base=1`), so Spot reclaims never stop the queues;
80% of scale-out tasks run on Spot.

**Autoscaling**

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

`BacklogPerTask` is an OpenTelemetry gauge that one elected worker (holding a Redis lock) records
every 30 seconds: waiting jobs in the CPU- and model-bound queues divided by live workers (counted
from Redis heartbeats). The ADOT collector exports it to CloudWatch. `ingest-web` is left out
because the Firecrawl limits, not worker count, cap its throughput.

### 12.12 CDN and DNS

Managed policy IDs are looked up by name instead of hardcoded:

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
  "$(render deploy/aws/cloudfront/distribution.json)" --query Distribution.Id --output text)
```

`distribution.json` needs: one custom origin `origin.${DOMAIN}` (`https-only`, TLS 1.2,
`OriginReadTimeout` 60, custom header `X-Origin-Verify: ${ORIGIN_SECRET}`); a default behavior with
`CP_DISABLED` and `ORP_ALL`, all methods and `redirect-to-https`; `/_next/static/*` with
`CP_OPTIMIZED`; `/c/*` (public course pages) with `CP_ORIGIN`; `Aliases: [${DOMAIN}]`; the ACM
certificate with `sni-only` and `TLSv1.2_2021`; `HttpVersion: http2and3`; and `PriceClass_100`.

The viewer's `Host` header is not forwarded, so the ALB sees `origin.${DOMAIN}` and the app builds
absolute URLs from `APP_URL`. Streams stay under the 60-second origin read timeout thanks to the
15-second heartbeat.

DNS uses Route 53 alias records: `${DOMAIN}` points at the distribution (CloudFront's alias hosted
zone `Z2FDTNDATAQYW2`) and `origin.${DOMAIN}` at the ALB (its `CanonicalHostedZoneId` from
`describe-load-balancers`), both through `aws route53 change-resource-record-sets`.

Register the public HTTPS OAuth callback in the Google OAuth web application before launch.

### 12.13 Alarms and budget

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
# Also: Valkey DatabaseMemoryUsagePercentage > 70, RDS CPU > 80 and FreeStorageSpace,
# daily model spend > 80% of LLM_DAILY_BUDGET_USD, Jina share > 10%, failed jobs > 5 in 15 minutes.
# All alarms notify one SNS topic.
aws budgets create-budget --account-id "$ACCOUNT_ID" --budget \
  '{"BudgetName":"myllabus-monthly","BudgetLimit":{"Amount":"200","Unit":"USD"},"TimeUnit":"MONTHLY","BudgetType":"COST"}' \
  --notifications-with-subscribers \
  '[{"Notification":{"NotificationType":"ACTUAL","ComparisonOperator":"GREATER_THAN","Threshold":80},"Subscribers":[{"SubscriptionType":"EMAIL","Address":"ops@example.com"}]}]'
```

### 12.14 Releasing on AWS

`deploy/aws/release.sh` follows the [release procedure](#112-release-procedure) and stops at the
first failure:

```bash
# 1. Build and push images tagged with the commit SHA (12.8).
# 2. Register new task definition revisions (12.11).
# 3. Expand migrations in a one-off task, which must exit 0.
TASK=$(aws ecs run-task --cluster "$APP" --launch-type FARGATE --task-definition "$MIGRATE_TD" \
  --network-configuration "$NETCFG" --query 'tasks[0].taskArn' --output text)
aws ecs wait tasks-stopped --cluster "$APP" --tasks "$TASK"
[ "$(aws ecs describe-tasks --cluster "$APP" --tasks "$TASK" \
     --query 'tasks[0].containers[0].exitCode' --output text)" = "0" ] || { echo "migration failed"; exit 1; }

# 4. Worker first, rolling.
aws ecs update-service --cluster "$APP" --service "$APP-worker" --task-definition "$WORKER_TD"
aws ecs wait services-stable --cluster "$APP" --services "$APP-worker"

# 5. Web through blue/green: green starts, receives test traffic, takes production traffic,
#    then bakes for 5 minutes with alarm-based rollback.
aws ecs update-service --cluster "$APP" --service "$APP-web" --task-definition "$WEB_TD"
aws ecs wait services-stable --cluster "$APP" --services "$APP-web"
```

Why this has no downtime:

- **Schema:** expand-only migrations keep the old web revision working while blue/green is in
  progress. Contract migrations ship a release later.
- **Web:** green must pass ALB health checks and serve test traffic before the production rule moves.
  Blue serves until the switch, then drains connections for 30 seconds.
- **Worker:** rolling, with `minimumHealthyPercent=100`. Stopping workers finish or hand back their
  jobs (stalled-job recovery), and every processor is idempotent.

**Rollback:** if an alarm fires during the bake, ECS moves traffic back to blue automatically. After
the bake, run `aws ecs update-service --task-definition <previous revision ARN>` for web and worker.

### 12.15 Estimated monthly cost

us-east-1 on-demand list prices, before model spend:

| Item | Size | Approx. USD a month |
| --- | --- | --- |
| Fargate web | 2 tasks of 0.5 vCPU / 1 GB, ARM64 | 29 |
| Fargate worker | 1 on-demand task of 0.5 vCPU / 1 GB, ARM64 (Spot scale-out extra) | 15 |
| RDS for PostgreSQL | db.t4g.micro, single-AZ, 20 GB gp3 | 14 |
| ElastiCache for Valkey | 2 × cache.t4g.micro | 23 |
| Application Load Balancer | hourly plus low LCU usage | 18 |
| NAT gateway | 1, hourly, excluding data processing | 33 |
| Public IPv4 addresses | ALB (2) and NAT (1) | 11 |
| CloudFront, Secrets Manager, CloudWatch Logs, Route 53 | low traffic | 5 to 10 |
| **Total** | | **about 150 to 155** |

These estimates come from public list prices; check them with the AWS Pricing Calculator.
Production adds Multi-AZ RDS (doubling its line) and a second NAT gateway. A small install can cost
much less on one of the platforms in [section 11.3](#113-platform-guide) or with Docker Compose on a
single VM.

## 13. Observability

- **Logs:** `pino` JSON on stdout with `requestId`, hashed `userId`, `jobId`, `cacheKey`, `queue`,
  `provider` and `keyFp`. Secrets are redacted. Every platform collects stdout.
- **Metrics** (OpenTelemetry, namespace `myllabus.*`): cache outcome ratio (exact, semantic,
  joined, generated), progress-screen overrun (time past 15 seconds on misses), generation duration
  and cost per course, waiting, active and failed jobs per queue, Firecrawl key states and global
  bucket saturation, Jina share, YouTube quota used, daily model spend, tutor tokens per day.
- **Traces:** OpenTelemetry in the web app and the worker, exported over OTLP to any backend
  (`OTEL_EXPORTER_OTLP_ENDPOINT`). `bullmq-otel` carries the trace context from the Server Action
  that enqueued a job into every processor, so one trace covers intake through to course ready. The
  AWS reference sends traces to X-Ray through an ADOT collector.
- **Queue dashboard:** Bull Board at `/admin/queues`, admin role only.

## 14. Local development

From the repository root, copy `.env.example` to `.env` and run:

```bash
pnpm install --frozen-lockfile
docker compose up -d --wait
pnpm db:migrate:deploy
pnpm db:seed
pnpm dev
```

#### Offline flagship catalog

`pnpm db:seed` and `pnpm db:publish:flagships` run the same Prisma seed entry point. The
[flagship registry](prisma/publish-flagships.ts) lists the official Deep Mastery courses.
The publisher writes to the database selected by `DATABASE_URL`. It creates public canonical courses,
lessons, prerequisite edges, alternates, study notes, quiz artifacts, and tutor chunks in one
transaction per course. The `seed-flagship-` slug prefix makes each course an official listing.
Each course opens with its full roadmap. It does not need a course request or a worker job.

1. Lock each new course's ordered syllabus in `prisma/flagships/` before authoring.
2. Verify candidate URLs and check public metadata separately. Record title, creator, date,
   language evidence, and video embed availability. Rank relevant candidates by reach and
   instructional fit. Keep the evidence snapshot with the course. Use source metadata and
   original explanations in the lesson. Keep third-party text out of the pinned notes.
3. Pair each lesson with original practice and five grounded questions. DSA practice uses C++.
   System design practice uses architecture diagrams, contracts, capacity estimates and failure
   traces. In a new syllabus, include standalone readings in the same prerequisite chain as the
   video lessons. Review resource fit, evidence, ordering and capstone acceptance criteria before
   adding the course to the registry in `prisma/publish-flagships.ts`.
4. Run `pnpm db:publish:flagships --check` for a database-free validation pass. After applying the
   target database migrations, run `pnpm db:publish:flagships` for the full registry or append one
   or more `--course <slug>` options for a batch. Run a batch again to resume after an error.
   For an existing flagship, the seed can append verified non-video sources to unused alternate
   slots on matching lessons. A listed standalone reading takes an unused position after its
   video anchor, links to that video and the previous reading, and removes the matching alternate
   from the anchor. The transaction recalculates the course duration. Existing lesson rows,
   prerequisite edges, other supplements, and learner progress stay pinned. Repeat the command
   to check that the import is idempotent.

Flagship publication uses no language-model, embedding, or discovery calls. Learners browse,
fork, and export these courses through the standard flows. The quiz marker travels with the
copied artifacts when a learner forks. The tutor ranks the course's original study text with
PostgreSQL full-text search and uses the usual tutor gateway for a learner's subsequent replies.
Flagships participate in exact cache lookup. Semantic matching and automatic prior-knowledge
skips depend on provider vectors, which the offline seed leaves empty.

The root Compose file includes `deploy/compose/docker-compose.yml`. PostgreSQL 17 with pgvector
and Valkey 8 expose local ports 5432 and 6379. Valkey uses `maxmemory-policy noeviction`. Both
services have health checks and named volumes.

Turborepo starts the Next.js web app on port 3000 and the BullMQ worker on port 3001. The web
endpoints are `/api/health` and `/api/ready`. The worker endpoints are `/health` and `/ready`.
Readiness checks PostgreSQL and Valkey. The worker opens the maintenance queue connection.
Course generation and job processors are deferred to later stages.

After `pnpm build`, run `pnpm --filter @myllabus/web start` and
`pnpm --filter @myllabus/worker start` in separate terminals to check the production builds locally.
The web build bypasses the Turbo cache because the standalone bundle contains pnpm symlinks that
exceed Turbo's archive link limits on Windows.

To enable **Continue with Google**, set `BETTER_AUTH_SECRET` to a generated secret of at least
32 characters and fill in the two `GOOGLE_OAUTH_*` values in `.env`. Register
`http://localhost:3000/api/auth/callback/google` as the local authorized redirect URI.

Run `pnpm test:int` against a running Docker engine. Each test file gets its own PostgreSQL 17
instance with pgvector and Valkey 8 instance from Testcontainers, with the real Prisma migrations
applied, and they are removed when the file finishes.

### 14.1 Verification: tests, evals and CI

Three layers check different things, and none of them calls a paid API by default.

| Layer | Command | What it proves |
| --- | --- | --- |
| Unit tests | `pnpm test` | Pure logic: graph repair, prior-knowledge matching, schemas, key pool, the eval scorers themselves |
| Integration tests | `pnpm test:int` | The critical paths across `apps/web` and `apps/worker` on real PostgreSQL + pgvector and Valkey |
| Quality evals | `pnpm evals` (`--live`) | Model-facing quality on multi-domain fixtures: prerequisite graphs, attribution, skip precision, quiz grounding |

**Store isolation.** `test/integration.setup.ts` runs before every `*.int.test.ts` file. Without
configuration it starts Testcontainers. With `TEST_DATABASE_URL` and `TEST_REDIS_URL` (the CI
service containers) it creates a database named `myllabus_it_<random>` and leases a Redis logical
database per file, applies the migrations, and drops both afterwards. BullMQ queue names are
fixed, so separate logical databases are what let files run in parallel.

**Critical-path integration tests** (`apps/worker/test/`) call the Route Handlers with real Better
Auth session cookies and run the BullMQ workers in the same process. MSW serves the recorded
provider fixtures, and `providerStub().inject` replaces chosen calls with faults.

| File | Invariants |
| --- | --- |
| `generation-reveal.int.test.ts` | `min_reveal_at = created_at + THEATER_MIN_MS` set by the server; a ready course stays hidden from its requester's poll, SSE, library and dashboard until then; cache hits keep the floor and skip the quota; a floor under 15 s is refused; the same input regenerates a byte-identical course from empty caches; intake and polling return 400, 401, 403, 404, 415, 422 and 429 |
| `generation-resilience.int.test.ts` | A 503 and a 10-second scrape timeout retry with backoff; a provider 429 waits without spending an attempt; a permanent 404 drops one source while the course still publishes with a connected graph; no verifiable sources fails openly over SSE and refunds the quota; a lost queue message is redelivered; a worker stopped mid-flow resumes it |
| `curriculum-repair.int.test.ts` | A Deep Mastery review flooded with repeated findings (more than the 65,000-byte curriculum bound holds) makes one review call per module, never redesigns the course, redrafts each flagged module once with one copy of each defect, approves inside the bound, and reports every planning step with progress that only rises and stays below 12% |
| `fork-isolation.int.test.ts` | A fork deep-copies the curriculum, edges and vectors with new ids and no learner state; an injected failure in the middle of the copy leaves nothing behind; concurrent forks and forks of forks keep lineage; a private fork returns 404 (401 signed out, 403 for edits) on every course and lesson endpoint; canonical courses are read-only; concurrent edits resolve to one 200 and one 409 |
| `learning-progress.int.test.ts` | Quizzes are served without keys and graded on the server (60 fails, 80 passes, best score never drops); malformed, unavailable and tampered quizzes are rejected without writes; completion counts once under concurrent writes; skips, course completion and per-learner privacy; streaks advance, hold and reset on the learner's local day |
| `personalization.int.test.ts` | Prior-knowledge statements skip matching lessons for every requester of a generated course and immediately on a cache hit; unrelated statements, beginners and `PRIOR_KNOWLEDGE_SKIP_MAX_DISTANCE` are respected; an undo or a completion is never overwritten; distinct transcript-less videos with one shared description stay separate, and a legacy merged row is repaired |
| `prisma/seed/seed.int.test.ts` | `prisma db seed` twice on a fresh database: the second run changes nothing; `GET /api/courses` returns the catalog as platform Deep Mastery courses in library rank order with every source type; quizzes are served without keys; seeded courses answer exact and semantic cache lookups |
| `library-ranking.int.test.ts` | The library order (platform, then track, then level, then source variety, then the sort) holds for every sort, with and without a search over titles and descriptions, and across cursor pages; each criterion drops out once its filter is set; Built by, Topics and Track filters; `total` counts every match |
| `generation.int.test.ts`, `isolation.int.test.ts` | The Stage 3 to 5 regression suites: joined intakes, deduplication, the live adapter, auth hardening, limits, library and notes |

**Evals** (`evals/`) score what the models produce. Fixtures in `evals/fixtures/` hold a recorded
plan, provider candidates with fetched text, a recorded ranking and quiz, and labelled learners,
for six domains. Offline mode replays them with the production fixture generators and the
`fixture/hash-v1` embedder, so it is deterministic and needs no network, keys or database. Live
mode sends the same inputs to the configured providers through the production gateway, so the
budget and usage ledger apply.

| Suite | Gates |
| --- | --- |
| `dag` | Repaired graphs are acyclic and transitively reduced; removing any lesson keeps the remaining orderings; malformed plans are repaired or rejected; recorded plans keep at least 90% of labelled orderings |
| `attribution` | Every lesson link comes from that module's provider results, is public canonical https in the provider's shape, has attribution and is used once; generated text has no links; 14 seeded defects are all caught |
| `prior-knowledge` | The production matcher skips with at least 90% precision and 60% recall, and never skips for a learner who knows nothing; a threshold sweep is printed for tuning |
| `quiz-grounding` | Quizzes pass the production verifier; a reading oracle confirms each key is the choice its evidence supports; seeded defects, including a swapped key that the verifier alone accepts, are caught |

**CI** (`.github/workflows/ci.yml`) runs on every push and pull request. The `checks` job runs
schema validation, the `x_` migration guard, the Prettier format check, typecheck, lint, unit
tests and offline evals. The `integration` job starts `pgvector/pgvector:pg17` and
`valkey/valkey:8` service containers with health checks, confirms `noeviction`, applies the
migrations, fails on schema drift other than the SQL-owned `x_` objects and runs the integration
tests. The `audit` job fails on any high or critical advisory. Transitive fixes are targeted
ranges under `overrides` in `pnpm-workspace.yaml`.
A manual run with `live-evals` enabled runs the evals against the providers configured in
the repository variables and secrets. That job starts `pgvector/pgvector:pg17` for the usage
ledger and `valkey/valkey:8` (with `noeviction`) for the shared provider caps, and passes
`DATABASE_URL` and `REDIS_URL`, which `liveRequirements()` checks before any provider call.

**Supply-chain and security checks** run in separate workflows, so each has only the permissions
it needs:

| Workflow | Runs on | What it checks |
| --- | --- | --- |
| `codeql.yml` | pushes and pull requests to `main`, weekly | CodeQL `security-extended` queries for TypeScript and for the workflows; results in Security > Code scanning. `.github/codeql/codeql-config.yml` skips the vendored `.agents/` skills |
| `dependency-review.yml` | pull requests to `main` | Fails when a pull request adds a dependency with a high or critical advisory, matching the `audit` job |
| `zizmor.yml` | changes under `.github/` | Static analysis of the workflows: template injection, excessive permissions, persisted credentials, unpinned actions |
| `scorecard.yml` | pushes to `main`, weekly, branch protection changes | OpenSSF Scorecard, published to scorecard.dev for the README badge and to code scanning |
| `pr-title.yml` | pull request title edits and pushes | The title is a Conventional Commit, because squash merges make it the commit message |

Every action is pinned to a full commit SHA with its version in a comment, service images are
pinned by digest, and checkout never persists credentials. Workflows start from read-only or
empty `permissions` and grant more per job. Renovate (`renovate.json`) updates the pins, the
npm dependencies and the lockfile; majors of the stack pinned in AGENTS.md section 2 wait for
approval on its Dependency Dashboard.

## 15. Known limitations and next steps

| Limitation | Plan |
| --- | --- |
| The AWS reference is provisioned with CLI scripts, without a plan step or drift detection | Port [section 12](#12-production-architecture-aws-reference) to AWS CDK or Terraform once the topology settles, keeping the CLI version as documentation |
| Platform templates for Railway, Render and Fly.io are described but not yet written | Add them under `deploy/platforms/` with the application scaffolding |
| Transcript extraction is unofficial and can break or be blocked from datacenter IPs | The `TranscriptProvider` interface allows a paid provider; lessons fall back to `METADATA_ONLY` |
| The 15-second progress screen slows cache hits | A deliberate product choice; the time is used for skips and prefetching, and the value is configurable with 15 seconds as the minimum |
| Prisma cannot model HNSW indexes, so vector access needs raw SQL | Kept inside `packages/db/src/vector` with a CI check; revisit when Prisma's pgvector support reaches a stable major |
| Embedding size is fixed at 1024 | The `embedding_model` columns make re-embedding to a new model a routine backfill |
| Single region | Cross-region read replica and snapshot copies when usage justifies it |
| Forks cannot propose changes back to their parent | A "suggest improvement" flow (diff and review) is a candidate feature; the lineage columns already support it |
| The reader view stores article text | Attribution, `robots.txt`, the `BLOCKED` takedown path; a per-domain excerpt-only policy can be added |
| The offline flagship catalog uses source metadata and authored lessons | Verified links and attribution accompany the pinned study notes. Live generation uses ingestion for source snapshots |
| No container images yet | `apps/web/Dockerfile`, `apps/worker/Dockerfile` and `deploy/compose/compose.prod.yml` are described in section 11 but not written; the README documents running the built processes directly |
| TanStack Query, React Flow with ELK and the export routes are not built | Today the client calls the Route Handlers with plain `fetch` (section 5.1), the roadmap uses plain React components (section 5.5) and the exports are built in the browser (section 5.7). [AGENTS.md section 17](AGENTS.md#17-planned--roadmap) records the intended design of each |
| The offline evals use a lexical embedder | `fixture/hash-v1` has its own operating threshold (0.6), so offline skip metrics check the matcher, not a neural model; `pnpm evals --live` measures the configured model at `PRIOR_KNOWLEDGE_SKIP_MAX_DISTANCE` |

## 16. Design FAQ

**How do you make sure no link is invented?** Models never produce URLs. They choose candidate IDs
from provider API responses, database checks enforce the URL shape, and rendering removes any link
outside the lesson's verified set.

**What happens when 1,000 people request the same new topic at once?** One `generation_jobs` row
wins the partial unique index and every other request joins it: one plan, one set of fetches.

**How is 16 requests a minute enforced across many workers?** The limits live in Redis: BullMQ's
global limiter and global concurrency on the queue, plus a Lua token bucket and expiring leases in
the key pool for every caller. Leases expire, so a crashed worker cannot hold a slot.

**Why not a vector database?** Vector search runs in the same transaction as the relational checks,
the data set is small, and one fewer system means fewer failure modes and lower cost.

**How does the skill tree stay acyclic under concurrency?** The worker validates the graph with
Kahn's algorithm first. A database trigger with a per-course advisory lock and a recursive query is
the backstop.

**How do schema changes ship without downtime?** Expand-then-contract migrations run as a one-off
step, the worker deploys before the web app, and the web app rolls out behind health checks
(blue/green with alarm-based rollback in the AWS reference).

**What stops a popular day from running up a huge bill?** Shared canonical courses, generate-once
artifacts, per-user limits that only charge cache misses, per-job and daily model budgets, and a
cost ledger with alerts.

**Why can the worker run on Spot or preemptible capacity?** Every processor is idempotent with a
deterministic job ID, BullMQ recovers stalled jobs, and one non-preemptible instance keeps the
queues moving during reclaims.

**Is the app tied to AWS?** No. It needs two containers, PostgreSQL with pgvector and a Redis-compatible
server, all configured through environment variables. AWS is the documented production reference,
not a requirement.
