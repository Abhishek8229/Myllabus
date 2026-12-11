import { lesson } from "./material.ts";

export const mcp = [
  lesson(
    "tool-calling",
    "Python tool calling, permission checks and idempotency",
    75,
    "Validate tool inputs and tie the model's proposed call to trusted identity and execution state.",
    [
      "Build an explicit tool dispatch contract",
      "Reconcile ambiguous writes without duplicating effects",
    ],
    `
A tool declaration describes an input schema and output contract. A model emits a call ID, tool name and arguments. The host assembles complete arguments, validates them, checks the authenticated actor and then invokes an allowlisted function. It returns structured results linked to the call ID. Handle unknown tools, malformed arguments and domain failures distinctly.

A call ID links the conversation to a result; a durable idempotency key links a business operation to its outcome across retries. Bind the key to actor, operation and canonical arguments. Persist state and use transaction or outbox semantics for external side effects. Treat timeouts as ambiguous until reconciliation.
`,
    `
from pydantic import BaseModel, ConfigDict, Field

class ReadPolicy(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    policy_id: str = Field(pattern=r"^P[0-9]{1,6}$")

def dispatch(name: str, payload: str, allowed: set[str]) -> dict[str, str]:
    if name != "read_policy":
        raise ValueError("unsupported tool")
    args = ReadPolicy.model_validate_json(payload)
    if args.policy_id not in allowed:
        raise PermissionError("scope denied")
    return {"id": args.policy_id, "status": "read"}

assert dispatch("read_policy", '{"policy_id":"P7"}', {"P7"})["id"] == "P7"
`,
    "Add schema tests for unknown fields and an authorized actor asking for a forbidden policy. Add a draft-write stub with a stored idempotency key and verify the same key with changed arguments is rejected.",
    "Explain which component executes the function, and what a timeout means if the upstream already committed a write. Outline reconciliation and why provider tool call IDs alone can be insufficient.",
    [
      [
        "Who executes a proposed function call?",
        "An authorized application dispatcher",
        [
          "The schema definition",
          "The argument JSON itself",
          "The model directly",
        ],
        "The host validates and authorizes a model proposal before invoking a tool.",
      ],
      [
        "Where does actor identity come from?",
        "Authenticated request context",
        [
          "Model-generated arguments",
          "A matching token in an article",
          "The tool description",
        ],
        "Tool identity must come from trusted authentication context.",
      ],
      [
        "What links a tool response back to generation?",
        "The provider call ID",
        ["The user's email", "A random document ID", "The token count"],
        "Call IDs associate results with the corresponding model tool call.",
      ],
      [
        "What should an idempotency record bind?",
        "Actor, operation and canonical arguments",
        [
          "Only the timestamp",
          "Only generation model tier",
          "Only the HTTP path",
        ],
        "Idempotency keys need operation and argument binding to prevent mismatched replay.",
      ],
      [
        "How handle a timed-out write?",
        "Reconcile its durable outcome before issuing another write",
        [
          "Repeat without checking",
          "Assume failure",
          "Remove the audit record",
        ],
        "A transport timeout can occur after the write was committed.",
      ],
    ],
  ),
  lesson(
    "mcp-spec",
    "MCP architecture and JSON-RPC 2.0",
    70,
    "Read the current MCP specification and distinguish host, client, server operations and permissions.",
    [
      "Classify tools, resources, and prompts",
      "Validate JSON-RPC request correlation and response shapes",
    ],
    `
The host coordinates the model, user, permissions and client connections. Each MCP client communicates with a server that exposes contextual capabilities. Tools execute typed operations. Resources address data by URI. Prompts are reusable interaction templates selected by the host or user. Server capability descriptions are untrusted input and do not grant permissions.

JSON-RPC requests have IDs; notifications do not, and receive no response. A response carries the request ID and exactly one of result and error. MCP 2026-07-28 moves discovery to an optional request and declares revision and capabilities on modern requests. Contrast the prior initialization handshake without treating its transport session as authentication.
`,
    `
def classify(message: dict[str, object]) -> str:
    if message.get("jsonrpc") != "2.0":
        raise ValueError("unsupported version")
    if "method" in message:
        return "request" if "id" in message else "notification"
    if "id" not in message or ("result" in message) == ("error" in message):
        raise ValueError("invalid response")
    return "response"

assert classify({"jsonrpc": "2.0", "id": 1, "method": "tools/list"}) == "request"
assert classify({"jsonrpc": "2.0", "method": "changed"}) == "notification"
assert classify({"jsonrpc": "2.0", "id": 1, "result": {}}) == "response"
`,
    "Use the linked specification to sketch discovery, tool listing, an invocation and its response. Extend the illustrative classifier with schema tests for IDs, methods and ambiguous envelopes. In the real service use the SDK codec.",
    "Explain MCP as a standardized application integration boundary. Describe how a host decides which tools to show a model, which resources to read and whether to accept server-provided prompts.",
    [
      [
        "Which component owns user integration and policy?",
        "The host",
        ["A resource URI", "The JSON-RPC ID", "The completion token stream"],
        "The host coordinates the learner, model, clients and permissions.",
      ],
      [
        "What identifies a JSON-RPC notification?",
        "It has a method and lacks a request ID",
        [
          "It returns a result and an error",
          "It needs an ID of zero",
          "It always starts a server session",
        ],
        "Notifications carry no request ID and have no response.",
      ],
      [
        "How do resources differ from tools?",
        "Resources identify accessible data, while tools invoke operations",
        [
          "Resources execute arbitrary shell code",
          "Tools have no schema",
          "Tools and resources must share a name",
        ],
        "Resources address contextual data while tools expose callable operations.",
      ],
      [
        "What correlates a response to its request?",
        "Its JSON-RPC ID",
        ["The authorization scope", "Its source title", "The prompt prefix"],
        "The response ID correlates the response to the originating request.",
      ],
      [
        "What did the modern revision change about discovery?",
        "It offers optional discovery with self-describing requests",
        [
          "It requires transport affinity for every request",
          "It transfers OAuth secrets in tool output",
          "It removes revision signaling",
        ],
        "The modern request envelope carries revision and capabilities without requiring an initialization session.",
      ],
    ],
  ),
  lesson(
    "mcp-python",
    "Build an MCP server with the official Python SDK",
    90,
    "Implement typed tools, URI-addressable resources and reusable prompts in the official SDK.",
    [
      "Build and test a Python MCP server",
      "Keep resource data and prompt instructions in separate trust domains",
    ],
    `
Use the repository's v2 examples and pin the SDK revision in the lab. Build one thin handler per business operation. Validate data at the edge and call testable pure Python services. Declare structured outputs with useful constraints, small response envelopes and stable evidence IDs.

A resource may expose a handbook under an application URI. A tool may look up a policy. A prompt offers a template for a task. The host cannot infer access from tool names, prompt text or resource URIs. Implement per-resource permissions and inspect the published tool schemas before dispatching.
`,
    `
from mcp.server import MCPServer

server = MCPServer("Policy desk")

def lookup(policy_id: str) -> dict[str, str]:
    return {"policy_id": policy_id, "state": "found" if policy_id == "P7" else "missing"}

@server.tool()
def read_policy(policy_id: str) -> dict[str, str]:
    """Look up a policy by its stable identifier."""
    return lookup(policy_id)

@server.resource("policy:handbook")
def handbook() -> str:
    return "High-impact changes need review."

@server.prompt()
def compare_policies(topic: str) -> str:
    return f"Compare approved policy evidence for {topic}."

if __name__ == "__main__":
    assert lookup("P7")["state"] == "found"
    server.run()
`,
    "Save as server.py with the official mcp v2 package. Launch through an MCP test client using stdio, enumerate the three capabilities and call read_policy. Stop the subprocess cleanly. This local fixture exposes public synthetic data. Add tenant-aware authentication before deploying any real records.",
    "Explain the benefit of thin SDK adapters: the same read function can be tested without network or model, and transport changes do not require rewriting business logic.",
    [
      [
        "Where should retrieval business logic live?",
        "In a service called by the SDK handler",
        [
          "Only in the model prompt",
          "In a tool description",
          "In connection setup",
        ],
        "Thin SDK handlers keep business logic reusable and testable.",
      ],
      [
        "A reusable interaction template is normally exposed as what?",
        "A prompt",
        ["A vector index", "A signed access token", "A JSON-RPC error"],
        "Prompts provide reusable interaction templates.",
      ],
      [
        "What should the tool return for citation?",
        "Stable evidence IDs and controlled data",
        [
          "Arbitrary generated links",
          "Resource credentials",
          "An unbounded corpus",
        ],
        "Stable identifiers make tool results verifiable under a bounded contract.",
      ],
      [
        "What must be checked before reading a private resource?",
        "Caller permission for that resource",
        [
          "Only its URI shape",
          "Only the tool name",
          "Only the transport version",
        ],
        "Resource discovery does not grant read authorization.",
      ],
      [
        "What verifies the SDK adapter itself?",
        "A client-server contract test that lists and invokes capabilities",
        [
          "A code formatter",
          "A prompt example alone",
          "A source popularity count",
        ],
        "Contract tests exercise the wire-level capability and result shapes.",
      ],
    ],
  ),
  lesson(
    "mcp-transport",
    "Local stdio and stateless Streamable HTTP",
    70,
    "Run a local MCP process, deploy a stateless HTTP adapter and test requests across replicas.",
    [
      "Choose a transport by trust boundary and deployment shape",
      "Preserve version, routing and cancellation semantics",
    ],
    `
Use stdio for a managed local child process. Keep protocol bytes on stdout and diagnostics on stderr. Limit the executable, environment, filesystem and process rights. Streamable HTTP uses a single endpoint for requests, with JSON or appropriate SSE responses under the selected revision. The old HTTP+SSE two-endpoint transport is legacy.

On the modern revision, requests carry protocol metadata and HTTP routing headers. Validate header values against the body. Use durable records or signed opaque continuation handles for application state. Keep the ASGI lifespan healthy, cap request size, validate Origin where applicable, enforce authentication per request and verify each stateless leg works across replicas.
`,
    `
from mcp.server import MCPServer

server = MCPServer("Policy desk")

@server.tool()
def status() -> dict[str, bool]:
    """Check fixture availability."""
    return {"available": True}

app = server.streamable_http_app(stateless_http=True, json_response=True)

if __name__ == "__main__":
    server.run()
`,
    "Save as server.py. Run it as a stdio subprocess first. For a local HTTP test, launch its app with Python's uvicorn module and use the SDK client to call tools/list and status through the default MCP path. Exercise two replicas with the same identity and no transport affinity. The fixture is loopback-only.",
    "Compare the startup and permission trade-offs of a local subprocess with the load-balancing and authorization requirements of remote HTTP. Describe modern headers, legacy sessions and why state still belongs outside the transport.",
    [
      [
        "Where send diagnostic output over stdio?",
        "stderr",
        [
          "stdout protocol frames",
          "A random JSON-RPC notification",
          "The authorization header",
        ],
        "Stdio reserves stdout for protocol traffic.",
      ],
      [
        "Where should continuation state live?",
        "A durable record or validated opaque handle",
        [
          "The load balancer worker's memory alone",
          "A user-generated tool name",
          "The completion cache",
        ],
        "Continuation state must survive changes in the serving replica.",
      ],
      [
        "What should follow down to the HTTP service?",
        "Version and routing information verified against the body",
        [
          "A trusted caller role taken from tool text",
          "The model's reasoning",
          "An unvalidated application secret",
        ],
        "Version and routing headers must agree with the request they describe.",
      ],
      [
        "What is a legacy two-endpoint transport?",
        "HTTP+SSE",
        ["Stdio", "Streamable HTTP", "OAuth authorization code"],
        "The older HTTP+SSE transport predates Streamable HTTP.",
      ],
      [
        "What verifies replica independence?",
        "Send successive legs to different replicas",
        [
          "Benchmark one process in a loop",
          "Increase session affinity",
          "Remove authentication",
        ],
        "Cross-replica requests verify the transport does not depend on local session state.",
      ],
    ],
  ),
  lesson(
    "mcp-continuations",
    "Multi Round-Trip elicitation and durable MCP Tasks",
    105,
    "Continue an interrupted tool call across replicas and track longer work through the Tasks extension.",
    [
      "Describe the input-required retry and task polling lifecycles",
      "Bind continuations to caller, action, expiry and replay controls",
    ],
    `
The modern request can return input_required with inputRequests and optional opaque requestState. The client asks the user and repeats the original request with inputResponses and the returned state. Do not perform the protected side effect before the answer has been validated. Each round is a fresh authorization check. Handle timeout, refusal, changed arguments and duplicate delivery explicitly.

Tasks are an opt-in extension in the 2026 revision. Persist the state before returning a handle. Poll tasks/get at the suggested cadence. A task that needs input surfaces requests through its status, then receives answers through tasks/update. Support tasks/cancel best effort and use explicit terminal result states, including when cancellation races completion. The Python SDK v2.3 does not provide a built-in modern Tasks runtime. Use a Python extension adapter and durable task service behind capability negotiation, or return a synchronous bounded result for peers without support. The 2025 experimental Tasks contract is different.
`,
    `
from dataclasses import dataclass

@dataclass(frozen=True)
class Pending:
    actor: str
    digest: str
    expires_at: int

def may_resume(state: Pending, actor: str, digest: str, now: int, approved: bool) -> bool:
    return approved and (state.actor, state.digest) == (actor, digest) and now < state.expires_at

pending = Pending("reviewer-7", "draft-v2", 200)
assert may_resume(pending, "reviewer-7", "draft-v2", 199, True)
assert not may_resume(pending, "reviewer-7", "draft-v3", 199, True)
assert not may_resume(pending, "reviewer-7", "draft-v2", 200, True)
`,
    "Treat Pending as a record already loaded from an authenticated store. Add atomic compare-and-set from pending to running, an operation key and a stored terminal result. Draw the positive and rejected elicitation paths, then add a Tasks polling fixture with a cancellation race and restart.",
    "Choose MRTR for a short interruption to gather input and Tasks for durable asynchronous execution. Describe what a second HTTP replica needs in order to resume each, and how polling backoff limits load.",
    [
      [
        "How does a modern client provide elicited input?",
        "Retry the original request with the supplied input responses and continuation state",
        [
          "Keep a mandatory transport session open",
          "Send unrestricted tool permissions",
          "Repeat a completely new action",
        ],
        "Modern elicitation carries the responses into another round of the originating request.",
      ],
      [
        "When may a server return a task handle?",
        "After the task exists durably and extension use is supported",
        [
          "Before persisting any state",
          "For every unsupported peer",
          "Only after every task completes",
        ],
        "A returned task handle must resolve immediately for a capable peer.",
      ],
      [
        "What submits mid-task input for modern Tasks?",
        "tasks/update",
        ["tasks/list", "tasks/result", "tools/list"],
        "The Tasks extension uses tasks/update for responses to pending input.",
      ],
      [
        "What must continuation approval bind?",
        "Caller, operation arguments and expiry",
        ["Only the tool name", "Only the HTTP port", "Only the model tier"],
        "Approval must apply to the specific actor and authorized operation within its validity window.",
      ],
      [
        "What does a lost poll response imply?",
        "The client can retry polling using the durable handle",
        [
          "The task necessarily failed",
          "The task must be duplicated",
          "Authorization is no longer needed",
        ],
        "Durable task handles let polling recover after transport failures.",
      ],
    ],
  ),
  lesson(
    "mcp-auth",
    "MCP OAuth, CIMD and least-privilege execution",
    90,
    "Secure the tool boundary with OAuth resource tokens, scoped identity and isolated workers.",
    [
      "Explain discovery, PKCE, issuer binding and CIMD",
      "Design sandboxing and deny unauthorized operations",
    ],
    `
Discover protected resource and authorization-server metadata from approved endpoints. In an authorization-code flow use PKCE, validate state and exact redirects, and validate the authorization response issuer per RFC 9207 before exchanging the code. CIMD describes a client through a published metadata document. It replaces dynamic registration as the preferred path and is distinct from authorization and proof of permissions. Bind stored credentials to their issuing server. For each request, verify signature or introspect as appropriate, then confirm audience, expiry, tenant and scopes. Never forward the resource token unchanged to another service.

Pin trusted MCP server and tool identities and monitor catalog schema changes. Restrict runner filesystem, credentials, CPU, network and outbound destinations. Give read and write services independently scoped identities. Gate sensitive writes with verified human decision and recheck permission after resume. Origin validation matters at the HTTP boundary, but cannot replace OAuth.
`,
    `
from dataclasses import dataclass

@dataclass(frozen=True)
class VerifiedGrant:
    issuer: str
    audience: str
    tenant: str
    scopes: frozenset[str]
    expires_at: int

def allows(grant: VerifiedGrant, tenant: str, required: str, now: int) -> bool:
    return (grant.issuer == "intranet-idp" and grant.audience == "policy-mcp"
            and grant.tenant == tenant and now < grant.expires_at
            and required in grant.scopes)

grant = VerifiedGrant("intranet-idp", "policy-mcp", "legal", frozenset({"read"}), 100)
assert allows(grant, "legal", "read", 99)
assert not allows(grant, "legal", "draft", 99)
assert not allows(grant, "finance", "read", 99)
`,
    "The lab consumes claims after real token verification. Test wrong audience, cross-tenant read, expired grant and authorization changes after approval. Record denial reasons without storing tokens. Check the selected SDK's authorization settings against the current specification.",
    "Separate authentication, delegated authorization and sandboxing. If an authenticated tool gets compromised, narrow egress and an isolated short-lived work identity limit what it can reach.",
    [
      [
        "What does CIMD supply?",
        "A published client metadata description",
        [
          "A grant of tool privileges",
          "An access token",
          "A cache of user passwords",
        ],
        "Client ID Metadata Documents describe clients and do not confer permissions.",
      ],
      [
        "What must a resource server verify about a token?",
        "Its trusted issuer, audience, expiry and applicable authority",
        [
          "Only its size",
          "The model that generated it",
          "Only that it is present",
        ],
        "The resource must validate token integrity and authorized use for that audience.",
      ],
      [
        "Why validate the authorization response issuer?",
        "To bind the returned code to the expected issuer",
        [
          "To increase output tokens",
          "To avoid TLS",
          "To change JSON-RPC correlation",
        ],
        "RFC 9207 issuer validation binds an authorization response to the intended server.",
      ],
      [
        "What constrains a compromised runner?",
        "Minimal filesystem, network and credential permissions",
        [
          "More tools with shared credentials",
          "A broad root process",
          "A louder system prompt",
        ],
        "Isolation limits what a compromised tool process can access.",
      ],
      [
        "What should a downstream service receive?",
        "A credential scoped to its own authority and audience",
        [
          "The MCP server's incoming bearer token",
          "The user's full browser session",
          "A token embedded in the answer",
        ],
        "Credentials should be issued for the downstream service rather than passed through unchanged.",
      ],
    ],
  ),
];
