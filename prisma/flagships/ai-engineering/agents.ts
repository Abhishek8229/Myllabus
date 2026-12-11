import { lesson } from "./material.ts";
import { agentSdks } from "./agent-sdks.ts";

export const agents = [
  lesson(
    "react",
    "ReAct, planning and bounded reflection",
    65,
    "Use the ReAct paper to design an agent loop whose actions, observations and abort conditions are observable.",
    [
      "Compare iterative ReAct to plan-and-execute",
      "Bound reflection and validate every proposed action",
    ],
    `
ReAct interleaves reasoning, actions and observations. Production logs should capture an observable decision or reason code, authorized tool inputs, results and timing without requesting private chain-of-thought. Plan-and-execute front-loads dependencies. It can parallelize independent steps but incurs replanning when observations contradict assumptions. Reflection can improve results when a rubric is reliable and steps are bounded.

Use step, time and token caps. Stop repeated equivalent calls, distinguish unavailable evidence from terminal failure, and give partial outputs explicit states. The model never expands the tool allowlist on its own. Tie each observation to the step that produced it.
`,
    `
def advance(needed: list[str], observations: dict[str, str], remaining: int):
    if all(key in observations for key in needed):
        return "finish", None
    if remaining == 0:
        return "partial", None
    return "read", next(key for key in needed if key not in observations)

assert advance(["policy", "owner"], {"policy": "found"}, 1) == ("read", "owner")
assert advance(["policy", "owner"], {"policy": "found"}, 0) == ("partial", None)
`,
    "Design an action-observation loop for a synthetic policy question. Add a repeated failure and a one-pass rubric check. Compare to an explicit two-step plan with the same allowed reads and cost limit.",
    "Discuss when a fixed plan is sufficient and when an agent should adapt to observations. Defend the cost of reflection with a measured quality gain on hard cases.",
    [
      [
        "What is central to ReAct?",
        "Interleaving decisions, actions and observations",
        [
          "Indexing an entire corpus per action",
          "Executing every possible tool",
          "A fixed pass with no observations",
        ],
        "ReAct iterates with new information after acting.",
      ],
      [
        "What should debugging record?",
        "Observable actions, outcomes and reason codes",
        [
          "Hidden reasoning tokens",
          "All secret values",
          "Unfiltered tenant data",
        ],
        "Action logs can explain observable behavior without private reasoning.",
      ],
      [
        "What is a planning drawback?",
        "Unexpected observations can force replanning",
        [
          "It cannot represent dependencies",
          "It guarantees one call",
          "It always prevents retries",
        ],
        "Upfront plans can become stale after tool observations.",
      ],
      [
        "What justifies reflection?",
        "Measured quality gains under a bounded rubric",
        [
          "A longer response alone",
          "Unlimited self-approval",
          "A higher token cap without testing",
        ],
        "Reflection consumes time and tokens and needs measurable value.",
      ],
      [
        "What handles a repeated blocked step?",
        "Unproductive action detection and a safe partial result",
        [
          "A larger retry loop",
          "Dropping scope checks",
          "Treating it as success",
        ],
        "Bounded agent loops stop repeated unproductive actions.",
      ],
    ],
  ),
  lesson(
    "workflows",
    "Workflow patterns and when autonomy earns its cost",
    60,
    "Compare chaining, routing, parallelization, orchestrator-workers and evaluator-optimizer patterns.",
    [
      "Select the simplest pattern that meets a benchmark",
      "Define explicit contracts for distributed work",
    ],
    `
A workflow predefines its route or routing rules. An agent can choose subsequent steps based on observations. Use chains for stable sequences, routing for distinct categories and parallel branches for independent evidence. Orchestrator-workers fit decomposable tasks with an uncertain task list. Evaluator-optimizer adds revision only when quality can be scored.

Start with deterministic routing. Gradually substitute learned decisions where evidence supports them. Record wall time, model calls and quality separately. Parallel calls may reduce wall time while increasing cost and tail latency at scale, especially when queues and providers are shared.
`,
    `
from concurrent.futures import ThreadPoolExecutor

def lookup(kind: str) -> tuple[str, str]:
    return kind, {"policy": "P7", "owner": "legal"}[kind]

with ThreadPoolExecutor(max_workers=2) as pool:
    evidence = dict(pool.map(lookup, ["policy", "owner"]))
assert evidence == {"policy": "P7", "owner": "legal"}
`,
    "Derive a chain and a parallel workflow from the Anthropic article. Replace one static branch with a typed router and compare the three paths on a fixed question set. Make branch failures first-class results.",
    "If reviewer quality barely improves after two loops, stop there and compare the cheaper baseline. Explain when nondeterministic planning is worth the loss of reproducibility.",
    [
      [
        "When does parallelization fit?",
        "Independent branches with a well-defined merge",
        [
          "Strictly dependent tasks",
          "Unbounded writes",
          "Every conversation automatically",
        ],
        "Parallel execution works when branches do not depend on each other's results.",
      ],
      [
        "What is a workflow's main advantage?",
        "Predictable control and simpler verification",
        [
          "Unlimited adaptability",
          "Zero integration testing",
          "Automatic cross-tenant access",
        ],
        "Explicit workflows make control flow easier to inspect and test.",
      ],
      [
        "When consider orchestrator-workers?",
        "When subtasks vary and can be delegated",
        [
          "For a single stable lookup",
          "To duplicate external writes",
          "To avoid downstream schemas",
        ],
        "An orchestrator can discover and delegate dynamic subtasks.",
      ],
      [
        "What should justify evaluator-optimizer?",
        "A useful rubric and measured iterative improvement",
        [
          "A visually longer answer",
          "A bigger provider quota",
          "An unbounded retry counter",
        ],
        "A bounded evaluator loop needs demonstrable improvement.",
      ],
      [
        "What should be compared between patterns?",
        "Quality, latency and call cost on the same workload",
        [
          "Only lines of code",
          "Only a successful demo",
          "Only model temperature",
        ],
        "Controlled comparisons quantify the trade-offs between patterns.",
      ],
    ],
  ),
  lesson(
    "langgraph",
    "Stateful LangGraph orchestration and checkpoints",
    95,
    "Build typed graph state, explicit conditional edges and a restartable checkpoint strategy.",
    [
      "Separate durable state from transient model context",
      "Test routing, recovery and replay semantics",
    ],
    `
Put immutable request identity, current phase, evidence IDs, version pins and side-effect references in typed graph state. Use explicit nodes for retrieve, decide, draft and commit. Conditional edges should represent domain outcomes. Reducers define how parallel node updates merge. Avoid nondeterministic merges for sets where ordering can affect citations.

The checkpointer stores workflow state at execution boundaries. Scope thread IDs to tenant and caller. Use in-memory storage for tests and a durable store for restart scenarios. A node can run again after failure or interrupt; place external writes in idempotent operations and store references to outcomes.
`,
    `
from typing import TypedDict
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph

class State(TypedDict):
    evidence: list[str]
    outcome: str

def decide(state: State) -> dict[str, str]:
    return {"outcome": "draft" if state["evidence"] else "abstain"}

builder = StateGraph(State)
builder.add_node("decide", decide)
builder.add_edge(START, "decide")
builder.add_edge("decide", END)
graph = builder.compile(checkpointer=InMemorySaver())
config = {"configurable": {"thread_id": "fixture-1"}}
assert graph.invoke({"evidence": [], "outcome": ""}, config)["outcome"] == "abstain"
`,
    "Install LangGraph and run the local fixture. Split retrieval into two nodes, add a conditional route and define a deterministic merge for evidence IDs. Then test restart after a failure with a durable checkpointer scoped to a synthetic tenant.",
    "Explain why checkpoints alone do not create exactly-once external actions. A workflow can replay a node while an external operation has already committed. Describe the operation key and reconciliation contract.",
    [
      [
        "What belongs in durable state?",
        "Stable IDs, phase and side-effect references",
        [
          "All secrets from the process",
          "Arbitrary buffered tokens",
          "Every document in full",
        ],
        "Durable state should carry stable references required for replay.",
      ],
      [
        "What resolves concurrent updates?",
        "Explicit reducer semantics",
        [
          "Response temperature",
          "A larger model",
          "Whichever state writes last",
        ],
        "Reducers govern how parallel graph updates merge.",
      ],
      [
        "What survives process restarts?",
        "A durable checkpointer",
        [
          "An in-memory saver alone",
          "A local closure",
          "The completion's token count",
        ],
        "Durable storage is required for graph restarts across processes.",
      ],
      [
        "Why scope thread IDs?",
        "To prevent state crossover across identities",
        [
          "To increase token speed",
          "To change model dimensions",
          "To avoid source verification",
        ],
        "Thread identity belongs inside tenant and user access boundaries.",
      ],
      [
        "Why are external writes still idempotent?",
        "Graph nodes can replay from checkpoints",
        [
          "Checkpoints remove all execution uncertainty",
          "Reducers already authorize writes",
          "Writes never time out",
        ],
        "A replay can revisit a node even after its external write succeeded.",
      ],
    ],
  ),
  lesson(
    "approvals",
    "Human-in-the-loop approvals and resumable writes",
    70,
    "Interrupt the graph at high-impact decisions and bind approval to the exact action observed by the reviewer.",
    [
      "Separate read-only preparation from approved writes",
      "Revalidate approval, action digest and permission on resume",
    ],
    `
Prepare a draft with a human-readable diff and typed operation digest. Persist a checkpoint before requesting approval. The reviewer can approve, deny or edit; editing invalidates the original digest and requires a new review. The approver should see target, effects, provenance and expiry without disclosing unrelated sensitive data.

LangGraph interrupt and Command resume restart the interrupted node from its beginning, so pre-interrupt work must be pure or idempotent. The write node consumes approval transactionally with its operation record and reauthorizes the current actor and resource. Timeouts, denial, cancellation and replay are normal flow outcomes.
`,
    `
from typing import TypedDict
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt

class State(TypedDict):
    draft: str
    decision: str

def review(state: State) -> dict[str, str]:
    approved = interrupt({"draft": state["draft"]})
    return {"decision": "approved" if approved is True else "denied"}

builder = StateGraph(State)
builder.add_node("review", review)
builder.add_edge(START, "review")
builder.add_edge("review", END)
graph = builder.compile(checkpointer=InMemorySaver())
config = {"configurable": {"thread_id": "demo-review"}}
assert "__interrupt__" in graph.invoke({"draft": "P7", "decision": ""}, config)
assert graph.invoke(Command(resume=False), config)["decision"] == "denied"
`,
    "Add approval expiry, wrong approver, edit and duplicate-resume tests. Drive the write node with synthetic committed operations. Test a crash after the external acknowledgement but before checkpoint update.",
    "Explain the time gap between a decision and execution. Recheck identity, target version and approval freshness on resume. Keep external writes outside the interrupted node, behind a reusable operation key.",
    [
      [
        "When is an approval invalidated?",
        "When the reviewed operation changes",
        [
          "Only when the reviewer edits their name",
          "When any trace ends",
          "When the model yields another token",
        ],
        "Approval belongs to the exact operation digest reviewed.",
      ],
      [
        "What does graph resume replay?",
        "The interrupted node from its entry",
        [
          "Only the final character of the node",
          "Every completed action unconditionally",
          "The OAuth negotiation",
        ],
        "A resumed interrupt can re-execute code before it.",
      ],
      [
        "What should be checked again on resume?",
        "Permission, expiry and action binding",
        [
          "Only the UI state",
          "Only the number of tokens",
          "Only the progress bar",
        ],
        "Fresh authorization and approval checks protect resumed execution.",
      ],
      [
        "What avoids duplicate effects?",
        "An atomic operation claim and idempotency key",
        [
          "A long sleep",
          "Browser-side button disabling alone",
          "An additional model judgment",
        ],
        "Durable operation records prevent duplicate writes during replay.",
      ],
      [
        "What information helps the reviewer?",
        "The target, diff, impact and supporting evidence",
        [
          "Only an opaque success flag",
          "Every unrelated tenant document",
          "A hidden approval command",
        ],
        "Reviewers need the proposed action and supporting facts to make a decision.",
      ],
    ],
  ),
  ...agentSdks,
];
