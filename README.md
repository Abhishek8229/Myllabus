# Myllabus

**Free courses. Built around you.**

[![CI](https://github.com/Abhishek8229/Myllabus/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Abhishek8229/Myllabus/actions/workflows/ci.yml)
[![CodeQL](https://github.com/Abhishek8229/Myllabus/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/Abhishek8229/Myllabus/actions/workflows/codeql.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/Abhishek8229/Myllabus/badge)](https://scorecard.dev/viewer/?uri=github.com/Abhishek8229/Myllabus)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js 24](https://img.shields.io/badge/node-24.x-339933?logo=nodedotjs&logoColor=white)](.nvmrc)

Myllabus is an open-source course generator. Type a topic, say what you already know, and it
builds a course only from real sources: YouTube videos, web articles, GitHub READMEs, DEV
articles, accepted Stack Exchange answers, OpenAlex and arXiv abstracts, and Wikipedia entries.
Each source is fetched and verified before a learner sees it. The course then adapts to each
learner by skipping what they already know, and a tutor answers questions from the lesson.

- **No invented links.** Models choose among candidates returned by provider APIs; they never
  write a URL. Links in generated text are removed unless they are in the lesson's verified set.
- **Cache first.** Ten people asking for "Rust basics" share one generated course. Cache hits
  cost almost nothing and never use a learner's course credits.
- **Bring your own keys.** OpenAI, Anthropic, Gemini, Bedrock or any OpenAI-compatible server,
  including a local Ollama. Budgets are enforced on every call.
- **Self-hostable.** Two Node.js processes, PostgreSQL with pgvector, and a Redis-compatible
  server. No hosted backend services.

<p align="center">
  <img src="docs/images/landing.png" width="49%" alt="The Myllabus landing page: the headline 'Free courses. Built around you.' above a topic field that reads 'Rust for embedded systems' and a 'Build my course' button.">
  <img src="docs/images/explore.png" width="49%" alt="The Explore page: a course library with search, sort and filter controls above cards for the official Deep Mastery courses, each showing its lesson count and study time.">
</p>

> [!NOTE]
> Myllabus is **pre-alpha**. The learner flows, the long-course build pipeline, forks, progress,
> streaks and the offline flagship catalog work end to end. Flagship courses include quizzes;
> quiz generation for new courses is paused behind `QUIZ_GENERATION_ENABLED`. Practice-link
> discovery and production container images are not built yet. Expect breaking changes.

## Contents

- [How it works](#how-it-works)
- [Quickstart](#quickstart)
- [Configuration](#configuration)
- [Self-hosting](#self-hosting)
- [Development](#development)
- [Documentation](#documentation)
- [Contributing](#contributing)
- [Security](#security)
- [License](#license)

## How it works

```mermaid
flowchart LR
  learner([Browser]) --> web
  subgraph app[Myllabus]
    web[web<br/>Next.js 16: pages, API, SSE, tutor]
    worker[worker<br/>BullMQ: plan, discover, ingest, rank, assemble]
  end
  web --> pg[(PostgreSQL 17<br/>+ pgvector)]
  web --> redis[(Valkey / Redis<br/>queues, limits, pub/sub)]
  worker --> pg
  worker --> redis
  web -->|tutor| llm[Your model provider]
  worker --> llm
  worker --> sources[YouTube, GitHub, Firecrawl / Jina,<br/>DEV, Stack Exchange, OpenAlex,<br/>arXiv, Wikipedia]
  web --> google[Google OAuth]
  web -.->|optional| razorpay[Razorpay]
```

1. **Intake.** The web app screens and normalizes the topic and level, then looks for an existing
   course: exact cache key, then vector similarity, then a generation already running. Only a
   miss queues a new generation.
2. **Generation.** The worker plans and saves the whole syllabus as a prerequisite graph, then
   builds it topic by topic in 20-minute build sessions. For each topic it searches the
   providers, fetches and verifies every candidate under shared rate limits, removes duplicates
   and lets the model rank candidates by ID. When a session ends or a provider cap runs out, the
   build pauses and the learner can resume it later.
3. **Personalization.** "What have you learned so far?" is split into statements and matched
   against lesson embeddings; matching lessons start as skipped, and the learner can undo that.
4. **Study.** A roadmap of the skill tree, a split-screen study room with the source, quizzes
   graded on the server, a rate-limited tutor, progress and streaks.

[`ARCHITECTURE.md`](ARCHITECTURE.md) explains each decision. [`AGENTS.md`](AGENTS.md) lists the
conventions every change follows.

## Quickstart

You need **Node.js 24** (the version in [`.nvmrc`](.nvmrc)), **pnpm 12** (`corepack enable`
installs the pinned version) and **Docker** for the local databases.

```bash
git clone https://github.com/Abhishek8229/Myllabus.git
cd Myllabus
cp .env.example .env       # PowerShell: Copy-Item .env.example .env
pnpm install
pnpm compose:up            # PostgreSQL 17 + pgvector on :5432, Valkey 8 on :6379
pnpm db:migrate:deploy
pnpm db:seed               # publish the offline flagship catalog
pnpm dev                   # web on http://localhost:3000, worker on :3001
```

The seed is safe to run again; it only adds what is missing. Browsing `/` and `/explore` works
right away. Signing in, generating a course and the tutor need the configuration below.

The official Deep Mastery catalog includes eight courses:

- **Advanced DSA A–Z (C++)**
- **System Design & Distributed Systems A–Z**
- **AI Engineering: RAG, Agents & MCP A–Z**
- **Modern Full-Stack Web Development A–Z**
- **Core CS Fundamentals & Tech Interview Mastery A–Z**
- **Cloud, DevOps & Kubernetes Engineering A–Z**
- **Context Engineering, LLM Evals & Production Observability A–Z**
- **Application Security & DevSecOps Engineering A–Z**

**Try it without any API keys.** Set `GENERATION_MODE=fixture` in `.env` (on both processes,
which share the file). Generation then uses deterministic model outputs and recorded provider
responses, always producing the same small PostgreSQL syllabus, so you can watch the whole
pipeline offline. Use a separate database for fixture mode; its cache keys and vectors differ
from live mode.

## Configuration

All configuration is environment variables; [`.env.example`](.env.example) documents every one.
Secrets belong in `.env` locally and in your platform's secret store in production.

### Sign-in

Myllabus uses **Continue with Google** only. Create an OAuth client of type "Web application" in
the Google Cloud console and register `{BETTER_AUTH_URL}/api/auth/callback/google` as a redirect
URI (`http://localhost:3000/api/auth/callback/google` locally).

```bash
BETTER_AUTH_SECRET=$(openssl rand -base64 32)
BETTER_AUTH_URL=http://localhost:3000
GOOGLE_OAUTH_CLIENT_ID=...
GOOGLE_OAUTH_CLIENT_SECRET=...
```

### Models (bring your own keys)

Pick a chat provider, a 1024-dimension embedding model, and give both a price. Live calls refuse
to run without a `MODEL_PRICES_JSON` entry, because every call is charged against
`LLM_DAILY_BUDGET_USD` and `LLM_JOB_BUDGET_USD`. Prices are USD per million input and output
tokens, keyed by `provider/model`.

OpenAI:

```bash
GENERATION_MODE=live
LLM_PROVIDER=openai
LLM_MODEL_FAST=gpt-4.1-mini
LLM_MODEL_SMART=gpt-4.1
OPENAI_API_KEY=sk-...
EMBEDDING_PROVIDER=openai
EMBEDDING_MODEL=text-embedding-3-small
MODEL_PRICES_JSON={"openai/gpt-4.1-mini":{"input":0.4,"output":1.6},"openai/gpt-4.1":{"input":2,"output":8},"openai/text-embedding-3-small":{"input":0.02,"output":0}}
```

Anthropic has no embedding API, so pair it with another embedding provider:

```bash
LLM_PROVIDER=anthropic
ANTHROPIC_API_KEY=...
EMBEDDING_PROVIDER=openai          # or google, bedrock, openai-compatible
```

A local model through Ollama or any OpenAI-compatible server, with zero prices:

```bash
LLM_PROVIDER=openai-compatible
EMBEDDING_PROVIDER=openai-compatible
OPENAI_COMPATIBLE_BASE_URL=http://localhost:11434/v1
LLM_MODEL_FAST=llama3.1
LLM_MODEL_SMART=llama3.1
EMBEDDING_MODEL=mxbai-embed-large  # 1024 dimensions
MODEL_PRICES_JSON={"openai-compatible/llama3.1":{"input":0,"output":0},"openai-compatible/mxbai-embed-large":{"input":0,"output":0}}
```

The model IDs and prices above are examples. Check your provider's current model names and
prices. Gemini uses `GOOGLE_GENERATIVE_AI_API_KEY`; Bedrock uses `AWS_REGION` with the AWS
credential chain or `AWS_BEARER_TOKEN_BEDROCK`.

### Sources

| Variable             | Needed for                         | Notes                                                                     |
| -------------------- | ---------------------------------- | ------------------------------------------------------------------------- |
| `YOUTUBE_API_KEY`    | video lessons                      | YouTube Data API v3; 10,000 quota units a day by default                  |
| `FIRECRAWL_API_KEYS` | web articles and web search        | comma-separated keys you are entitled to use; requests rotate across them |
| `JINA_API_KEY`       | optional                           | Jina Reader is the fallback when no Firecrawl key is available            |
| `GITHUB_TOKEN`       | GitHub READMEs                     | read-only public access; raises the limit to 5,000 requests an hour       |
| `OPENALEX_API_KEY`   | optional, OpenAlex abstracts       | works without a key; spend is capped by `OPENALEX_DAILY_BUDGET_USD`       |
| `STACKEXCHANGE_KEY`  | optional, Stack Exchange answers   | raises the daily request quota                                            |

DEV, arXiv and Wikipedia need no key. Without a YouTube key, discovery skips videos. Without
Firecrawl keys, web fetches fall back to Jina Reader at its free rate limit. Every provider has
per-minute and daily caps in `.env.example`, shared across processes through Redis.

### Check provider keys

Run `pnpm check:keys` with the local stores running, migrations applied, and the Prisma client
generated (`pnpm db:generate`). The command uses the credentials in `.env` when present and runs
live probes even in fixture mode. It checks OpenAI-compatible chat, Gemini embeddings, YouTube,
each Firecrawl key, GitHub, OpenAlex, Stack Exchange, DEV.to, arXiv, Wikipedia, and both stores.
Model probes use the existing model prices, budget and usage ledger. The output shows provider
status and available quota counts. Unset keys are skipped. Any failed probe or undocumented
variable in `.env` produces a nonzero exit code.

### Limits and personalization

Free accounts receive 2 lifetime course credits and 3 lifetime tutor messages. One credit starts
one new course build. The Starter and Builder packs add permanent balances through Razorpay or
through `PROMO_CODE_TESTER` and `PROMO_CODE_RECRUITER`. `PROMO_CODE_DEVELOPER` grants Unlimited
learner access. Configure private values for these variables on a hosted instance.

To enable Razorpay checkout, set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and
`RAZORPAY_CURRENCY=INR`. If you set `NEXT_PUBLIC_RAZORPAY_KEY_ID`, use the same Key ID.
In the Razorpay Dashboard, enable automatic capture and subscribe to `payment.captured` at
`https://<your-host>/api/webhooks/razorpay` using the same secret as
`RAZORPAY_WEBHOOK_SECRET`. Use Test Mode keys and webhook settings when testing checkout.

Per-user and per-IP rate limits (`LIMIT_*`), the 15-second minimum progress screen
(`THEATER_MIN_MS`) and the similarity thresholds (`SEMANTIC_CACHE_MAX_DISTANCE`,
`PRIOR_KNOWLEDGE_SKIP_MAX_DISTANCE`) have working defaults. Distances depend on the embedding
model, so tune the thresholds when you change it; `pnpm evals --live` prints a threshold sweep.

## Self-hosting

A deployment is two processes and two backing services:

| Component       | Requirement                                                                             |
| --------------- | --------------------------------------------------------------------------------------- |
| `web`           | Next.js standalone server, listens on `PORT` (default 3000)                             |
| `worker`        | BullMQ worker, serves `/health` and `/ready` on `PORT` or `WORKER_PORT`                 |
| PostgreSQL      | version 17 with pgvector 0.8 or newer; the migration role can `CREATE EXTENSION vector` |
| Valkey or Redis | Valkey 8 or Redis 7.2+, with `maxmemory-policy noeviction`                              |

On one host, run the data stores with the included Compose file (`pnpm compose:up`) or point
`DATABASE_URL` and `REDIS_URL` at managed services. Then build and start the processes:

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm db:migrate:deploy                       # every release, before starting the new version
pnpm db:seed                                 # optional, first install only
pnpm --filter @myllabus/worker start         # start the worker first
pnpm --filter @myllabus/web start
```

Both start commands read the repository's `.env` when it exists; otherwise set the variables in
the environment. Put the web app behind a reverse proxy that terminates TLS (Caddy, nginx or
your platform's edge), set `APP_URL` and `BETTER_AUTH_URL` to the public origin, and set
`CLIENT_IP_HEADER` and `TRUSTED_PROXY_COUNT` to match the proxy so per-IP limits see real client
addresses. Only the web app needs to be public.

Checks for your load balancer or process manager:

- `GET /api/health` on the web app is liveness and never touches the database.
- `GET /api/ready` checks PostgreSQL and Redis.
- `GET /health` and `GET /ready` do the same on the worker.

Scaling: the web app is stateless and scales horizontally. Workers also scale horizontally, but
Firecrawl throughput is capped by the shared limits in Redis, not by the number of workers. Give
the worker up to 120 seconds to drain on `SIGTERM`.

Not yet in the repository: Dockerfiles for the two processes and a production Compose file.
[ARCHITECTURE.md section 11](ARCHITECTURE.md#11-deployment) describes the target images, the
release order and platform notes (Railway, Render, Fly.io, Vercel), and section 12 documents an
AWS reference setup.

## Development

| Command                               | What it does                                                                              |
| ------------------------------------- | ----------------------------------------------------------------------------------------- |
| `pnpm dev`                            | Web and worker with reload                                                                |
| `pnpm typecheck`                      | TypeScript across the workspace                                                           |
| `pnpm lint`                           | ESLint, including package boundary rules                                                  |
| `pnpm format` / `pnpm format:check`   | Format with Prettier, or check formatting as CI does                                      |
| `pnpm test`                           | Unit tests                                                                                |
| `pnpm test:int`                       | Integration tests on throwaway PostgreSQL + pgvector and Valkey containers (needs Docker) |
| `pnpm evals`                          | Offline quality evals: prerequisite graphs, attribution, skip precision, quiz grounding   |
| `pnpm check:keys`                     | Live probes of every configured provider key and both data stores                         |
| `pnpm db:seed`                        | Idempotent offline flagship catalog                                                       |
| `pnpm db:migrate:new --name <change>` | Create a migration to review before applying                                              |

Each workspace has its own README:

```text
apps/web          Next.js app: pages, Route Handlers, Server Actions        apps/web/README.md
apps/worker       BullMQ processors for the build pipeline                  apps/worker/README.md
packages/core     use cases: intake, builds, courses, forks, progress       packages/core/README.md
packages/ai       model gateway, prompts, schemas, budgets                  packages/ai/README.md
packages/ingest   source adapters, URL normalization, Firecrawl key pool    packages/ingest/README.md
packages/db       Prisma client and the raw SQL for vectors                 packages/db/README.md
packages/queue    queues, rate limits, provider caps, Redis helpers         packages/queue/README.md
packages/config   Zod environment schema; the only reader of process.env    packages/config/README.md
prisma            schema, migrations, seed and the flagship catalog         prisma/README.md
evals             quality harness with multi-domain fixtures                evals/README.md
```

## Documentation

| Document | What it covers |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Design decisions, data flows, data model, deployment and the AWS reference |
| [AGENTS.md](AGENTS.md) | Conventions and constraints for every change, for humans and AI coding agents |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Workflow, tests, commits and pull requests |
| [CHANGELOG.md](CHANGELOG.md) | Notable changes |
| [SECURITY.md](SECURITY.md) | How to report a vulnerability and what is in scope |
| [SUPPORT.md](SUPPORT.md) | Where to ask questions and report problems |
| [GOVERNANCE.md](GOVERNANCE.md) | Roles and how decisions are made |
| [ACCESSIBILITY.md](ACCESSIBILITY.md) | Accessibility goals, known gaps and how to report a barrier |
| [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) | Licenses of bundled third-party material |

## Contributing

Contributions are welcome, from bug reports and course content fixes to code. Read
[CONTRIBUTING.md](CONTRIBUTING.md) for the workflow and [AGENTS.md](AGENTS.md) for the rules every
change follows. Good places to start are issues labeled
[`good first issue`](https://github.com/Abhishek8229/Myllabus/labels/good%20first%20issue) and
[`help wanted`](https://github.com/Abhishek8229/Myllabus/labels/help%20wanted). Questions go to
[Discussions](https://github.com/Abhishek8229/Myllabus/discussions); [SUPPORT.md](SUPPORT.md) lists
every channel.

Everyone who takes part agrees to follow the [code of conduct](CODE_OF_CONDUCT.md).

## Security

Please do not open a public issue for a vulnerability. Report it privately as described in
[SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © 2026 Abhishek Kumar Tiwari. Lessons record their sources, authors and license
information, and the rights to each source stay with its author. Bundled third-party material is
listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
