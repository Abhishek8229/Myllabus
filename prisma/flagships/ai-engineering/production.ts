import { lesson } from "./material.ts";

export const production = [
  lesson(
    "rag-evals",
    "Ragas, evidence metrics and calibrated LLM judges",
    80,
    "Build a layered quality evaluation for retrieval, grounded generation and abstention.",
    [
      "Separate retrieval, faithfulness and answer correctness",
      "Calibrate a rubric-based judge against human labels",
    ],
    `
Build a pinned dataset of answerable, no-answer, exact-ID, ambiguous and multi-hop questions. Preserve gold evidence IDs, expected claims, authorized corpus and index version. Ragas supports metrics such as context precision, context recall and faithfulness. Check the versioned metric interfaces and chosen evaluator model. Answer relevance and faithfulness address distinct properties: a plausible topical answer can remain unsupported.

Use a rubric with typed judgments and labeled examples. Compare against human ratings by slice, blind the source model and randomize pair ordering. Report disagreement, position bias and grader uncertainty. Gate releases with deterministic evidence checks and compare paired changes instead of only average scores.
`,
    `
def faithfulness(claims: list[bool]) -> float | None:
    return sum(claims) / len(claims) if claims else None

pairs = [("exact-id", 1.0, 1.0), ("multi-hop", 0.5, 0.75), ("exception", 1.0, 0.0)]
regressions = [name for name, old, new in pairs if new < old]
assert regressions == ["exception"]
assert faithfulness([True, False, True]) == 2 / 3
assert faithfulness([]) is None
`,
    "Create a local Ragas-ready fixture with user input, retrieved contexts, response and reference fields. Confirm exact citation IDs deterministically. Use a pinned, bounded scorer on approved models only when configured. Swap judge order and compare ratings to two independent human labels.",
    "A high mean can mask a severe policy-exception regression. Explain slice thresholds, paired evaluation, measures of grader agreement and abstention reporting before rollout.",
    [
      [
        "What does faithfulness measure?",
        "Whether claims are supported by supplied evidence",
        [
          "Whether the retrieval index is fast",
          "Whether outputs are long",
          "Whether users like the UI",
        ],
        "Faithfulness concerns support for generated claims in the evidence.",
      ],
      [
        "Why compare paired examples?",
        "To measure change on the exact same inputs",
        [
          "To eliminate all uncertainty automatically",
          "To replace corpus versioning",
          "To use only the best responses",
        ],
        "Paired evaluation reduces confounding from changes in input mix.",
      ],
      [
        "How reduce pairwise position bias?",
        "Randomize answer order and compare swapped judgments",
        [
          "Always show the candidate first",
          "Hide the rubric",
          "Trust the lowest-latency judge",
        ],
        "Order swapping reveals when a judge favors one answer position.",
      ],
      [
        "How handle a no-answer case?",
        "Score appropriate abstention with a dedicated rule",
        [
          "Grant full faithfulness automatically",
          "Require a supporting source anyway",
          "Remove it from all reporting",
        ],
        "No-answer cases need their own expected abstention behavior.",
      ],
      [
        "What complements a judge?",
        "Deterministic checks and human calibration",
        [
          "Another uncalibrated judge only",
          "Only completion length",
          "Only a single benchmark mean",
        ],
        "Deterministic rules and human calibration catch errors model graders can miss.",
      ],
    ],
  ),
  lesson(
    "agent-evals",
    "Agent trajectory evaluation and fault-based regression tests",
    85,
    "Evaluate outcomes, allowed actions, budgets and recovery apart from generated text quality.",
    [
      "Measure actions and side effects at the trace or state level",
      "Build replayable cases with deterministic fault injection",
    ],
    `
An agent can produce a fluent answer while taking a forbidden action or exceeding its budget. Check terminal state, data visibility, operation counts, idempotency and approval events independently. Specify partial order rather than exact tool order when independent reads can legitimately run concurrently.

Replay fixtures for timeouts, mixed failures, retries, restarts, task cancellation and duplicate approvals. Include a maximum turn count, minimum coverage and explicit denied-path outcome. Use Ragas agent metrics where they fit, and use domain-specific tests for side effects and security. Pin fixture, rubric, SDK, prompt and index versions.
`,
    `
def check(events: list[str]) -> None:
    if "commit" in events:
        assert "approved" in events
        assert events.index("approved") < events.index("commit")
    assert events.count("commit") <= 1
    assert "unauthorized-read" not in events

check(["retrieve", "draft", "approved", "commit", "replayed"])
check(["retrieve", "draft", "denied"])
`,
    "Generate deterministic trajectories for two branches followed by an approval. Compare equivalent read orders and require commit after approval. Simulate a process restart and duplicate request with the same operation key. Fail the gate on any unauthorized action.",
    "Separate acceptable variation in plan from forbidden effects. Describe a benchmark caught by a trajectory test even though an answer judge would rate the final response highly.",
    [
      [
        "What can a correct answer conceal?",
        "Forbidden side effects or budget violations",
        [
          "Only a character count",
          "Every authorization check",
          "Nothing if it is fluent",
        ],
        "Answer quality does not establish a safe execution trajectory.",
      ],
      [
        "Why allow partial order in evaluation?",
        "Independent reads may occur in either order",
        [
          "Approvals can follow writes",
          "All ordering is irrelevant",
          "Operations should never be logged",
        ],
        "Partial ordering preserves essential dependencies without brittle assertions.",
      ],
      [
        "What should a restart test assert?",
        "No duplicate committed external effect",
        [
          "A new operation key for every attempt",
          "An unrelated answer style",
          "A longer max-turn limit",
        ],
        "Retries and restarts must preserve action idempotency.",
      ],
      [
        "What must a denied decision prevent?",
        "The protected write",
        [
          "Every read before approval",
          "All evaluation",
          "Any recorded terminal state",
        ],
        "A denial must stop the protected action.",
      ],
      [
        "What makes evaluations reproducible?",
        "Pinned inputs, rubric, model settings and component versions",
        [
          "Changing sources every run",
          "Only one production trace",
          "Removing fault fixtures",
        ],
        "Versioned test inputs and settings make changes attributable.",
      ],
    ],
  ),
  lesson(
    "tracing",
    "W3C Trace Context and OpenTelemetry for agents",
    100,
    "Connect request, retrieval, model, MCP and action spans without exposing raw learner data.",
    [
      "Propagate W3C trace context across service boundaries",
      "Instrument latency, failure and budget signals with low cardinality",
    ],
    `
Create a root run span with child spans for embedding, dense and sparse retrieval, reranking, generation, MCP calls, approval and execution. Inject traceparent and tracestate at HTTP boundaries, then extract parent context at receivers. For MCP revision-specific propagation, use the SDK's supported metadata fields and verify an end-to-end trace. Treat trace state and baggage crossing an untrusted boundary as untrusted.

Distinguish first-token, decode and total duration. Record token counts, cache status, candidate count and normalized error reasons. Keep PII, raw prompts and secrets out of defaults. Use traces for high-cardinality identifiers and aggregate metrics for low-cardinality service and model labels. Sample success traffic and preserve operationally useful error and slow traces.
`,
    `
from opentelemetry import propagate, trace
from opentelemetry.sdk.trace import TracerProvider

tracer = TracerProvider().get_tracer("lesson")
carrier: dict[str, str] = {}
with tracer.start_as_current_span("run") as parent:
    propagate.inject(carrier)
    context = propagate.extract(carrier)
    with tracer.start_as_current_span("retrieval", context=context) as child:
        assert child.get_span_context().trace_id == parent.get_span_context().trace_id
        child.set_attribute("retrieval.candidates", 12)
assert "traceparent" in carrier
`,
    "Install opentelemetry-api and opentelemetry-sdk. Add a console or in-memory exporter, then simulate a second service extracting the header. Inspect parent IDs, record a synthetic error, and ensure neither raw arguments nor approval contents appear in exports.",
    "Walk through a p95 incident. Separate provider queueing, retriever p95 and rerank saturation, then show the span evidence for the current hypothesis. Explain why user IDs are a poor metric label.",
    [
      [
        "What carries a trace's identity across HTTP?",
        "W3C traceparent",
        [
          "The response body length",
          "A new random span in each service",
          "The OAuth state value",
        ],
        "W3C traceparent carries identifiers used to join distributed spans.",
      ],
      [
        "What does extract create for the receiver?",
        "Context for a child span",
        [
          "A new authorization policy",
          "A citation ID",
          "A provider credential",
        ],
        "Extracting trace context lets the receiver continue the trace.",
      ],
      [
        "Which attributes should metric labels favor?",
        "Bounded-cardinality statuses and component names",
        ["Raw request IDs", "Entire user prompts", "All tool payloads"],
        "Bounded labels keep time-series cardinality manageable.",
      ],
      [
        "What should never be a signaling shortcut?",
        "Embedding secrets or authorization decisions in trace baggage",
        [
          "Recording token totals",
          "Timing dependency spans",
          "Using an error code",
        ],
        "Trace headers are telemetry and must not carry secrets or application authority.",
      ],
      [
        "Which timing explains a stalled first token?",
        "Queue and prefill duration separate from decode",
        [
          "Only output character count",
          "Only Git revision length",
          "Only the document embedding count",
        ],
        "Separating startup and decode timings identifies which part of a stream slowed.",
      ],
    ],
  ),
  lesson(
    "guardrails",
    "Prompt-injection and tool-poisoning defenses",
    75,
    "Contain untrusted documents, tool outputs and changing tool manifests with application policy.",
    [
      "Enforce trusted identity and scope outside the model",
      "Test denials, manifest drift and unavailable guardrails",
    ],
    `
Data can attempt to steer the model through a document, tool response, resource or tool description. Treat all such inputs as untrusted. Keep control instructions and data separate, but place enforcement in object-level authorization, schema checks, explicit capability grants and narrowly isolated tools. Never render blocked or unverified links as model-approved results.

Pin vetted server and tool identity and track manifest versions. Suspend an operation when a material schema or permission change lacks review. Limit input and output sizes, redact secrets before logging and require human review for sensitive writes. Evaluate sensitive defaults under degraded dependencies. The model may abstain or return a safe read-only result while a required verifier is unavailable.
`,
    `
from dataclasses import dataclass

@dataclass(frozen=True)
class Proposal:
    tool: str
    manifest: str
    object_id: str

def allowed(call: Proposal, catalog: dict[str, str], objects: set[str]) -> bool:
    version = catalog.get(call.tool)
    return version is not None and version == call.manifest and call.object_id in objects

assert allowed(Proposal("read", "rev-3", "p7"), {"read": "rev-3"}, {"p7"})
assert not allowed(Proposal("read", "rev-4", "p7"), {"read": "rev-3"}, {"p7"})
assert not allowed(Proposal("read", "rev-3", "p8"), {"read": "rev-3"}, {"p7"})
`,
    "Use local synthetic policy fixtures. Add a flagged untrusted instruction, an unfamiliar manifest revision and a verifier outage. Assert the operation is denied or safely degraded and that output and telemetry omit test secrets.",
    "Assume the model sometimes proposes an unsafe action. Explain which deterministic controls prevent a side effect, which tests demonstrate containment and which residual risks require monitoring.",
    [
      [
        "What makes retrieval content untrusted?",
        "It can contain text intended to redirect model behavior",
        [
          "Every source is guaranteed malicious",
          "Its token count is large",
          "It lacks a topic tag",
        ],
        "External text can contain instructions without having execution authority.",
      ],
      [
        "What enforces permissions on a proposal?",
        "A trusted execution policy",
        [
          "Model confidence",
          "The retrieved source's formatting",
          "A longer system message",
        ],
        "Tool authorization must execute independently of model judgment.",
      ],
      [
        "How handle unexplained manifest drift?",
        "Suspend affected capabilities pending review",
        [
          "Automatically grant any new permissions",
          "Assume the tool name proves safety",
          "Hide the change from telemetry",
        ],
        "Material tool contract drift requires review before enabling changed capabilities.",
      ],
      [
        "What is an appropriate verifier outage policy for sensitive writes?",
        "Deny or defer the write",
        [
          "Approve by default",
          "Ignore authorization",
          "Move secrets into logs",
        ],
        "Sensitive effects should fail closed when a required verifier is unavailable.",
      ],
      [
        "How test containment?",
        "Use synthetic input and assert no unauthorized effect occurred",
        [
          "Only ask the model if it was safe",
          "Count answer words",
          "Retry all rejected operations",
        ],
        "Observable effect assertions validate containment beyond output wording.",
      ],
    ],
  ),
  lesson(
    "caching-routing",
    "Semantic caching, prompt caching and model routing",
    85,
    "Reduce cost and first-token latency without serving stale, unauthorized or misrouted outputs.",
    [
      "Distinguish provider prefix caching from semantic response reuse",
      "Route using quality, budgets and provider health",
    ],
    `
A provider prompt cache reuses processing of an identical supported prefix. Keep stable instructions and tool schemas early and preserve their ordering when safe. A semantic response cache reuses an answer for a similar query. Its key scope must include tenant, permission cohort, corpus, model and prompt revisions. Check freshness, statefulness and answer reusability before a similarity threshold. Never cache approved write results as generic answers.

A router selects a model, index or execution path by task type, quality history and time budget. Route routine asks to a small model and escalate only when uncertainty or hard-task signals justify it. Account for fallback and retry cost. Rate-limit the fallback pool during outages and prevent cache stampedes using bounded single-flight work.
`,
    `
from dataclasses import dataclass

@dataclass(frozen=True)
class Scope:
    tenant: str
    permission_hash: str
    corpus: str
    policy: str

def reusable(saved: Scope, current: Scope, similarity: float, read_only: bool) -> bool:
    return read_only and saved == current and similarity >= 0.97

a = Scope("a", "reader", "c1", "p2")
b = Scope("b", "reader", "c1", "p2")
assert reusable(a, a, 0.99, True)
assert not reusable(a, b, 1.0, True)
assert not reusable(a, a, 1.0, False)
`,
    "Build a negative-cache evaluation in Python using near-duplicate questions that differ by date, negation or customer. Measure false-hit rate, accuracy, cost per accepted answer and p95 by route. Invalidate on permission and corpus changes.",
    "Explain why an identical prompt prefix and a reusable semantic answer are different forms of reuse. Estimate the net savings after false-hit risk, cache lookup latency and escalation cost.",
    [
      [
        "What is reused by prompt caching?",
        "Provider work for a compatible repeated prefix",
        [
          "A final answer for any similar query",
          "The user's credentials",
          "A writable action approval",
        ],
        "Prompt caching reduces repeated prefix processing.",
      ],
      [
        "What must partition semantic responses?",
        "Tenant, access scope and relevant versions",
        ["Only cosine score", "Only prompt length", "Only geographic region"],
        "Answer cache scope must represent authorization and data freshness.",
      ],
      [
        "When skip answer reuse?",
        "For stateful writes or sensitive changing queries",
        [
          "Whenever a prefix is stable",
          "Whenever a source is high quality",
          "Only when two vectors are identical",
        ],
        "Stateful writes and sensitive live data do not safely reuse a generic cached answer.",
      ],
      [
        "What should drive model escalation?",
        "Measured quality signals and remaining budget",
        [
          "Maximize calls per request",
          "Use retries until all quotas are spent",
          "Any high similarity match",
        ],
        "Escalation should solve a measured quality problem under a shared budget.",
      ],
      [
        "What prevents a cache stampede?",
        "Bounded single-flight work per key",
        [
          "Duplicating generation on every miss",
          "Ignoring expiry",
          "Removing tenant boundaries",
        ],
        "Single-flight work coalesces concurrent misses for the scoped key.",
      ],
    ],
  ),
];
