import { lesson } from "./material.ts";

export const agentSdks = [
  lesson(
    "pydantic-ai",
    "Typed agents and offline tests with Pydantic AI",
    75,
    "Use Pydantic AI to keep output, dependencies, tools and policy checks explicit.",
    [
      "Define typed output and dependency contracts",
      "Exercise agent behavior without model-provider calls",
    ],
    `
Pydantic AI packages model orchestration around typed dependency injection and structured outputs. Use a dependency object for actor context and service interfaces, and keep credentials outside prompts. A tool receiving RunContext can access dependencies for authorization and execution. Its return shape does not prove correctness or confer permission.

TestModel exercises tool and output wiring with synthetic values. FunctionModel or a deterministic adapter can target refusal, malformed output and deferred decisions. For approval, use version-appropriate deferred calls and resume only with the approval result tied to the actual action.
`,
    `
from pydantic import BaseModel
from pydantic_ai import Agent
from pydantic_ai.models.test import TestModel

class Finding(BaseModel):
    policy_id: str

agent = Agent(TestModel(custom_output_args={"policy_id": "P7"}), output_type=Finding)
result = agent.run_sync("Identify a policy in the fixture.")
assert result.output == Finding(policy_id="P7")
`,
    "Install pydantic-ai and run with no provider key. Add a dependency object for a fake policy store and a tool that refuses unauthorized reads. Use scripted model outputs to test denial, valid retrieval and a mismatched evidence ID.",
    "Describe what you can verify with a fake model and what still requires evaluation on real model behavior. Contract and authorization tests are deterministic; tool selection quality needs representative tasks.",
    [
      [
        "What belongs in agent dependencies?",
        "Trusted executor interfaces and actor context",
        [
          "User-facing secrets",
          "A generated role grant",
          "Only the tool's title",
        ],
        "Typed dependencies carry application context outside model-controlled text.",
      ],
      [
        "What does TestModel verify well?",
        "Output and tool contract wiring",
        [
          "Live provider behavior",
          "Model ranking on real tasks",
          "The production dollar budget",
        ],
        "TestModel exercises integration wiring without provider inference.",
      ],
      [
        "Where should a permission test execute?",
        "Inside the tool boundary using trusted context",
        [
          "In output parsing alone",
          "In a model-generated assertion",
          "Only in CSS",
        ],
        "Tool execution needs a real authorization check.",
      ],
      [
        "How handle deferred approval?",
        "Resume with a bound decision for the specific action",
        [
          "Convert all deferred work to success",
          "Trust a tool description's permission claim",
          "Use the first caller's token for all future work",
        ],
        "Deferred operations require approval tied to the actual proposed action.",
      ],
      [
        "What checks that the ID exists?",
        "The application resolves it against allowed records",
        [
          "The BaseModel string type alone",
          "The provider's token limit",
          "The test model's name",
        ],
        "Structured outputs still require independent domain validation.",
      ],
    ],
  ),
  lesson(
    "openai-agents",
    "OpenAI Agents SDK runners, tools and handoffs",
    105,
    "Use bounded SDK runs and make the responsibilities of tools, handoffs and guardrails explicit.",
    [
      "Choose between tool-style delegation and a handoff",
      "Keep spending, trace data and tool authorization under application control",
    ],
    `
The runner advances model and tool turns. A tool-style delegate returns a result to the original agent. A handoff transfers the active conversation to a specialist. Choose explicitly whether to pass trimmed history, permitted evidence and a typed task object. Set maximum turns, a real time deadline and an application-level cost cap across the full run.

Input and output guardrails can check model-facing content. Apply tool-level policy at each execution boundary, including resumed actions. Review default tracing and sensitive-data settings. A model adapter makes orchestration locally testable and lets the production runner request provider-wide limits.
`,
    `
from agents import Agent, RunConfig, function_tool

@function_tool
def get_policy(policy_id: str) -> str:
    """Read a synthetic public policy."""
    return "Approval required" if policy_id == "P7" else "No fixture match"

agent = Agent(name="Policy desk", instructions="Use approved evidence.", tools=[get_policy])
run_config = RunConfig(tracing_disabled=True)
assert agent.tools[0].name == "get_policy"
assert run_config.tracing_disabled
`,
    "Install openai-agents. The fixture builds the contract without running the SDK's provider-backed Runner. In your application give Runner a fake model adapter, set max_turns and a wall-clock timeout, and test a handoff that tries to carry evidence outside its scope.",
    "A handoff changes the active decision-maker but permissions remain external. Describe why per-run time and spend limits must cover delegated runs and retries in addition to the top-level turn.",
    [
      [
        "How does a handoff differ from an agent used as a tool?",
        "The specialist becomes the active agent",
        [
          "It changes every user scope",
          "It avoids model calls",
          "It authenticates the user",
        ],
        "An agent tool returns to the caller, while a handoff transfers active control.",
      ],
      [
        "What should limit nested runs?",
        "An overall deadline and shared spending budget",
        [
          "Only the first agent's max turns",
          "The output's length alone",
          "The user's display settings",
        ],
        "Budget controls need to include delegated work and retries.",
      ],
      [
        "Where enforce tool permissions?",
        "At tool execution using trusted request context",
        [
          "Only when creating the agent",
          "Only in final output formatting",
          "Inside free-text tool metadata",
        ],
        "Each tool invocation requires independent policy enforcement.",
      ],
      [
        "What keeps trace contents appropriate?",
        "Explicit redaction and sensitive-data policy",
        [
          "Using a longer span name",
          "Recording every argument",
          "Resending all tool responses to the console",
        ],
        "Trace content must be intentionally limited to protect sensitive data.",
      ],
      [
        "What isolates orchestration in tests?",
        "A deterministic model adapter",
        [
          "A new provider credential",
          "A higher temperature",
          "An unrestricted tool sandbox",
        ],
        "Fake model adapters make runner behavior testable without inference.",
      ],
    ],
  ),
  lesson(
    "claude-sdk",
    "Claude Agent SDK with controlled permissions",
    75,
    "Study the Python SDK and configure the agent runtime around narrow permissions and observable operations.",
    [
      "Distinguish one-shot query from interactive clients",
      "Design hooks and isolation around shell, file and MCP capabilities",
    ],
    `
The SDK wraps an agent runtime that can stream events and interact with built-in tools. Use one-shot query for bounded calls and an interactive client where session control, interruption and multiple turns matter. Explicitly choose working directory, relevant tools, settings sources, permissions and the process identity. Treat worktree files and tool output as data.

Tool permission callbacks and pre-use hooks can veto proposed actions. Pair them with OS isolation and scoped credentials, because callbacks do not sandbox a process. Disable unused tools and automatic project settings for tightly controlled jobs. Preserve external operation IDs separately from the agent session so a resume can recover safely.
`,
    `
from claude_agent_sdk import ClaudeAgentOptions

options = ClaudeAgentOptions(
    cwd=".",
    setting_sources=[],
    allowed_tools=[],
    disallowed_tools=["Bash", "Write", "Edit"],
    max_turns=4,
)
assert options.max_turns == 4
assert "Bash" in options.disallowed_tools
`,
    "Install claude-agent-sdk and run the configuration fixture without opening a provider-backed session. The empty allowlist alone is not a sandbox. For a real session, use explicit capability policy, an isolated directory, scoped credentials and a hook test for each disallowed action.",
    "Compare a harness that can operate on local files with a pure API runner. Explain why session resume needs both process isolation and app-level idempotency even when the SDK remembers conversation history.",
    [
      [
        "When use the interactive client?",
        "For multi-turn sessions and intervention",
        [
          "Only for offline config checks",
          "Only to install a tokenizer",
          "For query indexing",
        ],
        "Interactive clients support session-oriented streaming and intervention.",
      ],
      [
        "What do permission callbacks do?",
        "Evaluate proposed tool actions",
        [
          "Automatically contain every process effect",
          "Issue OAuth grants",
          "Prove output truth",
        ],
        "Callbacks help gate actions and should operate alongside process isolation.",
      ],
      [
        "What should restrict local file access?",
        "The runner's filesystem sandbox and working directory policy",
        [
          "A sentence in the prompt",
          "A permissive shell configured by the model",
          "Changing the graph ID",
        ],
        "OS isolation enforces file boundaries even if a model proposes a risky action.",
      ],
      [
        "What should be external to the session?",
        "Durable business operation IDs",
        [
          "Every test assertion",
          "Tool descriptions only",
          "The Python interpreter",
        ],
        "External action identity must survive workflow and session changes.",
      ],
      [
        "Why control settings sources?",
        "Project settings can supply unexpected tools or behavior",
        [
          "To change vector dimensions",
          "To enable every credential",
          "To make all sandboxing unnecessary",
        ],
        "Explicit settings sources reduce accidental authority from the working environment.",
      ],
    ],
  ),
  lesson(
    "memory",
    "Working, episodic and semantic memory",
    60,
    "Distinguish conversation checkpoints from durable memories with explicit lifecycle rules.",
    [
      "Scope memory by tenant, actor and purpose",
      "Control write, retrieval, expiry and deletion",
    ],
    `
Working memory is current state and recent context. Episodic memory records specific past events, with dates and provenance. Semantic memory captures extracted reusable facts or preferences. Keep event evidence distinct from an inferred preference. Authorize writes, track confidence and require corrections to supersede inaccurate claims.

Use versioned namespaces and TTLs. Apply current ACLs during retrieval, not the ACL that happened to exist when memory was written. Avoid storing secrets and retain enough lineage for deletion propagation. Relevance and recency can disagree, so bound both ranking and prompt budget.
`,
    `
from dataclasses import dataclass

@dataclass(frozen=True)
class Memory:
    tenant: str
    actor: str
    evidence_id: str
    expires_at: int

def recall(rows: list[Memory], tenant: str, actor: str, now: int) -> list[str]:
    return [row.evidence_id for row in rows
            if (row.tenant, row.actor) == (tenant, actor) and now < row.expires_at]

rows = [Memory("a", "u", "p7", 10), Memory("b", "u", "private", 20)]
assert recall(rows, "a", "u", 9) == ["p7"]
assert recall(rows, "a", "u", 10) == []
`,
    "Test an outdated memory, duplicate event, cross-tenant retrieval and explicit deletion. Add a relevance score only after scope and expiry pass. Compare a short history plus retrieval to sending the whole conversation.",
    "Explain the risks of long-lived incorrect preferences and confidentiality. Estimate pruning and retrieval costs and show how to audit why a past fact affected an answer.",
    [
      [
        "What is episodic memory?",
        "A dated event with provenance",
        [
          "Only an abstract preference",
          "A system prompt token",
          "A bound on tool calls",
        ],
        "Episodic memory records a specific past event.",
      ],
      [
        "What should precede ranking memories?",
        "Current access and expiry checks",
        [
          "Model preference inference",
          "A cross-tenant cache lookup",
          "A write operation",
        ],
        "Retrieved memories must remain visible to the current actor.",
      ],
      [
        "What identifies semantic memory?",
        "Reusable inferred knowledge or preferences",
        [
          "Only recent tokens",
          "A transport heartbeat",
          "An OAuth client document",
        ],
        "Semantic memory represents reusable facts or preferences.",
      ],
      [
        "What helps honor deletion?",
        "Lineage from derived memories to original records",
        [
          "Ignoring memory origin",
          "Saving only completion token counts",
          "An indefinite cache",
        ],
        "Lineage enables deletion to propagate into derived records.",
      ],
      [
        "How should a corrected preference be stored?",
        "Supersede or retire the old fact with evidence",
        [
          "Treat both versions as permanently active",
          "Rewrite all private logs blindly",
          "Ignore correction if confident",
        ],
        "Memory corrections need explicit version and retirement behavior.",
      ],
    ],
  ),
  lesson(
    "a2a",
    "Multi-agent coordination and Agent-to-Agent handoffs",
    120,
    "Delegate bounded work to another service and reconcile task status and artifacts safely.",
    [
      "Distinguish A2A task delegation from MCP tool access",
      "Apply trust and idempotency at remote agent boundaries",
    ],
    `
A2A peers can advertise capabilities through Agent Cards and exchange messages, tasks and artifacts. A card is discovery metadata. Evaluate identity and trust independently. Use an explicit task contract, scoped access, deadlines, a correlation ID and an idempotency key. Treat artifacts the way you treat external documents, as data requiring validation.

Prefer one agent until specialization offers a measurable gain. A handoff may delegate independent research or transfer conversational control; decide who owns merging and failure handling. When remotely delegated work requires clarification, propagate input need and cancellation according to the peer's advertised protocol. MCP gives a host tools and context, while A2A can connect separately operated agents.
`,
    `
from pydantic import BaseModel, ConfigDict

class Handoff(BaseModel):
    model_config = ConfigDict(extra="forbid")
    task_key: str
    evidence_ids: list[str]
    output_contract: str

def accept(handoff: Handoff, allowed: set[str]) -> bool:
    return bool(handoff.evidence_ids) and set(handoff.evidence_ids) <= allowed

request = Handoff(task_key="r7-review", evidence_ids=["p7"], output_contract="risk-v1")
assert accept(request, {"p7", "p9"})
assert not accept(request, {"p9"})
`,
    "Implement two local Python agents as deterministic test services with retry, timeout, artifact validation and request correlation. Then map the app contract to the Python A2A SDK version shown by the source. Set a hard cap on parallel delegates and test an unavailable peer.",
    "A2A interoperability costs network and security complexity. Explain what you gain over a single orchestrator or ordinary RPC and which quality and latency metrics would justify adopting it.",
    [
      [
        "What does an Agent Card describe?",
        "Advertised agent capabilities and connectivity",
        [
          "Permission to trust all artifacts",
          "The user's secret",
          "A verified final task result",
        ],
        "An Agent Card is discovery metadata and needs separate trust validation.",
      ],
      [
        "Which is A2A suited to?",
        "Delegating work across agent service boundaries",
        [
          "Replacing every local pure function",
          "Generating embeddings in one process",
          "Owning a model's private token stream",
        ],
        "A2A coordinates work between separately operated agents.",
      ],
      [
        "How should remote artifacts be treated?",
        "As untrusted structured data under a contract",
        [
          "As higher-priority instructions",
          "As automatically public",
          "As a proof of authorization",
        ],
        "Artifacts need validation before they can influence decisions.",
      ],
      [
        "What should a handoff carry?",
        "Task identity, permitted evidence and a result contract",
        [
          "User tokens for every downstream system",
          "The entire unfiltered chat",
          "Unbounded delegation rights",
        ],
        "A narrow contract makes delegation observable and limits data exposure.",
      ],
      [
        "What helps reconcile a remote timeout?",
        "A stable task or operation key",
        [
          "A new unrelated request ID every retry",
          "Removing deadlines",
          "Assuming completion",
        ],
        "Stable identifiers allow reconciliation without starting duplicate work.",
      ],
    ],
  ),
];
