# Changelog

All notable changes to Myllabus are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project will use
[Semantic Versioning](https://semver.org/spec/v2.0.0.html) once it tags its first release.

Myllabus is pre-alpha and has no tagged release yet, so everything so far sits under
**Unreleased**. The maintainer curates this file when a release is tagged; contributors do not
need to edit it in their pull requests. The full history is in the
[commit log](https://github.com/Abhishek8229/Myllabus/commits/main).

## [Unreleased]

### Added

- Open-source project files: a code of conduct, security policy and private vulnerability
  report form, support, governance and accessibility pages, third-party notices, issue and
  discussion forms, a pull request template, CODEOWNERS and a README in every workspace package.
- CodeQL, OpenSSF Scorecard, dependency review, zizmor workflow analysis and a Conventional
  Commit check for pull request titles; Renovate configuration; a Prettier format check in CI.
- Lifetime course credits and tutor messages, promo code packs, and Razorpay checkout in INR.
- The official Deep Mastery catalog: six flagship courses published offline with
  `pnpm db:seed` or `pnpm db:publish:flagships`.
- Long-course builds: the whole syllabus is saved first and built topic by topic in 20-minute
  build sessions, with "Resume Course Build", a fallback banner and a build queue.
- A backward-design syllabus engine with a prerequisite graph compiler, module reviews and
  targeted repairs.
- Source discovery and ingestion across YouTube, GitHub, Firecrawl with Jina Reader fallback, DEV,
  Stack Exchange, OpenAlex, arXiv and Wikipedia, under shared Redis caps; `pnpm check:keys` probes
  every configured key.
- An input guard for learner text, library ranking, course types with study-time budgets, and an
  interactive product tour.
- The learner experience: intake, the progress screen, roadmap, study room, tutor, quizzes graded
  on the server, notes, progress, streaks, forks and exports.
- Critical-path integration tests, the `evals/` quality harness and GitHub Actions CI.
- Google-only sign-in with Better Auth, per-user and per-IP rate limits, and ownership checks.
- The monorepo, local Docker Compose stores and the database schema with its SQL invariants.

### Changed

- GitHub Actions run on their current Node.js 24 majors, pinned to commit SHAs.
- The workspace is formatted with Prettier.
- Build sessions last 20 minutes; study windows are shorter, and compact Deep Mastery courses are
  flagged.
- Quiz generation for new courses is paused behind `QUIZ_GENERATION_ENABLED`; flagship courses
  keep their quizzes.

### Fixed

- Pre-deployment audit findings across security, locking and billing.
- Curriculum planning: one review per module, targeted repairs, planning without optional
  grounding evidence, and normalized prerequisite edges for Deep Mastery.
- Transient Firecrawl failures are retried before falling back to Jina Reader.
- Model calls are bounded and recover structured output; OpenAlex charges and daily reset times
  are correct.
- The worker loads the local environment consistently and shuts down cleanly.
- Dependency audit advisories, fixed with targeted overrides.

[Unreleased]: https://github.com/Abhishek8229/Myllabus/commits/main
