# @myllabus/core

`@myllabus/core` holds the domain logic and use cases of Myllabus as plain TypeScript, with no web
framework. The web app's Route Handlers and Server Actions reach data only through these use
cases, and the worker calls them for build sessions, curriculum approval and source selection.

## Responsibilities

- Intake: parse and screen a course request, then resolve it cache first (exact cache key,
  semantic match, joining a generation in progress, and only then a new generation).
- Authorization, rate-limit admission and learner balances (course credits, tutor messages).
- Long-course builds: study windows, build sessions, "Resume Course Build", the curriculum audit
  and approval loop, and topic-level source selection.
- The fallback banner: service health, the build queue, promo codes and "Continue with limited
  sources".
- The public library, upvotes, Fork & Improve and fork edits.
- Learner state: enrollment, lesson progress, prior-knowledge skips, personal notes, server-side
  quiz grading, the dashboard and streaks.
- The input guard that screens every learner text input.
- Google sign-in through Better Auth, and Razorpay checkout for the lifetime packs.

## Layout

```text
src/
├── index.ts      # main entry: re-exports the use cases below, plus checkReadiness()
├── auth.ts       # Better Auth instance (Google OAuth only); the ./auth entry
├── billing/      # Razorpay orders, payment verification and webhook; the ./billing entry
├── build/        # build sessions and resume, curriculum audit, topic-level source selection
├── cache/        # embedding cache in Redis, keyed by text and embedding model
├── courses/      # access helpers, library and upvotes, matching, source routing, tutor admission
├── fallback/     # fallback banner view, service health, build queue and recovery actions
├── forks/        # course reads, the atomic fork copy and fork edits
├── guard/        # input guard: deterministic rules, then the fail-closed classifier
├── intake/       # intake schema, cache keys and submitCourse
├── progress/     # lessons, progress, notes, quizzes, dashboard, balances, prior knowledge
├── promos/       # one redemption model for queue and lifetime promo codes
├── skill-tree/   # prerequisite edges: cycle-free edge selection and transitive reduction
└── streaks/      # activity per local day and streak counting
```

## Public API

The `exports` map in `package.json` defines three entry points:

| Entry | File | Exposes |
| --- | --- | --- |
| `@myllabus/core` | `src/index.ts` | The use cases and helpers grouped below |
| `@myllabus/core/auth` | `src/auth.ts` | `getAuth()`, the Better Auth instance, or `undefined` when Google OAuth is not configured |
| `@myllabus/core/billing` | `src/billing/orders.ts` | `createPaymentOrder`, `verifyPaymentOrder`, `acceptRazorpayWebhook` |

- Intake: `submitCourse`, `watchRequest`, `readProgress`, `requestSnapshot`, `courseCacheKey`.
- Builds: `readCourseBuild`, `resumeCourseBuild`, `buildView`, `sessionWindow`, `resumeState`,
  `approveCurriculum`, `selectTopicCandidates`, `assignResources`, `pickSources`.
- Fallback banner: `fallbackView`, `serviceHealth`, `requestFallback`, `joinBuildQueue`,
  `leaveBuildQueue`, `redeemPromo`, `continueWithLimitedSources`, `dispatchBuildQueue`.
- Courses and forks: `listCourses`, `changeUpvote`, `findCourseMatch`, `readCourse`,
  `forkCourse`, `editCourse`, `prepareTutor`, `routeSources`.
- Learner state: `lessonDetail`, `updateLessonProgress`, `getLessonNote`, `saveLessonNote`,
  `removeLessonNote`, `getLessonQuiz`, `gradeLessonQuiz`, `courseProgress`, `dashboard`,
  `learnerLimits`, `redeemLifetimePromo`, `applyPriorKnowledgeSkips`.
- Input guard: `screenInput`, `screenByRules`, `screenIntake`, `checkInput`.
- Access helpers: `accessUseCase`, `AccessError`, `courseId`, `lessonId`, `clientIp`.

Most use cases are wrapped with `accessUseCase` and return an `AccessResult<T>`: either
`{ ok: true, value }` or `{ ok: false, status, error }`. `RateLimited`, `GuardBlocked` and
`AccessError` become that result; any other exception is rethrown.

## Rules that apply here

- Core may import `@myllabus/db`, `@myllabus/ai`, `@myllabus/queue` and `@myllabus/config`, and
  never `@myllabus/ingest`; source fetching happens in the worker
  ([AGENTS.md section 3](../../AGENTS.md#3-repository-layout)).
- Canonical courses are shared and read-only. Personalization lives in `lesson_progress`, and a
  fork edit answers 403 unless the course is a FORK owned by the caller
  ([AGENTS.md section 1](../../AGENTS.md#1-product-invariants)).
- Cache hits and joins of an in-flight generation never spend a course credit, and
  `submitCourse` sets `min_reveal_at` from `THEATER_MIN_MS` on the server.
- The quiz answer key never leaves the server: `getLessonQuiz` returns prompts and choices only,
  and `gradeLessonQuiz` grades the attempt here.
- Authorization lives in these use cases, not in the UI. Parse inputs with Zod, return expected
  failures as a result, and use the branded `CourseId` and `LessonId` types
  ([AGENTS.md section 4](../../AGENTS.md#4-typescript-rules)).
- Multi-row invariants run in `$transaction` with an explicit isolation level and no third-party
  network calls inside. `upvote_count`, `fork_count` and `enrollment_count` are written only by
  triggers ([AGENTS.md section 8](../../AGENTS.md#8-database-rules)).
- Every learner text input passes the input guard before any job is queued or any limit is
  charged ([AGENTS.md section 10](../../AGENTS.md#10-model-and-api-cost-guardrails)).

## Tests

Unit tests are `*.test.ts` files next to the code, for example `guard/rules.test.ts` and
`build/assessment-gate.test.ts`. This package has no `*.int.test.ts` files. The critical-path
integration tests in `apps/worker/test/` drive these use cases through the Route Handlers and the
worker, for example `fork-isolation.int.test.ts`, `learning-progress.int.test.ts` and
`razorpay-billing.int.test.ts`. Run both suites from the repository root:

```bash
pnpm test                 # unit tests; `pnpm test packages/core` runs only this package
pnpm test:int             # integration tests; needs Docker for Testcontainers
```

[AGENTS.md section 12](../../AGENTS.md#12-testing-rules) sets a coverage target of at least 85%
of lines in `packages/core`.

## Related docs

- [ARCHITECTURE.md section 5.1: Intake, cache lookup and the progress screen](../../ARCHITECTURE.md#51-intake-cache-lookup-and-the-progress-screen)
- [ARCHITECTURE.md section 5.2: Generation pipeline](../../ARCHITECTURE.md#52-generation-pipeline)
- [ARCHITECTURE.md section 5.6: Fork & Improve, upvotes and ranking](../../ARCHITECTURE.md#56-fork--improve-upvotes-and-ranking)
- [ARCHITECTURE.md section 5.9: Fallback banner and build queue](../../ARCHITECTURE.md#59-fallback-banner-and-build-queue)
- [ARCHITECTURE.md section 5.10: Input guard](../../ARCHITECTURE.md#510-input-guard)
- [AGENTS.md](../../AGENTS.md) and [CONTRIBUTING.md](../../CONTRIBUTING.md)
