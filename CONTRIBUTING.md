# Contributing to Myllabus

Thanks for helping. This guide covers the workflow. [`AGENTS.md`](AGENTS.md) is the rulebook
every change follows, and [`ARCHITECTURE.md`](ARCHITECTURE.md) explains why the rules exist.
Everyone who takes part agrees to follow the [code of conduct](CODE_OF_CONDUCT.md).

## Ways to contribute

You do not need to write code to help:

- **Report a bug** with the [bug report form][new-issue], including steps to reproduce.
- **Fix course content.** Report a broken source, a wrong answer or a factual error with the
  [course content form][new-issue], or send a pull request against `prisma/flagships/`.
- **Improve the docs.** Typos, unclear steps and missing explanations are all worth a pull
  request.
- **Answer questions** in [Discussions][discussions], especially about self-hosting.
- **Review pull requests.** A second pair of eyes on tests and edge cases is always useful.
- **Improve accessibility.** [`ACCESSIBILITY.md`](ACCESSIBILITY.md) lists the known gaps.
- **Write code.** Issues labeled [`good first issue`][good-first] are scoped for newcomers, and
  [`help wanted`][help-wanted] marks work the maintainer would welcome help with.

## Before you start

- Comment on the issue you want to work on, so two people do not do the same work.
- For anything larger than a small fix, open an issue (or a thread in
  [Discussions: Ideas][ideas]) first and describe the problem and the approach. It saves rework.
- Keep each pull request to one change. Refactors go in their own pull request.
- Changes to the product invariants, the pinned stack or the database rules (AGENTS.md sections
  1, 2 and 8) need a maintainer's approval and an update to AGENTS.md and ARCHITECTURE.md in the
  same pull request. [`GOVERNANCE.md`](GOVERNANCE.md) describes how decisions are made.

## Set up

Follow the [README quickstart](README.md#quickstart): Node.js 24 (see [`.nvmrc`](.nvmrc)),
pnpm 12 through `corepack enable`, Docker, then `pnpm install`, `pnpm compose:up`,
`pnpm db:migrate:deploy`, `pnpm db:seed` and `pnpm dev`. `GENERATION_MODE=fixture` lets you
work on the whole pipeline without API keys.

Tips:

- **Fork first** if you do not have write access: fork the repository on GitHub, clone your fork,
  and create a branch such as `fix/firecrawl-retry` from an up-to-date `main`.
- **Editor.** The repository ships an [`.editorconfig`](.editorconfig) and VS Code recommendations
  (ESLint, Prettier, Prisma, Tailwind CSS, Vitest). Format on save uses the project's Prettier
  config.
- **Windows.** [`.gitattributes`](.gitattributes) keeps every file LF on checkout, so
  `core.autocrlf` does not matter. Run the commands from PowerShell or Git Bash, with Docker
  Desktop running for `pnpm compose:up` and `pnpm test:int`.
- **Blame.** Run `git config blame.ignoreRevsFile .git-blame-ignore-revs` once, so `git blame`
  skips formatting-only commits.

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
- **No secrets** in code, logs, fixtures, job payloads, screenshots or the database.

## Database changes

1. Edit `prisma/schema.prisma`, then run `pnpm db:format && pnpm db:validate`.
2. Run `pnpm db:migrate:new --name <change>` and read the generated SQL.
3. Delete any statement that drops an `x_` object (HNSW indexes, `x_personal_lesson_notes`).
   Prisma cannot model them and will try. CI fails if a migration drops one.
4. Never edit a migration that has been applied anywhere; add a new one. Expand first, contract
   in a later release.

[`prisma/README.md`](prisma/README.md) explains the layout of the schema, migrations and seed.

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
pnpm format:check && pnpm typecheck && pnpm lint && pnpm test && pnpm test:int && pnpm evals && pnpm db:validate
```

Prettier owns the formatting of code and configuration files: run `pnpm format` before you commit.
Markdown is formatted by hand, with prose wrapped at 100 columns.

## Adding content

- **A flagship course** lives in its own folder under `prisma/flagships/<course>/`, with the
  syllabus, the verified source metadata (`sources.json`) and the study material per module.
  Lock the syllabus first, verify every source URL and record its title, creator, verification
  date, license and language evidence. Write the study notes and practice yourself; do not copy
  third-party text into them. Pair each lesson with five questions whose evidence the notes
  support. Then add the course to the registry in `prisma/publish-flagships.ts`.
  [ARCHITECTURE.md section 14](ARCHITECTURE.md#offline-flagship-catalog) lists every step.
  `pnpm db:publish:flagships --check` validates the catalog without a database, and `pnpm test`
  runs the same verifiers that guard generated quizzes.
- **A fix to an existing flagship** follows the same rules. Explain in the pull request how you
  verified a new or replacement source.
- **An eval domain** is one JSON file in `evals/fixtures/`. See [`evals/README.md`](evals/README.md).

## Dependencies

- Explain every new dependency in the pull request, including why an existing one could not do
  the job ([AGENTS.md section 15](AGENTS.md#15-things-to-avoid)).
- [Renovate](renovate.json) opens dependency updates. Majors of the pinned stack wait for approval
  on the Dependency Dashboard, because they also update AGENTS.md section 2.
- GitHub Actions are pinned to full commit SHAs with the version in a comment. Keep that form when
  you add or change a step.

## AI-assisted contributions

AI coding tools are welcome, and [`AGENTS.md`](AGENTS.md) is written so that agents can follow
the same rules as people. You remain the author of what you submit:

- Read, understand and test every line before you open the pull request. Be ready to explain it
  in review.
- Say in the pull request when a substantial part was generated, and which tool you used.
- Do not submit generated course content, links or citations you have not checked yourself.
  Myllabus only publishes verified sources.
- Do not paste private code, secrets or other people's personal data into a third-party tool.

## Commits and pull requests

- Use [Conventional Commits](https://www.conventionalcommits.org/) with one of these types:
  `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore` or
  `revert`, and an optional scope such as `fix(worker):`. Mark breaking changes with `!`.
- Maintainers squash-merge pull requests, so the pull request title becomes the commit message on
  `main`. A CI check makes sure the title follows the same format.
- Fill in the pull request template: what changed, why, and how you verified it. Link the issue
  with `Closes #123`.
- CI runs the format check, typecheck, lint, unit tests, offline evals, integration tests, a
  migration guard, a schema drift check, a dependency audit, CodeQL, dependency review, zizmor
  checks of the workflows and the pull request title check. All of them must pass.
- A maintainer aims to give a first review within a week. Push follow-up commits to the same
  branch rather than force-pushing during review, so the conversation stays readable.

## Security

Do not open a public issue for a vulnerability. Follow [`SECURITY.md`](SECURITY.md) to report it
privately.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
Third-party material you add must come with a compatible license, recorded in
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

[new-issue]: https://github.com/Abhishek8229/Myllabus/issues/new/choose
[discussions]: https://github.com/Abhishek8229/Myllabus/discussions
[ideas]: https://github.com/Abhishek8229/Myllabus/discussions/categories/ideas
[good-first]: https://github.com/Abhishek8229/Myllabus/labels/good%20first%20issue
[help-wanted]: https://github.com/Abhishek8229/Myllabus/labels/help%20wanted
