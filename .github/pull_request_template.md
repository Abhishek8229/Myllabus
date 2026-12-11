<!--
Thanks for contributing to Myllabus. CONTRIBUTING.md explains the workflow and AGENTS.md lists the
rules reviews check. Use a Conventional Commit title, for example "fix(worker): retry a 503 from
Firecrawl". Delete any section that does not apply.
-->

## What and why

<!-- What does this change, and what problem does it solve? Link the issue: "Closes #123". -->

## How I verified it

<!-- Tests you added or ran, manual steps, screenshots for UI changes. -->

- [ ] `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` pass locally
- [ ] `pnpm test:int` passes (needed for changes to the database, queue, worker or Route Handlers)
- [ ] `pnpm evals` passes (needed for changes to prompts, ranking, planning or personalization)
- [ ] New behavior has a test that fails without the change

## Checklist

- [ ] The change keeps the product invariants in [AGENTS.md section 1](https://github.com/Abhishek8229/Myllabus/blob/main/AGENTS.md#1-product-invariants): no unverified links, cache first, budgets on every model call
- [ ] New environment variables are in `.env.example` and `packages/config`, and nothing reads `process.env` elsewhere
- [ ] Database changes include a reviewed migration that drops no `x_` object ([AGENTS.md section 8](https://github.com/Abhishek8229/Myllabus/blob/main/AGENTS.md#8-database-rules))
- [ ] New dependencies are explained below, including why an existing one could not do the job
- [ ] Docs are updated (README, AGENTS.md, ARCHITECTURE.md) when a flow, command or convention changes
- [ ] No secrets, API keys or personal data in code, fixtures, logs or screenshots

## Notes for the reviewer

<!-- Anything that needs attention: trade-offs, follow-ups, risky areas, AI assistance used. -->
