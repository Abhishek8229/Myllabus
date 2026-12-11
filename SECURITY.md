# Security policy

Thank you for helping keep Myllabus and its users safe. This page explains how to report a
vulnerability, what happens after you report it, and which parts of the project are in scope.

## Supported versions

Myllabus is pre-alpha and has no tagged releases yet. Security fixes land on the `main` branch
only. If you run your own instance, update to the latest `main` to receive fixes.

| Version | Supported |
| --- | --- |
| `main` (latest commit) | Yes |
| Older commits and forks | No |

## Reporting a vulnerability

**Do not open a public issue, pull request or discussion for a security problem.**

Report it privately in one of these ways:

1. **GitHub private vulnerability reporting (preferred).** Open the
   [new advisory form](https://github.com/Abhishek8229/Myllabus/security/advisories/new) from the
   repository's **Security** tab. The report stays private between you and the maintainer.
2. **Email.** Send the details to **abhishek.tiwari1339@gmail.com** with a subject that starts
   with `[Myllabus security]`.

A useful report includes:

- the affected component and commit (for example `apps/web`, a Route Handler, or a worker
  processor);
- a description of the vulnerability and its impact;
- step-by-step reproduction, ideally against a local instance started with the
  [README quickstart](README.md#quickstart);
- any proof-of-concept code, requests or screenshots;
- whether the issue is already public or known to others.

Never include real API keys, OAuth secrets or other people's personal data in a report. Redact
them, or describe where they appear.

## What happens next

Myllabus has one maintainer, so these are targets rather than guarantees.

| Step | Target |
| --- | --- |
| Acknowledge the report | within 3 days |
| Confirm the issue and assess severity | within 14 days |
| Release a fix for a critical or high severity issue | as soon as possible, normally within 30 days |
| Public disclosure | after a fix is available, and no later than 90 days after the report unless we agree otherwise |

The maintainer keeps you updated as the fix progresses, credits you in the advisory unless you
prefer to stay anonymous, and requests a CVE through GitHub when the issue warrants one.
Advisories are published on the
[repository's security advisories page](https://github.com/Abhishek8229/Myllabus/security/advisories).

## Scope

In scope is the code in this repository: the web app (`apps/web`), the worker (`apps/worker`),
the packages under `packages/`, the database schema and migrations, and the GitHub Actions
workflows. These areas are the most security-sensitive:

- **Authentication and authorization.** Session handling through Better Auth and Google OAuth,
  and ownership checks in `packages/core`, for example reading or editing another learner's
  private fork, progress or notes.
- **Verified links.** Any way to make the app store or render a URL that did not come from a
  provider API response (see [AGENTS.md section 1](AGENTS.md#1-product-invariants)).
- **Server-side request forgery.** Bypasses of the SSRF guard in `packages/ingest`, including
  redirects, DNS rebinding, and private, loopback, link-local or metadata addresses.
- **Cross-site scripting and content injection.** Unsanitized Markdown, unsafe link schemes or
  CSP gaps in learner-facing pages.
- **Answer keys and private data.** Quiz answer keys reaching the browser, or personal data
  appearing in logs, job payloads or public pages.
- **Cost and quota abuse.** Bypassing the per-learner balances, rate limits, input guard or model
  budgets in a way that spends an operator's provider credits.
- **Payments and promo codes.** Forging or replaying Razorpay payment confirmations or webhooks,
  or redeeming a promo pack more than once.
- **Prompt injection with real impact.** Source content or learner input that makes a model leak
  data, bypass the link filter, or trigger an action beyond writing text.
- **Secrets.** Exposure of server credentials to the browser, logs or the repository.
- **CI/CD.** Workflow injection or privilege escalation in `.github/workflows`.

Out of scope:

- vulnerabilities in third-party services (YouTube, GitHub, Firecrawl, Jina, model providers,
  Razorpay, Google) rather than in how Myllabus uses them; report those to the vendor;
- volumetric denial of service, or load testing against an instance you do not run;
- self-hosted deployments that ignore the documented requirements, for example a public worker,
  a Redis server without `noeviction`, or secrets committed to a fork;
- missing security headers or best-practice settings without a demonstrated impact;
- reports generated only by automated scanners, without a working proof of concept;
- social engineering, and physical attacks.

## Safe harbor

We will not pursue legal action against good-faith research that follows this policy. Good faith
means you test against your own instance (self-hosting is documented in the
[README](README.md#self-hosting)), avoid accessing or changing other people's data, do not degrade
a service for others, and give us reasonable time to fix the issue before disclosing it.

## How the project protects itself

- Every external credential comes from the environment and never from the repository; see
  [AGENTS.md section 11](AGENTS.md#11-security-rules).
- CI runs a blocking `pnpm audit` at high severity, CodeQL code scanning, GitHub dependency review
  on pull requests, and `zizmor` checks of the workflows.
- GitHub Actions are pinned to full commit SHAs, and workflow tokens default to read-only.
- The OpenSSF Scorecard workflow publishes the repository's supply-chain checks.
