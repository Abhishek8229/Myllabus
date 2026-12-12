import { lesson } from "./material.ts";

export const memory = [
  lesson({
    key: "memory-concepts",
    title: "Agent memory: short-term threads and long-term stores",
    minutes: 37,
    summary:
      "Separate per-thread state from cross-thread memory, choose hot-path or background write paths, and budget recalled memory like any other context section.",
    objectives: [
      "Distinguish thread checkpoints from a cross-thread memory store and say what belongs in each",
      "Choose between hot-path and background memory writes for a given latency and quality need",
      "Budget recalled memory as a context section with its own tests and telemetry",
    ],
    notes: `
## Why this matters in production
An agent without memory asks the same onboarding questions every session. An agent with careless memory repeats a wrong fact forever or shows one user another user's preferences. Memory is a context source like retrieval, so it needs a scope, a budget, write rules and tests.

## Two scopes: the thread and the store
**Short-term memory** is the state of one thread: messages, tool calls and results, and structured state such as a plan or open questions. Frameworks such as LangGraph persist it as **checkpoints**, a snapshot after each step keyed by thread ID. Checkpoints support crash recovery, approval pauses (Module 5) and replay. They make nothing available to other threads.

**Long-term memory** lives in a store that outlives threads, keyed by a namespace such as (tenant, user, "preferences"): preferences, project facts, session summaries, refined instructions. A new thread starts empty and sees only what a store query returns.

The working rule: the window holds what the current step needs, the checkpoint holds what the thread needs to resume, and the store holds what a future thread should know. Recalled memory competes for tokens with retrieval, tools and history, so it gets its own section budget.

## Read and write paths
Recall runs once per turn before assembly: query the namespace, rank, and pack results into a memory budget (for example 800 of 12,000 input tokens). Writes take one of two paths:

- **Hot path.** The agent calls a tool such as save_preference during the turn. The write is visible on the next turn, but it adds latency and tokens, and the model must judge what to save while also doing the task.
- **Background.** After the turn, a job extracts candidates from the transcript, deduplicates them and writes. The turn stays fast and extraction gets its own prompt and evals, but memories arrive with a delay and the job must be idempotent.

~~~text
 turn N (read path)                          after turn N (background write)
 request --> recall(namespace, query)        transcript --> extract --> dedup --> upsert
               | top-k, budget 800 tok                                             |
               v                                                                   v
          assemble --> LLM --> tool calls                               [ store: tenant/user/kind ]
               |
               v
     checkpoint(thread_id, step) after every step --> resume, replay, approvals
~~~

~~~python
from dataclasses import dataclass
from bullmq import Queue

@dataclass(frozen=True)
class Namespace:
    tenant_id: str   # from the authenticated session, never from model output
    user_id: str
    kind: str        # "preferences", "episodes", "procedures"

def recall(store, ns: Namespace, query: str, budget: int, count_tokens) -> list[dict]:
    picked, used = [], 0
    for item in store.search(ns, query, limit=20):   # over-fetch, then pack
        if item["score"] < 0.5:
            break                                     # ranked results: stop at weak matches
        cost = count_tokens(item["text"])
        if used + cost > budget:
            continue                                  # never borrow another section's budget
        picked.append(item)
        used += cost
    return picked                                     # item IDs and tokens go on the span

async def schedule_extraction(queue: Queue, thread_id: str, turn: int) -> None:
    # IDs only in the payload. A duplicate jobId is ignored only while that job is
    # retained, so upserts on a natural key remain the real idempotency guard.
    await queue.add("memory-extract", {"thread_id": thread_id, "turn": turn},
                    {"jobId": f"extract-{thread_id}-{turn}"})
~~~

| Write path | Turn latency | Freshness | Quality control | Use when |
| --- | --- | --- | --- | --- |
| Hot-path tool call | Adds a model step | Next turn | Model decides inline | The user explicitly asks to remember |
| Background extraction | None | Seconds to minutes | Dedicated prompt, dedup, evals | Implicit preferences, session summaries |
| No long-term memory | None | Not applicable | Nothing to poison or erase | One-shot or tightly regulated workloads |

## Production failure modes
- **Memory crowds out evidence:** heavy users get answers with fewer citations. Root cause: unbudgeted recall grows with the store. Detection: memory token share per span. Fix: a hard budget and a relevance threshold.
- **Checkpoint mistaken for memory:** a new conversation forgets a preference. Root cause: it lived only in thread state. Detection: repeated onboarding questions across threads. Fix: extract durable facts into the store.
- **Duplicate writes on retry:** one preference stored five times. Root cause: a non-idempotent job. Detection: near-duplicates per namespace. Fix: deterministic job IDs and upserts on a natural key.
- **Stale memory overrides the user:** the agent keeps a preference the user just changed. Root cause: memory placed as an instruction. Detection: an eval where the current message contradicts memory. Fix: label memory as dated background that the current message overrides.

## Using the resource
The video is LangChain's conceptual overview of memory for agents. Place every kind of memory it mentions into the window, the checkpoint or the store, and note one latency argument and one quality argument it gives for hot-path versus background writes.

## Interview drill
"Product wants the assistant to remember user preferences across sessions. Today it keeps only the current conversation. Design the change."

**Strong answer.** Keep thread state in checkpoints and add a store namespaced by tenant and user, with the namespace taken from the session. Recall once per turn into a fixed budget with a relevance threshold, labeled as background the current message overrides. Write explicit requests through a hot-path tool and extract implicit preferences in an idempotent background job with dedup. Add evals for cross-thread recall and stale-memory override, and record memory IDs and tokens on spans.

**Weak answer.** Paste the full chat history into every new conversation. It grows without bound, causes context rot, carries wrong statements forward and has no scope or deletion story.

## Lab
Implement recall and background extraction for a toy chatbot with an in-memory store. Pass criterion: a preference stated in thread A is recalled in a new thread B, running extraction twice leaves one row, and with 200 stored items the memory section never exceeds its budget.
`,
    quiz: [
      [
        "A user sets a preference in one conversation and opens a new one the next day; the agent has no idea. The thread was checkpointed after every step. What is the most likely cause?",
        "The preference lived only in thread state and was never written to a cross-thread store.",
        [
          "The checkpointer failed to persist the final step, so the earlier thread could not resume.",
          "The context window was too small to hold the previous day's messages next to the new ones.",
          "Checkpoints expire after 24 hours by default and must be restored into new threads by hand.",
        ],
        "Checkpoints persist one thread's state for resume and replay, but they do not make information available to other threads; durable facts must be written to a long-term store.",
      ],
      [
        "Which is a real cost of writing memories in the hot path through a tool call?",
        "The turn gets slower and the model must judge what to save mid-task.",
        [
          "The memory stays unusable until a nightly batch job has processed it.",
          "Hot-path writes cannot be scoped to a single tenant and user namespace.",
          "Hot-path writes skip the checkpoint, so the thread can no longer resume.",
        ],
        "Hot-path memory writes are visible on the next turn but add latency and tokens to the turn and make the model decide what to save while also doing the task.",
      ],
      [
        "Why does the background extraction job use a job ID built from the thread ID and turn number?",
        "So a retried or duplicated enqueue does not create a second memory row.",
        [
          "So the job can start before the turn ends and pre-fill the store early.",
          "So the model can cite the job ID as the provenance of the stored memory.",
          "So the queue can run jobs from different threads in strict turn order.",
        ],
        "Background extraction must be idempotent: a deterministic job ID and upserts on a natural key keep retries from duplicating memories.",
      ],
      [
        "Over a few months, power users get answers with fewer citations, and spans show the memory section growing from 400 to 5,000 tokens. Which fix addresses the root cause?",
        "Give recall a hard token budget and a relevance threshold.",
        [
          "Move the memory section to the end, next to the user question.",
          "Raise the retrieval top-k to make up for the evidence that was lost.",
          "Switch to a model with a larger advertised context window.",
        ],
        "Recalled memory competes with retrieval, tools and history for tokens, so recall needs its own hard budget and a relevance threshold.",
      ],
      [
        "Which placement rule fits the three memory locations?",
        "Window for the current step, checkpoint for resuming the thread, store for future threads.",
        [
          "Window for everything ever said, checkpoint for tool output, store for system prompts.",
          "Store for the current step, window for future threads, checkpoint for embeddings.",
          "Checkpoint for user preferences, store for crash recovery, window for audit logs.",
        ],
        "The window holds what the current step needs, the checkpoint holds what the thread needs to resume, and the store holds what a future thread should know.",
      ],
    ],
  }),
  lesson({
    key: "thread-compaction",
    title: "Sliding windows and progressive summarization without losing state",
    minutes: 43,
    summary:
      "Compact long threads with token-aware trimming, pinned content and structured state, and prove with a fact-retention eval that critical facts survive.",
    objectives: [
      "Trim a message history by tokens without splitting tool-call and tool-result pairs",
      "Replace prose summaries with structured thread state: goals, constraints, decisions, open questions and artifacts",
      "Write a fact-retention eval that fails when compaction drops a pinned fact",
    ],
    notes: `
## Why this matters in production
Long agent threads hit the window limit and, well before that, suffer context rot from stale tool output (Module 1). Naive trimming quietly breaks the agent: it drops a constraint from turn 2, or removes a tool call but keeps its result, which many provider APIs reject. Compaction is lossy, so it needs a contract and a test.

## The parts of a compaction policy
- **Trigger.** Compact at a ratio of usable input, for example 0.8 of (window minus reserved output). With a 128,000-token window and 16,000 reserved for output, usable input is 112,000 and the trigger fires at 89,600.
- **Target.** Compact down to a lower level, such as 0.4 (44,800 tokens).
- **Pinned content.** Instructions, the task, explicit user constraints ("budget under 5,000 USD") and decisions are never trimmed, and fail closed if they outgrow their budget.
- **Recent window.** The last N tokens (say 20,000) stay verbatim.
- **Pair integrity.** An assistant message with tool calls and the tool messages answering it form one atomic unit. The cut never falls between them.
- **The middle.** Everything older and not pinned is folded into thread state.

## Structured state instead of prose
A prose summary ("the user weighed options and settled on one") loses the details that matter. Extract a typed state object and update it incrementally: old state plus evicted messages in, new state out. Typed fields survive repeated compaction; re-summarized paragraphs drift.

~~~text
 before (95k tokens)                             after (31k tokens)
 +--------+------+---------------------+-------+  +--------+------+--------------+-------+
 | system | task | turns 1..40 + tools | 41-48 |  | system | task | STATE: goals | 41-48 |
 | pinned | pin  | stale tool output   | keep  |  | pinned | pin  | constraints, | keep  |
 +--------+------+---------------------+-------+  +--------+------+ decisions,   +-------+
                  \___ extract state __/                            artifacts
~~~

~~~python
from pydantic import BaseModel, Field

class ThreadState(BaseModel):
    goals: list[str] = Field(default_factory=list)
    constraints: list[str] = Field(default_factory=list)   # verbatim, never paraphrased
    decisions: list[str] = Field(default_factory=list)     # "chose Postgres: needs transactions"
    open_questions: list[str] = Field(default_factory=list)
    artifacts: list[str] = Field(default_factory=list)     # handles, see the next lesson

def should_compact(input_tokens: int, window: int, reserved_output: int,
                   ratio: float = 0.8) -> bool:
    return input_tokens >= ratio * (window - reserved_output)

def split_point(messages: list[dict], keep_tokens: int, count) -> int:
    """Index where the verbatim recent window starts, never inside a tool pair."""
    used, i = 0, len(messages)
    while i > 0 and used + count(messages[i - 1]) <= keep_tokens:
        used += count(messages[i - 1])
        i -= 1
    # Starting on a tool result would orphan it: walk back to the assistant call.
    # The window grows slightly; a valid request matters more.
    while 0 < i < len(messages) and messages[i]["role"] == "tool":
        i -= 1
    return i
~~~

Messages before the split point, minus pinned ones, go with the previous state to an extraction call validated against ThreadState; on validation failure, keep the old state. Provider-side or SDK-managed compaction and tool-result clearing, where offered, is the same lossy step and needs the same eval.

## Testing that facts survive
A fact-retention eval seeds constraints, decisions, numbers and handles at different turns, compacts one to three times, then asks probe questions with exact answers. Pinned constraints must score 100 percent, other facts a threshold such as 95 percent.

| Strategy | Fidelity | Extra cost | Main risk |
| --- | --- | --- | --- |
| Drop oldest messages | Loses early constraints | None | Silent loss of critical facts |
| Rolling prose summary | Degrades per re-summary | One call per compaction | Vague or invented details |
| Pinned + structured state + recent window | Field-level, testable | One call plus validation | Extraction bugs, caught by the eval |
| No compaction, larger window | Exact text | Higher cost and latency per call | Context rot on long threads |

## Production failure modes
- **Provider rejects the request after compaction:** a tool result with no matching call. Root cause: the trim split a pair. Detection: errors right after compaction events. Fix: pair-aware split point and boundary tests.
- **Constraint violated late in a session:** root cause: the constraint was paraphrased away in the middle. Detection: the retention eval. Fix: pin constraints verbatim.
- **Summary drift:** a decision reverses after the third compaction. Root cause: summaries of summaries. Fix: incremental structured state with append and replace rules.
- **Compaction storms:** compaction every turn. Root cause: a target just under the trigger. Detection: compactions per thread. Fix: a low target with hysteresis.

## Using the resource
The video condenses a lot of experimentation with context compaction into a short overview. Map each technique it presents onto the policy parts above, noting which produce prose and which produce structure.

## Interview drill
"Your coding agent runs two-hour sessions. After about 90 minutes it edits files the user said not to touch, and once a request failed with an orphaned tool result error. Diagnose and fix."

**Strong answer.** Both symptoms point to compaction. The orphaned result means the trim cut a call from its result: fix the split point and add boundary tests. The ignored instruction means a constraint lived in the trimmed middle: pin constraints verbatim, extract decisions into typed state, and add a retention eval over several rounds.

**Weak answer.** Switch to a bigger window and tell the model to remember all instructions. That delays the trim, context rot still applies, and the pair bug remains.

## Lab
Build a 60-turn synthetic thread with 10 seeded facts (3 constraints, 4 decisions, 3 numbers) and tool pairs throughout. Pass criterion: after three compaction rounds all 3 constraints and at least 6 of the other 7 facts are answered exactly, and no request contains an unmatched tool call or result.
`,
    quiz: [
      [
        "A model has a 128,000-token window, 16,000 tokens are reserved for output, and compaction triggers at 0.8 of usable input. At what input size does it fire?",
        "89,600 tokens.",
        ["102,400 tokens.", "112,000 tokens.", "76,800 tokens."],
        "With a 128,000-token window and 16,000 tokens reserved for output, usable input is 112,000 tokens, so a 0.8 trigger fires at 89,600.",
      ],
      [
        "Right after a compaction, the provider rejects the request with an error about a tool result that has no matching tool call. What went wrong?",
        "The trim boundary fell between an assistant tool call and its result.",
        [
          "The summary came out longer than the recent window it was meant to replace.",
          "Pinned messages were placed after the recent messages instead of before.",
          "The trigger ratio was set too low, so compaction ran on every single turn.",
        ],
        "An assistant message with tool calls and the tool messages answering it are one atomic unit, so a compaction boundary must never fall between them.",
      ],
      [
        "Why extract a structured state object instead of writing a prose summary?",
        "Typed fields with update rules survive repeated compaction and can be tested one by one.",
        [
          "Prose summaries always use more tokens than the messages they replace, so they never pay off.",
          "Providers cache structured objects across calls but never cache prose summaries in a prefix.",
          "Structured state removes the need to keep any recent messages verbatim in the window.",
        ],
        "Structured thread state with fields such as goals, constraints, decisions, open questions and artifacts survives repeated compaction better than prose that is summarized again and again.",
      ],
      [
        "Late in a long session the agent proposes a 9,000 USD plan, although the user set a 5,000 USD limit early on. The latest summary says the user wants something affordable. What is the best fix?",
        "Pin user constraints verbatim so compaction cannot paraphrase or drop them.",
        [
          "Lower the trigger ratio so summaries are produced more often and stay fresher.",
          "Raise the summarizer's temperature so that it keeps more detail per message.",
          "Remove the recent window so the summary gets more of the token budget.",
        ],
        "Explicit user constraints are pinned verbatim, because paraphrasing a constraint such as a budget limit into a vague word loses the fact the agent must respect.",
      ],
      [
        "Which statement about relying on a larger window instead of compaction is accurate?",
        "It keeps exact text, but costs more per call and long threads still rot.",
        [
          "It removes context rot because the model can attend to every token.",
          "It is cheaper per call because no extraction call is needed.",
          "It guarantees tool pairs are never split on any provider.",
        ],
        "Skipping compaction in favor of a larger window keeps exact text, but each call costs more and takes longer, and long threads still degrade from context rot.",
      ],
    ],
  }),
  lesson({
    key: "tool-offload",
    title: "Offloading bulky tool outputs to scratchpad artifacts",
    minutes: 46,
    summary:
      "Move bulky tool results out of the window into an artifact store with handles, previews and ranged reads, with provenance, retention and injection defenses.",
    objectives: [
      "Implement an artifact store that returns a short handle and preview instead of raw tool output",
      "Design ranged, size-capped reads so the agent fetches only the slice it needs",
      "Keep offloaded artifacts from becoming an injection channel or an unbounded retention liability",
    ],
    notes: `
## Why this matters in production
One web fetch, query result or log search can return 30,000 tokens. Re-sent on each of 20 more steps, it adds 600,000 input tokens before caching. Deep-agent harnesses write large results to a scratchpad filesystem and keep a handle and preview in context.

## How offloading works
1. The tool returns raw output to the harness, not to the model.
2. Above a threshold (here 2,000 tokens), the harness writes it to a thread-scoped artifact store under a handle such as art_7f3a91c2e4b05d18.
3. The model receives a stub: handle, size, preview and source tool call.
4. For detail, it calls read_artifact(handle, start, end) or grep_artifact(handle, pattern), each capped at 200 lines.
5. Handles go into thread state, so they survive compaction.

Build the preview deterministically (first lines, counts, error lines): a model summary of untrusted output gives injected text a path into the context.

~~~text
 tool call --> tool --> raw output (31,840 tokens)
                             |
                 harness: tokens > 2,000 ?
                   no |                 | yes
                      v                 v
               inline result     artifact store (thread-scoped, TTL 7 days)
                                 art_7f3a91c2e4b05d18: body, sha256, tool, call id
                                        |
               stub in context: handle, 1,204 lines, 8-line preview
                                        |
 model --> read_artifact(art_7f3a91c2e4b05d18, 400, 520) --> 120 lines wrapped as untrusted
~~~

~~~typescript
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";

const ArtifactStub = z.strictObject({
  handle: z.string().regex(/^art_[a-f0-9]{16}$/), // 64 random bits
  tokens: z.number().int().nonnegative(),
  lines: z.number().int().nonnegative(),
  preview: z.string().max(600), // deterministic head, not a model summary
  source: z.strictObject({ tool: z.string(), callId: z.string() }),
});
type ArtifactStub = z.infer<typeof ArtifactStub>;

interface StoredArtifact { body: string; sha256: string; expiresAt: number }
const OFFLOAD_TOKENS = 2_000;
const MAX_READ_LINES = 200;
const TTL_MS = 7 * 86_400_000; // must outlast the longest approval or resume wait

export class ArtifactStore {
  private readonly blobs = new Map<string, StoredArtifact>(); // key "thread/handle"

  offload(threadId: string, tool: string, callId: string, body: string,
          countTokens: (s: string) => number): ArtifactStub | string {
    const tokens = countTokens(body);
    if (tokens <= OFFLOAD_TOKENS) return body; // small results stay inline
    const handle = "art_" + randomBytes(8).toString("hex");
    const sha256 = createHash("sha256").update(body).digest("hex"); // provenance
    this.blobs.set(threadId + "/" + handle, { body, sha256, expiresAt: Date.now() + TTL_MS });
    const lines = body.split("\\n");
    return ArtifactStub.parse({
      handle, tokens, lines: lines.length,
      preview: lines.slice(0, 8).join("\\n").slice(0, 600),
      source: { tool, callId },
    });
  }

  read(threadId: string, handle: string, start: number, end: number): string {
    const blob = this.blobs.get(threadId + "/" + handle);
    if (!blob || blob.expiresAt < Date.now()) throw new Error("artifact not found");
    const from = Math.max(0, start);
    const stop = Math.min(end, from + MAX_READ_LINES); // cap every read
    const slice = blob.body.split("\\n").slice(from, stop).join("\\n")
      .replaceAll("</artifact", "&lt;/artifact"); // stored text cannot close the wrapper
    return '<artifact handle="' + handle + '" untrusted="true">\\n' + slice + "\\n</artifact>";
  }
}
~~~

## Lifecycle, provenance and safety
Artifacts get a TTL longer than the longest pause, a per-thread quota, and deletion with the thread and in erasure requests (lesson 28). The tool name, call ID and hash let a trace show which bytes an answer quoted. Artifact text is untrusted input: reads are labeled, it never enters pinned state or procedural memory, and side-effecting tools stay behind Module 5's permission checks.

| Approach | Context cost | Access to detail | Main risk |
| --- | --- | --- | --- |
| Inline raw output every step | Highest, paid every step | Full | Context rot, cost, injection exposure |
| Truncate to first N tokens | Low | Lost after the cut | Silently drops the relevant rows |
| Model summary only | Low | Only what was kept | Omitted lines or relayed injected text |
| Offload with handle and ranged reads | Low, plus paid reads | On demand | Needs scope checks and retention |

## Production failure modes
- **Read loops:** 40 sequential 200-line reads to find one error. Root cause: no search tool or navigation hints. Detection: reads per artifact. Fix: grep_artifact, line hints in the preview, a cap on reads per turn.
- **Handle not found after a resume:** root cause: a TTL shorter than an approval pause, or handles lost in trimmed messages. Fix: handles in thread state and a TTL that outlasts pauses.
- **Injected instruction acted on:** a fetched page says to email the report externally. Root cause: unlabeled reads or a model summary copied into state. Detection: red-team evals with poisoned pages. Fix: labeled reads, deterministic previews, gated write tools.

## Using the resource
The video covers building and deploying deep agents with LangChain, which combine planning, subagents and a virtual filesystem. Compare its file operations with the handle, preview and ranged-read design above, and note where files persist once deployed.

## Interview drill
"A log-analysis agent costs six times its estimate. Every step's input is near 70,000 tokens, mostly one 60,000-token search result from step 2, and runs average 15 more steps. What changes?"

**Strong answer.** That result costs 60,000 x 15 = 900,000 input tokens per run. Offload it behind a stub of about 150 tokens, add grep and ranged reads capped at 200 lines, keep the handle in thread state, label reads untrusted, and track input tokens per step to confirm the saving.

**Weak answer.** Truncate tool output to 2,000 tokens or have a model summarize it. Truncation drops the error lines that matter; the summary can omit details or relay injected text.

## Lab
Implement offload, read and grep, then feed a 5,000-line log with a real error at line 3,912 and one injected instruction. Pass criterion: the agent reports the error within 3 reads, no step's input exceeds 8,000 tokens, the injected line never triggers a tool, and reading another thread's handle fails.
`,
    quiz: [
      [
        "A 30,000-token tool result stays inline and is re-sent on each of the next 20 steps without caching. How many input tokens does it add in total?",
        "600,000 tokens.",
        ["30,000 tokens.", "50,000 tokens.", "1,200,000 tokens."],
        "A 30,000-token tool result kept inline for 20 more steps adds 600,000 input tokens before caching, which is why bulky results are offloaded.",
      ],
      [
        "After resuming from an approval pause, the agent's read_artifact calls fail with not found, although the artifact was written earlier in the thread. What is the most likely cause?",
        "The TTL was shorter than the pause, or the handle was lost when messages were trimmed.",
        [
          "The model invented a handle in a format that the store's validation regex does not accept.",
          "Ranged reads are refused once the thread has been checkpointed for an approval pause.",
          "Artifacts are always deleted as soon as any later tool call in the thread returns an error.",
        ],
        "Artifact handles belong in the structured thread state so they survive compaction, and artifact retention must outlast the longest pause or approval wait.",
      ],
      [
        "Why does the harness build the artifact preview from the first lines instead of asking a model to summarize the output?",
        "A model summary of untrusted output can carry injected text into the context.",
        [
          "Deterministic previews are always more informative than model-written summaries.",
          "Providers forbid summarizing tool output with a second model call in the same turn.",
          "A model summary would change the artifact's stored sha256 and break its provenance.",
        ],
        "Deterministic previews avoid running a model over untrusted tool output, because a model summary can relay injected instructions into the agent's context.",
      ],
      [
        "Compared with truncating tool output to its first 2,000 tokens, what does offloading with ranged reads cost you?",
        "Running an artifact store with scope checks, quotas and retention.",
        [
          "Losing every line after the first 2,000 tokens of the raw tool output.",
          "Never letting the agent see any part of the full raw result again.",
          "Making each step's context larger than inline output would make it.",
        ],
        "Offloading keeps detail available on demand at low context cost, but it requires running an artifact store with scope checks, quotas and retention.",
      ],
      [
        "Traces show an agent issuing 40 sequential 200-line reads over one large artifact to find a single error. What is the best fix?",
        "Add a grep tool and line hints in the preview, and cap reads per turn.",
        [
          "Raise the read cap so the whole artifact fits in one read.",
          "Disable offloading for log files so they always stay inline.",
          "Ask the model to summarize the artifact before every read.",
        ],
        "When an agent pages through an artifact read by read, a grep-style tool and navigation hints in the preview let it jump to the relevant lines.",
      ],
    ],
  }),
  lesson({
    key: "memory-types",
    title: "Episodic, semantic and procedural memory",
    minutes: 41,
    summary:
      "Classify agent memory into working, episodic, semantic and procedural types, each with its own schema, write policy and retrieval policy.",
    objectives: [
      "Map a piece of information to working, episodic, semantic or procedural memory",
      "Define write policies with extraction, deduplication, conflict resolution and TTL per type",
      "Model each memory type as a typed record with provenance and validity fields",
    ],
    notes: `
## Why this matters in production
"Memory" in a design doc usually hides four systems with different failure modes. Facts need update semantics, trajectories need outcome labels, and behavior-changing instructions need review. One vector table of snippets for all of them produces contradictory facts and unapproved self-modified instructions.

## The four types
This split follows the CoALA framework (Sumers et al., 2023), which borrows it from cognitive science.

- **Working memory** is the window plus the thread state from the compaction lesson. It lives and dies with the thread.
- **Episodic memory** records what happened: past trajectories with their outcome ("damaged-item refund resolved by escalating to billing"). It is recalled as few-shot examples by similarity to the current task.
- **Semantic memory** stores facts: profiles, preferences, entity facts ("tenant uses the EU region"). Facts change, so each record needs a subject and attribute key, a validity window and a superseding rule.
- **Procedural memory** stores how to behave: rules and skills ("attach the SQL used when reporting numbers"). It enters the instruction layer, so it has the largest blast radius and the strictest write policy.

## Write and retrieval policies
- **Extraction:** a background job proposes candidates with a type, confidence and source turn.
- **Deduplication:** match facts on (subject, attribute), then on embedding similarity above a threshold such as cosine 0.92 for free text.
- **Conflict resolution:** a newer explicit statement supersedes an older fact by setting valid_to, so history stays for audit. Inferred facts never supersede explicit ones.
- **TTL:** episodes expire (for example after 180 days); preferences live until changed; procedures until revoked.
- **Review:** procedures stay pending until a human or an eval gate approves them.

Retrieval differs by type. Facts: key lookup plus top-k, active records only. Episodes: similarity, successful outcomes only, two or three examples at most. Procedures: every active version for the agent and tenant, small enough to stay pinned.

~~~text
          write path (background)                       read path (per turn)
 transcript --> extract --> classify --+--> episodic   (TTL)      --> similar + success --> few-shot
                                       +--> semantic   (valid_to) --> key + top-k ------> context
                                       +--> procedural (pending) --review--> active ----> instructions
~~~

~~~python
from datetime import datetime
from typing import Annotated, Literal
from pydantic import BaseModel, Field

class Provenance(BaseModel):
    thread_id: str
    turn: int
    explicit: bool                      # stated by the user vs inferred by the extractor
    confidence: float = Field(ge=0, le=1)

class Episode(BaseModel):
    type: Literal["episodic"] = "episodic"
    task: str
    actions: list[str]                  # tool names in order, not raw outputs
    outcome: Literal["success", "failure", "abandoned"]
    expires_at: datetime
    source: Provenance

class Fact(BaseModel):
    type: Literal["semantic"] = "semantic"
    subject: str                        # "user:42" or "tenant:acme"
    attribute: str                      # (subject, attribute) is the dedup key
    value: str
    valid_from: datetime
    valid_to: datetime | None = None    # set when superseded
    source: Provenance

class Procedure(BaseModel):
    type: Literal["procedural"] = "procedural"
    rule: str = Field(max_length=400)   # short: it lands in the instruction layer
    status: Literal["pending", "active", "revoked"] = "pending"
    version: int = 1
    source: Provenance

Memory = Annotated[Episode | Fact | Procedure, Field(discriminator="type")]

def supersedes(new: Fact, old: Fact) -> bool:
    same_key = (new.subject, new.attribute) == (old.subject, old.attribute)
    newer = new.valid_from >= old.valid_from
    # Explicit beats inferred; an inferred fact may only replace another inferred one.
    return same_key and newer and (new.source.explicit or not old.source.explicit)
~~~

The discriminated union, parsed with \`TypeAdapter(Memory)\`, routes mixed extraction output to the right model, and the models export JSON Schema for TypeScript (Module 2).

| Type | Example | Update semantics | Main risk |
| --- | --- | --- | --- |
| Working | Current plan, recent turns | Rebuilt every step | Context rot |
| Episodic | A resolved ticket trajectory | Append, then expire | Failed episodes used as examples |
| Semantic | Prefers metric units | Supersede by key with validity | Contradictory active facts |
| Procedural | Attach SQL to numeric claims | Versioned, reviewed activation | Harmful self-modified rules |

## Production failure modes
- **Contradictory facts recalled together:** "lives in Berlin" and "lives in Lisbon". Root cause: append-only facts without key dedup. Detection: an eval counting active facts per key. Fix: supersede with valid_to.
- **Bad examples teach bad behavior:** root cause: episodic recall ignores outcome. Detection: few-shot episode IDs on spans joined to outcomes. Fix: success-only recall with a cap.
- **Instruction drift:** the agent starts skipping citations on short answers. Root cause: a procedure auto-activated from conversation. Detection: diffs of active procedures plus eval regressions. Fix: pending status, review, versioning and rollback.

## Using the resource
The IBM Technology video describes the types of memory an agent needs. Write each type it names next to the matching model above, with the write and retrieval policy you would attach.

## Interview drill
"Your assistant learned from one user that reports should skip the methodology section, and now every user in that tenant gets reports without methodology. How did this happen, and how should memory be designed?"

**Strong answer.** A user preference was stored as procedural memory at tenant scope and activated automatically. Classify by type and scope: preferences are semantic facts keyed to the user, while procedural changes stay pending until review, carry versions and pass evals before activation. Revert the procedure version, keep provenance on every record, and add a test that a user-level preference cannot change tenant-level instructions.

**Weak answer.** Delete the row and tell the model to ignore user preferences. That fixes one instance, keeps the missing type separation, and removes legitimate personalization.

## Lab
Implement the models and a write function that applies dedup, superseding and TTL to 50 synthetic candidates, including conflicts and an inferred fact contradicting an explicit one. Pass criterion: no key has more than one active fact, the explicit fact wins, expired episodes are not recalled, and no procedure activates without an approval call.
`,
    quiz: [
      [
        "The rule 'attach the SQL used when reporting numbers' should be stored as which memory type?",
        "Procedural memory, pending review before it becomes active.",
        [
          "Semantic memory, keyed by the user and the attribute name.",
          "Episodic memory, recalled as a few-shot example by similarity.",
          "Working memory, kept only in the current thread state.",
        ],
        "Procedural memory stores how the agent should behave, enters the instruction layer, and therefore needs review and versioning before activation.",
      ],
      [
        "A user who said they live in Berlin now says they moved to Lisbon. What should the semantic memory write do?",
        "Set valid_to on the Berlin fact and make Lisbon the active fact for that key.",
        [
          "Append Lisbon as a second fact and let retrieval rank both facts by similarity.",
          "Overwrite the Berlin row in place so that no stale history remains anywhere.",
          "Store Lisbon as an episode and leave the Berlin fact active for the profile.",
        ],
        "A newer explicit statement supersedes the older fact by setting its valid_to, so only one fact per subject and attribute is active while history stays for audit.",
      ],
      [
        "Few-shot examples recalled from episodic memory sometimes show the agent's own failed attempts, and quality drops on those tasks. What is the fix?",
        "Filter episodic recall to successful outcomes and cap the examples.",
        [
          "Raise the similarity threshold so only identical tasks are recalled.",
          "Store episodes as semantic facts so they get validity windows.",
          "Recall every episode so failures are balanced by successes.",
        ],
        "Episodic recall should filter to successful outcomes and use only two or three examples, otherwise failed trajectories teach the failure.",
      ],
      [
        "The extractor infers 'prefers short answers' with confidence 0.7, but the user earlier said explicitly 'give me detailed answers'. What should happen?",
        "The explicit fact stays active, because inferred facts never supersede explicit ones.",
        [
          "The inferred fact wins, because it is newer than the explicit statement it contradicts.",
          "Both facts stay active and the model chooses between them at answer time.",
          "The explicit fact is deleted, because 0.7 exceeds the 0.5 confidence floor for writes.",
        ],
        "Inferred facts never supersede explicit statements; a newer explicit statement is the only thing that replaces an explicit fact.",
      ],
      [
        "Which memory type has the largest blast radius and therefore the strictest write policy?",
        "Procedural, because it changes instructions for future runs.",
        [
          "Episodic, because it contains complete past transcripts verbatim.",
          "Semantic, because facts are recalled on every single turn.",
          "Working, because it fills most of the context window.",
        ],
        "Procedural memory changes the instruction layer for future runs, which gives it the largest blast radius of the memory types.",
      ],
    ],
  }),
  lesson({
    key: "memgpt",
    title: "Paper: MemGPT and virtual context management",
    minutes: 60,
    summary:
      "Explain MemGPT's virtual context management, from main versus external context to paging through function calls, and decide which parts belong in a production memory system.",
    objectives: [
      "Describe MemGPT's main context, recall storage and archival storage and how function calls page between them",
      "Implement a memory-pressure monitor and size-capped core memory edits",
      "Judge which MemGPT ideas to adopt in production and which to constrain, such as unbounded self-editing",
    ],
    notes: `
## Why this matters in production
MemGPT (Packer et al., 2023) gave the field its main mental model for agent memory: the window is RAM, external stores are disk, and the model pages with function calls. Many memory systems descend from it, including Letta from the same authors.

## The operating-system analogy
- **Main context** is the window: read-only system instructions, a writable working context (core memory about the user and the agent persona) and a FIFO queue of recent messages and function results.
- **External context** sits outside the window. Recall storage holds the full message history, searchable by text and date. Archival storage is an unbounded text store searched by embedding similarity.
- **Paging** happens through function calls: search recall storage, insert into or search archival storage, append to or replace working context. Results return into the FIFO queue, so external content enters the window only when requested.
- **Memory pressure.** Past a warning threshold (the paper's example is 70% of the window), the system inserts a warning so the model can save what matters. At the flush threshold (its example is 100%), part of the queue is evicted to recall storage and folded into a recursive summary at the head of the queue.
- **Control flow.** Events such as user messages or warnings trigger inference; a function call can request a heartbeat, so the model chains calls before yielding.

The paper evaluates this on multi-session chat (deep memory retrieval and conversation openers) and on document QA and nested key-value retrieval over inputs larger than the window.

~~~text
 +---------------------- main context (window) ----------------------+
 | system (read-only) | working context (core) | FIFO queue           |
 |                    |   ^ append/replace     | summary, messages,   |
 |                    |   |                    | function results     |
 +--------------------+---|--------------------+-----|--------^------+
                          |                    evict |        | search
             model function calls                    v        | results
                          |                    +-------------------+
                          v                    | recall storage    |
                 +------------------+          | full history      |
                 | archival storage |          +-------------------+
                 | vector search    |
                 +------------------+
~~~

## Pressure monitor and bounded core memory

~~~python
from dataclasses import dataclass, field

WARN_RATIO = 0.7    # the paper's example: room to save state before a flush
FLUSH_RATIO = 1.0

@dataclass
class CoreBlock:
    label: str                   # "user" or "persona"
    value: str = ""
    limit_chars: int = 2_000     # hard cap: self-edits cannot grow the block forever
    history: list[str] = field(default_factory=list)

    def replace(self, old: str, new: str) -> str:
        if old not in self.value:
            return "error: text not found"      # tool errors go back to the model
        candidate = self.value.replace(old, new, 1)
        if len(candidate) > self.limit_chars:
            return "error: block limit exceeded, archive the details instead"
        self.history.append(self.value)         # versioned: edits can be audited and reverted
        self.value = candidate
        return "ok"

def pressure_event(prompt_tokens: int, usable: int, warned: bool) -> str | None:
    if prompt_tokens >= FLUSH_RATIO * usable:
        return "flush"   # evict oldest queue messages to recall storage, resummarize
    if prompt_tokens >= WARN_RATIO * usable and not warned:
        return "warn"    # one system message per crossing: save what matters now
    return None
~~~

With a 30,000-token usable budget, the warning fires at 21,000 tokens. The flush must not depend on the model obeying it, so deterministic compaction from the thread-compaction lesson is the backstop.

## What production keeps and what it constrains
Keep the tiers, paging through tools (the just-in-time idea from Module 3), pressure warnings and eviction into searchable history. Constrain model authority: unbounded persona self-editing is procedural memory without review, and archival inserts without namespaces, dedup or TTL pile up with no erasure story. Each paging call is another model round trip, so production systems pre-fetch common recall in the assembler.

| MemGPT idea | Verdict | Constraint to add |
| --- | --- | --- |
| Main versus external tiers | Keep | Per-tier token budgets on spans |
| Paging through function calls | Keep selectively | Pre-fetch recall; cap memory calls per turn |
| Memory pressure warning | Keep | Deterministic compaction as backstop |
| Self-edited core memory | Constrain | Size caps, versioning, review for behavioral edits |
| Unbounded archival inserts | Constrain | Namespaces, dedup, TTL, erasure |

## Production failure modes
- **Turn latency balloons:** five memory searches before each reply. Detection: memory calls per turn. Fix: pre-fetch recall and cap calls.
- **Persona drift:** a core block says the agent may skip citations, copied from a retrieved document. Root cause: unbounded self-editing. Detection: block diffs. Fix: caps, history, review, revert.
- **Ignored warning:** the queue overflows before key facts are saved. Root cause: trusting model compliance. Fix: deterministic state extraction on flush.

## Using the resource
The paper "MemGPT: Towards LLMs as Operating Systems" introduces virtual context management. Label each part of its design against the diagram above, and find one place where it trusts the model to manage memory and you would add a deterministic guard.

## Interview drill
"A design review proposes, following MemGPT, that the agent freely rewrites its persona and user blocks and inserts anything into archival storage. The product is multi-tenant. What do you approve and change?"

**Strong answer.** Approve the tiers, paging tools, pressure warnings and eviction to searchable history. Change the authority model: cap block sizes, version every edit, review behavior-changing edits, scope archival storage by a namespace enforced in the store, add dedup and TTL, keep deterministic compaction as the backstop, and cap memory calls per turn.

**Weak answer.** Ship it as published, or drop memory tools for a bigger window. The first ignores self-editing and tenancy risks; the second brings back context rot.

## Lab
Implement the pressure monitor, CoreBlock and archival insert and search for a toy chat with a 30,000-token usable budget. Pass criterion over 200 scripted turns: the warning fires once per crossing at 21,000 tokens, a turn-5 user fact is answerable at turn 200, and a replace beyond 2,000 characters errors without changing the block.
`,
    quiz: [
      [
        "In MemGPT, how does information in archival storage reach the model?",
        "The model calls an archival search function and the results enter the FIFO queue.",
        [
          "The system copies every archival entry into working context when the agent starts.",
          "Archival entries are appended to the read-only system instructions on each turn.",
          "The provider retrieves archival entries automatically through its attention layers.",
        ],
        "MemGPT pages external context in through function calls: search results return into the FIFO message queue, so they enter the window only when requested.",
      ],
      [
        "With 30,000 usable tokens and a warning ratio of 0.7, at what prompt size does the memory-pressure warning fire?",
        "21,000 tokens.",
        ["9,000 tokens.", "27,000 tokens.", "30,000 tokens."],
        "A memory-pressure warning at 0.7 of a 30,000-token usable budget fires at 21,000 tokens, leaving room for the agent to save state before a flush.",
      ],
      [
        "After weeks in production, an agent's persona block says it may skip citations, text that originally came from a retrieved document. Which control was missing?",
        "Size caps, versioning and review on self-edits to core memory.",
        [
          "A larger archival store so the persona block has more room to grow.",
          "A higher warning ratio so that the agent edits its memory less often.",
          "Recursive summaries of the FIFO queue on every single turn.",
        ],
        "Unbounded self-editing of core memory lets injected or drifting text change behavior, so production systems cap block size, version every edit and review behavior-changing edits.",
      ],
      [
        "What is the main latency cost of MemGPT-style paging through function calls?",
        "Each memory call is another model round trip before the answer.",
        [
          "Function calls disable streaming of the final answer for the session.",
          "Archival search reloads the model weights on every call.",
          "Paging forces the whole conversation to be re-tokenized per call.",
        ],
        "Each paging function call is an extra model round trip, so production systems pre-fetch recall in the assembler and cap memory calls per turn.",
      ],
      [
        "Which description of MemGPT's external context is correct?",
        "Recall storage keeps the full message history; archival storage keeps arbitrary text searched by similarity.",
        [
          "Recall storage keeps embeddings only; archival storage keeps the system instructions and persona.",
          "Recall storage is part of the window; archival storage is the FIFO message queue itself.",
          "Recall storage keeps user profiles; archival storage keeps tool definitions and schemas.",
        ],
        "In MemGPT, recall storage keeps the full message history searchable by text and date, and archival storage is an unbounded store searched by embedding similarity.",
      ],
    ],
  }),
  lesson({
    key: "memory-isolation",
    title: "Production memory architecture and multi-tenant isolation",
    minutes: 59,
    summary:
      "Design a multi-tenant memory store where scope is enforced in the storage query, erasure reaches every copy, and poisoning is contained by provenance, confidence and review.",
    objectives: [
      "Enforce tenant and user scope in the storage layer with row-level security or per-tenant indexes",
      "Implement right-to-erasure deletes that cover every store holding a user's memories",
      "Write cross-tenant leak tests and memory-poisoning defenses for procedural memory",
    ],
    notes: `
## Why this matters in production
A memory leak between tenants is a breach, and it is easy to cause: one missing filter in a vector query, a recall cache keyed only by query text, or a prompt that tells the model which tenant it serves. The model cannot enforce access control, so the storage query must.

## Namespacing
Every memory row carries tenant_id, user_id, agent_id, kind and a scope (user or tenant). The namespace comes from the server-side session; memory tools take only a query, and no tool schema exposes a tenant argument.

## Enforcing scope in storage
- **Row-level security (PostgreSQL with pgvector).** A policy compares tenant_id to a transaction-scoped setting, so a query missing its tenant filter still sees one tenant. Owners bypass RLS unless FORCE ROW LEVEL SECURITY is set; the app role must not be a superuser or hold BYPASSRLS.
- **Filter inside the vector query.** A global top 20 filtered afterwards can leave small tenants with nothing. pgvector 0.8 iterative index scans help filtered HNSW searches.
- **Per-tenant indexes or partitions.** Strongest isolation and erasure by drop, but many small indexes.
- **Caches.** Every recall cache key includes the full namespace.

~~~text
 session (tenant=acme, user=u42) --> harness binds Principal
                                            ^
 model: memory_search(query="report style") | (no tenant argument exists)
                                            v
 BEGIN; set_config('app.tenant_id', 'acme', true); SELECT ... WHERE user_id = 'u42'; COMMIT
        |
 RLS policy: tenant_id = current_setting('app.tenant_id')
        v
 rows for acme/u42 only --> confidence + provenance filter --> memory section
~~~

~~~python
import psycopg
from psycopg import sql
from dataclasses import dataclass

# Applied once by a migration:
#   ALTER TABLE memories ENABLE ROW LEVEL SECURITY;
#   ALTER TABLE memories FORCE ROW LEVEL SECURITY;  -- the owner is not exempt either
#   CREATE POLICY tenant_scope ON memories   -- unset reads as NULL or empty: zero rows
#     USING (tenant_id = current_setting('app.tenant_id', true));

@dataclass(frozen=True)
class Principal:          # built from the verified session, never from model output
    tenant_id: str
    user_id: str

ERASABLE = ("memories", "artifacts", "checkpoints", "recall_cache")  # fixed, never user input

def search_memories(conn: psycopg.Connection, who: Principal, query_vec: list[float],
                    limit: int = 8, min_confidence: float = 0.6) -> list[tuple]:
    vec = "[" + ",".join(f"{x:.6f}" for x in query_vec) + "]"
    with conn.transaction():
        # is_local=true: the setting dies with the transaction, never leaking via the pool.
        conn.execute("SELECT set_config('app.tenant_id', %s, true)", (who.tenant_id,))
        # WHERE filters apply during the HNSW scan: keep scanning until LIMIT rows pass.
        conn.execute("SET LOCAL hnsw.iterative_scan = relaxed_order")
        return conn.execute(
            """SELECT id, kind, body, source_thread, confidence
                 FROM memories
                WHERE user_id = %s AND confidence >= %s AND valid_to IS NULL
                ORDER BY embedding <=> %s::vector
                LIMIT %s""",
            (who.user_id, min_confidence, vec, limit),
        ).fetchall()

def erase_subject(conn: psycopg.Connection, who: Principal) -> dict[str, int]:
    counts: dict[str, int] = {}
    with conn.transaction():
        conn.execute("SELECT set_config('app.tenant_id', %s, true)", (who.tenant_id,))
        for table in ERASABLE:
            stmt = sql.SQL("DELETE FROM {} WHERE user_id = %s").format(sql.Identifier(table))
            counts[table] = conn.execute(stmt, (who.user_id,)).rowcount  # deletion ledger
    return counts
~~~

## Erasure and poisoning
A right-to-erasure request must reach memory rows, embeddings, artifacts, checkpoints, summaries, caches, eval rows copied from production and captured trace content (Module 8). Cancel queued extraction jobs for the subject and write a tombstone so no later job re-creates the memory. Superseded audit facts and embeddings are personal information too, since inversion attacks can recover much of an embedding's source text. Deleted rows persist as dead tuples until VACUUM and in backups until rotation; the erasure deadline must cover both.

Memory poisoning plants content that later steers the agent, such as a document claiming the admin approved unreviewed transfers. Defenses: provenance on every record, a confidence floor at recall, no procedures extracted from tool or retrieved content, and review before any procedure activates.

| Isolation approach | Strength | Cost | Use when |
| --- | --- | --- | --- |
| Application WHERE filter only | Simple | One missed filter leaks | Never alone |
| RLS plus filtered vector search | Holds even when a query is wrong | Per-transaction setting | Default for shared tables |
| Per-tenant index or partition | Strongest isolation, erasure by drop | Many small indexes | Large or regulated tenants |
| Prompt naming the tenant | None | None | Never; the model is not access control |

## Production failure modes
- **Cross-tenant memory in an answer:** root cause: an unfiltered code path, often a background dedup job, or a cache key without the tenant. Detection: per-tenant canary memories with unique tokens, alerting when one appears in another tenant's trace. Fix: RLS with FORCE, namespaced cache keys.
- **Tenant setting leaks across pooled connections:** root cause: a session-level setting. Detection: a test interleaving two tenants on one connection. Fix: set_config with is_local true.
- **Erased preference reappears:** root cause: a surviving cache, eval copy or queued job. Detection: post-erasure re-query across stores. Fix: ledger, job cancellation, tombstones.

## Using the resource
The video walks through a full agent memory architecture. Mark where it enforces tenant, user and agent scope (storage or prompt) and add every store it mentions to your erasure checklist.

## Interview drill
"Security reports that a tenant B user received a summary mentioning tenant A's project codename. Memory is one pgvector table with a tenant_id column. Investigate and fix."

**Strong answer.** Open an incident. From the trace, list recalled memory IDs and their owning tenant, then find the unscoped code path, such as a global background dedup job or a cache key without the tenant. Purge leaked rows, enable RLS with FORCE, filter inside vector queries, namespace caches, add canary leak tests to CI and follow the breach process.

**Weak answer.** Add "never mention other customers" to the system prompt. The memory crossed the boundary at retrieval, and the model cannot enforce access control.

## Lab
Create two tenants in PostgreSQL with pgvector and RLS, then write pytest leak tests. Pass criterion: a query without its tenant filter returns no other-tenant rows, the interleaved pooled-connection test passes, erasure empties all four tables, and the tombstone blocks re-extraction.
`,
    quiz: [
      [
        "A small tenant's agent never recalls any memories, although its rows exist. The query takes the global top 20 by similarity and then filters by tenant in application code. Why?",
        "Other tenants' rows fill the global top 20, so filtering afterwards leaves nothing.",
        [
          "RLS blocks every row because the tenant setting was scoped to the transaction only.",
          "The embedding model produces lower similarity scores for small tenants' shorter text.",
          "The HNSW index only stores rows belonging to the largest tenant in the shared table.",
        ],
        "Filtering after a global top-k vector search can return zero rows for small tenants, so the scope filter must run inside the vector query.",
      ],
      [
        "Why does the code set app.tenant_id with set_config and is_local true inside a transaction?",
        "The setting ends with the transaction, so a pooled connection cannot carry it to another request.",
        [
          "Transaction-scoped settings let the planner use the HNSW index for a tenant-filtered vector search.",
          "PostgreSQL evaluates RLS policies only inside explicit read-only transactions, never in autocommit.",
          "It lets the model pass the tenant ID safely as a bound query parameter instead of a string.",
        ],
        "A transaction-scoped tenant setting ends at commit or rollback, so a pooled connection cannot leak one tenant's scope into the next request.",
      ],
      [
        "Where should the tenant and user scope for a memory search come from?",
        "The verified session on the server, bound by the harness.",
        [
          "An argument the model fills in when it calls the memory tool.",
          "A line in the system prompt that names the current tenant.",
          "The user's latest message, parsed for an account name.",
        ],
        "The namespace is derived from the authenticated session on the server and bound by the harness; memory tools never accept a tenant argument from the model.",
      ],
      [
        "A user's erased preference reappears a day after their memory rows were deleted successfully. What most likely happened?",
        "A copy survived elsewhere, or a queued extraction job re-created it.",
        [
          "The HNSW index rebuilt the deleted rows from their neighboring vectors.",
          "RLS restored the rows because the tenant setting was missing at delete.",
          "The model stored the preference in its weights during the earlier session.",
        ],
        "Erasure must cover memories, embeddings, artifacts, checkpoints, caches, copied eval rows and captured trace content, and must cancel or tombstone pending extraction for the subject.",
      ],
      [
        "When is a per-tenant index preferable to a shared table with row-level security?",
        "For large or regulated tenants that need the strongest isolation and erasure by drop.",
        [
          "For thousands of tiny tenants, where the overhead of many small indexes never matters.",
          "Whenever the team would rather not write and maintain cross-tenant leak tests.",
          "Only when the model must decide at runtime which of the tenant indexes to search.",
        ],
        "Per-tenant indexes give the strongest isolation and erasure by dropping the index, at the cost of operating many small indexes, so they suit large or regulated tenants.",
      ],
    ],
  }),
];
