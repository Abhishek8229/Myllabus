# @myllabus/ai

`@myllabus/ai` is the model gateway of Myllabus. It holds the versioned prompts, the Zod output
schemas, the provider clients and the price lookup, and it runs every language-model and embedding
call through the budget checks, the shared provider caps and the `llm_usage` ledger.

## Responsibilities

- Build the language model from `LLM_PROVIDER` (`openai`, `anthropic`, `google`, `bedrock` or
  `openai-compatible`) and the embedding model from `EMBEDDING_PROVIDER` through the Vercel AI SDK.
- Run structured calls (`generate`, `generateWithLearner`) with a per-operation input bound,
  output cap and temperature, and parse each answer with a strict Zod schema.
- Reserve each call's maximum cost against `LLM_DAILY_BUDGET_USD` and, for generation jobs,
  `LLM_JOB_BUDGET_USD`, then settle the real tokens and cost into `llm_usage`.
- Reject any model output that contains a URL or link.
- Produce 1024-dimension embeddings in batches of up to 96 inputs.
- Provide the domain calls: intake normalization, the input-guard classifier, curriculum design,
  module drafts and reviews, source ranking by `candidateId`, the lesson summary and quiz, fork
  lesson revision and tutor replies.
- In fixture mode (`GENERATION_MODE=fixture`), return deterministic output and `fixture/hash-v1`
  embeddings without calling a provider.

## Layout

```text
src/
├── index.ts               # entry: domain calls (normalizeIntake, planCourse, rankSources,
│                          #   tutorReply, reviseForkLesson) and re-exports
├── gateway.ts             # generate, generateWithLearner, embedTexts, caps, deadlines, ledger
├── providers.ts           # language and embedding model clients per provider
├── providers/bedrock.ts   # Bedrock adapter; the only AWS SDK import in this package
├── provider-error.ts      # ModelRequestError, ModelTimeoutError, ModelOutputTruncated
├── pricing.ts             # tokenPrice: MODEL_PRICES_JSON lookup in micro-USD per token
├── schemas.ts             # intake, plan, ranking, quiz and lesson-artifact schemas
├── syllabus.ts            # backward-design syllabus contract, planning brief, course types
├── curriculum-planner.ts  # design, module draft and module review passes
├── lesson-artifact.ts     # lesson summary and five-question quiz grounded in the source text
├── input-guard.ts         # classifyLearningInput, step 2 of the input guard
├── fixtures.ts            # deterministic plan and quiz for fixture mode
└── prompts/               # versioned system prompts, one file per version (source-rank.v4.ts)
```

## Public API

The `exports` map in `package.json` has one entry point, `@myllabus/ai` (`src/index.ts`):

- Gateway: `generate`, `generateWithLearner`, `embedTexts`, `embedText`, `vectorModelName`,
  `providerRequest` (meters a paid non-model provider call as a `PROVIDER_REQUEST` ledger row),
  `modelHealthProbe`, `boundedText`, `rejectLinks` and `withDeadline`.
- Errors: `BudgetExceeded`, `ProviderCapExceeded`, `ModelRequestError`, `ModelTimeoutError`,
  `ModelOutputTruncated` and `CurriculumContextLimit`.
- Domain calls: `normalizeIntake`, `classifyLearningInput`, `planCourse`, `designCurriculum`,
  `draftModule`, `critiqueModule`, `rankSources`, `generateLessonArtifact`, `tutorReply` and
  `reviseForkLesson`.
- Schemas and types: `normalizedSchema`, `planSchema`, `rankingSchema`, `quizSchema`,
  `lessonArtifactSchema`, `verifyQuiz`, `briefSchema`, `syllabusSchema`, `courseTypes`,
  `tutorReplySchema`, and the `Plan`, `Syllabus`, `Brief`, `CourseType` and `Context` types.
- Fixtures: `fixturePlan`, `fixtureQuiz` and `fixtureEmbedding`.

