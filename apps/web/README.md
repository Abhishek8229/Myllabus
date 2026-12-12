# @myllabus/web

The Next.js 16 App Router app that serves every Myllabus page and the HTTP API. It reads and writes
data only through `@myllabus/core` and leaves source discovery and ingestion to the worker.

## Responsibilities

- Pages: the landing page, the course library (`/explore`), intake (`/new`), the progress screen
  (`/requests/[id]`), the roadmap (`/c/[id]/[slug]`), the study room (`/c/[id]/learn/[lessonId]`),
  the learner dashboard (`/me`), settings, sign-in and the legal pages.
- Route Handlers in `src/app/api/` for the public course library, intake, progress polling and
  SSE, the fallback banner, long-course builds, lessons, notes, quizzes, progress, forks, upvotes,
  balances and promo codes, Razorpay billing, the input guard, the tutor stream, Better Auth, and
  the `/api/health` and `/api/ready` checks.
- Server Actions for Fork & Improve and course edits (`src/features/forks/actions.ts`).
- Security headers on every request from `src/proxy.ts`: a nonce-based CSP whose `frame-src`
  allows only the YouTube privacy-enhanced host and the Razorpay hosts, `X-Content-Type-Options`,
  `Referrer-Policy`, `Permissions-Policy`, and HSTS on https requests.
- Sanitized Markdown in `src/components/markdown.tsx`. Raw HTML is skipped, and in AI-written text
  a link whose href is not in the lesson's verified set renders as plain text.
- Markdown and ICS course exports, built in the browser by `src/features/roadmap/export.ts` until
  the planned export routes ship.

## Layout

```text
apps/web/
├── next.config.ts            # output: "standalone"; transpiles the workspace packages
├── scripts/copy-static.mjs   # copies .next/static into the standalone build after next build
└── src/
    ├── proxy.ts              # Next.js 16 request proxy: CSP and security headers
    ├── app/
    │   ├── (marketing)/      # landing page at /
    │   ├── (app)/            # explore, new, requests/[id], c/[id], me, settings
    │   ├── (auth)/           # login, signup, welcome
    │   ├── (legal)/          # privacy, terms
    │   └── api/              # Route Handlers, one route.ts per endpoint
    ├── features/<name>/      # feature UI and server helpers (intake, progress, roadmap, study)
    ├── components/           # UI primitives, icons and the sanitized Markdown renderer
    └── lib/                  # shared helpers: API response schemas, errors, course paths, filters
```

Client components end in `.client.tsx`. Server-only helpers such as `features/auth/session.ts` and
`features/courses/load-course.ts` call `@myllabus/core` directly.

## Running it

From the repository root, with `.env` in place, the local stores up (`pnpm compose:up`) and
migrations applied (`pnpm db:migrate:deploy`):

```bash
pnpm dev                              # web on http://localhost:3000, worker on :3001
pnpm build                            # next build, then scripts/copy-static.mjs
pnpm --filter @myllabus/web start     # runs .next/standalone/apps/web/server.js
```

- `pnpm dev` loads the repository's `.env` through `@myllabus/config/local-env` and runs
  `next dev --hostname 0.0.0.0`. The server listens on `PORT`, which `.env.example` sets to 3000.
- `start` reads `../../.env` when it exists; otherwise set the variables in the environment.
- Turbo does not cache the web build, because the standalone bundle contains pnpm symlinks that
  exceed Turbo's archive link limits on Windows.
- `pnpm --filter @myllabus/web typecheck` runs `next typegen` and then `tsc --noEmit`.
- `GET /api/health` is liveness and never touches the database. `GET /api/ready` checks
  PostgreSQL and Redis and answers 503 when either is unavailable.

Sign-in needs the Google OAuth and Better Auth variables described in the root
[README](../../README.md#sign-in).

## Rules that apply here

- The web app may import `core`, `queue` (producers only), `db` (types only), `ai` (tutor
  streaming only) and `config`, and never `@myllabus/ingest`. Today it imports only
  `@myllabus/core` (including `core/auth` and `core/billing`) and `@myllabus/config`. See
  [AGENTS.md section 3](../../AGENTS.md#3-repository-layout).
- Use Server Components by default and `"use client"` only where interaction needs it. No Prisma
  calls in components or actions. See [AGENTS.md section 6](../../AGENTS.md#6-nextjs-rules).
- A Server Action parses its input with Zod, checks the session, checks the rate limit, calls one
  `packages/core` use case and returns a serializable `Result`. Authorization lives in core, not in
  the UI. See [AGENTS.md section 11](../../AGENTS.md#11-security-rules).
- Pass the lesson's verified links as `allowedLinks` when rendering AI-generated Markdown. Outbound
  links use `rel="noopener noreferrer nofollow"`, and YouTube embeds use
  `https://www.youtube-nocookie.com/embed/{id}` only.
- The progress screen never reveals a course before the server-set `min_reveal_at`. The client
  never computes that timestamp. See [AGENTS.md section 1](../../AGENTS.md#1-product-invariants).
- SSE and tutor streams send a heartbeat comment every 15 seconds. When the progress screen's SSE
  stream errors or is closed, the client polls `GET /api/requests/[id]` every 2 seconds instead
  of reopening it. See [AGENTS.md section 6](../../AGENTS.md#6-nextjs-rules).
- Read configuration only through `@myllabus/config`, and never prefix a secret with
  `NEXT_PUBLIC_`. See [AGENTS.md section 3](../../AGENTS.md#3-repository-layout) and
  [section 11](../../AGENTS.md#11-security-rules).

## Tests

- Unit tests sit next to the code as `*.test.ts` and `*.test.tsx`. Component tests that need a DOM
  declare `// @vitest-environment happy-dom`. Run them from the repository root with `pnpm test`.
- The web app has no integration tests of its own. The critical-path tests in
  [`apps/worker/test/`](../worker/test) import the Route Handlers from `src/app/api/` and call them
  with real Better Auth session cookies. Run them from the root with `pnpm test:int`, which needs
  Docker for the Testcontainers stores unless `TEST_DATABASE_URL` and `TEST_REDIS_URL` are set.

## Related docs

- [ARCHITECTURE.md section 5.1: Intake, cache lookup and the progress screen](../../ARCHITECTURE.md#51-intake-cache-lookup-and-the-progress-screen)
- [ARCHITECTURE.md section 5.4: Study room](../../ARCHITECTURE.md#54-study-room)
- [ARCHITECTURE.md section 5.9: Fallback banner and build queue](../../ARCHITECTURE.md#59-fallback-banner-and-build-queue)
- [ARCHITECTURE.md section 10: Security model](../../ARCHITECTURE.md#10-security-model)
- [ARCHITECTURE.md section 11: Deployment](../../ARCHITECTURE.md#11-deployment)
- [ARCHITECTURE.md section 14: Local development](../../ARCHITECTURE.md#14-local-development)
- [AGENTS.md](../../AGENTS.md) and [CONTRIBUTING.md](../../CONTRIBUTING.md)
