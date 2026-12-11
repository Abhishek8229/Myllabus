# Myllabus

**Free courses. Built around you.**

Myllabus is an open-source course generator. Type a topic, say what you already know, and it
builds a course only from real sources: YouTube videos, web articles and GitHub READMEs, each one
fetched and verified before a learner sees it. It then adapts the course to each learner,
skipping what they already know, and adds a quiz grounded in the source and a tutor that answers
from the lesson.

- **No invented links.** Models choose among candidates returned by provider APIs; they never
  write a URL. Every quiz answer quotes its source.
- **Cache first.** Ten people asking for "Rust basics" share one generated course. Cache hits
  cost almost nothing.
- **Bring your own keys.** OpenAI, Anthropic, Gemini, Bedrock or any OpenAI-compatible server,
  including a local Ollama. Budgets are enforced on every call.
- **Self-hostable.** Two Node.js processes, PostgreSQL with pgvector, and a Redis-compatible
  server. No hosted backend services.

Status: pre-alpha. The learner flows, generation pipeline, forks, quizzes, progress and streaks
work end to end; practice-link discovery and production container images are not built yet.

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
  worker --> sources[YouTube Data API<br/>GitHub REST<br/>Firecrawl / Jina]
  web --> google[Google OAuth]
```

1. **Intake.** The web app normalizes the topic and level, then looks for an existing course:
   exact cache key, then vector similarity, then a generation already running. Only a miss
   queues a new generation.
2. **Generation.** The worker plans a prerequisite graph, searches YouTube, GitHub and the web
   for each module, fetches and verifies every candidate under shared rate limits, removes
   duplicates, lets the model rank candidates by ID, and publishes the course in one transaction.
3. **Personalization.** "What have you learned so far?" is split into statements and matched
   against lesson embeddings; matching lessons start as skipped, and the learner can undo that.
4. **Study.** A roadmap of the skill tree, a split-screen study room with the source, a quiz
   graded on the server, a rate-limited tutor, progress and streaks.

[`ARCHITECTURE.md`](ARCHITECTURE.md) explains each decision. [`AGENTS.md`](AGENTS.md) lists the
conventions every change follows.

## Quickstart

You need **Node.js 24**, **pnpm 12** (`corepack enable` installs the pinned version) and
**Docker** for the local databases.

```bash
git clone https://github.com/Abhishek8229/Myllabus.git
cd Myllabus
cp .env.example .env
pnpm install
pnpm compose:up            # PostgreSQL 17 + pgvector on :5432, Valkey 8 on :6379
pnpm db:migrate:deploy
pnpm db:seed               # publish the offline flagship catalog
pnpm dev                   # web on http://localhost:3000, worker on :3001
```

The seed is safe to run again; it only adds what is missing. Browsing `/` and `/explore` works
right away. Signing in, generating a course and the tutor need the configuration below.

The official Deep Mastery catalog includes six courses.

- **Advanced DSA A–Z (C++)**
- **System Design & Distributed Systems A–Z**
- **AI Engineering: RAG, Agents & MCP A–Z**
- **Modern Full-Stack Web Development A–Z**
- **Core CS Fundamentals & Tech Interview Mastery A–Z**
- **Cloud, DevOps & Kubernetes Engineering A–Z**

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

| Variable             | Needed for                  | Notes                                                                     |
| -------------------- | --------------------------- | ------------------------------------------------------------------------- |
| `YOUTUBE_API_KEY`    | video lessons               | YouTube Data API v3; 10,000 quota units a day by default                  |
| `FIRECRAWL_API_KEYS` | web articles and web search | comma-separated keys you are entitled to use; requests rotate across them |
| `JINA_API_KEY`       | optional                    | Jina Reader is the fallback when no Firecrawl key is available            |
| `GITHUB_TOKEN`       | GitHub READMEs              | read-only public access; raises the limit to 5,000 requests an hour       |

Without a YouTube key, discovery skips videos. Without Firecrawl keys, web fetches fall back to
Jina Reader at its free rate limit.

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
one new course build. The Starter and Builder packs add permanent balances through Razorpay or through
`PROMO_CODE_TESTER` and `PROMO_CODE_RECRUITER`. `PROMO_CODE_DEVELOPER` grants Unlimited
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
| `pnpm test`                           | Unit tests                                                                                |
| `pnpm test:int`                       | Integration tests on throwaway PostgreSQL + pgvector and Valkey containers (needs Docker) |
| `pnpm evals`                          | Offline quality evals: prerequisite graphs, attribution, skip precision, quiz grounding   |
| `pnpm db:seed`                        | Idempotent offline flagship catalog                                                       |
| `pnpm db:migrate:new --name <change>` | Create a migration to review before applying                                              |

```text
apps/web        Next.js app: pages, Route Handlers, Server Actions
apps/worker     BullMQ processors for the generation pipeline
packages/core   use cases: intake, courses, forks, progress, personalization
packages/ai     model gateway, prompts, schemas, budgets
packages/ingest source adapters, URL normalization, Firecrawl key pool
packages/db     Prisma client and the raw SQL for vectors
packages/queue  queues, rate limits, Redis helpers
prisma          schema, migrations, seed
evals           quality harness with multi-domain fixtures
```

## Contributing

Contributions are welcome. Read [`CONTRIBUTING.md`](CONTRIBUTING.md) for the workflow and
[`AGENTS.md`](AGENTS.md) for the rules every change follows.

## License

[MIT](LICENSE) © 2026 Abhishek Kumar Tiwari. Flagship lessons record their sources, authors,
and license information.
