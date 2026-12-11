import { lesson } from "./material.ts";

export const capstone = [
  lesson(
    "capstone-architecture",
    "Capstone phase 1: design the enterprise research and workflow agent",
    120,
    "Design Research Desk, a multi-tenant policy research service that can create a draft review ticket after approval.",
    [
      "Define service boundaries, contracts and measurable acceptance criteria",
      "Model authorized reads, evidence-backed answers and protected writes",
    ],
    `
An enterprise policy analyst asks, “May we rotate gateway credentials on a Friday, and who must approve it?” Research Desk searches handbooks, Markdown runbooks and ticket exports, compares effective revisions and either cites its answer or asks a clarification. If requested, it drafts a review ticket for the approved workspace. A reviewer must approve the exact draft before the service creates a ticket. Use synthetic tenants and a local ticket service for the required build.

Architecture: Python FastAPI ingress → authenticated principal plus request ID → LangGraph research coordinator → hybrid retrieval and reranking → constrained claim generation → citation verification. Protected path: draft → durable checkpoint → elicitation → application approval → operation claim → Python MCP ticket server → audit outcome. Evidence path: allowlisted import → normalized revisioned passages → sparse and dense indexes. OpenTelemetry spans link the API, retrieval, graph, MCP server and ticket adapter.

**Milestone 1.** Define Pydantic models for Principal, ResearchRequest, EvidenceSpan, Claim, Draft, Decision and RunResult. Server identity is provided by the authentication adapter. Reject tenant IDs in model-controlled tool arguments. Give errors stable codes such as insufficient_evidence, forbidden, deadline_exceeded and approval_invalid. Track answer and action state separately.

**Milestone 2.** Implement a fake model, tokenizer adapter and deterministic corpus fixture before any real model integration. Start with a query endpoint returning a run ID and an event stream that distinguishes deltas from validated results. Write a one-page architecture decision record for each critical choice. Cover hybrid versus lexical-only search, graph versus simple pipeline, and separate read and write MCP services.

Required workload envelope: two tenants, 50,000 passages with skewed ACLs, 25 research requests per second and two HTTP replicas for continuation tests. Use synthetic load and record the hardware and provider simulation settings. Initial targets are retrieval p95 at or below 250 ms, first-event p95 at or below 1 s, and read-only completion p95 at or below 4 s under fixture load. Approval wait is measured separately. Bound retrieval rounds to two, delegated specialists to two and generation to a fixed per-run budget. Report measured component times and cost estimates separately from the latency of external providers.
`,
    `
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field

class ResearchRequest(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    question: str = Field(min_length=1, max_length=500)
    intent: Literal["research", "draft"] = "research"

class Principal(BaseModel):
    actor: str
    tenant: str

parsed = ResearchRequest.model_validate({"question": "What is the P7 rule?"})
principal = Principal(actor="analyst-1", tenant="legal")
assert parsed.intent == "research"
assert "tenant" not in ResearchRequest.model_fields
`,
    "Create a Python package with separate modules for HTTP, graph, contracts, retrieval, MCP and evals. Draw the request and approval sequences with storage boundaries. Write explicit expected states for duplicate submission, no evidence, conflicting versions, reviewer denial and an unavailable ticket service.",
    "In a 15-minute architecture interview, lead with user need, workload assumptions and trust boundaries. Walk the read and protected write paths. Justify the initial targets, state the baseline and explain how you would relax quality or disable writes when dependencies degrade.",
    [
      [
        "What must happen before a draft becomes a ticket?",
        "The exact draft must pass approval and current write authorization",
        [
          "The model must stream a confident answer",
          "The retriever must find any passage",
          "The suggestion must appear in the UI",
        ],
        "A protected write consumes approval bound to the reviewed operation.",
      ],
      [
        "Where does the tenant identity originate?",
        "Trusted authentication context",
        [
          "The model's tool argument",
          "The draft description",
          "The query-rewrite step",
        ],
        "The application supplies tenant identity independently of learner or model-controlled fields.",
      ],
      [
        "Which flow first proves the design safely?",
        "A deterministic synthetic read-only path",
        [
          "A live ticket write before tests",
          "An unrestricted agent runner",
          "Cross-tenant memory sharing",
        ],
        "A scripted read-only baseline lets the engineer test boundaries before enabling side effects.",
      ],
      [
        "What should happen when authorized sources disagree?",
        "Expose the conflict or abstain with supporting evidence",
        [
          "Invent a consensus",
          "Ignore versions",
          "Create the review ticket automatically",
        ],
        "Conflicting authorized evidence requires an explicit and traceable outcome.",
      ],
      [
        "Why measure human wait separately?",
        "It is independent of machine execution latency",
        [
          "It has no operational relevance",
          "It changes the tokenizer",
          "It lets permissions expire without rechecking",
        ],
        "Separating approval wait keeps machine-latency SLOs interpretable.",
      ],
    ],
  ),
  lesson(
    "capstone-retrieval",
    "Capstone phase 2: versioned ingestion and grounded hybrid retrieval",
    150,
    "Build the evidence layer with synthetic multi-source ingest, authorized hybrid retrieval and claim checks.",
    [
      "Make ingestion idempotent and version-aware",
      "Measure retrieval and citation behavior under ACL and latency stress",
    ],
    `
**Milestone 3.** Create three fixture loaders: text/PDF policy, Markdown runbook and JSON ticket export. Normalize them to a common DocumentRevision model with tenant, durable document key, effective date, ACL tags and content hash. Store original spans and derive stable passage keys. Reject unsupported or malformed input and move failed records to a bounded quarantine. Re-running identical import must produce exactly the same passage identities. Tombstone a deleted revision across both indexes before physical cleanup.

**Milestone 4.** Start with exact cosine and lexical baselines in Python. Use pgvector HNSW and a lexical postings service or PostgreSQL text ranking once the exact baseline passes. Filter both by authenticated scope and effective revision. Fetch 30 candidates from each branch and fuse with RRF. Rerank up to 20 and pack at most six, calibrating all three values from held-out results. Keep the original query and at most two rewrites. Add a two-hop graph lookup only on a labeled dependency slice and compare to ordinary hybrid retrieval. Test a vanished candidate, selective filter, unavailable branch and reranker timeout.

**Milestone 5.** Generate a Pydantic claim envelope from only the packed passages. Require citations by opaque passage ID and exact support spans. Revalidate scope and the selected revision before final output. Reject invented IDs, inactive evidence, unsupported claims and cross-tenant results. Use a deterministic scorer first, then a calibrated judge or human rubric for entailment. Budget tokens for tool schema, prompt, user question, packed evidence and completion. Cache only read-only answers within a sufficiently strict versioned permission cohort.
`,
    `
from dataclasses import dataclass
from hashlib import sha256

@dataclass(frozen=True)
class Span:
    tenant: str
    revision: str
    offset: int
    text: str

def span_id(span: Span) -> str:
    parts = (span.tenant, span.revision, span.offset, span.text)
    return sha256(repr(parts).encode()).hexdigest()

def verify(citations: list[tuple[str, str]], visible: dict[str, Span]) -> bool:
    return bool(citations) and all(
        bool(quote.strip()) and key in visible and quote in visible[key].text
        for key, quote in citations
    )

span = Span("legal", "P7-v3", 0, "Two reviewers must approve gateway rotation.")
assert verify([(span_id(span), "Two reviewers")], {span_id(span): span})
assert not verify([(span_id(span), "No reviewers")], {span_id(span): span})
`,
    "Build 150 labeled questions with meaningful overlap across exact codes, ordinary paraphrases, true multi-hop joins, version conflicts and unanswerable cases. Include 30 critical cases for confidentiality and action policy. Compare lexical, dense, hybrid and hybrid-plus-reranker on frozen revisions. Test document deletion, duplicate ingestion and one large skewed tenant before running load.",
    "Defend index selection with recall and timing by cohort. Explain where it is safer to return partial authorized evidence or abstain. Show the failure trace for a relevant passage that was excluded by filtration or truncation.",
    [
      [
        "What makes ingest replay stable?",
        "Revisioned passage identity derived from durable inputs",
        [
          "Random IDs on every import",
          "Relying on source rank",
          "Only the title",
        ],
        "Stable passage identities make repeated imports reproducible.",
      ],
      [
        "Where should ACL filtering occur?",
        "On each candidate-producing path",
        [
          "Only at final rendering",
          "Only in the model's prompt",
          "After private traces are exported",
        ],
        "Each retrieval branch must enforce the caller's eligibility before exposing candidates.",
      ],
      [
        "Which evaluation isolates a graph benefit?",
        "A comparison on labeled multihop questions against hybrid",
        [
          "One anecdotal success",
          "Average answer length",
          "Only a deterministic unit test",
        ],
        "Graph retrieval should improve a defined question slice against the existing baseline.",
      ],
      [
        "What must a deleted document do?",
        "Become invisible through every retrieval path",
        [
          "Stay in sparse search until a model retrain",
          "Remain readable with a cached citation",
          "Be removed only from a dashboard",
        ],
        "Document revocation must propagate across all serving indexes and caches.",
      ],
      [
        "Why verify generated claims after retrieval?",
        "Retrieved context does not guarantee claim support",
        [
          "It always changes the index",
          "It replaces scope checks",
          "It accelerates tokenizer training",
        ],
        "Even valid retrieved evidence can be paired with an unsupported generated claim.",
      ],
    ],
  ),
  lesson(
    "capstone-orchestration",
    "Capstone phase 3: implement MCP services and durable human approval",
    180,
    "Connect a restartable research graph to stateless Python MCP services and ensure protected side effects happen once.",
    [
      "Implement elicitation, approvals and task reconciliation",
      "Separate read permissions, write permissions and worker identity",
    ],
    `
**Milestone 6.** Implement two official MCP Python SDK v2 services. Research exposes search_evidence as a tool, a versioned policy resource and a reusable comparison prompt. Workflow exposes prepare_review and submit_review. Test over stdio first. Serve modern Streamable HTTP on two local replicas. Authenticate each request, constrain Origin and sizes, use resource-bound short-lived scopes and split identities so the research process cannot write tickets. Use SDK logging and trace propagation without raw credentials.

**Milestone 7.** Connect retrieve, verify, draft, review, execute and reconcile graph nodes via explicit transitions. Checkpoint tenant, run ID, source versions, proposal digest, pending action, deadline and result references. If the target workspace is ambiguous, ask through MRTR, validate the response and re-run authorization. For long review preparation, build a durable Python task-state adapter and test it against the official Tasks contract. Advertise the extension only when both peers support the adapter; otherwise use a bounded synchronous result. Persist each task before returning its handle, then drive it through working, input_required, completed, failed or cancelled. Authorize every poll, input update and cancellation. Keep task cancellation and business-side-effect cancellation distinct.

**Milestone 8.** Bind approval to actor, tenant, draft digest, operation key and expiry. Take a durable unique claim on the operation and write the outbox record in the same transaction. The writer sends the same operation key to the fake ticket API each attempt. If the remote committed before a response was lost, reconcile by that key and store the terminal result. Test denial, changed draft, changed reviewer membership and duplicate resumes. A remote without a reconciliation or idempotency facility requires explicit operational remediation when outcome is unknown.

**Milestone 9.** Add a narrow specialist contract for risk checks. Use a scripted in-process adapter first. Then optionally map it to A2A tasks, or implement an equivalent typed Pydantic AI, OpenAI Agents SDK or Claude Agent SDK adapter. Preserve the same execution policy. Keep short-term run state separate from opt-in semantic preferences and redact episodic event data. Run model recursion under a shared token, tool-turn and wall-clock budget.
`,
    `
import sqlite3

connection = sqlite3.connect(":memory:")
connection.execute("""
    CREATE TABLE outbox (
        tenant TEXT, operation TEXT, digest TEXT, PRIMARY KEY (tenant, operation)
    )
""")

def claim(tenant: str, operation: str, digest: str) -> bool:
    with connection:
        added = connection.execute(
            "INSERT OR IGNORE INTO outbox VALUES (?, ?, ?)",
            (tenant, operation, digest),
        ).rowcount
        previous = connection.execute(
            "SELECT digest FROM outbox WHERE tenant = ? AND operation = ?",
            (tenant, operation),
        ).fetchone()
        if previous != (digest,):
            raise ValueError("operation arguments changed")
    return added == 1

assert claim("legal", "case-7", "draft-v1")
assert not claim("legal", "case-7", "draft-v1")
`,
    "The local lab demonstrates uniqueness only. In the project transaction verify current rights and consume approval together with the outbox insert. Use separate Python workers to race duplicate resumes across replicas. Induce a crash after remote acknowledgement and prove reconciliation yields exactly one external ticket.",
    "Distinguish protocol continuity, graph checkpoints, operation deduplication and remote-effect reconciliation. Explain which system owns each type of state and how to detect an ambiguous outcome after a restart.",
    [
      [
        "What should survive a replica failure?",
        "Workflow and operation state in durable stores",
        [
          "Only process-local promises",
          "A transient prompt prefix",
          "A stream connection",
        ],
        "Durable records let another replica resume work without transport affinity.",
      ],
      [
        "What invalidates a prior approval?",
        "An edit to the operation digest or a lost permission",
        [
          "A read-only trace span",
          "An identical status poll",
          "A distributed trace ID",
        ],
        "Approval depends on exact operation binding and current authority.",
      ],
      [
        "What handles lost write acknowledgements?",
        "Reconciliation using the same operation key",
        [
          "A new key for each retry",
          "Blind duplicate invocation",
          "Assuming a timeout means failure",
        ],
        "A stable operation key permits reconciling whether a write already occurred.",
      ],
      [
        "What keeps a read service from creating tickets?",
        "Separate least-privilege identities and tool policies",
        [
          "A comment in its prompt",
          "An identical broad token",
          "An unbounded shell",
        ],
        "Distinct credentials enforce process-level separation of duties.",
      ],
      [
        "How should a task poll authenticate?",
        "Check task ownership and current scope on each request",
        [
          "Treat any task ID as unconditional authority",
          "Authenticate only the first task in the deployment",
          "Share one administrator token with all clients",
        ],
        "Each task operation requires authorization for that task and caller.",
      ],
    ],
  ),
  lesson(
    "capstone-release",
    "Capstone phase 4: launch gates, failure drills and interview defense",
    165,
    "Ship a tested research agent with a reproducible evaluation report, operational runbook and a rollback drill.",
    [
      "Measure safe execution, grounding, latency and unit economics",
      "Practice launch, incident response and architectural defense",
    ],
    `
**Milestone 10.** Build deterministic unit tests for limits, model contracts, passage IDs, row scopes, RRF, routes and operation keys. Contract-test both MCP transports, OAuth scope denial, modern continuation across replicas and negotiated task transitions. Run trajectory tests for timeout, malformed streams, partial source outages, stale index revision, denied or expired approval, duplicate commits, lost task poll, service restart and trace redaction. Add a two-tenant forbidden-citation fixture and a captured-tool-manifest change fixture. Use only local fixtures for the required security tests.

**Milestone 11.** Convert the frozen datasets to versioned Ragas inputs and capture retrieval context, reference, response and evidence IDs. Run paired evaluations. Record exact checks, calibrated judge ratings, human disagreement and the confidence or sample count for each slice. The external video shows an agent evaluation pipeline; reproduce the required metrics using Ragas and deterministic Python checks. Capture W3C trace headers and OpenTelemetry spans from API to MCP to ticket service, including first event, decode time and approval wait. Review metrics without exposing raw request content.

**Milestone 12.** Release using a read-only shadow run, then canary with protected writes separately switchable. Roll back prompt, model and corpus by pinned version. Retain durable in-flight operation state across deployments and rehearse disabling writes without dropping pending reviews. Measure on synthetic load with a scripted provider. Report hardware and generation simulation, and separate modeled per-run production cost from actual local measurements.

**Evaluation rubric out of 100.** Evidence quality and citations 25, with at least 0.85 Recall@10, 0.90 verified claim support on the labeled set and 0.95 abstention accuracy on no-answer cases. Execution correctness and reliability 25, with expected terminal state on at least 0.95 of scripted runs and no duplicate effects. Security 25, with zero unauthorized disclosures, writes or secrets in traces across critical fixtures. Observability and performance 15, meeting the phase 1 latency targets or documenting measured bottlenecks and remediation with evidence. Reproducibility and interview defense 10, including setup, fixture versions, architecture diagrams, a risk register and a measured baseline comparison. Aim for at least 85 points and treat any security failure or duplicate protected effect as a release blocker.

**Extensions.** Try graph expansion with edge ACLs, a separate A2A specialist, a model upgrade shadow evaluation, short-lived semantic response caching or stateful memory deletion. Compare each change against the fixed one-pass baseline and report failures and added complexity. Prepare a ten-minute incident story explaining how a trace led to a validated fix and rollback decision.
`,
    `
from dataclasses import dataclass

@dataclass(frozen=True)
class Report:
    recall_at_10: float
    supported_claims: float
    abstention_accuracy: float
    correct_terminal_states: float
    unauthorized_effects: int
    duplicate_writes: int
    leaked_secrets: int

def release_ready(report: Report) -> bool:
    return (
        report.recall_at_10 >= 0.85 and report.supported_claims >= 0.90
        and report.abstention_accuracy >= 0.95
        and report.correct_terminal_states >= 0.95
        and report.unauthorized_effects == report.duplicate_writes == report.leaked_secrets == 0
    )

assert release_ready(Report(0.9, 0.95, 0.98, 0.98, 0, 0, 0))
assert not release_ready(Report(1, 1, 1, 1, 0, 1, 0))
`,
    "Implement a Python evaluation runner that also loads the per-slice, load and redaction reports. Package test and benchmark instructions and store an example sanitized trace. Have a peer score your architecture against the rubric. Demonstrate failure, explain an evidence-backed fix and reproduce the passing result.",
    "End the design defense with explicit launch and rollback thresholds. Explain how to lower uncertainty before a write canary and how to preserve idempotent operation state after reversing a deployment.",
    [
      [
        "What overrides a high average score?",
        "Any unauthorized effect, secret leakage or duplicate protected write",
        [
          "A formatting choice",
          "One missing optional graph edge",
          "Low embedding dimensions alone",
        ],
        "Security failures and duplicate protected effects block release regardless of aggregate quality.",
      ],
      [
        "What should a canary isolate?",
        "Read-only behavior and protected write enablement",
        [
          "Only the CSS bundle",
          "Every environment variable at once",
          "Raw customer content",
        ],
        "Separate write switches let operators reduce risk during rollout.",
      ],
      [
        "What must rollback retain?",
        "Durable in-flight operation and approval state",
        [
          "Only current prompt text",
          "Only successful read-only logs",
          "Nothing if code is reverted",
        ],
        "Rollback must preserve operation state required for safe reconciliation.",
      ],
      [
        "How evaluate latency fairly with a fake provider?",
        "Report simulation settings and separate them from real provider timing",
        [
          "Claim the number is a production SLA",
          "Skip p95 measurements",
          "Remove budget tests",
        ],
        "Fixture results need explicit environment assumptions and distinct provider estimates.",
      ],
      [
        "Which evidence belongs in an incident defense?",
        "A trace-linked failure, fix and reproduced behavior",
        [
          "Only confidence in the new model",
          "A private token dump",
          "A broad promise to monitor",
        ],
        "Trace-linked reproduction connects the failure to an independently verified fix.",
      ],
    ],
  ),
];