`Context` carries an optional `generationJobId` and `userId`. The per-job budget applies when
`generationJobId` is set.

## Rules that apply here

- The only internal dependencies are `@myllabus/config`, `@myllabus/db` for the `llm_usage`
  ledger (`@myllabus/db/ledger`) and `@myllabus/queue` for the shared provider caps
  ([AGENTS.md section 3](../../AGENTS.md#3-repository-layout)). Cloud SDKs stay behind adapters.
- Every model or embedding call goes through the gateway helpers, which check the budget and
  write an `llm_usage` row. A live call needs a `MODEL_PRICES_JSON` entry, or `tokenPrice` throws
  `MODEL_PRICE_REQUIRED`. Money is integer micro-USD
  ([AGENTS.md section 10](../../AGENTS.md#10-model-and-api-cost-guardrails)).
- No invented links: models pick sources by an opaque `candidateId` (a UUID in `rankingSchema`),
  and `rejectLinks` throws `MODEL_OUTPUT_LINK` for parsed output that contains a URL
  ([AGENTS.md section 1](../../AGENTS.md#1-product-invariants)).
- Source content and learner text are untrusted. Data goes inside `<data>` with `<` and `>`
  escaped. Learner text goes only inside `<learner_message>` or `<learner_context>`, through
  `generateWithLearner`.
- Prompts are versioned files in `src/prompts/`. Changing a prompt adds a file with a higher
  version, and the version passed to the gateway is stored in `llm_usage.prompt_version`.
- `LLM_MODEL_SMART` is used only for `COURSE_PLAN`; every other operation uses `LLM_MODEL_FAST`.
  Temperatures are 0.2 for intake, planning and ranking, 0.3 for quizzes and 0.4 for the tutor.
- Live calls pass the shared caps (`LLM_RPM`, `LLM_CONCURRENCY`, `EMBEDDING_RPM`,
  `EMBEDDING_TPM`, `EMBEDDING_DAILY_REQUESTS`), and a provider 429 makes every process back off.
  Calls set `maxRetries: 0` and a hard deadline (`llmCallTimeoutMs`, `embeddingCallTimeoutMs`).
- Model output, including embedding vectors, is parsed with Zod before use
  ([AGENTS.md section 4](../../AGENTS.md#4-typescript-rules)).

## Tests

Unit tests are `*.test.ts` files next to the code. They cover the parsing of model output
(`structured-output.test.ts`, `schemas.test.ts`), learner-text delimiters (`input-guard.test.ts`),
call deadlines (`deadline.test.ts`), provider error mapping and options, and curriculum prompts
and module scoping. This package has no `*.int.test.ts` files. The worker's integration tests in
`apps/worker/test/` call the gateway through the worker; their harness sets
`GENERATION_MODE=fixture`. Run the suites from the repository root:

```bash
pnpm test                 # unit tests; `pnpm test packages/ai` runs only this package
pnpm test:int             # integration tests; needs Docker for Testcontainers
pnpm evals                # offline quality evals over evals/fixtures
pnpm evals --live         # the same suites through this gateway (keys, prices, DATABASE_URL)
```

## Related docs

- [ARCHITECTURE.md section 5.2: Generation pipeline](../../ARCHITECTURE.md#52-generation-pipeline)
- [ARCHITECTURE.md section 5.4: Study room](../../ARCHITECTURE.md#54-study-room)
- [ARCHITECTURE.md section 5.10: Input guard](../../ARCHITECTURE.md#510-input-guard)
- [ARCHITECTURE.md section 7: Rate limiting](../../ARCHITECTURE.md#7-rate-limiting)
- [ARCHITECTURE.md section 14.1: Verification](../../ARCHITECTURE.md#141-verification-tests-evals-and-ci)
- [AGENTS.md](../../AGENTS.md) and [CONTRIBUTING.md](../../CONTRIBUTING.md)
