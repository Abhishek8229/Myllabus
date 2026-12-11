# @myllabus/config

The environment schema for the monorepo. It is the only code that reads `process.env`: each
accessor parses the variables it needs with Zod when it is called and returns typed values.

## Responsibilities

- Parse and validate environment variables with Zod, applying defaults where a variable is
  optional.
- Group the settings by concern: runtime, database and Redis URLs, Google sign-in, generation and
  provider caps, learner limits, promo codes, Razorpay billing and the fallback banner.
- Describe the shared provider caps (`cappedProviders`, `providerCap`) that `@myllabus/queue`
  enforces.
- Tag and classify infrastructure errors for build diagnostics without exposing driver messages
  (`withDependency`, `infrastructureFailure`).
- Load the repository's `.env` for local processes, check keys, and locate shared test stores.

## Layout

```text
packages/config/
├── src/
│   ├── index.ts           # runtime, DATABASE_URL, REDIS_URL, Google sign-in; re-exports
│   ├── generation.ts      # generationConfig(): models, keys, budgets, provider rates, builds
│   ├── provider-caps.ts   # capped providers, cap windows and service labels
│   ├── build-failure.ts   # build diagnostics schemas, withDependency, infrastructureFailure
│   ├── access.ts          # accessConfig(): learner and IP limits, CLIENT_IP_HEADER
│   ├── promos.ts          # promoConfig(), lifetime packs, promo code pattern
│   ├── billing.ts         # Razorpay checkout settings and webhook secret
│   ├── fallback.ts        # fallbackConfig(): PROMO_CODES and builder contact links
│   ├── local-env.mjs      # side effect: loads the root .env when it exists
│   ├── key-check.ts       # loadKeyCheckConfig() for pnpm check:keys
│   ├── testing.ts         # getIntegrationStores() for the integration harness
│   └── *.test.ts          # unit tests
├── package.json
└── tsconfig.json
```

## Public API

| Entry point | Exposes |
| --- | --- |
| `@myllabus/config` | `getRuntimeConfig`, `getDatabaseUrl`, `getOptionalDatabaseUrl`, `getRedisUrl`, `getOptionalRedisUrl`, `getGoogleAuthConfig`, `generationConfig`, `courseLessonLimit`, `accessConfig`, `promoConfig`, `razorpayCheckoutConfig`, `razorpayWebhookSecret`, `fallbackConfig`, constants such as `lifetimePacks` and `llmCallTimeoutMs`, the provider cap and build diagnostic helpers, and their types |
| `@myllabus/config/local-env` | A side-effect import that loads the root `.env` with `process.loadEnvFile` when the file exists |
| `@myllabus/config/key-check` | `loadKeyCheckConfig()`, used by `scripts/check-keys.ts` (`pnpm check:keys`) |
| `@myllabus/config/testing` | `getIntegrationStores()`, used by the integration harness in `test/` |

- `getGoogleAuthConfig()` returns `undefined` until `GOOGLE_OAUTH_CLIENT_ID`,
  `GOOGLE_OAUTH_CLIENT_SECRET` and `BETTER_AUTH_SECRET` are all set, and rejects a secret shorter
  than 32 characters. The base URL is the origin of `BETTER_AUTH_URL`, or of `APP_URL`.
- `getOptionalDatabaseUrl()` lets `prisma.config.ts` run without `DATABASE_URL`.
- The `pnpm dev` scripts of `apps/web` and `apps/worker` pass `local-env` to `node --import`;
  `prisma/seed.ts` and the evals runner import it directly.
- `loadKeyCheckConfig()` copies the values in the root `.env` over the shell environment, counts
  names that `.env.example` does not document, and returns `generationConfig()`.
- `getIntegrationStores()` reads `TEST_DATABASE_URL` and `TEST_REDIS_URL`. It returns `undefined`
  when neither is set, so the harness starts Testcontainers, and throws when only one is set.

## Rules that apply here

- Only this package reads `process.env`. The ESLint config bans `process.env` in every
  `apps/*/src` and `packages/*/src` file outside `packages/config`. See
  [AGENTS.md section 3](../../AGENTS.md#3-repository-layout).
- This package imports no other workspace package.
- Configuration comes only from environment variables, so the same image runs on every platform.
  Application code never reads platform-specific variables such as `RAILWAY_*`, `RENDER_*`,
  `FLY_*` or `VERCEL_*`. See [AGENTS.md section 2](../../AGENTS.md#portability-rules).
- Every external credential comes from the environment. No key is hardcoded, logged, stored in the
  database or sent to the browser, and no secret takes the `NEXT_PUBLIC_` prefix. See
  [AGENTS.md section 11](../../AGENTS.md#11-security-rules).
- Environment values pass a Zod schema before use. See
  [AGENTS.md section 4](../../AGENTS.md#4-typescript-rules).
- A new environment variable goes into `.env.example` and into a schema here in the same change.
  See [AGENTS.md section 13](../../AGENTS.md#13-definition-of-done).

## Tests

Unit tests run with `pnpm test` from the repository root:

- `google-auth-config.test.ts`: the default OAuth origin, `BETTER_AUTH_URL` and the 32-character
  secret minimum.
- `promos.test.ts`: `.env.example` ships no usable promo code, runtime codes are kept in every
  environment including production, and empty variables disable every pack.
- `provider-caps.test.ts`: cap defaults match the documented per-minute and 24-hour caps,
  overrides apply, a Firecrawl ceiling above 16 is rejected, and quiz generation stays paused
  unless it is switched on.

## Related docs

- [`.env.example`](../../.env.example): the documented environment variables
- [ARCHITECTURE.md section 7: Rate limiting](../../ARCHITECTURE.md#7-rate-limiting)
- [AGENTS.md section 10: Cost guardrails](../../AGENTS.md#10-model-and-api-cost-guardrails)
