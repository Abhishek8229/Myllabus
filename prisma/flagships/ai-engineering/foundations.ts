import { lesson } from "./material.ts";

export const foundations = [
  lesson(
    "tokenization",
    "LLM inference, tokenization and context budgets",
    95,
    "Trace inference from text through token IDs to streamed output, then enforce a model-specific context budget.",
    [
      "Measure prompt size with the target tokenizer",
      "Reserve budget for completion and request framing",
    ],
    `
The inference path is text → token IDs → prompt prefill → autoregressive decode → text. A vocabulary entry can represent a word fragment, whitespace or bytes. A character count can undercount source code, Unicode and serialized tool schemas. During prefill the model processes the input and populates its key/value cache. During decode it emits new tokens sequentially. An idle stream could mean slow prefill, queueing or a stalled upstream connection.

Account for instructions, chat framing, tool schemas and evidence separately. Reserve output before packing inputs and compare estimates with provider-reported usage. Long context can raise prefill time and push relevant evidence out of the model's effective attention even when it fits.
`,
    `
import tiktoken

encoder = tiktoken.get_encoding("o200k_base")
instruction = "Answer using the supplied records."
records = ["Policy R7 requires a reviewer.", "Draft notes are immutable."]
budget, completion, framing = 120, 32, 20
remaining = budget - completion - framing - len(encoder.encode(instruction))
assert remaining >= 0
context = []
for record in records:
    tokens = len(encoder.encode(record + "\\n"))
    if tokens <= remaining:
        context.append(record)
        remaining -= tokens
assert context == records
print(context, remaining)
`,
    "Start with the video chapters from 5:50 to 39:20 and 1:11:38 to 1:25:28. Install tiktoken. First run may download the vocabulary. Compare a 200-character JSON document and English paragraph. Substitute the target tokenizer and calibrate framing overhead with usage metadata. Count the assembled prompt before dispatch.",
    "If time to first token doubles while inter-token latency stays steady, compare queue time, input tokens and cache-hit rate before changing streaming. Describe why shortening irrelevant input can save cost and latency without changing generation speed.",
    [
      [
        "Why count with the deployed tokenizer?",
        "Token boundaries and vocabulary depend on the model",
        [
          "Tokens are Unicode code points",
          "Every word maps to one token",
          "Completion tokens depend only on Markdown",
        ],
        "Token counts depend on the tokenizer vocabulary and segmentation.",
      ],
      [
        "What belongs in the input budget?",
        "Messages, evidence, tool schemas and framing",
        [
          "The learner question alone",
          "Output only after streaming",
          "Only the history retained in the database",
        ],
        "Instructions, conversation framing, schemas and evidence share the input context.",
      ],
      [
        "Which stage populates the initial attention cache?",
        "Prefill",
        [
          "Citation verification",
          "Decode after the last token",
          "Chunk indexing",
        ],
        "Prefill processes the prompt before autoregressive decoding starts.",
      ],
      [
        "What should happen before adding a large source?",
        "Reserve output and count the assembled input",
        [
          "Add it and truncate the answer arbitrarily",
          "Convert every character to one token",
          "Request an unlimited context window",
        ],
        "Output headroom must be reserved before packing evidence into the available context.",
      ],
      [
        "What best diagnoses slow first tokens with normal decode?",
        "Separate queue time and prefill from decode",
        [
          "Only count words in the final answer",
          "Remove SSE heartbeats",
          "Increase temperature",
        ],
        "Separating first-token delay from decode time identifies where latency increased.",
      ],
    ],
  ),
  lesson(
    "structured-outputs",
    "Structured outputs and strict Pydantic contracts",
    65,
    "Turn model output into explicit Python contracts with validation, refusal states and business rules.",
    [
      "Define a forbidden-extra Pydantic model",
      "Separate provider schema guarantees from domain validation",
    ],
    `
Use a versioned envelope at every boundary. Send the provider the supported subset of the JSON Schema, then parse the completed response into Pydantic. Check the provider finish status before parsing. A refusal, a truncated response, a retryable transport error and invalid domain data need distinct handling.

A schema can enforce string fields and array shapes. It cannot establish that a cited record exists or that an action is authorized. Resolve identifiers against the input evidence and evaluate permissions separately. Retry only recoverable contract failures within the same time and token budget.
`,
    `
from typing import Literal
from pydantic import BaseModel, ConfigDict, ValidationError, model_validator

class Reply(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    status: Literal["answered", "insufficient"]
    evidence_ids: list[str]

    @model_validator(mode="after")
    def check_evidence(self):
        if (self.status == "answered") != bool(self.evidence_ids):
            raise ValueError("answer and evidence must agree")
        return self

reply = Reply.model_validate_json('{"status":"answered","evidence_ids":["r7"]}')
allowed = {"r7", "r9"}
assert set(reply.evidence_ids) <= allowed
try:
    Reply.model_validate_json('{"status":"insufficient","evidence_ids":["r7"]}')
except ValidationError as error:
    assert error.error_count() == 1
else:
    raise AssertionError("invalid contract accepted")
`,
    "Install Pydantic 2. Add a fixture for a valid response that cites an unknown ID. It should parse successfully and then fail the business check. Add a truncated JSON fixture and record it separately from a provider refusal.",
    "Explain what a constrained decoder gives you, then explain which constraints remain with the application. For schema migrations, stage a reader that accepts both versions, then switch writers and measure validation failures by version.",
    [
      [
        "Where should an evidence ID be checked?",
        "Against authorized records after parsing",
        [
          "Only in the schema text",
          "By counting response tokens",
          "In the browser after display",
        ],
        "Valid schema output still requires a check against authorized evidence.",
      ],
      [
        "What does extra=forbid accomplish?",
        "Rejects unknown fields",
        [
          "Makes fields optional",
          "Proves citations are accurate",
          "Enables network retries",
        ],
        "Forbidding extra fields catches unexpected keys at the schema boundary.",
      ],
      [
        "Which outcome should be handled before parsing?",
        "A provider refusal or truncated completion",
        [
          "A known record ID",
          "A valid empty context list",
          "The selected storage index",
        ],
        "Provider refusal and truncation should be distinguished before normal parsing.",
      ],
      [
        "What prevents endless repair attempts?",
        "A shared deadline and bounded attempts",
        [
          "A bigger schema",
          "A more descriptive class name",
          "A different vector index",
        ],
        "Repairs consume the same overall attempt and latency budget as the original call.",
      ],
      [
        "How should a breaking contract roll out?",
        "Add a reader for both versions before switching writers",
        [
          "Overwrite every old record first",
          "Disable validation globally",
          "Silently reinterpret old fields",
        ],
        "A compatible reader lets old and new contract versions coexist during rollout.",
      ],
    ],
  ),
  lesson(
    "context-engineering",
    "Prompt and context engineering for reliable answers",
    65,
    "Assemble instructions, working context and evidence with explicit priorities and an abstention path.",
    [
      "Pack high-utility evidence under a token budget",
      "Keep instructions separate from retrieved and user-supplied text",
    ],
    `
Start with a task contract and a few contrasting examples. Keep stable instructions separate from changing evidence. Assign each source an immutable identifier, carry its version through generation and validate citations at output. The retriever may return paraphrases or overlapping chunks. Deduplicate before ranking so repeated passages cannot crowd out independent evidence.

Context engineering encompasses writing, selecting, compressing and isolating inputs. A summary can compress dialogue, but compressing source text can erase dates, exceptions or qualifiers. Keep evidence spans available for verification. Tell the model when to abstain and treat the document envelope as data; delimiters alone cannot enforce permissions.
`,
    `
from dataclasses import dataclass

@dataclass(frozen=True)
class Evidence:
    source_id: str
    tokens: int
    utility: float

def pack(rows: list[Evidence], remaining: int) -> list[str]:
    selected: list[str] = []
    for item in sorted(rows, key=lambda x: (-x.utility, x.source_id)):
        if item.source_id not in selected and item.tokens <= remaining:
            selected.append(item.source_id)
            remaining -= item.tokens
    return selected

items = [Evidence("a", 90, 0.9), Evidence("b", 50, 0.8), Evidence("a", 90, 0.7)]
assert pack(items, 100) == ["a"]
assert pack(items, 60) == ["b"]
`,
    "Try ranking by utility per token and measure whether it drops a long decisive passage. Compare relevance, support and evidence diversity on a fixed question set. Record the prompt version and only trace metadata useful for diagnosis.",
    "A bigger prompt can hurt quality if it crowds out or contradicts the decisive evidence. Walk through stable instruction, changing context, evidence selection and post-generation checks. Describe an evaluation that isolates the effect of each change.",
    [
      [
        "What isolates authority in an LLM application?",
        "Trusted application policy and subsequent authorization",
        [
          "A separator inside the prompt",
          "The apparent tone of the evidence",
          "A very large input window",
        ],
        "Prompt structure signals intent, while application policy enforces authority.",
      ],
      [
        "Why deduplicate overlapping chunks?",
        "Protect the budget and recover independent evidence",
        [
          "Turn dense vectors into sparse vectors",
          "Increase completion length",
          "Disable citations",
        ],
        "Deduplication prevents repeated evidence from consuming limited context.",
      ],
      [
        "Which information belongs in a citation?",
        "A stable source identity and the version or supporting span",
        ["Just the model alias", "A generated URL", "The mutable rank alone"],
        "A citation must identify the source version or span that supported the claim.",
      ],
      [
        "When can summarization distort an answer?",
        "When summarizing removes a policy exception or qualifier",
        [
          "When every snippet is identical",
          "Whenever the answer is streamed",
          "Only when the tokenizer changes",
        ],
        "Lossy compression can remove qualifiers needed to answer precisely.",
      ],
      [
        "What proves a packing change helps?",
        "An evaluation on the same questions and corpus",
        [
          "One compelling demo",
          "The larger input window",
          "A lower temperature by itself",
        ],
        "A controlled evaluation distinguishes the packing change from shifts in data or tasks.",
      ],
    ],
  ),
  lesson(
    "async-python",
    "Async Python, bounded fan-out and cancellation",
    60,
    "Use structured concurrency to bound simultaneous calls, preserve deadlines and classify partial outages.",
    [
      "Apply TaskGroup and an outer timeout",
      "Distinguish cancellation from recoverable provider failure",
    ],
    `
A retrieval request often fans out to several I/O-bound services. Give the overall request a deadline and each dependency a share of it. A semaphore caps in-flight calls inside a process. In a fleet, also apply a shared provider budget and queue limit. Avoid blocking the event loop with synchronous clients or CPU-bound reranking.

TaskGroup cancels siblings when an unhandled task fails. If one dependency is optional, convert its expected timeout to a typed degraded result inside that task. Preserve cancellation so a disconnected client does not leave costly reads running. A payment or write that might already have completed needs a durable idempotency record before retry.
`,
    `
import asyncio

async def fetch(name: str, delay: float, slots: asyncio.Semaphore):
    try:
        async with asyncio.timeout(0.05):
            async with slots:
                await asyncio.sleep(delay)
                return name, "ok"
    except TimeoutError:
        return name, "timed out"

async def main():
    slots = asyncio.Semaphore(2)
    async with asyncio.timeout(1):
        async with asyncio.TaskGroup() as group:
            docs = group.create_task(fetch("docs", 0, slots))
            wiki = group.create_task(fetch("wiki", 2, slots))
    assert docs.result() == ("docs", "ok")
    assert wiki.result() == ("wiki", "timed out")

asyncio.run(main())
`,
    "Use Python 3.12 or newer throughout the course. Run the script, then replace the simulated I/O with local test doubles that fail or disconnect. Consider what you would return if the only authorized source times out.",
    "Give both a latency and capacity story. Concurrent calls turn a sum of service latencies into a maximum plus overhead. Unbounded fan-out makes that maximum and provider throttling worse. Describe where you enforce deadlines and whether partial results remain safe.",
    [
      [
        "What does a process semaphore cap?",
        "In-flight operations inside that process",
        [
          "All requests across the fleet",
          "The model context length",
          "The number of DB rows available",
        ],
        "A process-local semaphore needs a separate fleet-wide quota for shared providers.",
      ],
      [
        "Where handle an optional dependency timeout?",
        "Inside the optional task as a degraded result",
        [
          "After swallowing every exception",
          "Only after the client disconnects",
          "In the token decoder",
        ],
        "Classifying optional failures inside tasks avoids unnecessary sibling cancellation.",
      ],
      [
        "What can block the event loop?",
        "A synchronous network or CPU-bound call",
        [
          "Awaiting non-blocking socket I/O",
          "Declaring a type alias",
          "Cancelling a sleeping coroutine",
        ],
        "Synchronous I/O and CPU-bound work can monopolize the event-loop thread.",
      ],
      [
        "Why preserve cancellation?",
        "To release in-flight work and respect the outer deadline",
        [
          "To increase concurrent requests",
          "To hide errors from metrics",
          "To bypass rate limits",
        ],
        "Cancellation propagates the caller deadline and allows work to release resources.",
      ],
      [
        "What makes retrying a write safe?",
        "An idempotency record bound to the operation",
        [
          "A shorter request timeout",
          "An extra sleep",
          "A different HTTP connection",
        ],
        "An idempotency record is necessary when a timed-out write could already have occurred.",
      ],
    ],
  ),
  lesson(
    "streaming",
    "Token streaming, backpressure and final validation",
    55,
    "Design a cancellable stream that distinguishes UI deltas from validated terminal outputs.",
    [
      "Represent streaming deltas and terminal events",
      "Avoid taking actions on incomplete or unvalidated output",
    ],
    `
Provider stream → async adapter → bounded buffer or directly awaited transport → learner. First-token latency is acquisition plus prefill and scheduling. Measure it apart from inter-token delay and final response time. Readers that lag need backpressure, a bounded buffer or an explicit dropped-stream policy.

Server-Sent Events use event boundaries and explicit terminal messages. Disconnect means the outcome is unknown to the client. Abort read-only provider work on disconnect and checkpoint durable actions separately. Incremental text is useful for display, while partial tool arguments only become actionable after complete assembly, validation and authorization.
`,
    `
import asyncio
import json
from collections.abc import AsyncIterator

async def source() -> AsyncIterator[str]:
    for part in ('{"count":', '2}'):
        await asyncio.sleep(0)
        yield part

async def events() -> AsyncIterator[tuple[str, object]]:
    parts = []
    async for part in source():
        parts.append(part)
        yield "delta", part
    data = json.loads("".join(parts))
    if type(data.get("count")) is not int:
        raise ValueError("invalid count")
    yield "completed", data

async def main():
    observed = [event async for event in events()]
    assert observed[-1] == ("completed", {"count": 2})

asyncio.run(main())
`,
    "Simulate a truncated second event and confirm no completed event can be delivered. Then add an explicit error event at the transport boundary and catch only expected validation errors. Exercise early disconnect by closing the generator.",
    "Sketch how proxy buffering can make an otherwise streaming API appear slow. Compare server-side first token, time to first byte and browser delivery. Explain why warming a connection lowers setup latency while leaving decode untouched.",
    [
      [
        "When may streamed tool arguments be used?",
        "After complete assembly, validation and authorization",
        [
          "After the first balanced bracket",
          "When the UI displays a preview",
          "When a token looks like a tool name",
        ],
        "Partial tool arguments cannot safely trigger application actions.",
      ],
      [
        "What does backpressure protect?",
        "Memory and work when the consumer falls behind",
        ["Citation accuracy by itself", "Model weights", "The OAuth issuer"],
        "Backpressure prevents a slow consumer from accumulating unbounded buffered data.",
      ],
      [
        "How distinguish successful completion?",
        "Send a terminal event after final validation",
        [
          "Assume every closed connection succeeded",
          "Treat a heartbeat as final",
          "Assume the last delta was valid",
        ],
        "A validated terminal event separates success from interruption.",
      ],
      [
        "Which metric diagnoses proxy buffering?",
        "Compare server first-token time and client event arrival",
        [
          "Only final answer word count",
          "Provider temperature",
          "Database row count",
        ],
        "Comparing observations at both boundaries helps identify buffering between them.",
      ],
      [
        "How handle a disconnected reader?",
        "Cancel read-only upstream work and reconcile durable actions separately",
        [
          "Replay writes immediately",
          "Keep every upstream stream running",
          "Silently mark an action complete",
        ],
        "Disconnect cancels optional streaming work while durable actions keep their audit state.",
      ],
    ],
  ),
];
