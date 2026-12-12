import { lesson } from "./material.ts";

export const foundations = [
  lesson({
    key: "prompt-to-context",
    title: "From prompt engineering to context engineering",
    minutes: 38,
    summary:
      "Treat everything a model sees on each step as an engineered, budgeted and tested pipeline instead of a single hand-tuned prompt.",
    objectives: [
      "Name every input source that competes for an LLM call's context window",
      "Explain why prompt wording cannot repair missing or polluted context",
      "Sketch a context pipeline with budgets, tests and telemetry per section",
    ],
    notes: `
## Why this matters in production
Most production LLM failures are information failures. The model answered from a stale document, never saw the tool result, or followed an instruction hidden inside a retrieved page. Rewording the prompt cannot fix any of these, because the problem lives in what was assembled around it. Context engineering treats that assembly as a system you design, budget, test and observe.

## From one prompt to an information state
Prompt engineering optimizes the wording of a mostly static instruction. Context engineering optimizes the full information state that the model receives on every call:

- **Instructions:** system and developer layers, policies, output contract.
- **Knowledge:** retrieved chunks, files, database rows, with IDs for citation.
- **Tools:** definitions (names, descriptions, JSON Schemas) and previous tool results.
- **Memory:** pinned task state, summaries of older turns, long-term facts.
- **The live request:** the user's latest message and any attachments.

In an agent, this state is rebuilt on every loop iteration. Tool results from step 3 become input to step 4, so one bad result can propagate for the rest of the run.

~~~text
          +-------------------- context assembler --------------------+
 request  |  instructions   tools      retrieval   memory    history  |
 -------> |  (pinned)       (gated)    (ranked)    (scoped)  (compact)|
          |      \            |            |          |        /      |
          |       +---- budget allocator: tokens per section ---+     |
          +---------------------------|-------------------------------+
                                      v
                              +---------------+   tool call    +-------+
                              |   LLM call    | -------------> | tools |
                              +---------------+ <------------- +-------+
                                      |          tool result (offloaded,
                                      v          summarized, re-assembled)
                       structured output -> validator -> response + trace
~~~

## A pipeline with explicit budgets
Treat each section as a component with an owner, a token budget and a test. The assembler below is deliberately boring: deterministic ordering, hard budgets and a record of what was dropped, so traces can explain every answer.

~~~python
from dataclasses import dataclass, field
from typing import Callable

@dataclass
class Section:
    name: str          # "instructions", "retrieval", "memory", ...
    items: list[str]   # already ranked, best first
    budget: int        # max tokens this section may use
    required: bool = False  # required sections fail closed instead of truncating

@dataclass
class Assembled:
    text: str
    used: dict[str, int] = field(default_factory=dict)
    dropped: dict[str, int] = field(default_factory=dict)

def assemble(sections: list[Section], count_tokens: Callable[[str], int]) -> Assembled:
    out, result = [], Assembled(text="")
    for section in sections:               # fixed order keeps prompts cacheable
        used = 0
        for item in section.items:
            cost = count_tokens(item)
            if used + cost > section.budget:
                if section.required:
                    raise ValueError(f"{section.name} exceeds its budget")
                result.dropped[section.name] = result.dropped.get(section.name, 0) + 1
                continue                   # skip, keep trying smaller items
            out.append(item)
            used += cost
        result.used[section.name] = used   # exported as span attributes later
    result.text = "\\n\\n".join(out)
    return result
~~~

The \`used\` and \`dropped\` maps become trace attributes in Module 8, which is how you will later prove that a bad answer came from a starved retrieval section rather than from the model.

| Approach | Strength | Weakness | Use when |
| --- | --- | --- | --- |
| Hand-tuned static prompt | Fast to start, easy to read | Breaks silently as data, tools and users change | Prototypes, single-turn tasks |
| Prompt plus naive RAG | Adds fresh knowledge | Floods context, no budgets, no provenance | Low-stakes internal Q&A |
| Engineered context pipeline | Budgeted, testable, observable | More components to own | Agents, multi-turn, regulated or costly workloads |

## Production failure modes
- **Silent truncation:** answers degrade after a corpus grows. Root cause: retrieval silently pushes instructions or the question out of the window. Detection: token-usage-per-section metrics. Fix: per-section budgets and fail-closed required sections.
- **Tool result poisoning:** one wrong tool output is cited for ten turns. Root cause: raw tool output is re-fed every step. Detection: trace shows the same artifact reused. Fix: offload, summarize and validate tool results before re-entry.
- **Prompt drift without versioning:** quality changes with no deploy. Root cause: someone edited a prompt in a dashboard. Detection: prompt version missing from traces. Fix: versioned prompts pinned to releases.
- **Debugging by rewording:** weeks spent on adjectives. Root cause: no visibility into what the model actually saw. Fix: log the assembled context hash, section sizes and chunk IDs per call.

## Using the resource
The video contrasts prompt engineering with context engineering in the setting of RAG and agents. While watching, list every context source it mentions and place each one in the assembler diagram above. Note which sources are static per deployment and which change per request; that split drives caching in Module 9.

## Interview drill
"Our support agent answers correctly in staging but cites outdated refund policies in production. The team has rewritten the system prompt three times. What do you do?"

**Strong answer.** Pull production traces for failing conversations and inspect the assembled context, not the prompt. Check which policy chunks were retrieved, their versions and timestamps, whether the current policy was retrieved but ranked low or truncated, and whether a memory or summary carried the old policy forward. Fix at the source: re-index with version metadata and a recency filter, add a section budget so policy evidence is never starved, add an eval slice for policy questions, and record chunk IDs on spans so the regression is visible next time.

**Weak answer.** Add "always use the latest policy" in capitals to the system prompt and switch to a larger model. This ignores that the model cannot use a document it never received, and it adds cost without a test that proves the fix.

## Lab
Take any LLM feature you have built or a toy chatbot. Write down every input that reaches the model on one call, estimate the tokens for each and assign a budget. Pass criterion: you can point to the exact section that would be truncated first when the request grows by 10x, and you have written one test that fails if the instructions section is ever truncated.
`,
    quiz: [
      [
        "A model keeps citing a policy that was replaced last month, although the system prompt says to prefer current policies. Where should the investigation start?",
        "The assembled context in production traces, including which policy chunks were retrieved and their versions.",
        [
          "A rewrite of the system prompt that states the recency rule first and repeats it in capitals at the end.",
          "An A/B test of the largest available model on the same pipeline to see whether it reasons about dates better.",
          "The sampling settings, since a temperature above 0.7 pushes models back toward older memorized policy text.",
        ],
        "A model cannot use a document it never received, so diagnosis starts with what was actually assembled into the context on the failing calls.",
      ],
      [
        "Which set best describes what context engineering optimizes?",
        "Instructions, retrieved knowledge, tools, memory and the live request on every call.",
        [
          "The wording, tone and few-shot examples of the system prompt, tuned once per deployment.",
          "The retrieval stack alone: embedding model, chunk size and top-k for each knowledge base.",
          "The decoding settings, such as temperature, top-p and max output tokens, per request.",
        ],
        "Context engineering optimizes the full information state the model receives on every call: instructions, knowledge, tools, memory and the live request.",
      ],
      [
        "Why should a required section such as the instructions fail closed instead of being truncated?",
        "Silently dropping it changes behavior without any error, so failing loudly protects the contract.",
        [
          "Providers reject any request whose system message is shorter than the one sent on the first turn.",
          "Required sections are always the smallest, so dropping them would never free enough tokens to matter.",
          "Truncated instructions are re-sent automatically by the provider on the next turn, doubling cost.",
        ],
        "Required sections fail closed instead of truncating, because silent truncation changes model behavior with no visible error.",
      ],
      [
        "In an agent loop, why can one bad tool result damage the rest of a run?",
        "Its output is re-assembled into the context of every later step unless it is validated or compacted.",
        [
          "The provider caches the first tool result of a session and replays it on every later call.",
          "The model updates its weights from tool results during the run, so one bad result shifts later steps.",
          "Tool results are placed before the system prompt, so they override instructions on later steps.",
        ],
        "In an agent the information state is rebuilt on every loop iteration, so tool results from one step become input to the next and a bad result can propagate.",
      ],
      [
        "Which trade-off is accurate for an engineered context pipeline compared with a static prompt?",
        "It is budgeted, testable and observable but requires owning more components.",
        [
          "It needs no evals, because fixed budgets make every model response deterministic.",
          "It is cheaper to build than a static prompt, but it cannot support multi-turn agents.",
          "It removes the need for traces, because a fixed order already explains every answer.",
        ],
        "An engineered context pipeline is budgeted, testable and observable, at the cost of more components to own.",
      ],
    ],
  }),
  lesson({
    key: "token-economics",
    title: "Token economics: cost, latency and the budget of every call",
    minutes: 41,
    summary:
      "Estimate the cost and latency of any LLM call from its token counts, separate input from output pricing, and set per-section budgets measured with the model's own tokenizer.",
    objectives: [
      "Convert text to token estimates and explain why only the model-matched tokenizer gives a reliable count",
      "Build a cost model per request and per 1M requests that separates uncached input, cached input and output",
      "Explain why output tokens dominate latency and allocate a token budget per context section",
    ],
    notes: `
## Why this matters in production
Every context section is paid for twice, in money and latency. Adding 4,000 tokens of examples to a prompt that serves 1M requests a month is a budget decision; token economics makes it arithmetic a reviewer can check.

## How tokenization works
Most LLMs use byte-pair encoding (BPE) or a relative: training starts from bytes and repeatedly merges the most frequent adjacent pair into a new token, so common words become one token and rare ones several.

For English prose with recent OpenAI-style tokenizers, a token is about 4 characters or 0.75 words. Code, JSON, UUIDs and many non-English scripts need more tokens per character, and chat formatting and tool definitions add overhead. Count with the model's own tokenizer: locally when it is public (tiktoken for OpenAI models), fast enough for pre-flight checks, or through a vendor counting endpoint. Reconcile against each response's usage fields, the billed truth that arrives only after the call.

## Pricing and latency asymmetry
Output usually costs several times more per token than input, and reasoning models bill hidden reasoning tokens as output. Cached prefixes (Module 9) are discounted under vendor-specific rules: OpenAI caches prefixes of 1,024 tokens or more automatically, while Anthropic caches at explicit breakpoints and charges a premium on cache writes, so a rarely reused prefix can cost more than no cache.

Latency has the same asymmetry. Prefill processes input in one parallel pass at a small per-token cost, so time to first token (TTFT) grows roughly linearly with input. Decode emits one token per forward pass, each pass bound by reading the weights and KV cache from memory. At 50 tokens per second, a 500-token answer spends 10 seconds in decode however fast prefill was.

~~~text
time -->
| prefill: all input tokens in parallel | decode: t1 t2 t3 ... tN, one pass each |
0                                     TTFT                                    end
  roughly linear in input, cheap/token    linear in output tokens, sequential
~~~

## A worked cost model
Illustrative prices: $2.50 per 1M input tokens, $0.25 per 1M cached input tokens, $10.00 per 1M output tokens. A request sends 6,000 input tokens, 4,000 of them a cached prefix, and receives 500 output tokens.

- Uncached input: 2,000 x $2.50 / 1M = $0.0050
- Cached input: 4,000 x $0.25 / 1M = $0.0010
- Output: 500 x $10.00 / 1M = $0.0050
- Total: $0.0110 per request, $11,000 per 1M requests

Without the cache, input costs 6,000 x $2.50 / 1M = $0.0150, so the request costs $0.0200 and 1M requests cost $20,000. The marginal levers follow directly: caching the 4,000-token prefix saves 4,000 x $2.25 / 1M = $0.009 per call, and trimming the answer by 200 tokens saves $0.002.

~~~python
from dataclasses import dataclass

import tiktoken

ENC = tiktoken.get_encoding("o200k_base")  # must match the target model family

@dataclass(frozen=True)
class Price:
    input_per_m: float         # USD per 1M uncached input tokens
    cached_input_per_m: float  # USD per 1M prefix-cache hits
    output_per_m: float

def count(text: str) -> int:
    return len(ENC.encode(text))

def budget_report(sections: dict[str, str], budgets: dict[str, int],
                  cached_prefix: int, max_output: int, price: Price) -> dict[str, object]:
    used = {name: count(body) for name, body in sections.items()}
    over = {n: used[n] - budgets.get(n, 0) for n in used if used[n] > budgets.get(n, 0)}
    total_in = sum(used.values())
    cached = min(cached_prefix, total_in)  # cannot exceed what was sent
    # Price the worst case: the model may spend all of max_output.
    worst_usd = ((total_in - cached) * price.input_per_m
                 + cached * price.cached_input_per_m
                 + max_output * price.output_per_m) / 1_000_000
    return {
        "input_tokens": total_in,
        "over_budget": over,  # non-empty: trim before sending
        "worst_case_usd": round(worst_usd, 6),
        "per_million_usd": round(worst_usd * 1_000_000, 2),
    }
~~~

## Budget per section
A 128k window does not mean a call should spend 128k. Split a working budget chosen from cost and latency targets; this one totals 16,000 tokens:

| Section | Budget (tokens) | Policy when over budget |
| --- | --- | --- |
| Instructions | 1,500 | Fail closed, never truncate |
| Tool definitions | 2,000 | Load fewer tools (Module 5) |
| Memory | 1,000 | Keep highest-confidence items |
| History | 3,000 | Compact older turns (Module 4) |
| Retrieved evidence | 6,000 | Drop lowest-ranked chunks |
| User message | 500 | Reject with a clear error |
| Reserved output | 2,000 | Fixed by max output tokens |

## Production failure modes
- **Cost spike with flat traffic:** the invoice doubles. Root cause: a prompt edit added long examples or retrieval k went up. Detection: input tokens per section. Fix: section budgets enforced at runtime and in CI.
- **Estimate drift:** pre-flight says 7,800 tokens, the bill says 8,300. Root cause: heuristic counting or ignored message and tool overhead. Detection: estimates versus usage fields. Fix: a model-matched tokenizer plus a margin.
- **Runaway agent bill:** one session uses 2M tokens. Root cause: history re-sent every step makes total input grow roughly quadratically with step count. Detection: cumulative tokens per session. Fix: session budgets and compaction.

## Using the resource
The video shows why token counts surprise developers. While watching, tokenize prose, a JSON payload and a non-English sentence, and compare each with the 4-characters rule.

## Interview drill
"Finance says our assistant costs $40k a month and wants it halved without hurting quality."

**Strong answer.** Split spend from the usage ledger into uncached input, cached input and output (reasoning included), per feature and section, and rank the levers by dollars. If output dominates, cap max output, lower reasoning effort where evals allow and tighten the schema. If a stable prefix is re-sent uncached, move volatile content after it. If retrieval or history dominates, set section budgets. Gate each change on an eval slice and report cost per successful task, since a cheaper call that fails more often saves nothing.

**Weak answer.** Move every call to the cheapest model. Nobody measured where tokens go, and regressions arrive as support tickets instead of eval failures.

## Lab
Take three real prompts. Count tokens per section with a model-matched tokenizer, make one call each and compare with reported usage. Pass criterion: estimates are within 2 percent of billed input tokens, and you can state the cost per 1M requests and which section to cut first.
`,
    quiz: [
      [
        "A pre-flight estimate of 7,800 input tokens is consistently about 500 tokens below what the provider bills. What is the most likely cause?",
        "A heuristic or mismatched tokenizer that also ignores message and tool-definition overhead.",
        [
          "Billing adds a fixed 500-token surcharge per request that no local tokenizer can predict in advance.",
          "Cached input tokens are billed twice, once at the cached rate and once again as uncached input.",
          "Tokenizers are nondeterministic, so the same text encodes to a different count on every call.",
        ],
        "Token counts must come from the tokenizer the target model uses, plus per-message and tool-definition overhead, and should be reconciled against the usage fields the provider returns.",
      ],
      [
        "At $2.50 per 1M input, $0.25 per 1M cached input and $10 per 1M output, what does a call with 6,000 input tokens (4,000 cached) and 500 output tokens cost?",
        "$0.0110",
        ["$0.0200", "$0.0150", "$0.0060"],
        "With 2,000 uncached input tokens at $2.50 per 1M, 4,000 cached at $0.25 per 1M and 500 output at $10 per 1M, a call costs $0.005 + $0.001 + $0.005 = $0.011.",
      ],
      [
        "Why does a 500-token answer usually add more latency than doubling a prompt from 3,000 to 6,000 tokens?",
        "Decode emits one token per forward pass in sequence, while prefill handles input in parallel.",
        [
          "Output tokens are generated by a larger, slower model than the one that reads the input prompt.",
          "Providers insert a fixed rate-limiting delay per output token, while input tokens skip that delay.",
          "Input tokens are always served from the prefix cache, so doubling the prompt adds no latency.",
        ],
        "Prefill processes input tokens in parallel, while decode generates output one token per forward pass in sequence, so output length dominates latency.",
      ],
      [
        "Which counting method fits a runtime pre-flight budget check for a model with a public tokenizer?",
        "A local model-matched tokenizer plus a small margin for overhead.",
        [
          "Characters divided by four, because it costs nothing to compute.",
          "The response usage fields, because they are the billed truth.",
          "A vendor counting endpoint on every call for exact formatting.",
        ],
        "A local model-matched tokenizer is exact for its family and fast enough for pre-flight checks, while response usage fields are only available after the call.",
      ],
      [
        "An agent that re-sends its full history on every step uses far more tokens than expected after 40 steps. What explains the growth?",
        "Total input grows roughly quadratically because each step re-sends all prior turns.",
        [
          "The tokenizer assigns more overhead tokens to each message as the session's message count grows.",
          "Cached prefixes expire after a fixed number of agent steps, so later steps are counted twice.",
          "Providers raise the per-token price once a session passes a fixed number of turns.",
        ],
        "When every agent step re-sends all prior history, total input tokens across a session grow roughly quadratically with the number of steps, so sessions need budgets and compaction.",
      ],
    ],
  }),
  lesson({
    key: "context-windows",
    title: "Context windows, attention and position effects",
    minutes: 40,
    summary:
      "Size requests so input plus reserved output fits the window, explain why long inputs are used unevenly, and place instructions, documents and the query where the model attends to them best.",
    objectives: [
      "Compute the largest input a call can send given the window and the reserved output",
      "Explain quadratic attention cost and the gap between advertised and effective context",
      "Lay out a long prompt using placement rules for instructions, documents and the query",
    ],
    notes: `
## Why this matters in production
A context window is a hard ceiling and a soft quality curve. The ceiling produces errors (next lesson). The curve is quieter: a request that fits can still ignore the policy on page 40, and nothing in the response says so.

## The window is shared by input and output
The window counts every token of one call, including the tokens the model generates, so output is reserved from the same budget:

max_input = window - reserved_output

With a 128,000-token window and 16,000 tokens reserved for output, input must stay at or below 112,000 tokens. Many models also cap output separately. For reasoning models, hidden reasoning tokens typically count as output (in the OpenAI API they are billed as output and consume the completion allowance), so a tight max output can end a call before any visible answer appears.

## Attention cost and effective context
In standard causal self-attention every token attends to every earlier token. For n tokens the scores form an n by n (triangular) matrix, so naive compute and memory grow with n squared: going from 8k to 64k tokens multiplies that work by 64. FlashAttention-style kernels avoid storing the matrix, so attention memory grows linearly, but prefill compute stays quadratic. The KV cache spares decode from recomputing the prompt, yet it grows linearly with context and every decode step reads all of it, so a long prompt also slows each output token.

Quality has its own limit: attention spreads across all tokens and training has fewer very long sequences, so finding and combining information weakens as inputs grow. Benchmarks beyond single-needle lookup, such as RULER, have found effective context lengths well below advertised windows for many models. Two position effects recur:

- **Primacy:** content near the start, including the system prompt, gets strong weight.
- **Recency:** content just before the generation point gets strong weight.

The middle is the weak zone, which Lesson 5 measures directly.

~~~text
 window 128k = input (max 112k) + reserved output (16k)
 +---------+-----------------------------+----------+-------+--------+
 | system  | documents, best at the two  | restated | user  | output |
 | + rules | edges, weakest in middle    | key rules| query | budget |
 +---------+-----------------------------+----------+-------+--------+
  primacy          weak middle             recency ---> generation
~~~

## Placement strategies
- Put critical instructions first, and restate the few that matter most (output contract, refusal rules) just before the query.
- Put documents before the question and the question last.
- Order evidence by relevance with the best chunks at the beginning and end of the document block.

~~~python
from dataclasses import dataclass
from typing import Callable

@dataclass(frozen=True)
class Doc:
    doc_id: str
    text: str
    score: float  # retrieval relevance, higher is better

def edge_order(docs: list[Doc]) -> list[Doc]:
    """Strongest docs at both edges, weakest in the middle."""
    ranked = sorted(docs, key=lambda d: d.score, reverse=True)
    front, back = ranked[0::2], ranked[1::2]
    return front + back[::-1]  # ranks 1, 3, 5, then 6, 4, 2

def layout(system: str, rules: list[str], docs: list[Doc], query: str,
           window: int, reserved_output: int, count: Callable[[str], int]) -> str:
    blocks = [system]
    blocks += [f'<doc id="{d.doc_id}">\\n{d.text}\\n</doc>' for d in edge_order(docs)]
    blocks.append("Key rules (restated): " + "; ".join(rules))  # recency zone
    blocks.append("Question: " + query)  # the task comes after the evidence
    prompt = "\\n\\n".join(blocks)
    max_input = window - reserved_output  # output shares the window
    if count(prompt) > max_input:
        # Callers trim documents and retry; rules and the query are never cut.
        raise ValueError("prompt exceeds max_input")
    return prompt
~~~

| Strategy | Benefit | Cost | Use when |
| --- | --- | --- | --- |
| Send everything that fits | Simple, nothing filtered | High prefill cost, weak middle, more distractors | Small corpora, offline batch jobs |
| Top-k ranked evidence | Cheaper and higher signal | Depends on retrieval recall | Most RAG and agent steps |
| Edge ordering plus restated rules | Uses primacy and recency | A few duplicated instruction tokens | Prompts above a few thousand tokens |

## Production failure modes
- **Truncated or empty answers:** the finish reason is length (in the OpenAI Responses API, an incomplete status with reason max_output_tokens). Root cause: max output too low, or reasoning tokens used it up. Detection: gen_ai.response.finish_reasons and output-token metrics. Fix: reserve output per task type and alert on length finishes.
- **Ignored mid-document policy:** the answer contradicts page 40 of an included manual. Root cause: weak middle plus distractors. Detection: a position-swept eval (Lesson 5). Fix: retrieve the relevant section, not the whole manual.
- **Rules forgotten in long threads:** format rules hold for five turns, then drift. Root cause: the system prompt sits far from the generation point. Detection: format-violation rate binned by input length. Fix: restate the output contract near the end.

## Using the resource
The video explains what a context window is and why bigger is not automatically better. Map each point to the diagram: what consumes the window, where the output budget comes from and which zones the model favors.

## Interview drill
"A vendor upgrade gives us a 1M-token window. A PM wants to drop retrieval and send the whole knowledge base on every call. How do you respond?"

**Strong answer.** Separate capacity from use. Price it first: at the illustrative $2.50 per 1M input tokens from Lesson 2, a 1M-token prompt costs $2.50 per call before caching, $2.5M per 1M calls, and TTFT can reach tens of seconds. Then run position-swept and length-binned evals comparing full-corpus prompts with top-k retrieval on the same questions, expecting weaker use of mid-context facts. Keep retrieval and reserve the long window for tasks that need whole-document reasoning.

**Weak answer.** Agree, because the model can now "see everything". This confuses advertised with effective context and skips measurement.

## Lab
Build a 30,000-token prompt from public documents with one planted fact. Run it with the fact at the start, middle and end, three times each. Pass criterion: you report accuracy per position, and the layout function rejects any prompt whose input exceeds window minus reserved output.
`,
    quiz: [
      [
        "A model has a 128,000-token window and you reserve 16,000 tokens for output. What is the largest input you can send?",
        "112,000 tokens",
        ["128,000 tokens", "144,000 tokens", "120,000 tokens"],
        "Input and output share the context window, so with a 128,000-token window and 16,000 tokens reserved for output the input must stay at or below 112,000 tokens.",
      ],
      [
        "A reasoning model returns an empty visible answer with a length finish reason, although the prompt is short. What is the likely cause?",
        "Hidden reasoning tokens used up the output allowance before the answer began.",
        [
          "The prompt exceeded the input window, and the provider silently truncated it to fit the limit.",
          "The model refused the request without returning a refusal message.",
          "The tokenizer failed to encode the short prompt correctly.",
        ],
        "For reasoning models, hidden reasoning tokens typically count against the output allowance, so a tight max output can end a call before any visible answer appears.",
      ],
      [
        "Going from 8k to 64k input tokens multiplies naive self-attention work by roughly how much?",
        "64 times",
        ["8 times", "16 times", "2 times"],
        "Naive self-attention builds an n by n score matrix, so its compute grows with n squared and going from 8k to 64k tokens multiplies that work by 64.",
      ],
      [
        "Which layout best follows the placement guidance for a long-document QA prompt?",
        "Instructions first, ranked documents next, key rules restated, then the question last.",
        [
          "The question first so the model knows the task, then the documents, then instructions at the end.",
          "Documents first, then instructions in the middle, then the question.",
          "Instructions and question first, then documents in original file order.",
        ],
        "Put critical instructions first, documents before the question, restate the most important rules near the end and place the question last.",
      ],
      [
        "What is the main cost of edge ordering plus restating key rules near the end of the prompt?",
        "A small duplication of instruction tokens in every prompt.",
        [
          "The loss of all primacy effects on the system prompt.",
          "A need to fine-tune the model on the new prompt layout.",
          "Lower retrieval recall because fewer documents fit.",
        ],
        "Edge ordering with restated rules uses primacy and recency at the cost of slightly duplicated instruction tokens.",
      ],
    ],
  }),
  lesson({
    key: "context-length-qa",
    title: "Q&A workshop: diagnosing a maximum context length error",
    minutes: 40,
    summary:
      "Diagnose maximum context length errors, then replace ad hoc fixes with a pre-flight guard that counts tokens, reserves output, truncates by section policy and fails closed with a typed error.",
    objectives: [
      "Explain the token arithmetic behind a maximum context length error",
      "Design per-section truncation policies that never drop system instructions",
      "Implement a TypeScript pre-flight guard that returns a typed result instead of a provider error",
    ],
    notes: `
## Why this matters in production
"This model's maximum context length is 4097 tokens" appears the first time real inputs meet a demo pipeline. In production it shows up as 400 errors at peak traffic, retries that burn rate limits, or a framework that silently drops the oldest messages, system prompt included. A pre-flight guard makes it a tested code path.

## What the error means
Older completion models such as text-davinci-003 had a 4,097-token window shared by prompt and completion, and the error reports that their sum exceeded it. The classic fixes follow from Lesson 3: shrink the prompt, lower the requested completion length, or use a larger window.

Example: a 3,900-token prompt plus max_tokens of 500 is 4,400, which is 303 over 4,097. Lowering max_tokens to 197 makes it fit but leaves almost no room for an answer. The real fix is a smaller prompt.

Current APIs still reject oversized requests: OpenAI with the code context_length_exceeded, other providers with a 400 saying the prompt is too long. Map every form to one typed error. It is a permanent 400 for that payload: retrying it unchanged can never succeed. Server-side truncation (the auto mode of the OpenAI Responses API truncation setting) drops conversation items without your section policies, so leave it off on paths you own.

## The production version: a pre-flight guard
1. Count tokens per section, plus a margin for message and tool overhead.
2. Reserve output first: max_input = window - reserved_output - margin.
3. If over, apply truncation policies in a fixed order, least valuable content first.
4. Never truncate required sections: system instructions, the output contract and the user's current message. If they alone exceed the budget, fail closed.
5. Return a typed result and record drops on the trace.

~~~text
 sections --> count tokens --> fits? --yes--> call model
                                 | no
                                 v
              apply policies in order: drop low-rank docs,
              drop oldest history, trim tool output
                                 |
                       fits? --yes--> call model, record dropped counts
                                 | no (required sections alone too big)
                                 v
              { ok: false, error: "required_over_budget" } --> caller
~~~

~~~typescript
type Policy = "required" | "drop-tail" | "drop-oldest";

interface Section {
  name: string;
  policy: Policy;
  items: string[]; // drop-tail: ranked best first; drop-oldest: oldest first
}

type Preflight =
  | { ok: true; sections: Section[]; inputTokens: number; dropped: Record<string, number> }
  | { ok: false; error: "required_over_budget"; requiredTokens: number; maxInput: number };

// Sections arrive in truncation order; the renderer orders them for the prompt.
export function preflight(
  sections: Section[],
  countTokens: (text: string) => number,
  window: number,
  reservedOutput: number,
  marginTokens = 256, // message and tool-schema overhead a local count misses
): Preflight {
  const maxInput = window - reservedOutput - marginTokens;
  const size = (s: Section) => s.items.reduce((n, item) => n + countTokens(item), 0);
  const required = sections
    .filter((s) => s.policy === "required")
    .reduce((n, s) => n + size(s), 0);
  if (required > maxInput) {
    // Fail closed: never shrink instructions or the user's message to make room.
    return { ok: false, error: "required_over_budget", requiredTokens: required, maxInput };
  }
  const kept = sections.map((s) => ({ ...s, items: [...s.items] }));
  const dropped: Record<string, number> = {};
  let total = kept.reduce((n, s) => n + size(s), 0);
  for (const s of kept) {
    while (total > maxInput && s.policy !== "required" && s.items.length > 0) {
      const removed = s.policy === "drop-tail" ? s.items.pop() : s.items.shift();
      total -= countTokens(removed ?? "");
      dropped[s.name] = (dropped[s.name] ?? 0) + 1; // exported as span attributes
    }
  }
  return { ok: true, sections: kept, inputTokens: total, dropped };
}
~~~

| Strategy | Benefit | Risk | Use when |
| --- | --- | --- | --- |
| Let the provider reject, then retry | No code | Retries a permanent error | Never in production |
| Lower max output until it fits | One-line change | Answers cut off mid-sentence | Short answers of known length |
| Framework auto-trims oldest messages | Automatic | Can drop the system prompt or split tool pairs | Only with pinned required messages |
| Pre-flight guard with section policies | Predictable, traceable, testable | Needs a tokenizer and a policy per section | Every production call path |

## Production failure modes
- **Retry storm on 400s:** error rate and rate-limit usage spike together. Root cause: context-length errors classified as retryable. Detection: error codes on retried requests. Fix: mark context_length_exceeded permanent and route through the guard.
- **Persona loss in long chats:** rules vanish after 60 turns. Root cause: a sliding window dropped the system message. Detection: no instructions section in the assembled context. Fix: a required policy for instructions.
- **Orphaned tool results:** the provider rejects a request because a tool result has no matching call. Root cause: drop-oldest split a call from its result. Detection: validation errors naming tool call IDs. Fix: drop call and result pairs together (Module 4).

## Using the resource
The accepted answer explains the shared budget behind the error. Redo its arithmetic for one of your own requests, then list what the guard adds: output reservation, section policies, a typed failure and telemetry.

## Interview drill
"After a release, 3 percent of requests fail with context-length errors and our retry layer makes it worse. Walk me through the fix."

**Strong answer.** First, make the error non-retryable: with three retries each failing request costs four calls, so a 3 percent failure rate adds 9 percent to call volume and rate-limit usage for zero successes. Pull failing traces to find which section grew, often history or a new tool output. Add a pre-flight guard with reserved output, ordered truncation policies and required sections, return a typed error when required content alone is too large, alert on the dropped-item counts, and test each policy.

**Weak answer.** Switch to a model with a bigger window. That hides the symptom until inputs grow again and leaves the retry storm in place.

## Lab
With a real tokenizer, test four cases: fits untouched, drops two low-ranked documents, drops the oldest history, and required sections over budget. Pass criterion: all four pass and no output ever lacks the instructions section.
`,
    quiz: [
      [
        "A request has a 3,900-token prompt and asks for 500 completion tokens on a 4,097-token model. By how much does it exceed the limit?",
        "303 tokens",
        ["403 tokens", "197 tokens", "500 tokens"],
        "A 3,900-token prompt plus a 500-token completion request totals 4,400 tokens, which exceeds a 4,097-token window by 303 tokens.",
      ],
      [
        "A retry layer retries context-length errors with the same payload. What should change?",
        "Treat the error as permanent and send the request through a pre-flight guard.",
        [
          "Retry with exponential backoff and jitter so the retries spread across rate-limit windows.",
          "Retry the same payload in another region of the same provider.",
          "Raise max output tokens so the model has room to finish.",
        ],
        "A context-length error is a permanent 400 for that payload, so it must not be retried; the request needs a smaller assembled context.",
      ],
      [
        "Why should system instructions use a required policy rather than drop-oldest?",
        "Dropping them changes behavior silently, so the guard must fail closed instead.",
        [
          "System prompts are cached by the provider, so dropping them would save no tokens on later requests.",
          "System instructions are always the shortest section anyway.",
          "Drop-oldest policies can only be applied to retrieved documents.",
        ],
        "Required sections such as system instructions and the user's current message are never truncated; if they alone exceed the budget, the guard fails closed with a typed error.",
      ],
      [
        "After adding history truncation, the provider rejects some requests because a tool result has no matching call. What happened?",
        "Truncation split a tool call from its result, and the two must be dropped together.",
        [
          "The tokenizer counted the tool result twice in the budget.",
          "The provider expired the tool call ID because the result arrived after a 60-second timeout.",
          "The model generated an invalid tool call ID on that step.",
        ],
        "Dropping the oldest messages one at a time can split a tool call from its result, so history truncation must remove call and result pairs together.",
      ],
      [
        "What is the main risk of lowering max output tokens until an oversized request fits?",
        "Answers get cut off because almost no output budget remains.",
        [
          "The provider rejects any request with a small max output.",
          "Input tokens are priced higher when the output is small.",
          "The provider silently drops the system prompt instead.",
        ],
        "Lowering the requested output to fit the window works arithmetically but can leave too little room for an answer, so shrinking the prompt is the real fix.",
      ],
    ],
  }),
  lesson({
    key: "lost-in-middle",
    title: "Paper: Lost in the Middle and long-context retrieval",
    minutes: 60,
    summary:
      "Explain the U-shaped position curve from Lost in the Middle, apply it to ranking and ordering decisions, and build a position-swept eval that exposes the effect in your own pipeline.",
    objectives: [
      "Describe the paper's two tasks and the U-shaped accuracy curve over evidence position",
      "Choose document count and order using the finding that more documents can lower accuracy",
      "Implement a Python position-sweep harness and interpret its per-position results",
    ],
    notes: `
## Why this matters in production
RAG systems retrieve k chunks and paste them into the prompt in some order. Lost in the Middle showed that the same evidence can produce very different accuracy depending on where it lands. If your pipeline puts the best chunk in slot 7 of 15, retrieval quality and answer quality stop being the same thing, and only a position test reveals it.

## What the paper measured
Liu et al. ran two controlled tasks:

- **Multi-document question answering:** questions from NaturalQuestions-Open, where one document contains the answer and the others are retrieved distractors. They used 10, 20 and 30 documents and moved the answer document through the positions.
- **Synthetic key-value retrieval:** a JSON object of 75, 140 or 300 random UUID key-value pairs, where the model must return the value for one key. This isolates pure lookup.

Main findings:

- Accuracy follows a U shape over position: highest when the relevant document is first or last, lowest in the middle.
- In some settings, accuracy with the answer in the middle fell below the same model's closed-book accuracy, so adding the document did worse than no documents.
- Extended-context versions of models were not better at using their input than shorter-window versions when the input fit both.
- When the number of retrieved documents grew, reader accuracy saturated well before retriever recall did. More documents raised the chance the answer was present but added distractors.
- Query-aware contextualization (the question placed both before and after the documents) brought key-value retrieval close to perfect for the models tested but barely changed the multi-document QA curve, so restating the query helps lookup more than reasoning over evidence.

The paper tested 2023 models; newer ones may do better, so measure the effect instead of assuming it away.

~~~text
 accuracy
   ^
 hi|  *                                  *
   |    *                              *
   |       *                        *
   |          *    *     *     *  *
 lo|
   +-----------------------------------------> position of answer document
     first             middle              last
~~~

## Implications for context assembly
- **Ranking matters twice:** once to get evidence into the top k, and again to place it in a strong slot.
- **Fewer, better documents:** a reranker that cuts 20 chunks to 5 often beats a larger k (Module 3).
- **Use the edges:** strongest evidence first and last, the edge ordering from Lesson 3.

~~~python
import random
from collections import defaultdict
from statistics import mean
from typing import Callable

Ask = Callable[[list[str], str], str]  # (documents, question) -> model answer

def sweep(cases: list[dict], distractors: list[str], k: int,
          ask: Ask, seeds: int = 3) -> dict[int, float]:
    """Accuracy by gold position. Each case has question, gold_doc and answers."""
    positions = sorted({0, k // 4, k // 2, (3 * k) // 4, k - 1})
    hits: dict[int, list[int]] = defaultdict(list)
    for seed in range(seeds):
        rng = random.Random(seed)  # fixed seeds make reruns comparable
        for case in cases:
            fill = rng.sample(distractors, k - 1)  # same distractors at every position
            for pos in positions:
                docs = fill[:pos] + [case["gold_doc"]] + fill[pos:]
                answer = ask(docs, case["question"]).lower()
                # Paper-style grading: any accepted answer string appears in the output.
                hits[pos].append(int(any(a.lower() in answer for a in case["answers"])))
    return {pos: round(mean(v), 3) for pos, v in sorted(hits.items())}

def middle_gap(acc: dict[int, float]) -> float:
    """Weaker edge minus worst inner position; a large gap means the U curve is present."""
    keys = sorted(acc)
    if len(keys) < 3:
        raise ValueError("need at least three positions (k >= 3)")
    edges = min(acc[keys[0]], acc[keys[-1]])
    inner = min(acc[p] for p in keys[1:-1])
    return round(edges - inner, 3)
~~~

| Choice | Upside | Downside | Use when |
| --- | --- | --- | --- |
| Large k (20 or more) in retrieval order | Highest chance the answer is present | Distractors, weak middle, higher cost | Recall-critical tasks, verified by sweeps |
| Small k after reranking (3 to 8) | High signal, cheap, short prompt | Misses evidence when the reranker errs | Most QA and agent steps |
| Edge ordering | Uses primacy and recency at no cost | Citations no longer follow rank order | Any k above about 5 |

## Production failure modes
- **Higher recall, lower accuracy:** recall@20 improves after an index change while answer accuracy drops. Root cause: more distractors and gold documents landing mid-context. Detection: answer accuracy and recall tracked separately. Fix: rerank and cut k.
- **Flaky eval scores:** the same case passes and fails across runs. Root cause: nondeterministic chunk order from score ties. Detection: logged chunk order and fixed-seed reruns. Fix: deterministic ordering with stable tie-breaks.
- **Half-answered multi-part questions:** only the first and last parts get answered. Root cause: middle evidence ignored. Detection: grading per sub-question. Fix: order evidence per sub-question.

## Using the resource
Read the setup of both tasks and study the position curves. Note how the authors hold everything constant except position, and copy that control into your harness.

## Interview drill
"Our RAG answers got worse after we raised top-k from 5 to 20 to improve recall. Leadership says more context can't hurt. Explain and propose a plan."

**Strong answer.** Cite the U-shaped position effect and the saturation finding: more documents raise the chance the answer is present, but they add distractors and push evidence into weak middle slots. Measure it with a position sweep and a k sweep on a golden set, tracking recall and answer accuracy separately. Then rerank down to a small k, put the strongest evidence at the edges, and gate future k changes on that eval.

**Weak answer.** Ask for a bigger context window. The documents already fit; the problem is how they are used.

## Lab
Using 20 questions with known answers and a pool of distractor passages, run the sweep at k = 10 and k = 20 with three seeds. Pass criterion: you report accuracy per position for both k values, compute middle_gap, and state whether your model shows the U curve and which k you would ship. Each position gets only 60 graded answers from 20 reused questions, so treat gaps under about 10 points as noise until a larger set confirms them.
`,
    quiz: [
      [
        "In the paper's multi-document QA task, where was accuracy typically lowest?",
        "When the answer document sat in the middle of the context.",
        [
          "When the answer document was the first in the context.",
          "When the answer document was the last in the context.",
          "Nowhere in particular, since accuracy was flat for all models.",
        ],
        "Lost in the Middle found a U-shaped accuracy curve: highest when the relevant document is first or last and lowest when it sits in the middle.",
      ],
      [
        "Retrieval recall@20 improves after an index change, but answer accuracy drops. What is the most plausible explanation?",
        "More distractors entered the prompt and gold documents often landed in weak middle slots.",
        [
          "Recall@20 rose only because near-duplicates were counted twice, so the gold document is now retrieved less often.",
          "The model's context window shrank as a side effect of the index change.",
          "Recall@20 measures retrieval latency, so the change only slowed things.",
        ],
        "Adding documents raises the chance the answer is present but also adds distractors and middle placements, so answer accuracy must be tracked separately from retrieval recall.",
      ],
      [
        "What must a position-swept eval hold constant between runs?",
        "The question, gold document and distractor set, changing only the gold position.",
        [
          "The gold position, while changing the question and distractors each run.",
          "Nothing at all, because random variation averages out position effects.",
          "Only the model, while the prompt template changes for each position.",
        ],
        "A position sweep fixes the question, gold document and distractors and moves only the gold position, so any accuracy difference is caused by position.",
      ],
      [
        "What did the paper find about extended-context versions of models?",
        "They were not better at using input than shorter-window versions when it fit both.",
        [
          "They removed the U-shaped curve on both tasks because their training used much longer sequences.",
          "They always scored below closed-book answering on every task.",
          "They were only tested on key-value retrieval, never on QA.",
        ],
        "Extended-context versions of models were not better at using their input context than their shorter-window counterparts when the input fit both.",
      ],
      [
        "Which trade-off describes reranking down to a small k instead of sending 20 or more documents?",
        "Higher signal and lower cost, with a risk of missing evidence when the reranker errs.",
        [
          "Higher recall and lower cost, with no measurable risk to answer quality on any question type.",
          "Lower signal and higher cost, in exchange for guaranteed citations.",
          "Identical accuracy, because position effects vanish after reranking.",
        ],
        "A small reranked k gives a short, high-signal, cheap prompt but can miss evidence when the reranker makes a mistake, which is why both choices need sweeps.",
      ],
    ],
  }),
  lesson({
    key: "context-rot",
    title: "Context rot: why more input tokens degrade answers",
    minutes: 38,
    summary:
      "Recognize how answer quality degrades as input length grows, even on simple tasks, and measure context rot in your own application with length-binned and padding-controlled eval slices.",
    objectives: [
      "Explain why needle-in-a-haystack scores overstate real long-context performance",
      "Identify distractors, low needle-question similarity and stale tool output as rot accelerators",
      "Build length-binned slices and a padding experiment that quantify rot in your app",
    ],
    notes: `
## Why this matters in production
Agents and chat threads grow their context every turn, and Chroma's context rot research showed performance degrading as input grows, even on trivial tasks: an assistant sharp on turn 3 and sloppy on turn 40 with no code change.

## What context rot is
Context rot is the decline in output quality as input tokens grow while the task stays constant. The study tested 18 models, including the GPT-4.1, Claude 4, Gemini 2.5 and Qwen3 families, and extended the classic needle-in-a-haystack (NIAH) test toward real use:

- **Needle-question similarity:** classic needles share words with the question. Needles that matched only semantically degraded faster with length.
- **Distractors:** on-topic but wrong passages lowered accuracy, more so at longer lengths, and unevenly.
- **Haystack structure:** models tended to do better when haystack sentences were shuffled than when the text flowed logically, so they are not just scanning for a string.
- **Conversational memory:** on a long-memory QA benchmark, prompts holding only the relevant parts of a history beat prompts holding the full history by a wide margin.

A perfect NIAH score shows the model can find a sentence that lexically matches the question, not that it can reason over a 60k-token agent thread full of near-duplicate tool output.

## Why agents rot fastest
An agent re-sends its history every step, so every search result, file read and failed attempt stays. Old tool output is the worst distractor: on topic, plausible and often out of date.

~~~text
 turn:     1          10                25                    40
 context:  [sys|q]    [sys|q|t1..t9]    [sys|q|t1..t24|retry] [sys|q|t1..t39]
 stale tool output share (illustrative):  0% ---> 40% ---> 70%
 answer quality:  high ----------------> mixed ------------> low
~~~

## Measuring rot in your own app
1. **Length-binned slices:** compare pass rates of graded cases or traces grouped by input tokens. Long requests are often harder, so this mixes length with difficulty.
2. **Padding experiment:** take short passing cases and add irrelevant but realistic padding (old tickets, unrelated tool output) to reach each bin. The task is unchanged, so any drop is rot.

Run the same report on both result sets, and respect sample size. Between two independent bins of 30 cases near an 80 percent pass rate, the standard error of the difference is about 10 points, so only a drop near 20 points is significant at 95 percent. The padding experiment is paired, so count cases that flip from pass to fail; that detects rot with far fewer cases.

~~~python
from collections import defaultdict

BINS = [(0, 4_000), (4_000, 16_000), (16_000, 64_000), (64_000, 10**9)]

def bin_label(tokens: int) -> str:
    for low, high in BINS:
        if low <= tokens < high:
            return f"{low // 1000}k-{high // 1000}k" if high < 10**9 else f"{low // 1000}k+"
    raise ValueError("negative token count")

def rot_report(rows: list[dict], min_cases: int = 30, max_drop: float = 0.10) -> dict[str, dict]:
    """rows are graded results with input_tokens (int) and passed (bool).
    A drop above max_drop flags a bin for a paired padding check, not a verdict."""
    groups: dict[str, list[bool]] = defaultdict(list)
    for row in rows:
        groups[bin_label(row["input_tokens"])].append(row["passed"])
    report, baseline = {}, None
    for low, _ in BINS:  # walk bins from shortest to longest
        label = bin_label(low)
        outcomes = groups.get(label, [])
        if len(outcomes) < min_cases:  # too few cases for a stable rate
            report[label] = {"n": len(outcomes), "status": "insufficient"}
            continue
        rate = sum(outcomes) / len(outcomes)
        baseline = rate if baseline is None else baseline  # shortest trusted bin
        drop = baseline - rate
        report[label] = {
            "n": len(outcomes),
            "pass_rate": round(rate, 3),
            "drop_vs_shortest": round(drop, 3),
            "status": "suspect" if drop > max_drop else "ok",
        }
    return report
~~~

Mitigations, previewed from later modules:

| Mitigation | Effect on rot | Cost | Covered in |
| --- | --- | --- | --- |
| Compaction of old turns | Removes stale and duplicate tokens | Summaries can drop facts | Module 4 |
| Tool-output offloading | Keeps bulky results out of the window | Extra reads when details are needed | Module 4 |
| Subagent isolation | Each worker starts small and fresh | More calls and handoff design | Module 5 |
| Tighter retrieval (rerank, small k) | Fewer distractors per call | Risk of missing evidence | Module 3 |

## Production failure modes
- **Late-thread sloppiness:** complaints cluster in long sessions. Root cause: accumulated stale tool output. Detection: pass rate by turn index and input-token bin. Fix: compaction triggered at a token ratio.
- **Benchmark mismatch:** a model chosen for a perfect NIAH score underperforms on real threads. Root cause: lexical needles are not representative. Detection: a padding experiment on your own tasks. Fix: select models on your length-binned evals.
- **Near-duplicate retrieval:** several chunks from different versions of the same page. Root cause: no deduplication, so similar distractors pile up. Detection: high pairwise similarity among packed chunks. Fix: dedup and per-source caps (Module 3).

## Using the resource
The video presents Chroma's experiments on growing input. Note each variable they change (similarity, distractors, structure, length), pick the one closest to your workload, and use that kind of text as padding in your own experiment.

## Interview drill
"Our coding agent solves small tasks well but degrades on tasks longer than about 30 steps. The team wants a model with a larger window. What do you investigate first?"

**Strong answer.** Treat it as context rot until measured otherwise. Plot pass rate by step count and input-token bin, inspect late-step contexts for stale file reads, and run a padding experiment to separate length from difficulty. Then try compacting old tool output and moving exploration into subagents, compared with the larger model on the same slices.

**Weak answer.** Take the larger window because the agent "runs out of context". The agent is not short of space; it is drowning in stale tokens, and a bigger window lets more of them pile up.

## Lab
Take 30 short eval cases your system passes. Pad each to roughly 4k, 16k and 64k tokens with realistic irrelevant text and grade them. Pass criterion: rot_report covers every bin, and for each padded length you report how many of the 30 cases flipped from pass to fail and name the first length where flips exceed 3, or show none does.
`,
    quiz: [
      [
        "Why does a perfect needle-in-a-haystack score say little about a long agent thread?",
        "Classic needles match the question lexically, while threads need semantic use amid similar distractors.",
        [
          "Needle tests use far longer inputs than real agent threads, so they overstate how hard long-context use is.",
          "Needle tests measure output speed rather than the quality of retrieval.",
          "Agent threads contain no distractors, so they are always easier to answer.",
        ],
        "Classic needle-in-a-haystack tests reward lexical matching, while real threads require semantic use of information amid on-topic distractors, so a perfect needle score is not representative.",
      ],
      [
        "Which experiment isolates context rot from task difficulty?",
        "Padding short passing cases with irrelevant text to each length bin and regrading.",
        [
          "Comparing pass rates of naturally short and naturally long production requests.",
          "Running the same long prompts again at a higher sampling temperature.",
          "Measuring time to first token separately for each length bin.",
        ],
        "A padding experiment adds irrelevant but realistic text to short passing cases, so the task is unchanged and any pass-rate drop is caused by length rather than difficulty.",
      ],
      [
        "Quality complaints cluster in sessions longer than 30 turns with no code change. Which signal best confirms context rot?",
        "Pass rate falling across input-token bins and turn index in graded traces.",
        [
          "A higher rate of provider API errors during long sessions.",
          "Lower token counts per request as the session gets longer.",
          "A rising prompt cache hit rate, showing the model is reusing stale cached answers.",
        ],
        "Context rot shows up as pass rates falling with input-token bin and turn index, often with stale tool output accumulating in late-session contexts.",
      ],
      [
        "Why is old tool output a particularly harmful distractor?",
        "It is on topic and plausible, yet often out of date.",
        [
          "It is always malformed and triggers parse errors.",
          "It is excluded from token counts, which hides its size.",
          "It is placed before the system prompt by default.",
        ],
        "Old tool output is an especially harmful distractor because it is on topic, plausible and often out of date.",
      ],
      [
        "What is the main cost of compacting old turns to reduce context rot?",
        "Summaries can drop facts that later turns depend on.",
        [
          "Compaction always increases the tokens sent per request.",
          "Compaction makes the model ignore its system prompt.",
          "Compaction only works with a larger context window.",
        ],
        "Compaction removes stale and duplicate tokens but can drop facts that later turns need, which is why Module 4 adds fact-retention tests.",
      ],
    ],
  }),
  lesson({
    key: "context-failures",
    title: "Context failure modes: poisoning, distraction, confusion and clash",
    minutes: 41,
    summary:
      "Diagnose the four context failure modes (poisoning, distraction, confusion and clash) from symptoms and trace signals, and pick the test and fix that addresses each one.",
    objectives: [
      "Define poisoning, distraction, confusion and clash with a production example of each",
      "Name the trace signal and regression test that detect each failure mode",
      "Map each failure mode to the context lever that fixes it",
    ],
    notes: `
## Why this matters in production
"The agent got confused" is not a diagnosis. Long-context failures fall into four recognizable patterns, each with a different fix. Naming the pattern turns a vague complaint into a trace query, a regression test and a targeted fix.

## The four failure modes
**Poisoning.** A wrong fact enters the context and is reused as if true: a hallucinated conclusion written into a plan, an injection inside a retrieved page, or a tool error treated as a result. Because the agent rebuilds context from its own history, the error recurs on later steps.

- Trace signal: the same unverified claim or artifact ID recurs across later steps.
- Test: inject a known-false tool result and assert it is flagged and not repeated.

**Distraction.** History grows so large that the model leans on it instead of its training or instructions, repeating earlier actions instead of planning new ones. Google's Gemini 2.5 report described its Pokemon-playing agent favoring repeated actions from its history once context grew well past 100k tokens.

- Trace signal: repeated action sequences as input tokens grow.
- Test: a long synthetic history with a task that needs a new action.

**Confusion.** Superfluous content, such as unused tool definitions or loosely related documents, shapes the output. Tool-selection accuracy tends to fall as the tool list grows; one study saw an 8B model fail a function-calling task with 46 tools offered and succeed with 19.

- Trace signal: calls to tools unrelated to the task, many tools loaded per step.
- Test: tool-selection accuracy measured against catalog size.

**Clash.** Parts of the context contradict each other: a wrong attempt and its correction, two document versions, or requirements split across turns. Multi-turn research (Laban et al., 2025) found an average drop of about 39 percent across six tasks when the same requirements arrived in pieces instead of all at once, largely because models commit to early wrong assumptions and build on them.

- Trace signal: conflicting values for the same key across turns or sources.
- Test: requirements sharded across turns versus given in one turn.

~~~text
            +------------- context for step n --------------+
 tool out --|--> unverified claim ---------> POISONING      | reused at n+1, n+2
 history  --|--> 80k tokens of old turns --> DISTRACTION    | model repeats itself
 tools    --|--> 60 tool schemas ----------> CONFUSION      | wrong tool chosen
 sources  --|--> refund 14 days vs 30 -----> CLASH          | inconsistent answer
            +-----------------------------------------------+
~~~

## A per-step context audit
Cheap checks on each assembled context attach likely failure modes to the trace.

~~~python
from collections import Counter
from dataclasses import dataclass

@dataclass
class Fact:
    key: str        # e.g. "refund_window_days"
    value: str
    source: str     # "tool:search", "doc:policy-v7", "model:plan"
    verified: bool  # checked against a trusted source

@dataclass
class StepContext:
    facts: list[Fact]
    tools_loaded: list[str]
    recent_actions: list[str]  # tool names from the last N steps

def audit(ctx: StepContext, max_tools: int = 15, loop_len: int = 3) -> list[str]:
    findings: list[str] = []
    for fact in ctx.facts:
        if fact.source.startswith("model:") and not fact.verified:
            findings.append(f"poisoning-risk: unverified model claim {fact.key}")
    values: dict[str, set[str]] = {}
    for fact in ctx.facts:
        values.setdefault(fact.key, set()).add(fact.value)
    for key, seen in values.items():
        if len(seen) > 1:  # two live values for one key is a clash
            findings.append(f"clash: {key} has {sorted(seen)}")
    if len(ctx.tools_loaded) > max_tools:
        findings.append(f"confusion-risk: {len(ctx.tools_loaded)} tools loaded")
    counts = Counter(ctx.recent_actions)
    if counts and counts.most_common(1)[0][1] >= loop_len:
        findings.append("distraction-risk: repeated action loop")
    return findings  # exported as span events in Module 8
~~~

The lever column previews the next lesson; validated state means tool output is checked before re-entry and untrusted text stays labeled content.

| Failure | Typical symptom | Primary lever | Cost of the fix |
| --- | --- | --- | --- |
| Poisoning | A false claim repeats across steps | Write: provenance and validated state | Validation calls, stricter tool contracts |
| Distraction | Repeated actions in long runs | Compress: compaction, with subagent isolation as support | Summaries can lose facts |
| Confusion | Wrong or irrelevant tool calls | Select: only relevant tools (tool search, Module 5) and documents | A selection step that can miss the right tool |
| Clash | Inconsistent answers across turns | Write: state that overwrites old values | Schema design and merge rules |

## Production failure modes
- **Injected instruction reused:** an agent keeps emailing summaries to an unknown address. Root cause: poisoning from an injected web page copied into the plan. Detection: provenance shows a plan step sourced from tool output. Fix: plans editable only from trusted layers (Module 2).
- **Tool misuse after new integrations:** the wrong CRM tool is called after 30 new tools ship. Root cause: confusion. Detection: selection accuracy by catalog size. Fix: tool search and per-task subsets.
- **Contradictory answers in one thread:** the refund window is 14 days, then 30. Root cause: old and new policy chunks clash. Detection: a clash finding on refund_window_days. Fix: version filters and one value per key.

## Using the resource
The video walks through four ways agent context goes wrong. For each one, write down a trace signal you could query in your own system and the table row it maps to.

## Interview drill
"A web-browsing agent started recommending a competitor's product in a few sessions. Diagnose it."

**Strong answer.** Suspect poisoning through injected page content. Find the first step where the recommendation appears and check provenance: did a fetched page carry instructions that were copied into the plan or memory? Confirm with a replay that strips that page. Fix it by keeping tool output as labeled content, blocking plan and memory writes sourced from tool output, and adding an injection case to the eval suite.

**Weak answer.** Add "never recommend competitors" to the system prompt. The injection channel stays open for the next instruction.

## Lab
Instrument a small agent so each step builds a StepContext and runs audit. Script four runs, one per failure mode, plus a clean control. Pass criterion: each scripted run produces exactly its intended finding and the control produces none.
`,
    quiz: [
      [
        "A browsing agent starts following instructions that appeared on a fetched page, and later steps repeat them. Which failure mode is this?",
        "Context poisoning through untrusted tool output reused on later steps.",
        [
          "Context distraction, because the long history made the model copy actions from earlier turns.",
          "Context confusion caused by too many loaded tool definitions.",
          "Context clash between two versions of the same policy document.",
        ],
        "Poisoning happens when a wrong fact or injected instruction enters the context and is reused on later steps, for example from a fetched page copied into the plan.",
      ],
      [
        "After 30 new tools are added, the agent calls an irrelevant tool on simple tasks. What is the most direct fix?",
        "Load only the tools relevant to the task, for example through tool search.",
        [
          "Restate in capitals that only relevant tools should ever be called.",
          "Raise max output tokens so the model has room to reason about every tool before choosing.",
          "Repeat the new tool descriptions twice so the model reads them.",
        ],
        "Confusion comes from superfluous content such as unused tool definitions, so the fix is selecting only relevant tools and documents for each step.",
      ],
      [
        "Which trace signal points to context clash?",
        "Two live values for the same fact key from different turns or sources.",
        [
          "A single tool call repeated three times in a row.",
          "A tool list longer than fifteen definitions loaded on a single step of the run.",
          "An unverified model claim cited again on a later step.",
        ],
        "A clash appears in traces as conflicting values for the same key across turns or sources, which a structured state object that overwrites old values prevents.",
      ],
      [
        "Which lever is the primary fix for distraction in long agent runs?",
        "Compress: compaction and summaries of old turns.",
        [
          "Select: add more retrieved documents per step.",
          "Write: append every tool result to long-term memory.",
          "Isolate: give the main agent every available tool.",
        ],
        "Distraction is fixed mainly by compressing history through compaction and summaries, with subagent isolation as a supporting lever.",
      ],
      [
        "What is the main cost of fixing confusion with a tool-selection step?",
        "The selection step can miss the right tool for the task.",
        [
          "The selection step always doubles the output tokens.",
          "The selection step prevents any tool from being called.",
          "The selection step requires fine-tuning the model first.",
        ],
        "Selecting a small tool subset reduces confusion but adds a selection step that can miss the right tool, so selection accuracy needs its own eval.",
      ],
    ],
  }),
  lesson({
    key: "four-levers",
    title: "The four levers: write, select, compress and isolate",
    minutes: 43,
    summary:
      "Use write, select, compress and isolate as the design vocabulary of context engineering, and implement a Python context assembler that gives each lever an explicit token budget.",
    objectives: [
      "Define the write, select, compress and isolate levers with concrete techniques for each",
      "Implement a context assembler interface with explicit per-lever budgets",
      "Map each lever to the course modules and failure modes it addresses",
    ],
    notes: `
## Why this matters in production
The previous lessons catalogued how context goes wrong; the four levers are the vocabulary for fixing it. Every later technique in this course writes context outside the window, selects what enters it, compresses what is there, or isolates work into separate windows. It also exposes teams that reach for a bigger model instead of a lever.

## The four levers
**Write: save context outside the window.** Scratchpads, plan files, state objects (goal, decisions, open questions) and memory writes. Written context survives compaction and restarts and can be read back selectively.

**Select: pull the right context in.** Document retrieval (hybrid search, reranking), memory recall, tool selection and few-shot example selection decide what earns budget on this step.

**Compress: fewer tokens for the same information.** Summaries of old turns, token trimming and tool output distilled to the fields that matter. Compression trades fidelity for space, so it needs fact-retention tests.

**Isolate: split context across boundaries.** Subagents with fresh, minimal windows and tool subsets, sandboxes that return only results, and state partitions that hide bulky fields from the model. Isolation multiplies tokens: Anthropic reported that its multi-agent research system used about 15 times the tokens of a chat interaction, so it pays off only for broad, valuable tasks.

~~~text
        +------------- outside the window --------------+
        |  scratchpad    state object    memory store    |
        +-----^---------------^----------------|---------+
            WRITE           WRITE        SELECT (recall)
              |               |                v
 docs, tools --SELECT--> [ instructions | selected | history ] --> LLM call
                                              ^                     |
                               COMPRESS (summaries, trimming)       | ISOLATE
                                                                    v
                                     [ subagent window ] --> distilled result
~~~

## An assembler with per-lever budgets
Each lever is a pluggable component with its own budget, so traces show which lever spent what. Isolation means a second assembler per subagent (Module 5).

~~~python
from dataclasses import dataclass, field
from typing import Callable, Protocol

class Selector(Protocol):    # SELECT: retrieval, memory recall, tool schemas
    def select(self, query: str, budget: int) -> list[str]:
        """Ranked items that fit within budget tokens."""

class Compressor(Protocol):  # COMPRESS: summaries, trimming, distillation
    def compress(self, items: list[str], budget: int) -> list[str]:
        """A shorter rendering that fits within budget."""

class Writer(Protocol):      # WRITE: durable state outside the window
    def write(self, key: str, value: str) -> None:
        """Persist one value."""

@dataclass
class Budgets:
    instructions: int = 1_500  # pinned, never compressed
    selected: int = 6_000      # shared by all selectors, split evenly
    history: int = 3_000       # recent turns plus compressed older ones
    state: int = 800           # rendered view of the state object

@dataclass
class ContextAssembler:
    selectors: list[Selector]
    compressor: Compressor
    writer: Writer
    count: Callable[[str], int]
    budgets: Budgets = field(default_factory=Budgets)

    def build(self, instructions: str, query: str, history: list[str],
              state: dict[str, str]) -> tuple[str, dict[str, int]]:
        if self.count(instructions) > self.budgets.instructions:
            raise ValueError("instructions over budget: fail closed")
        share = self.budgets.selected // max(len(self.selectors), 1)  # no starvation
        selected = [item for s in self.selectors for item in s.select(query, share)]
        recent = history[-4:]  # newest turns stay verbatim
        room = max(self.budgets.history - sum(map(self.count, recent)), 0)
        older = self.compressor.compress(history[:-4], room)
        state_view = "\\n".join(f"{k}: {v}" for k, v in sorted(state.items()))
        if self.count(state_view) > self.budgets.state:
            raise ValueError("state view over budget: move bulky fields to the store")
        parts = {"instructions": [instructions], "state": [state_view],
                 "selected": selected, "history": older + recent, "query": [query]}
        used = {name: sum(map(self.count, items)) for name, items in parts.items()}
        return "\\n\\n".join(x for items in parts.values() for x in items), used

    def record(self, key: str, value: str, state: dict[str, str]) -> None:
        state[key] = value             # overwrite, never append, so no clash
        self.writer.write(key, value)  # durable copy outside the window
~~~

The even split guarantees no selector starves, but it wastes whatever share a selector leaves unused; a second pass can hand leftovers to the selector with the most remaining candidates.

| Lever | Techniques | Main risk | Course module |
| --- | --- | --- | --- |
| Write | Scratchpads, state objects, memory writes | Memory poisoning, stale facts | Modules 2 and 4 |
| Select | Hybrid retrieval, reranking, memory recall, tool search | Missing evidence, wrong tool | Modules 3 and 5 |
| Compress | Summaries, trimming, tool-output distillation | Dropped facts, broken tool pairs | Module 4 |
| Isolate | Subagents, sandboxes, state partitions | Token multiplication, lossy handoffs | Module 5 |

Modules 6 to 9 evaluate, trace and tune all four.

## Production failure modes
- **Compressing noise:** summaries of 40 loose matches still mislead. Root cause: compressing where selecting was needed. Detection: groundedness per section in traces. Fix: rerank and cut k before summarizing.
- **Write without read discipline:** a 20k-token scratchpad is pasted into every step. Root cause: written context re-enters unselected. Detection: state-section tokens per step. Fix: a state budget and selective reads.
- **Lossy handoffs:** the orchestrator acts on a summary missing a key caveat. Root cause: free-text handoffs. Detection: trajectory evals on handoff content. Fix: a structured handoff schema (Module 5).

## Using the resource
Tag each technique the video mentions with a lever and the module that covers it. Some fit two levers: offloading tool output is both write and compress.

## Interview drill
"Design the context strategy for a research agent that makes 200 tool calls and delivers a cited report."

**Strong answer.** Write: a state object and notes file with findings and source IDs. Select: hybrid retrieval and tool search under fixed budgets. Compress: compaction at a token-ratio trigger and tool output distilled to cited fields. Isolate: subagents per research thread returning structured, size-capped summaries. Then name the evals (fact retention, citation validity) and per-section telemetry that prove each lever works.

**Weak answer.** Use the largest window and keep everything. After 200 tool calls the window is full of stale output and nothing shows which part failed.

## Lab
Implement simple Selector, Compressor and Writer classes (keyword search, truncation, a dict) and run the assembler over a 30-turn scripted conversation. Pass criterion: no section exceeds its budget on any turn, the usage map is logged per turn, and a decision saved with record() appears in the state view of every later turn.
`,
    quiz: [
      [
        "Compacting old conversation turns into a summary belongs to which lever?",
        "Compress: fewer tokens for the same information",
        [
          "Select: choose which old turns enter the window",
          "Write: save the summary outside the window",
          "Isolate: move old turns into a separate window",
        ],
        "Compress keeps fewer tokens for the same information through summaries, trimming and tool-output distillation, and needs fact-retention tests.",
      ],
      [
        "A scratchpad grows to 20,000 tokens and is pasted into every step. What is wrong?",
        "Written context re-enters the window without selection or a budget.",
        [
          "The scratchpad belongs inside the system prompt, where it would be cached and cost nothing.",
          "Scratchpads must be deleted after every completed step.",
          "The model needs a larger window to hold the scratchpad.",
        ],
        "Writing context outside the window only helps if reads are selective and budgeted; pasting the whole scratchpad every step brings the bloat back.",
      ],
      [
        "Why does the assembler give each selector its own share of the selected budget?",
        "So one selector cannot starve the others of the shared budget.",
        [
          "So each selector can count tokens with its own tokenizer and skip the shared count.",
          "So selectors can return items without counting tokens.",
          "So the instructions section can borrow any unused tokens.",
        ],
        "Per-selector budgets prevent one source such as retrieval from filling the shared selected budget and starving memory recall or tool schemas.",
      ],
      [
        "Why does record() overwrite the state value instead of appending a new entry?",
        "One current value per key prevents a clash between old and new facts.",
        [
          "Appending is slower, because every appended entry re-tokenizes the whole state object.",
          "Overwriting lets the model rewrite its own system instructions.",
          "Providers reject requests whose state has duplicate keys.",
        ],
        "Writing decisions into a structured state object that overwrites old values keeps one current value per key and prevents clash.",
      ],
      [
        "What is the main cost of the isolate lever?",
        "More model calls, plus handoffs that can lose information.",
        [
          "It removes the need for any retrieval in subagents.",
          "It forces every subagent to share a single window.",
          "It makes per-section token budgets impossible to enforce.",
        ],
        "Isolation gives each subagent a fresh, minimal window but multiplies token cost and depends on handoffs that can lose information.",
      ],
    ],
  }),
  lesson({
    key: "context-article",
    title: "Article: effective context engineering for AI agents",
    minutes: 50,
    summary:
      "Turn the core ideas of Anthropic's guide to context engineering into a design review checklist covering system prompts, tools, examples, just-in-time retrieval and long-horizon techniques.",
    objectives: [
      "Explain context as a finite attention budget with diminishing returns",
      "Review a system prompt, tool set and example set against the article's guidance",
      "Choose between compaction, structured note-taking and sub-agents for a long-horizon task",
    ],
    notes: `
## Why this matters in production
This article distills how a model provider's engineers build agents and states this module's goal in one line: find the smallest set of high-signal tokens that makes the desired outcome likely. A checklist turns that into concrete review questions.

## Context as an attention budget
The article treats context as a finite resource with diminishing marginal returns. n tokens create on the order of n squared pairwise relationships and models see fewer long sequences in training, so each added token draws down an attention budget even when it fits. This is the mechanism behind context rot (Lesson 6).

## System prompts at the right altitude
The article describes two extremes: prompts that hardcode brittle if-else logic for every case, and vague high-level guidance that assumes context the model lacks. The right altitude is specific enough to guide behavior and flexible enough to give strong heuristics. In practice, split the prompt into sections (background, instructions, tool guidance, output description) with Markdown headers or XML-style tags, and start minimal on a strong model, adding instructions only to fix observed failures.

## Tools and examples
Tools are the contract between agent and environment. Keep the set minimal, each tool self-contained with unambiguous parameters, and no overlapping functions. The article's test: if a human engineer cannot say which tool fits a situation, the agent cannot either. For examples, curate a few diverse, canonical cases instead of stuffing every edge case into the prompt.

## Just-in-time context
Instead of pre-loading everything, an agent can hold lightweight identifiers (file paths, stored queries, links) and load content at runtime with tools. The cost is speed: runtime exploration is slower than pre-computed retrieval, so hybrid strategies load a little up front and fetch the rest on demand. The article's coding-agent example loads a project instruction file at start and uses file search tools such as glob and grep for everything else (Module 3).

## Long-horizon techniques
- **Compaction:** near the window limit, summarize the conversation and continue from the summary, keeping decisions, open issues and key details. Clearing old tool results is the lightest form.
- **Structured note-taking:** the agent keeps notes, such as a to-do list or progress file, outside the window and rereads them.
- **Sub-agent architectures:** specialized subagents explore with clean windows and return condensed summaries to a lead agent.

~~~text
 task shape                       technique
 short, single pass ..........  none needed
 long conversational flow .....  COMPACTION
 iterative, clear milestones ..  NOTE-TAKING
 broad, parallel research .....  SUB-AGENTS
~~~

## The design review checklist
Encode the checklist as code so CI can run it. Thresholds are team defaults, not the article's.

~~~python
from dataclasses import dataclass

@dataclass
class AgentConfig:
    system_prompt_tokens: int
    prompt_sections: list[str]   # section headers or tags
    tools: dict[str, str]        # tool name -> description
    examples: int
    preloaded_tokens: int        # loaded before step one
    compaction_trigger_ratio: float | None
    subagent_return_cap_tokens: int | None

def review(cfg: AgentConfig) -> list[str]:
    issues: list[str] = []
    if len(cfg.prompt_sections) < 3:
        issues.append("system prompt lacks distinct sections")
    if cfg.system_prompt_tokens > 4_000:
        issues.append("long system prompt: check for brittle edge-case rules")
    names = sorted(n.lower() for n in cfg.tools)
    for i, a in enumerate(names):  # crude overlap test: shared verb prefix
        for b in names[i + 1:]:
            if a.split("_")[0] == b.split("_")[0]:
                issues.append(f"possible overlapping tools: {a}, {b}")
    if cfg.examples > 8:
        issues.append("many examples: prefer a few diverse canonical ones")
    if cfg.preloaded_tokens > 20_000:
        issues.append("heavy pre-loading: consider identifiers and just-in-time reads")
    if cfg.compaction_trigger_ratio is None:
        issues.append("no compaction trigger for long runs")
    if cfg.subagent_return_cap_tokens is None:
        issues.append("subagent returns are not size-capped")
    return issues
~~~

| Checklist item | What good looks like | Trade-off |
| --- | --- | --- |
| System prompt altitude | Sectioned heuristics grown from observed failures | Too little guidance versus brittle rules |
| Tool set | Minimal, non-overlapping, clear parameters | Fewer tools versus more capability per agent |
| Retrieval timing | Identifiers up front, just-in-time reads | Relevance versus exploration latency |
| Long-horizon plan | Compaction, notes or sub-agents chosen per task shape | Fidelity versus window space and cost |

## Production failure modes
- **Prompt as rulebook:** 6k tokens of special cases, and failures keep coming. Root cause: patching with ever more specific rules. Detection: prompt size trend. Fix: heuristics and canonical examples, keeping only rules backed by a failing eval.
- **Ambiguous tools:** two overlapping search tools get picked inconsistently. Detection: a tool-selection confusion matrix. Fix: merge or sharpen them until a human could choose.
- **Slow just-in-time agent:** minutes of exploratory reads per task. Root cause: no up-front orientation. Detection: steps before the first useful read. Fix: preload a short index or instruction file.

## Using the resource
Map each section of the article to this module: the attention budget to Lessons 3 and 6, failure patterns to Lesson 7, techniques to the levers of Lesson 8. Then note where your judgment differs.

## Interview drill
"Review a new agent design: a 9k-token system prompt of special cases, 45 tools, 20 examples and the whole repository pre-loaded. What do you recommend?"

**Strong answer.** Rewrite the prompt as sectioned heuristics tied to observed failures, cut the tools to a minimal non-overlapping set or add tool search, replace the 20 examples with a few canonical ones, and swap pre-loading for identifiers and just-in-time reads. Choose compaction or sub-agents for long runs, and validate each change on an eval set while tracking tokens per section.

**Weak answer.** Approve it because everything fits. Fitting is not the test: every extra token draws down attention and adds cost and latency.

## Lab
Write an AgentConfig for an agent you know, run review(), fix two issues and rerun your evals. Pass criterion: every remaining finding has a written justification, and the eval pass rate does not drop after your changes.
`,
    quiz: [
      [
        "What does the article mean by treating context as an attention budget?",
        "Each added token draws on finite attention, so returns diminish as context grows.",
        [
          "Providers cap the total attention each account may use per day, separately from token quotas.",
          "Attention is free for any token that fits inside the window.",
          "Only system prompt tokens draw on the attention budget.",
        ],
        "The article treats context as a finite attention budget with diminishing marginal returns, so every added token has a cost even when it fits.",
      ],
      [
        "Which tool set follows the article's guidance?",
        "A minimal set of self-contained tools with clear, non-overlapping purposes.",
        [
          "Every available integration, so the agent never lacks a capability and never needs a second agent.",
          "Several overlapping tools, so the agent can pick whichever it likes.",
          "One generic tool that accepts free-form instructions for every task.",
        ],
        "Tool sets should be minimal, self-contained and non-overlapping; if a human engineer cannot say which tool fits a situation, the agent cannot either.",
      ],
      [
        "A system prompt has grown to 9,000 tokens of special-case rules, and new failures keep appearing. What does the article's guidance suggest?",
        "Restructure into sectioned heuristics and canonical examples, keeping rules tied to observed failures.",
        [
          "Keep adding special cases until every observed failure has its own rule, then sort the rules by frequency.",
          "Remove all instructions and rely entirely on the model's default behavior.",
          "Move every rule into the user message so it sits closer to the query.",
        ],
        "A good system prompt sits at the right altitude: specific enough to guide behavior, flexible enough to give heuristics, and grown from observed failures rather than edge-case lists.",
      ],
      [
        "What is the main cost of just-in-time retrieval with lightweight identifiers?",
        "Runtime exploration is slower than pre-computed retrieval.",
        [
          "It needs a larger context window than pre-loading, since identifiers are expanded inline.",
          "It prevents the agent from using any file metadata.",
          "It makes citations impossible to trace back to sources.",
        ],
        "Just-in-time context keeps identifiers and loads content on demand, at the cost of slower runtime exploration, so hybrid strategies preload a little and fetch the rest.",
      ],
      [
        "An iterative task proceeds through clear milestones over several hours. Which long-horizon technique fits best?",
        "Structured note-taking in a progress file outside the window.",
        [
          "Pre-loading every file the task might eventually need.",
          "Removing the system prompt to free up window space.",
          "Raising max output tokens on every call in the task.",
        ],
        "Structured note-taking suits iterative work with milestones, compaction suits long conversational flow, and sub-agents suit broad parallel research.",
      ],
    ],
  }),
];
