# @myllabus/ingest

`@myllabus/ingest` holds the source adapters of Myllabus. It discovers candidates through provider
APIs (YouTube Data API, GitHub REST, Firecrawl or Jina Reader, DEV, Stack Exchange, OpenAlex, arXiv
and MediaWiki) and fetches each candidate into a verified, attributed document.

## Responsibilities

- Search each provider and return `Candidate` records whose URLs come from the provider response.
- Fetch a candidate, check it against the provider's own record, and return a `Document` with
  text, author, license, reading minutes and content completeness.
- Send every Firecrawl search and scrape through `FirecrawlPool`, with Jina Reader as the fallback.
- Run every other provider call inside the `ProviderGuard` that the caller passes in.
- Normalize URLs (http upgraded to https, no fragment, no `utm_*`, `fbclid` or `gclid`
  parameters, sorted query) and bound direct HTTP requests (timeout, body size, no redirects).
- Provide recorded-shape offline responses (`fixtureTransport`) for fixture mode and tests.

## Layout

```text
src/
├── index.ts                  # entry: re-exports the modules below
├── document.ts               # Candidate and Document schemas, normalizeUrl, request, errors
├── providers.ts              # Sources: search and fetch dispatch by provider and candidate type
├── reference.ts              # shared helpers for the reference APIs (caps, URL checks, text)
├── fixture-transport.ts      # recorded-shape offline responses for GENERATION_MODE=fixture
├── firecrawl-pool/pool.ts    # FirecrawlPool: key leases, rotation and Jina Reader fallback
├── firecrawl-pool/web.ts     # web search and article scrape through the pool
├── youtube/adapter.ts        # one search.list plus one bulk videos.list check, transcripts
├── transcript/builtin.ts     # built-in best-effort transcript extractor
├── github/adapter.ts         # repository search, metadata and raw README
├── dev/adapter.ts            # DEV articles by tag
├── stackexchange/adapter.ts  # accepted answers on the routed Stack Exchange site
├── openalex/adapter.ts       # OpenAlex work abstracts
├── arxiv/adapter.ts          # arXiv abstracts from the export API
└── wikipedia/adapter.ts      # English Wikipedia extracts through the MediaWiki API
```

## Public API

The `exports` map in `package.json` has one entry point, `@myllabus/ingest` (`src/index.ts`):

- `Sources`, built from the generation config, a `ProviderGuard` and an optional HTTP transport.
  `search(provider, query, scope)` takes one of `searchProviders` (`YOUTUBE_SEARCH`,
  `GITHUB_SEARCH`, `FIRECRAWL_SEARCH`, `DEV_SEARCH`, `STACKEXCHANGE_SEARCH`, `OPENALEX_SEARCH`,
  `ARXIV_SEARCH`, `WIKIPEDIA_SEARCH`) and returns candidates. `fetch(candidate)` returns a
  `Document`.
- `FirecrawlPool`, the `ProviderGuard` interface and `FirecrawlUnavailable`.
- From `document.ts`: `candidateSchema`, `documentSchema`, the `Candidate` and `Document` types,
  `normalizeUrl`, `contentIdentity`, `digest`, `repoName`, `request`, `ProviderError`,
  `ProviderBusy` and `ProviderExhausted`.
- `ReferenceUnavailable` and `fixtureTransport`.

The worker is the main caller (`apps/worker/src/processors/sources.ts`): it implements
`ProviderGuard` with the Redis caps from `@myllabus/queue` and checks `search_cache` and
`url_cache` around `Sources`. `prisma/seed` and `evals` use `normalizeUrl` and `repoName`.

## Rules that apply here

- `apps/web` never imports this package; all source fetching happens in the worker. Ingest
  may import `@myllabus/config` and, for `url_cache` and `search_cache` only, `@myllabus/db`.
  Today its only internal dependency is `@myllabus/config`
  ([AGENTS.md section 3](../../AGENTS.md#3-repository-layout)).
- No invented links: every candidate URL comes from a provider API response and passes
  `normalizeUrl`, and the reference adapters also match it to the provider's host and path. Each
  fetch checks the candidate against the provider's own record before it returns a document
  ([AGENTS.md section 1](../../AGENTS.md#1-product-invariants)).
- Firecrawl is called only through `FirecrawlPool`. It rotates keys on 401, 402 and 429 and falls
  back to Jina Reader when no key is active, today's `FIRECRAWL_DAILY_CREDITS` are spent, or a
  scrape gets HTTP 403. Keys reach the guard only as `sha256(key).slice(0, 8)`
  ([AGENTS.md section 9](../../AGENTS.md#9-ingestion-rules)).
- Other provider calls go through `ProviderGuard.capped`, and the transcript extractor uses
  `ProviderGuard.units` for `TRANSCRIPT_RPM`; adapters never count quota themselves. A spent
  daily cap surfaces as `ProviderExhausted` (skip the source) and a full short window as
  `ProviderBusy` (wait).
- YouTube keeps only embeddable, public, processed videos of 3 to 60 minutes that are not live,
  not `#shorts` and do not report fewer than `YOUTUBE_MIN_VIEWS` views. Without a transcript the
  document is `METADATA_ONLY`, never a made-up transcript.
- GitHub reads the README with the raw media type and records the SPDX license and the
  `archived` flag; archived repositories are dropped.
- `normalizeUrl` accepts only http or https (upgraded to https) without credentials or an
  explicit port, and rejects single-label, `.local` and `.localhost` hosts and non-unicast IP
  literals. `request` refuses redirects, times out after 10 seconds and stops at 5 MB. Any new
  direct fetch must meet the full SSRF guard rule in AGENTS.md section 9.
- Every third-party response is parsed with Zod before use
  ([AGENTS.md section 4](../../AGENTS.md#4-typescript-rules)).

## Tests

Unit tests are `*.test.ts` files next to the code: `providers.test.ts`, `reference.test.ts`,
`firecrawl-pool/pool.test.ts` and `youtube/adapter.test.ts`. They stub the HTTP transport (or
`fetch`) and the `ProviderGuard`, so they call no provider. This package has no `*.int.test.ts`
files. The worker's integration tests cover ingestion end to end, for example
`apps/worker/test/firecrawl-fallback.int.test.ts` and `reference-sources.int.test.ts`. Run both
suites from the repository root:

```bash
pnpm test                 # unit tests; `pnpm test packages/ingest` runs only this package
pnpm test:int             # integration tests; needs Docker for Testcontainers
```

[AGENTS.md section 12](../../AGENTS.md#12-testing-rules) sets a coverage target of at least 85%
of lines in `packages/ingest`.

## Related docs

- [ARCHITECTURE.md section 5.2: Generation pipeline](../../ARCHITECTURE.md#52-generation-pipeline)
- [ARCHITECTURE.md section 5.3: Ingestion queue and Firecrawl key rotation](../../ARCHITECTURE.md#53-ingestion-queue-and-firecrawl-key-rotation)
- [ARCHITECTURE.md section 7: Rate limiting](../../ARCHITECTURE.md#7-rate-limiting)
- [ARCHITECTURE.md section 8: Caching layers](../../ARCHITECTURE.md#8-caching-layers)
- [ARCHITECTURE.md section 10: Security model](../../ARCHITECTURE.md#10-security-model)
- [AGENTS.md](../../AGENTS.md) and [CONTRIBUTING.md](../../CONTRIBUTING.md)
