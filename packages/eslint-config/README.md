# @myllabus/eslint-config

The shared ESLint flat config (`index.mjs`). It applies the typescript-eslint type-checked rules to
every TypeScript file, the Next.js rules to `apps/web`, and the workspace dependency rules from
[AGENTS.md section 3](../../AGENTS.md#3-repository-layout).

## Usage

The root `eslint.config.mjs` re-exports it (`export { default } from "@myllabus/eslint-config"`).
Workspaces have no config of their own; their `lint` scripts run `eslint . --max-warnings=0`
against the root config. Turborepo lists `index.mjs` as a global dependency, so a change to it
invalidates every cached task.

## What it sets

- Ignores `.next/`, `.turbo/`, `dist/`, `src/generated/` and `next-env.d.ts`.
- `eslint-config-next` core web vitals rules, limited to `apps/web/**`.
- typescript-eslint `strictTypeChecked` and `stylisticTypeChecked` on `*.ts` and `*.tsx`, with the
  project service rooted at the repository. The strict preset makes `no-floating-promises`,
  `no-misused-promises` and `no-unnecessary-condition` errors.
- Errors for `consistent-type-imports`, `switch-exhaustiveness-check`,
  `restrict-template-expressions` (numbers allowed) and `no-console`.
- `no-restricted-properties` bans `process.env` in `apps/**/src` and `packages/**/src`, except in
  `packages/config`.
- `boundaries/dependencies` lets each layer import only itself and the layers in the `layers`
  map: web to core and config; worker to core, ingest, ai, queue, db and config; core to db, ai,
  queue and config; ai to config and queue; ingest, queue and db to config; config to nothing.
  Extra policies allow type-only db imports and the `queue-producers` and `ai-tutor` file
  categories from web, `db-ledger` from ai, and `db-ingest` from ingest.
- `no-restricted-imports` repeats the layer rules by package name and bans subpath imports
  (`@myllabus/*/*`) in `src/` files. The exceptions are `@myllabus/db/ledger` from ai,
  `@myllabus/core/auth` from layers that may import core, and `@myllabus/core/billing` from web.

To change a dependency rule, edit `layers` here and AGENTS.md section 3 in the same pull request
(see [AGENTS.md section 16](../../AGENTS.md#16-changing-these-conventions)).
