# @myllabus/queue

Shared Redis and BullMQ code for the worker, `packages/core` and the model gateway in
`packages/ai`. It defines the queue names and job payload schemas, creates queues and Redis
clients, and runs the Lua scripts behind learner rate limits, the Firecrawl key pool and the
shared provider caps.

## Responsibilities

- Name the nine BullMQ queues once, in `src/names.ts`.
- Validate job payloads with Zod and enqueue course builds with stable job IDs.
- Own the shared `ioredis` client and the connection BullMQ workers use.
- Admit or refuse learner actions with rolling Redis windows per IP, per user and per minute.
- Enforce the shared provider caps and the Firecrawl key pool windows, and record each
  provider's state for the fallback banner.

## Layout

```text
packages/queue/
├── src/
│   ├── index.ts                    # Redis client, maintenance queue, counter, re-exports
│   ├── names.ts                    # queue names
│   ├── generation.ts               # payload schemas, job options, producers, read-through cache
│   ├── access-limits.ts            # admit() and RateLimited: learner and IP rate limits
│   ├── limits.ts                   # Firecrawl key-pool leases and unit counters
│   ├── provider-caps.ts            # shared provider caps, 429 backoff and provider state
│   ├── limits.test.ts              # unit test for Firecrawl lease release
│   └── provider-caps.int.test.ts   # caps against a real Valkey
├── package.json
└── tsconfig.json
```

## Public API

The package has one entry point, `@myllabus/queue` (`src/index.ts`).

| Area | Exports |
| --- | --- |
| Redis | `getRedis`, `pingRedis`, `closeRedis`, `workerConnection`, `incrementWithExpiry`, `cachedValue` |
| Queues | `queueNames`, `QueueName`, `queueFor`, `options`, `createMaintenanceQueue`, `closeQueues` |
| Payloads and producers | `generationPayload`, `stagePayload`, `generationJobId`, `enqueueGeneration` |
| Learner limits | `admit`, `RateLimited` |
| Firecrawl key pool | `acquireFirecrawl`, `releaseFirecrawl`, `takeUnits` |
| Provider caps | `acquireProvider`, `recordProviderUsage`, `markProviderExhausted`, `backoffProvider`, `reportProviderError`, `reportProviderSuccess`, `providerStates`, `providerRemaining`, `capKey`, `msUntilMidnight`, `ProviderCapExceeded`, `ProviderState` |

- `getRedis()` creates one client per process with lazy connect, 2-second connect and command
  timeouts and one retry per request. BullMQ workers use `workerConnection()`, a separate client
  with `maxRetriesPerRequest: null`. The worker publishes build progress on
  `progress:<generationJobId>` through `getRedis()`, and `watchRequest` in `@myllabus/core`
  subscribes with a duplicate of it.
- `generationPayload` is `{ generationId }` (a UUID). `stagePayload` adds an `itemId` of 1 to 100
  letters, digits, `_` or `-`.
- `enqueueGeneration(generationId, session)` adds a `course-generate` job with the ID
  `course-generate-<generationId>`, plus `-s<session>` from session 2 on.
- `options` holds the default job options: 5 attempts, exponential backoff from 1 second with 0.5
  jitter, `removeOnComplete` after 1 day or 10,000 jobs and `removeOnFail` after 7 days or 5,000.
- `admit(action, actor, ip)` covers `gen`, `read`, `fork`, `tutor`, `artifact`, `edit` and
  `screen`. One Lua script checks a daily window per hashed IP, a daily window per user where the
  action has one, and a per-minute window for tutor messages, input checks and signed-out reads.
  It charges all of them or none, and throws `RateLimited` with a retry time in seconds.
- `acquireProvider(provider, usage)` checks and charges every window of a provider in one Lua
  script: rolling minute and hour windows, daily counters keyed by the UTC or Pacific day, a
  concurrency lease (30-second TTL, renewed every 10 seconds) and the provider's 429 backoff. It
  waits out short windows for up to `PROVIDER_WAIT_MS`. At a spent daily cap it writes
  `cap:<provider>:state` and throws `ProviderCapExceeded` with `daily: true`. On success it returns
  a function that releases the lease.
- `recordProviderUsage` adds usage known only after a response, such as OpenAlex spend.
- `acquireFirecrawl` picks the least recently used active key that fits the global and per-key
  windows. It returns `"fallback"` when no key is active, `"exhausted"` when the daily credits are
  spent and `"busy"` when a window is full. `releaseFirecrawl` frees the lease, disables a key on
  401, marks it exhausted on 402 and cools it down on 429.

## Rules that apply here

- This package depends only on `@myllabus/config`. `apps/web` may use producers only, and
  `packages/ai` only the shared provider caps. See
  [AGENTS.md section 3](../../AGENTS.md#3-repository-layout).
- Queue names are kebab-case and defined once in `src/names.ts`.
- Payloads carry IDs only, stay under 2 KB and pass the same Zod schema in producer and consumer.
  Payload schemas change only by adding optional fields.
- Job IDs never contain colons, which BullMQ reserves. Running a job twice never duplicates rows.
- `removeOnComplete` and `removeOnFail` always have age and count limits, because Redis runs with
  `maxmemory-policy noeviction`.
- Recurring work uses Job Schedulers; BullMQ 6 removed the `repeat` API. See
  [AGENTS.md section 7](../../AGENTS.md#7-queue-and-worker-rules).
- Firecrawl is called only through `FirecrawlPool`, which the worker backs with
  `acquireFirecrawl` and `releaseFirecrawl`. Every other provider call passes `acquireProvider`,
  and adapters never count quota themselves. See
  [AGENTS.md section 9](../../AGENTS.md#9-ingestion-rules).

## Tests

- `src/limits.test.ts` is a unit test (`pnpm test`): a 401 disables a Firecrawl key.
- `src/provider-caps.int.test.ts` runs with `pnpm test:int` on its own Valkey logical database. It
  covers per-minute caps shared by every caller, concurrency leases and in-process waiting,
  weighted embedding tokens, daily hard stops and the exhausted state, YouTube's Pacific-day
  counters, short LLM leases, OpenAlex spend recorded after the response, shared 429 backoff, and
  Firecrawl's 3 concurrent calls, 16 a minute at 8 per key and its daily credits.

## Related docs

- [ARCHITECTURE.md section 5.3](../../ARCHITECTURE.md#53-ingestion-queue-and-firecrawl-key-rotation)
- [ARCHITECTURE.md section 7: Rate limiting](../../ARCHITECTURE.md#7-rate-limiting)
- [AGENTS.md section 7: Queue and worker rules](../../AGENTS.md#7-queue-and-worker-rules)
- [AGENTS.md section 10: Cost guardrails](../../AGENTS.md#10-model-and-api-cost-guardrails)
