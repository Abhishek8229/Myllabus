# Contributing to Myllabus

Thanks for helping. This guide covers the workflow. [`AGENTS.md`](AGENTS.md) is the rulebook
every change follows, and [`ARCHITECTURE.md`](ARCHITECTURE.md) explains why the rules exist.

## Set up

Follow the [README quickstart](README.md#quickstart): Node.js 24, pnpm 12, Docker, then
`pnpm install`, `pnpm compose:up`, `pnpm db:migrate:deploy`, `pnpm db:seed` and `pnpm dev`.
`GENERATION_MODE=fixture` lets you work on the whole pipeline without API keys.

## Before you start

- For anything larger than a small fix, open an issue first and describe the problem and the
  approach. It saves rework.
- Keep each pull request to one change. Refactors go in their own pull request.
- Changes to the product invariants, the pinned stack or the database rules (AGENTS.md sections
  1, 2 and 8) need a maintainer's approval and an update to AGENTS.md and ARCHITECTURE.md in the
  same pull request.

## Rules that reviews check first

- **No invented links.** A URL shown to a learner comes from a provider API response and is
  verified before it is stored. Model output that contains a URL is rejected.
- **Configuration only through `packages/config`.** No `process.env` reads anywhere else; add new
  variables to `packages/config` and `.env.example` together.
- **Package boundaries.** `apps/web` never imports `packages/ingest`; only `packages/db` imports
  the generated Prisma client; vector columns are read and written only in
  `packages/db/src/vector`. ESLint enforces these.
- **Parse at trust boundaries.** HTTP bodies, job payloads, model output and third-party
  responses go through a Zod schema. Expected failures return a result; exceptions are for bugs.
- **Strict TypeScript.** No `any`, no non-null assertions, no `@ts-ignore`, no `enum`.
- **Budgets.** Every model or paid API call goes through the helpers in `packages/ai`, which check
  the budget and record usage.
- **No secrets** in code, logs, fixtures, job payloads or the database.

## Database changes

1. Edit `prisma/schema.prisma`, then run `pnpm db:format && pnpm db:validate`.
2. Run `pnpm db:migrate:new --name <change>` and read the generated SQL.
3. Delete any statement that drops an `x_` object (HNSW indexes, `x_personal_lesson_notes`).
   Prisma cannot model them and will try. CI fails if a migration drops one.
4. Never edit a migration that has been applied anywhere; add a new one. Expand first, contract
   in a later release.

## Tests

Every behavior change comes with a test that would fail without it.

| Kind        | Where                                                  | Run with                       |
| ----------- | ------------------------------------------------------ | ------------------------------ |
| Unit        | `*.test.ts` next to the code                           | `pnpm test`                    |
| Integration | `*.int.test.ts`; critical paths in `apps/worker/test/` | `pnpm test:int` (needs Docker) |
| Evals       | `evals/`                                               | `pnpm evals`                   |

Integration tests run against real PostgreSQL with pgvector and Valkey. Each file gets its own
migrated database, so files run in parallel. Provider HTTP is stubbed with MSW from recorded
fixtures, and tests never call paid APIs. Wait on database state with `vi.waitFor`, not fixed
sleeps; flaky tests are treated as bugs.

## Definition of done

These pass locally and in CI:

```bash
pnpm typecheck && pnpm lint && pnpm test && pnpm test:int && pnpm evals && pnpm db:validate
```

Prettier owns formatting (`pnpm exec prettier --write <files>` on the files you changed).

## Adding content

- **A starter course** goes in `prisma/seed/courses.ts`. Use pages you fetched yourself under an
  open license, quote short excerpts verbatim, record the author and SPDX license, and write
  quiz evidence that appears word for word in the excerpt. `pnpm test` validates the catalog with
  the same verifiers that guard generated quizzes.
- **An eval domain** is one JSON file in `evals/fixtures/`. See [`evals/README.md`](evals/README.md).

## Commits and pull requests

- Use Conventional Commit messages: `feat:`, `fix:`, `docs:`, `test:`, `chore:`, with an optional
  scope such as `fix(worker):`.
- Explain what changed, why, and how you verified it. Mention any new dependency and why an
  existing one could not do the job.
- CI runs typecheck, lint, unit tests, offline evals, integration tests, a migration guard, a
  schema drift check and a dependency audit. All of them must pass.

## Security

Do not open a public issue for a vulnerability. Report it privately through GitHub's
"Report a vulnerability" form on the repository's Security tab.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
