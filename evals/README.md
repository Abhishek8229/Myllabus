# Myllabus evals

Quality checks for what the language models produce. The integration tests prove the system
behaves correctly; these evals measure whether its model-facing output is good enough to show
a learner.

```bash
pnpm evals                                   # offline, deterministic, no network or keys
pnpm evals --suite dag,attribution           # selected suites
pnpm evals --fixture rust-ownership          # selected fixtures
pnpm evals --json evals-report.json          # also write every finding as JSON
pnpm evals --live                            # the configured providers (costs money)
```

Exit codes: `0` when every gate passes, `1` when a gate fails, `2` for invalid usage or missing
live prerequisites.

## Suites

| Suite | Measures |
| --- | --- |
| `dag` | Graphs repaired by `planEdges` are acyclic and transitively reduced, keep their orderings when any lesson is removed, and agree with the labelled prerequisites. Malformed plans (cycles, links, duplicate keys, too few lessons) are repaired or rejected. |
| `attribution` | Each lesson's source was a provider result for its module, is a public canonical https URL in the provider's shape, has a title and author, and is used once. Generated text has no links. Seeded defects such as invented links, private hosts and mismatched video ids are all caught. |
| `prior-knowledge` | `splitPriorKnowledge` and `matchPriorKnowledge` skip only lessons the learner already knows. Precision is gated hardest, because a wrong skip hides a lesson the learner needs. |
| `quiz-grounding` | Quizzes pass the production schema, evidence verifier and link filter. A reading oracle answers each question from its evidence; the key must be the choice the evidence supports. |

## Modes

**Offline** replays recorded model responses (plan, ranking, quiz, summaries) and runs the
production fixture generators. Embeddings come from `fixture/hash-v1`, a hashed bag of words,
with its own skip threshold of 0.6. It needs no network, keys or database, and runs in CI.

**Live** sends the same fixture inputs to the providers set in the root `.env`, through the
production gateway. It needs `GENERATION_MODE=live`, `LLM_MODEL_FAST`, `LLM_MODEL_SMART`, the
provider keys, `MODEL_PRICES_JSON` entries for each model, and a migrated `DATABASE_URL`, because
the usage ledger enforces `LLM_DAILY_BUDGET_USD` for every call. Skips use
`PRIOR_KNOWLEDGE_SKIP_MAX_DISTANCE`. `--quizzes <n>` caps quiz generations per fixture
(default 2). Labelled-ordering metrics apply only to recorded plans, whose lesson keys match the
labels.

## Adding a fixture

Add `fixtures/<id>.json`. The loader validates it against the production plan and quiz schemas
and checks that every selection, prerequisite and learner refers to a real lesson or candidate.
Each fixture needs:

- `plan`: a `COURSE_PLAN` response, including a few noisy or cyclic edges as real models produce;
- `prerequisites`: human-labelled `[prerequisite, dependent]` pairs;
- `candidates`: provider results per module, with the fetched text;
- `selection`: the recorded ranking, lesson key to candidate id;
- `recordedQuiz`: a `LESSON_QUIZ` quiz whose evidence quotes its lesson's source verbatim;
- `learners`: prior-knowledge text with the lessons each learner already knows, including at
  least one learner who knows none of them.

Run `pnpm evals` and `pnpm test` (the harness's own tests live in `test/`).
