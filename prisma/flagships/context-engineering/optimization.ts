import { lesson } from "./material.ts";

export const optimization = [
  lesson({
    key: "prompt-caching",
    title: "Prompt prefix caching design",
    minutes: 40,
    summary:
      "Lay out prompts stable-first so provider and engine prefix caches hit, measure cached tokens from usage fields, and decide when cache-write premiums pay off.",
    objectives: [
      "Explain why prefix caching needs a token-identical prefix and what invalidates it",
      "Restructure a prompt so static content precedes per-request content",
      "Compute expected cost and the break-even hit rate from cache read and write prices",
    ],
    notes: `
## Why this matters in production
An agent that resends a 9,000-token system prompt, tool catalog and policy pack every turn recomputes identical work thousands of times an hour. Prefix caching removes most of that cost and cuts time to first token; one misplaced timestamp silently disables it.

## How prefix caching works
During prefill the model computes key and value tensors (the KV cache) for every input token. Each token's state depends on all earlier tokens, so cached KV is reusable only for an exactly matching prefix; everything after the first differing token is recomputed.

vLLM (automatic prefix caching) and SGLang (RadixAttention) reuse matching KV blocks across requests. Reuse is per block (16 tokens by default in vLLM), so the cached length rounds down to a block boundary. At the time of writing, OpenAI caches prompts above a minimum length automatically, reports \`cached_tokens\` in its usage details and accepts a \`prompt_cache_key\` that routes requests sharing a prefix to the same cache. Anthropic uses explicit \`cache_control\` breakpoints with a short default TTL, a write premium and discounted reads, reported as \`cache_creation_input_tokens\` and \`cache_read_input_tokens\`. Read minimums, TTLs and prices from current documentation, and record cached over total input tokens per span.

## Stable-first layout
Order content from most stable to most volatile, breakpoint after the last stable block:

~~~text
 request A: [system v12][tools sorted][policy pack][few-shot] | [history][evidence][time][user msg]
 request B: [system v12][tools sorted][policy pack][few-shot] | [history'][evidence'][time'][msg']
            <----------- identical prefix: cache read ------> ^ breakpoint  <-- recomputed -->

 broken:    [system v12 + "now 10:41:07"][tools in random order] ...  diverges near token 40: 0% hits
~~~

Hit breakers: timestamps or request IDs in the system prompt, unstable tool order, early user data, random few-shot samples, and model switches. Keep history append-only, and compact (Lesson 24) in large steps, since rewriting invalidates from that point.

~~~typescript
import { createHash } from "node:crypto";
import { trace } from "@opentelemetry/api";

interface Tool { name: string; description: string; parameters: Record<string, unknown> }
interface Msg { role: "system" | "user" | "assistant"; content: string }

export function buildPrompt(p: {
  system: string;       // no timestamps, IDs or user names
  tools: Tool[];
  policyDocs: string[]; // fixed order, changes per release
  history: Msg[];       // append-only within a session
  evidence: string[];   // per-request, after the prefix
  nowIso: string;
  userMessage: string;
}) {
  // Sort by code point, not locale, so every pod serializes tools identically.
  const tools = [...p.tools].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const stable = p.system + "\\n\\n" + p.policyDocs.join("\\n\\n");
  const prefixHash = createHash("sha256")
    .update(stable + JSON.stringify(tools))
    .digest("hex")
    .slice(0, 16);
  const last = ["<evidence>", ...p.evidence, "</evidence>", "Current time: " + p.nowIso, p.userMessage];
  const messages: Msg[] = [
    { role: "system", content: stable },
    ...p.history,
    { role: "user", content: last.join("\\n") },
  ];
  // Distinct hashes per hour explain a falling hit ratio.
  trace.getActiveSpan()?.setAttribute("app.prompt.prefix_hash", prefixHash);
  return { messages, tools, prefixHash };
}
~~~

## Cost math
Illustrative prices per million tokens: input $3.00, output $15.00, cache write 1.25x ($3.75), cache read 0.1x ($0.30). A request has an 8,000-token stable prefix, 2,000 dynamic tokens and 500 output tokens.

- No caching: 10,000 x $3.00/M + 500 x $15.00/M = $0.0300 + $0.0075 = $0.0375.
- Hit: 8,000 x $0.30/M + 2,000 x $3.00/M + $0.0075 = $0.0024 + $0.0060 + $0.0075 = $0.0159.
- Miss with cache write: 8,000 x $3.75/M + $0.0060 + $0.0075 = $0.0435.

At a 90% hit rate: 0.9 x $0.0159 + 0.1 x $0.0435 = $0.01866, a 50% saving ($18,660 instead of $37,500 per million requests). Break-even is where 0.0435 - 0.0276h = 0.0375, so h = 0.006 / 0.0276, about 22%. Below that, explicit caching costs more than none, as for low-traffic tenants whose cache expires between turns.

| Choice | Benefit | Cost or risk | Use when |
| --- | --- | --- | --- |
| Automatic provider caching | No code changes | Little control | Steady traffic |
| Explicit breakpoints | Precise control | Write premium | High-volume agents |
| Longer TTL | Hits survive gaps | Higher write price | Bursty tenants |
| Self-hosted prefix cache | Shared across requests | GPU memory pressure | Own inference |

## Production failure modes
- **Hit ratio drops to zero after a deploy:** the current time entered the system prompt. Detection: one prefix hash per request. Fix: move dynamic values after the breakpoint; test that two requests share a hash.
- **Hit ratio varies by pod:** unstable tool order, or a round-robin balancer spreading one prefix across self-hosted replicas. Fix: sort tools; route by prefix hash.
- **Write premium without reads:** cost rises after enabling explicit caching. Detection: creation tokens exceed read tokens per tenant. Fix: cache only above a traffic threshold.

## Using the resource
The video explains prompt caching and why it cuts latency in transformers. Map it onto the KV state of a matched prefix, then hunt for per-request values in your prompts' first block.

## Interview drill
"After a release, input cost per conversation rises 70% and TTFT p50 rises 300 ms. The model did not change. How do you find the cause?"

**Strong answer.** Compare the cached-token ratio before and after from span usage fields, then prefix-hash cardinality. Diff two consecutive requests of one session to find the first differing token, usually a timestamp, reordered tools or user data moved early. Fix the layout, test that two turns share a prefix hash, and alert on hit ratio.

**Weak answer.** "The provider is slower; shorten the system prompt." It ignores the usage fields that show caching broke, and shortening does not restore hits.

## Lab
Log cached and total input tokens for 20 turns of an agent, add a timestamp to the system prompt, then fix the layout. Pass criterion: the hit ratio is near zero with the timestamp and at least the stable prefix's share of input after the fix, and a test fails when two turns produce different prefix hashes.
`,
    quiz: [
      [
        "After a release, cached input tokens fall to zero and distinct prefix hashes jump to one per request. What is the most likely cause?",
        "A per-request value such as a timestamp was added inside the stable prefix.",
        [
          "The provider lowered its cache read discount for this model family last week.",
          "History became append-only, which disables reuse of earlier turns.",
          "Tools were sorted by name before being serialized into the prompt.",
        ],
        "A prefix cache hit requires a token-identical prefix, so a timestamp or request ID inside the stable block makes every request diverge early and drives the hit ratio to zero.",
      ],
      [
        "With the lesson's prices, a hit costs $0.0159 and a miss with cache write $0.0435. What is the expected cost at a 90% hit rate?",
        "$0.01866, about half of the $0.0375 uncached cost.",
        [
          "$0.0159, because misses are free after the first write.",
          "$0.0276, the difference between a miss and a hit.",
          "$0.0435, since every request pays the write premium.",
        ],
        "At a 90% hit rate the expected cost is 0.9 x $0.0159 + 0.1 x $0.0435 = $0.01866 per request, about 50% below the $0.0375 uncached cost.",
      ],
      [
        "Why can explicit caching raise cost for a low-traffic tenant?",
        "Its hit rate falls below break-even, so write premiums outweigh cheap reads.",
        [
          "Explicit caching doubles the output token price for tenants under a volume tier.",
          "Cache reads cost more than uncached input on every provider.",
          "Low-traffic tenants cannot send prompts above the minimum size.",
        ],
        "With a 1.25x write premium and 0.1x reads in the worked example, break-even is about a 22% hit rate; below it, explicit caching costs more than sending the prompt uncached.",
      ],
      [
        "Why must the cached part of a prompt be a prefix rather than any repeated block?",
        "Each token's KV state depends on every earlier token, so reuse stops at the first difference.",
        [
          "Providers keep only the first 1,024 tokens of a prompt, so later repeated blocks are never stored.",
          "Caches are keyed by the final user message rather than by the prompt.",
          "Attention skips earlier tokens once a cache breakpoint has been set.",
        ],
        "During prefill each token's key and value state depends on all tokens before it, so cached KV is reusable only for an exactly matching prefix and everything after the first differing token is recomputed.",
      ],
      [
        "The cache hit ratio is high on some pods and near zero on others. What should you check first?",
        "Whether tools are serialized in a deterministic order on every pod.",
        [
          "Whether the output token limit is identical on every pod.",
          "Whether each pod uses a different sampling temperature.",
          "Whether the evidence block is placed after the history.",
        ],
        "Tools built from maps or sets with unstable iteration order produce different prefixes per process, so they should be sorted by name and serialized with a fixed key order.",
      ],
    ],
  }),
  lesson({
    key: "model-routing",
    title: "Model routing and cascading",
    minutes: 40,
    summary:
      "Route requests to the cheapest model that meets the quality bar, use verifier-gated cascades with escalation, and evaluate routers per slice so savings never hide quality loss.",
    objectives: [
      "Compare upfront routing and verifier-gated cascades on cost, latency and error detection",
      "Compute expected cost for a router and a cascade from acceptance rates",
      "Evaluate a router on golden-set slices and instrument its decisions",
    ],
    notes: `
## Why this matters in production
Most assistant traffic is easy. Sending all of it to the strongest model wastes money; sending all of it to the cheapest fails the hard tail. Routing captures the savings, but a router that quietly misroutes hard questions causes a quality drop that no error log shows.

## Routers and cascades
A **router** decides before generation: rules on task class and features (length, tools, tenant tier), a small classifier trained on labeled outcomes, or an LLM router. RouteLLM-style research trained routers on preference data to predict when a weak model would match a strong one.

A **cascade** calls the cheap model first, verifies, and escalates on failure. Self-assessment is poorly calibrated, so verify with schema validity, citation IDs from the packed set (Lesson 21), tests, or a calibrated groundedness judge.

~~~text
request --> classify --hard--> strong model -------------------------------+
               |                                                           |
             easy --> cheap model --> verifier --pass--> accept -----------+--> response + route span
                                         |                                 |
                                 fail (schema, citations, judge)           |
                                         +--> escalate --> strong model ---+
~~~

## Cost and latency arithmetic
Assume cheap $0.002, strong $0.020 and verifier $0.0005 per call; always-strong costs $0.020.

- **Router** sending 70% to cheap: 0.7 x 0.002 + 0.3 x 0.020 = $0.0074, 63% less. Misrouted hard queries go unchecked.
- **Cascade** where every request tries cheap and 70% pass: 0.002 + 0.0005 + 0.3 x 0.020 = $0.0085, 57.5% less. Every answer is checked, but the escalated 30% pay both calls and both latencies, which lands in your p95.

At escalation rate e the cascade costs 0.0025 + 0.020e, so it beats always-strong while e < 87.5% and matches the router's $0.0074 at e = 24.5%. Hybrids send obvious hard classes straight to strong and cascade the rest.

## Evaluating a router
Evaluate on the golden set per slice. For each threshold, record cost per request and pass rate per slice, plot the cost-quality frontier and pick an operating point with an explicit rule, such as "no high-severity slice loses more than 1 point against always-strong". A router that drops multi-hop questions from 88% to 71% moves the aggregate by only 0.05 x 17 = 0.85 points when multi-hop is 5% of traffic.

Record class, model, verifier verdict and escalation on the route span, and watch the mix: a cheap share jumping from 70% to 95% overnight means a classifier or feature broke.

~~~python
from dataclasses import dataclass
from collections.abc import Callable
from opentelemetry import trace

tracer = trace.get_tracer("atlas.router")

@dataclass(frozen=True)
class Tier:
    model: str
    call: Callable[[str], dict]  # returns a dict with "parsed" and "cost_usd"

def classify(query: str) -> str:
    # deterministic first pass; a trained classifier can replace it later
    hard = len(query) > 2000 or any(w in query.lower() for w in ("compare", "versus", "trend"))
    return "hard" if hard else "easy"

def verify(out: dict, allowed_ids: set[str]) -> str | None:
    # independent checks only; the model's own confidence is not evidence
    if out.get("parsed") is None:
        return "schema_invalid"
    cited = set(out["parsed"].get("citations", []))
    if not cited or not cited <= allowed_ids:
        return "citation_invalid"
    return None

def answer(query: str, allowed_ids: set[str], cheap: Tier, strong: Tier) -> dict:
    with tracer.start_as_current_span("route") as span:
        route = classify(query)
        span.set_attribute("app.route.class", route)
        if route == "hard":
            span.set_attribute("app.route.model", strong.model)
            return strong.call(query)
        first = cheap.call(query)
        failure = verify(first, allowed_ids)
        span.set_attribute("app.route.verifier", failure or "pass")
        if failure is None:
            span.set_attribute("app.route.model", cheap.model)
            return first
        span.set_attribute("app.route.escalated", True)
        span.set_attribute("app.route.model", strong.model)
        second = strong.call(query)
        second["cost_usd"] += first["cost_usd"]  # escalation pays for both calls
        return second
~~~

| Strategy | Cost | Latency | Quality risk |
| --- | --- | --- | --- |
| Always strong | Highest | One call | Lowest |
| Rules router | Low | One call | Misroutes unseen query types |
| Learned router | Low | One call plus classifier | Drifts as traffic changes |
| Verifier cascade | Medium | Two calls on escalation | Bounded by verifier strength |

## Production failure modes
- **Silent slice drop:** overall pass rate is flat while analysts complain about comparisons. Root cause: multi-hop routed to cheap. Detection: per-slice evals and online groundedness by route. Fix: slice thresholds; send that class to strong.
- **Lax verifier:** the cascade accepts well-formed wrong answers. Root cause: schema-only checks. Fix: citation membership and a calibrated judge on high-severity slices.
- **Escalation storm:** cost spikes when the cheap model degrades during a provider incident. Detection: escalation-rate alert. Fix: a breaker on the cheap tier (Lesson 58) and a budget cap.
- **Router drift:** a launch brings unseen query types. Fix: retrain on fresh labeled traces; default unknown classes to strong.

## Using the resource
The video introduces LLM routers. Classify its approach as rules, learned classifier or LLM router, note the signal behind each decision, and plan a per-slice evaluation on your golden set.

## Interview drill
"Finance wants LLM spend on a research assistant cut by 50% without hurting quality. Design the routing layer and the proof."

**Strong answer.** Run cheap and strong models over the golden set and label which cases the cheap model handles. Route clearly hard classes to strong and cascade the rest through independent verifiers (schema, citation membership, a calibrated judge). Choose the threshold on the cost-quality frontier with a per-slice no-regression rule, show the expected cost arithmetic, then shadow and canary with route telemetry and alerts on escalation rate and route mix.

**Weak answer.** "Switch to the cheap model and escalate when it says it is unsure." Self-reported confidence is poorly calibrated, and without per-slice evaluation the savings hide quality loss on the hardest questions.

## Lab
Store cheap and strong outputs for 50 or more sliced golden cases, then simulate always-strong, a rules router and a cascade offline. Pass criterion: you report cost per request and per-slice pass rates for all three, and your chosen operating point keeps every high-severity slice within 1 point of always-strong.
`,
    quiz: [
      [
        "Cheap call $0.002, strong call $0.020, verifier $0.0005, and a cascade accepts 70% at the cheap tier. What is the expected cost per request?",
        "$0.0085, because every request pays the cheap call and verifier.",
        [
          "$0.0074, because escalated requests skip the cheap call.",
          "$0.0140, because 70% of traffic pays the strong price.",
          "$0.0225, because every request pays for both models and the verifier.",
        ],
        "A cascade that accepts 70% at the cheap tier costs 0.002 + 0.0005 + 0.3 x 0.020 = $0.0085 per request, because every request pays for the cheap call and the verifier.",
      ],
      [
        "The overall pass rate fell by less than a point after routing, but analysts complain about comparison questions. What explains this?",
        "A small slice regressed sharply, and its traffic share hides it.",
        [
          "The verifier rejected too many cheap answers on easy questions.",
          "The strong model handled every comparison question directly.",
          "Routing lowers quality evenly across slices, so complaints are just noise.",
        ],
        "A router that drops a 5% slice from 88% to 71% moves the aggregate by only 0.85 points, so routers must be evaluated and gated per slice.",
      ],
      [
        "Compared with an upfront router, what does a verifier cascade gain and what does it pay?",
        "Every answer is checked, but escalations pay two calls and two latencies.",
        [
          "It is cheaper per request than a router in every configuration.",
          "It removes the need for a golden set when tuning thresholds.",
          "It lowers p95 latency, because the cheap model answers first on every request.",
        ],
        "A cascade checks every cheap answer with a verifier and escalates failures, which catches misroutes but makes escalated requests pay for both calls and their combined latency.",
      ],
      [
        "Why is the cheap model's self-reported confidence a weak cascade verifier?",
        "It is poorly calibrated, so confident wrong answers pass.",
        [
          "It is only available for structured outputs, not for free-text answers.",
          "It forces escalation of every hard request anyway.",
          "It needs the strong model to compute the score.",
        ],
        "Cascade verifiers should be independent of the model's self-assessment, such as schema validity, citation membership, tests or a calibrated judge, because self-reported confidence is poorly calibrated.",
      ],
      [
        "The share of traffic sent to the cheap model jumps from 70% to 95% overnight with no deploy. What should happen?",
        "Treat it as router breakage and inspect class features and inputs.",
        [
          "Count it as savings, because more of the traffic is now easy.",
          "Lower the verifier threshold so that fewer requests escalate.",
          "Disable route telemetry to reduce the cost of span volume.",
        ],
        "Route spans record the class, chosen model, verifier verdict and escalation, and a sudden shift in the route distribution points to a broken classifier or feature rather than easier traffic.",
      ],
    ],
  }),
  lesson({
    key: "circuit-breakers",
    title: "Fallback chains, retries and circuit breakers for LLM providers",
    minutes: 40,
    summary:
      "Build a provider call path with deadlines, retries on retryable errors only, Retry-After handling, contract-compatible fallback chains and a TypeScript circuit breaker.",
    objectives: [
      "Classify provider errors as retryable or permanent and back off with jitter inside a deadline",
      "Design a fallback chain whose every model passes the same output contract",
      "Implement a per-provider circuit breaker and budget-aware degradation",
    ],
    notes: `
## Why this matters in production
LLM providers have bad hours: 429 storms, 5xx bursts and stalled streams. Without deadlines requests hang; with naive retries every layer multiplies traffic into a failing provider. A good call path retries briefly, falls back compatibly and skips dead dependencies.

## Timeouts, retries and Retry-After
Give each request a caller deadline, such as 20 s, pass the remaining time to every attempt, and give streams a time-to-first-token timeout.

Retry only errors that can succeed next time: 408, 429, 500, 502, 503, 504 (and Anthropic's 529 overloaded), resets and timeouts. Never retry 400 (including context-length errors), 401, 403, 404 or 422 or a quota-exhausted 429; they fail identically. Back off with full jitter, delay = random(0, min(cap, base x 2^attempt)), so clients do not retry in lockstep. Treat \`Retry-After\` as a minimum wait; when it exceeds the remaining deadline, fall back instead of sleeping.

Retries multiply across layers: if UI, API and SDK each make up to 3 attempts, one click can become 3 x 3 x 3 = 27 provider calls. Retry in one layer, closest to the provider. Official OpenAI and Anthropic SDKs retry twice by default; set their max retries to 0. Never retry a stream after tokens reached the user, and give retried tools idempotency keys (Lesson 34).

## Fallback chains and degradation
A chain lists the primary model, a second model, another provider, then a degraded mode (cached or shorter answer, or a typed "unavailable"). Every entry must pass Module 2's contract tests with a pinned prompt variant per model, since strict-schema support differs by provider. Near budget exhaustion, start lower in the chain with a smaller \`max_tokens\`.

~~~text
 caller deadline 20 s
   |
   v
 [breaker: primary] --closed--> attempt 1 --429, Retry-After 2 s--> wait --> attempt 2 --503--> fail
   | open: skip instantly                                                                   |
   v                                                                                        v
 [breaker: secondary] --closed--> attempt 1 --ok--> validate schema --> response (span: fallback=1)
   | all open or deadline spent --> degraded answer or typed "unavailable"
~~~

## A circuit breaker
A breaker stops calling a dependency after repeated failures. Closed passes calls, open refuses them until a cool-down ends, half-open tests recovery (Lesson 59 adds windows and probe limits).

~~~typescript
type State = "closed" | "open" | "half_open";
const RETRYABLE = new Set([408, 429, 500, 502, 503, 504, 529]);
const MAX_ATTEMPTS = 3;
interface ProviderError { status?: number; retryAfterMs?: number }
const asProviderError = (e: unknown): ProviderError =>
  typeof e === "object" && e !== null ? (e as ProviderError) : {};

export class Breaker {
  state: State = "closed";
  private failures = 0;
  private openedAt = 0;
  constructor(readonly name: string, private threshold = 5, private coolDownMs = 30_000) {}

  allow(now = Date.now()): boolean {
    if (this.state === "open" && now - this.openedAt >= this.coolDownMs) this.state = "half_open";
    return this.state !== "open";
  }
  success(): void { this.state = "closed"; this.failures = 0; }
  failure(now = Date.now()): void {
    this.failures += 1;
    if (this.state === "half_open" || this.failures >= this.threshold) {
      this.state = "open";
      this.openedAt = now;
    }
  }
}

interface Step<T> { breaker: Breaker; call: (signal: AbortSignal) => Promise<T> }

export async function callWithFallback<T>(chain: Step<T>[], deadlineMs: number): Promise<T> {
  const end = Date.now() + deadlineMs;
  for (const { breaker, call } of chain) {
    for (let attempt = 0; attempt < MAX_ATTEMPTS && breaker.allow(); attempt++) {
      const remaining = end - Date.now();
      if (remaining <= 0) break; // never retry past the caller's deadline
      try {
        const out = await call(AbortSignal.timeout(remaining));
        breaker.success();
        return out; // the caller still validates the output contract
      } catch (e) {
        const err = asProviderError(e);
        if (err.status !== undefined && !RETRYABLE.has(err.status)) throw e; // a bug, not an outage
        breaker.failure();
        if (attempt === MAX_ATTEMPTS - 1) break; // last attempt: fall back without sleeping
        const backoff = Math.random() * Math.min(8_000, 500 * 2 ** attempt); // full jitter
        const wait = Math.max(err.retryAfterMs ?? 0, backoff);
        if (Date.now() + wait >= end) break; // Retry-After too long: fall back now
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
    }
  }
  throw new Error("all providers failed or the deadline passed");
}
~~~

| Mechanism | Protects against | Pitfall |
| --- | --- | --- |
| Deadline and TTFT timeout | Hung requests, stalled streams | Timeouts below normal p99 |
| Jittered retries | Transient 429 and 5xx | Layered or permanent-error retries |
| Fallback chain | Provider outages | Fallback breaks the schema |
| Circuit breaker | Waiting on dead dependencies | One breaker for unrelated models |

## Production failure modes
- **Retry storm:** 503s become a 27x traffic spike. Root cause: retries at three layers. Fix: one retry layer and breakers.
- **Retried context-length errors:** each oversized request takes three attempts. Root cause: retrying every 4xx. Fix: classify codes; route these to the pre-flight guard (Lesson 4).
- **Fallback breaks the contract:** the secondary returns prose the UI cannot parse. Fix: contract tests per chain entry in CI.

## Using the resource
The video explains the circuit breaker pattern in microservices. Map its states onto the class above and note how it treats slow versus dead services.

## Interview drill
"In a provider incident your API sent 5x normal volume to it, p99 hit 90 seconds, and the secondary sat idle. What do you change?"

**Strong answer.** Add a caller deadline and TTFT timeout, retry only retryable codes in one layer with jitter, fall back when Retry-After exceeds the deadline, and put per-provider, per-model breakers before the chain. Contract-test each fallback; monitor attempts per request, breaker state and fallback share.

**Weak answer.** "Raise retries to 10 to ride out the outage." It multiplies load on the failing provider and never reaches the idle secondary.

## Lab
Use a fake provider that returns 503 for 60 seconds, with a healthy secondary. Pass criterion: the primary breaker opens at its threshold, later requests reach the secondary within 50 ms, no request exceeds its deadline, and after recovery a half-open success closes the breaker.
`,
    quiz: [
      [
        "The UI, the API and the SDK each make up to 3 attempts. How many provider calls can one click produce during an outage?",
        "27, because the attempts multiply across the three layers.",
        [
          "9, the sum of the attempts made at each of the layers.",
          "3, because the outermost layer's retries replace the rest.",
          "6, because only the API and SDK retries reach the provider.",
        ],
        "Retries multiply across layers: three layers with up to 3 attempts each can turn one click into 3 x 3 x 3 = 27 provider calls, so retry in one layer only.",
      ],
      [
        "A request fails with HTTP 400 because it exceeds the context length. What should the call path do?",
        "Fail without retrying and let the pre-flight guard trim or reject it.",
        [
          "Retry with full jitter up to three times, since 400s are often transient.",
          "Wait for the Retry-After header and then send it unchanged.",
          "Open the circuit breaker for that provider straight away.",
        ],
        "Permanent errors such as 400, 401, 403, 404 and 422 fail identically on retry, so they are not retried; context-length errors belong to the pre-flight token guard.",
      ],
      [
        "A 429 arrives with Retry-After of 12 s while 5 s remain in the request deadline. What is correct?",
        "Move to the next fallback instead of sleeping past the deadline.",
        [
          "Sleep 12 s, since Retry-After always overrides the caller's deadline.",
          "Retry at once, because 429 responses are only informational.",
          "Sleep 5 s and retry the same provider right at the deadline.",
        ],
        "Retry-After is a minimum wait, and when it exceeds the remaining deadline the call path should move to the fallback rather than sleep.",
      ],
      [
        "During an outage the secondary model returns prose and the UI crashes while parsing. What prevention was missing?",
        "Running the output contract tests against every fallback entry.",
        [
          "A longer cool-down on the primary model's circuit breaker before failover.",
          "More retry attempts on the primary before falling back.",
          "A larger max_tokens value configured for the secondary.",
        ],
        "Every model in a fallback chain must satisfy the same output contract, so the schema and citation tests run against each entry with a pinned prompt variant per model.",
      ],
      [
        "What is the main reason to use full jitter in exponential backoff?",
        "It spreads retries so many clients do not hit the provider in lockstep.",
        [
          "It guarantees each retry waits exactly twice as long as the last.",
          "It removes the need for a total deadline on every request.",
          "It lets permanent 4xx errors succeed on a later attempt.",
        ],
        "Full jitter picks a delay uniformly between zero and min(cap, base x 2^attempt), which desynchronizes clients that failed at the same moment.",
      ],
    ],
  }),
  lesson({
    key: "breaker-wiki",
    title: "Reference: the circuit breaker state machine",
    minutes: 35,
    summary:
      "Specify circuit breaker states, rolling-window thresholds and half-open probe limits, prevent retry storms, and alert on breaker transitions per dependency.",
    objectives: [
      "Trace every transition between closed, open and half-open states and its trigger",
      "Configure failure-rate thresholds over rolling windows with a minimum call volume",
      "Design per-dependency breakers with metrics and alerts that catch flapping",
    ],
    notes: `
## Why this matters in production
A breaker that opens too eagerly pushes healthy traffic to a weaker fallback; one that never opens makes every request wait on a dead provider. Thresholds, windows and probe rules decide whether it helps during an incident.

## The state machine
~~~text
                failure rate >= 50% over the window (at least 10 calls)
   +----------+ ----------------------------------------------> +--------+
   |  CLOSED  |                                                 |  OPEN  |  rejects calls fast
   +----------+                                                 +--------+
        ^                                                        |      ^
        | all 3 probes succeed              cool-down 30 s passes |      | any probe fails
        |                    +-------------+                      |      |
        +--------------------|  HALF-OPEN  | <--------------------+      |
                             | admits 3    | ----------------------------+
                             +-------------+
~~~

- **Closed:** calls pass; outcomes enter a window.
- **Open:** calls fail fast with a typed error so the caller falls back at once, until the cool-down ends.
- **Half-open:** a few probes pass, the rest are rejected. All succeed: close and reset. Any fails: reopen, optionally with a longer cool-down.

## Thresholds and windows
Consecutive counts are brittle: one lucky success resets them. Production breakers use a failure rate over a rolling window, count-based (the last 20 calls) or time-based (the last 60 seconds), with a minimum call volume. With a 20-call window, a 10-call minimum and a 50% threshold, 6 failures in 10 calls (60%) opens the breaker, while 9 failures in 20 calls (45%) does not. Resilience4j also opens on a slow-call rate (calls above a duration threshold), which suits LLM streams that degrade by slowing, and in half-open it judges the rate over all permitted probes instead of reopening on the first failure.

Count dependency failures only: timeouts, 5xx and 429. A burst of 400s after a bad deploy is your bug, and failing over resends the same bad request.

## Retries and retry storms
At 200 requests per second with 3 attempts each, a failing provider receives up to 600 attempts per second. Once breakers open, 40 pods each admitting 3 probes per 30-second cool-down send 120 probes per 30 s, about 4 per second. Check the breaker before every attempt and cap retries at, say, 10% of requests.

## Scope and telemetry
Scope breakers by provider, model and region, so a 429 storm on one chat model does not block embeddings. Per-process breakers are fine, though probe counts scale with pods; shared Redis state adds a hop per call. Export a state gauge, a transitions counter (from and to attributes) and a rejected-calls counter. Alert when a breaker stays open over 5 minutes or flaps 6 times in 10.

~~~python
import time
from collections import deque
from opentelemetry import metrics

transitions = metrics.get_meter("atlas.resilience").create_counter("breaker.transitions")

class RollingBreaker:
    def __init__(self, name: str, window: int = 20, min_calls: int = 10,
                 failure_rate: float = 0.5, cool_down_s: float = 30.0, probes: int = 3):
        self.name, self.min_calls, self.failure_rate = name, min_calls, failure_rate
        self.cool_down_s, self.probes = cool_down_s, probes
        self.results: deque[bool] = deque(maxlen=window)  # True means the call failed
        self.state, self.opened_at = "closed", 0.0
        self.started = self.succeeded = 0

    def _move(self, new: str) -> None:
        transitions.add(1, {"breaker": self.name, "from": self.state, "to": new})
        self.state = new
        if new == "open":
            self.opened_at = time.monotonic()

    def allow(self) -> bool:
        if self.state == "open" and time.monotonic() - self.opened_at >= self.cool_down_s:
            self._move("half_open")
            self.started = self.succeeded = 0
        if self.state == "half_open":
            if self.started >= self.probes:
                return False  # probes in flight; shed the rest instead of a herd
            self.started += 1
        return self.state != "open"

    def record(self, failed: bool) -> None:
        if self.state == "open":
            return  # late results must not extend the open period
        if self.state == "half_open":
            if failed:
                self._move("open")
            else:
                self.succeeded += 1
                if self.succeeded == self.probes:
                    self._move("closed")
                    self.results.clear()  # recovered: start a fresh window
            return
        self.results.append(failed)
        n = len(self.results)
        if n >= self.min_calls and sum(self.results) / n >= self.failure_rate:
            self._move("open")
~~~

| Window design | Strength | Weakness |
| --- | --- | --- |
| Consecutive failures | Trivial to build | One lucky success resets it |
| Count-based rate window | Stable at high volume | Slow to react at low traffic |
| Time-based rate window | Reacts in bounded time | Needs a minimum volume against noise |
| Shared distributed state | One view across pods | Extra hop and a new failure point |

## Production failure modes
- **Never opens at night:** a 60-second window with a 10-call minimum never qualifies at 3 calls per minute. Fix: a longer window or lower minimum.
- **Flapping:** the breaker cycles every 30 s in a brownout. Root cause: one probe success closes it. Fix: several probe successes and a growing cool-down.
- **Global breaker:** one model's 429s block embeddings. Fix: per-dependency breakers.

## Using the resource
The reference article defines the pattern and its three states. Compare its half-open description with the probe rules here, and list the parameters it leaves to implementers; you must choose and test those per dependency.

## Interview drill
"During a provider brownout your breaker closed and reopened 14 times in 10 minutes, and users saw alternating good and fallback answers. What do you change?"

**Strong answer.** Use a failure rate over a time window with a minimum volume, count slow calls as failures, require 3 probe successes to close, back off the cool-down after failed probes, and scope the breaker to the affected model. Alert on flapping; a stable degraded answer beats alternating behavior.

**Weak answer.** "Disable the breaker until the provider recovers." Every request then waits on a struggling provider, adding load exactly when it needs relief.

## Lab
Unit test the breaker with a patched \`time.monotonic\`. Pass criterion: 10 calls with 6 failures open it and 10 calls with 4 failures do not, an open breaker rejects until the cool-down, half-open admits exactly 3 probes, one failed probe reopens it, and the transitions counter records each change with correct from and to values.
`,
    quiz: [
      [
        "A breaker uses a 20-call window, a 10-call minimum and a 50% threshold. Which window state opens it?",
        "6 failures in the first 10 calls, a 60% rate.",
        [
          "4 failures in the first 6 calls, below the minimum.",
          "9 failures in 20 calls, a 45% failure rate.",
          "3 failures in a row after 50 successful calls.",
        ],
        "With a 20-call window, a 10-call minimum and a 50% threshold, 6 failures in 10 calls (60%) opens the breaker while 9 failures in 20 calls (45%) does not.",
      ],
      [
        "Under this lesson's probe rule, one of the admitted half-open probe calls fails. What should happen?",
        "Return to open, optionally with a longer cool-down.",
        [
          "Stay half-open and admit another round of probes before deciding.",
          "Close the breaker if most other probes succeeded.",
          "Reset the failure window and go back to closed.",
        ],
        "In half-open state a limited number of probes pass; if all succeed the breaker closes, and if any fails it opens again, optionally with an exponentially longer cool-down.",
      ],
      [
        "A 429 storm on the chat model also blocks embeddings and reranking. Which design error caused this?",
        "One breaker was shared by unrelated dependencies.",
        [
          "The breaker used a time-based rolling window instead of a count.",
          "Half-open probes were limited to three calls.",
          "429 responses were counted as provider failures.",
        ],
        "Breakers should be scoped per provider, model and region so that a failure in one chat model does not block embeddings or other unrelated calls.",
      ],
      [
        "What does a time-based failure-rate window gain over a consecutive-failure counter?",
        "It reacts in bounded time and is not reset by one lucky success.",
        [
          "It needs no minimum call volume, because time bounds filter out the noise.",
          "It removes the need for a half-open state in the design.",
          "It shares state across pods without any extra network hop.",
        ],
        "Consecutive-failure counters reset on a single success, while failure-rate windows measured over time react within a bounded period, provided a minimum call volume filters noise.",
      ],
      [
        "A prompt deploy causes a burst of HTTP 400 errors. Why should that not open the provider breaker?",
        "The errors are your bug, and the fallback would get the same bad request.",
        [
          "400 errors always clear by themselves within one cool-down period.",
          "Breakers can only count failures that arrive as network timeouts.",
          "Opening on 400 errors would break the provider's published rate limits.",
        ],
        "Breakers count dependency failures such as timeouts, 5xx and 429; client errors like 400 come from your own request, and failing over would send the same bad request to the fallback.",
      ],
    ],
  }),
  lesson({
    key: "trace-redaction",
    title: "PII and secret redaction in prompts, traces and logs",
    minutes: 34,
    summary:
      "Find where secrets and personal data leak through prompts, traces, logs and eval sets, redact before export in the SDK and the Collector, and prove it with a planted-secret test.",
    objectives: [
      "Map every path by which sensitive values reach telemetry, logs and datasets",
      "Choose between masking, keyed pseudonyms and reversible encryption per field",
      "Write a test that proves no planted secret reaches the span exporter",
    ],
    notes: `
## Why this matters in production
In LLM telemetry the payload is the user's text. One trace with captured prompts can hold a medical history and a pasted API key, then land in a vendor backend and a longer-lived eval dataset. Redaction must happen before export, and a test must prove it.

## Where sensitive data leaks
- **Prompts and completions** captured as span content (opt-in attributes such as \`gen_ai.input.messages\` in the GenAI conventions).
- **Tool arguments and results:** account numbers, emails, file contents.
- **Exceptions:** \`record_exception\` stores messages that often embed request bodies.
- **Logs** shipped through logging bridges that skip span redaction.
- **Eval datasets** built from production traces (Module 6), which outlive trace retention.

Keep content capture off in production; enable it in eval environments or for a consented, short-retention sample.

## Detection and transformation
Pattern detectors (regexes, checksums, context words) catch secrets and structured identifiers such as API keys, bearer tokens and card numbers. Named-entity recognition (NER) catches names and addresses in free text, imperfectly. Microsoft Presidio combines both: its Analyzer runs pattern and NER recognizers, and its Anonymizer applies operators such as replace, redact, mask, hash and encrypt. NER adds model latency per string.

| Technique | Reversible | Joinable | Use for |
| --- | --- | --- | --- |
| Masking or deletion | No | No | Secrets, card numbers |
| Keyed hash pseudonym (HMAC) | No | Yes | User IDs and emails needed for grouping |
| Encryption with a vaulted key | Yes, with key access | After decryption | Controlled re-identification for support |
| Drop content, keep IDs | Not applicable | Via IDs | The production default |

Under GDPR, pseudonymized values remain personal data.

## Redact before export, twice
~~~text
 app code --> redact() --> span attrs --> BatchSpanProcessor --> OTLP exporter
                                                                      |
                                                                      v
  Collector traces: memory_limiter --> redaction --> attributes (drop content) --> batch --> backend
  Collector logs:   memory_limiter --> transform (OTTL on log bodies) ---------> batch --> backend
                    ^ logging bridge
~~~

In the Python SDK, spans are read-only by the time processors see them in \`on_end\`, so redact at the source with one helper for all content. The Collector applies central policy to every service: the contrib \`redaction\` processor masks attribute values matching blocked patterns, \`attributes\` deletes or hashes keys, and \`transform\` rewrites values with OTTL, used here for log bodies. Regex rules only see string values (Module 8).

~~~python
import hashlib, hmac, os, re
from opentelemetry.trace import Span
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

SECRETS = [
    re.compile(r"sk-[A-Za-z0-9_-]{20,}"),                # provider-style API keys
    re.compile(r"AKIA[0-9A-Z]{16}"),                       # cloud access key IDs
    re.compile(r"(?i)bearer\\s+[A-Za-z0-9._~+/=-]{20,}"),  # bearer tokens
]
EMAIL = re.compile(r"[\\w.+-]+@[\\w-]+(\\.[\\w-]+)+")
KEY = os.environ["PSEUDONYM_KEY"].encode()  # from the secret store; rotation unlinks old tokens

def pseudonym(value: str) -> str:
    # stable per value so traces stay joinable; useless without the key
    return "user_" + hmac.new(KEY, value.lower().encode(), hashlib.sha256).hexdigest()[:12]

def redact(text: str) -> str:
    for pattern in SECRETS:
        text = pattern.sub("[SECRET]", text)  # never needed again: mask irreversibly
    return EMAIL.sub(lambda m: pseudonym(m.group(0)), text)

def set_content(span: Span, key: str, value: str) -> None:
    span.set_attribute(key, redact(value))  # the only way content reaches a span

def test_planted_secret_never_exported() -> None:
    exporter = InMemorySpanExporter()
    provider = TracerProvider()
    provider.add_span_processor(SimpleSpanProcessor(exporter))
    planted = "sk-" + "x" * 24
    with provider.get_tracer("redaction-test").start_as_current_span("chat test-model") as span:
        set_content(span, "gen_ai.input.messages", "use " + planted + " for ana@corp.example")
    dumped = repr([dict(s.attributes or {}) for s in exporter.get_finished_spans()])
    assert planted not in dumped and "ana@corp.example" not in dumped
    assert "[SECRET]" in dumped and "user_" in dumped
~~~

The Collector backstop (scheme and credentials come from the deployment's config store):

~~~yaml
receivers:
  otlp:
    protocols:
      grpc: { endpoint: "0.0.0.0:4317" } # the default binds localhost only
processors:
  memory_limiter: { check_interval: 1s, limit_percentage: 80, spike_limit_percentage: 20 }
  redaction:
    allow_all_keys: true
    blocked_values: ["sk-[A-Za-z0-9_-]{20,}", "AKIA[0-9A-Z]{16}"]
    summary: info
  attributes/drop-content:
    actions:
      - { key: gen_ai.input.messages, action: delete } # production drops content anyway
      - { key: gen_ai.output.messages, action: delete }
      - { key: gen_ai.system_instructions, action: delete }
  transform/log-bodies:
    error_mode: ignore
    log_statements:
      - context: log
        statements:
          - replace_pattern(body, "sk-[A-Za-z0-9_-]{20,}", "[SECRET]")
          - replace_pattern(body, "AKIA[0-9A-Z]{16}", "[SECRET]")
  batch: {}
exporters:
  otlp/backend: { endpoint: "observability-backend:4317" }
service:
  pipelines:
    traces: { receivers: [otlp], processors: [memory_limiter, redaction, attributes/drop-content, batch], exporters: [otlp/backend] }
    logs: { receivers: [otlp], processors: [memory_limiter, transform/log-bodies, batch], exporters: [otlp/backend] }
~~~

## Production failure modes
- **Secret in an exception:** a provider error embeds an API key. Root cause: \`record_exception\` bypassed the helper. Detection: a canary-secret exception test. Fix: sanitize exception messages, with the Collector as backstop.
- **Logs bypass:** traces are clean, logs hold raw prompts. Root cause: an unredacted logs pipeline. Fix: OTTL scrubbing of log bodies plus a planted-secret log test.
- **Eval set leak:** a golden dataset built from traces holds emails. Fix: redact at export and support erasure by pseudonym.
- **Over-redaction:** hashed chunk IDs and prompt versions block debugging. Fix: redact content only.

## Using the resource
The demo shows Presidio detecting and anonymizing personal data. Note which entities it finds with patterns versus NER, and place each operator in the technique table.

## Interview drill
"A customer asks you to prove their users' prompts never reach your observability vendor unredacted. What evidence do you produce?"

**Strong answer.** A data-flow map of every path (spans, exceptions, logs, eval exports); capture settings showing content is off by default; the SDK helper and Collector config in version control; a CI test that plants canary values in prompts, tool arguments and exceptions and asserts the exporters never receive them; retention settings; and periodic vendor-side searches for canary strings.

**Weak answer.** "We use a PII detection library and our vendor is certified." Neither covers logs, exceptions or eval exports.

## Lab
In a small service, plant a fake API key and email in a prompt, a tool argument and an exception. Pass criterion: the in-memory exporter output contains none of the planted values, each appears as a mask or pseudonym, and one email maps to the same pseudonym across two spans.
`,
    quiz: [
      [
        "Traces are clean after adding a redaction helper, but the log backend still holds raw prompts. What is the likely cause?",
        "The logging bridge ships to a pipeline without redaction processors.",
        [
          "The span exporter batches attributes before the redaction helper can run on them.",
          "Content capture was disabled for the traces pipeline only.",
          "The HMAC key used for pseudonyms was rotated last week.",
        ],
        "Logs sent through logging bridges skip span-level redaction, so the logs pipeline needs its own Collector scrubbing, such as OTTL rules on log bodies, with its own planted-secret test.",
      ],
      [
        "Support must group traces by customer email without ever seeing the emails. Which technique fits?",
        "A keyed HMAC pseudonym that is stable for each email.",
        [
          "Masking every email with the same fixed placeholder.",
          "Reversible encryption decrypted on every dashboard load.",
          "Dropping every trace attribute for those customers.",
        ],
        "Keyed hash pseudonyms map the same value to the same token, so traces stay joinable for grouping and debugging, while the original value cannot be recovered without the key.",
      ],
      [
        "Why redact at the source in the Python SDK instead of rewriting spans in a processor's on_end?",
        "Spans are read-only when on_end runs, so rewriting there is unreliable.",
        [
          "on_end runs only for spans that finish with an error status code.",
          "Processors cannot see attributes that were set on child spans of the request.",
          "The OTLP exporter re-adds removed attributes after on_end runs.",
        ],
        "In the Python SDK spans are read-only by the time processors see them in on_end, so content is redacted by one helper before it is set as an attribute.",
      ],
      [
        "A provider error message containing a request with an API key ends up on a span. Which path bypassed the content helper?",
        "record_exception, which stores the exception message on the span.",
        [
          "The BatchSpanProcessor, which copies attributes into a queue.",
          "The Resource, which attaches service attributes to all spans.",
          "The trace context header that is propagated to the provider.",
        ],
        "Exceptions recorded on spans often embed request bodies, so exception messages need the same sanitizing as content attributes, with the Collector pattern as a backstop.",
      ],
      [
        "What should a redaction test assert to prove the pipeline is safe?",
        "Planted canary values never appear in what the exporter received.",
        [
          "The redaction helper is called at least once on every request path in the service.",
          "The detector library reports high accuracy on its benchmark.",
          "The Collector config file contains a redaction processor block.",
        ],
        "A redaction test plants fake secrets and personal data in prompts, tool arguments and exceptions and asserts that none of them appear in what the exporter actually received.",
      ],
    ],
  }),
  lesson({
    key: "hallucination-runbooks",
    title: "Production runbooks for context rot and hallucination spikes",
    minutes: 40,
    summary:
      "Run an incident runbook for hallucination spikes: detect with groundedness and citation signals, triage by trace attributes, mitigate reversibly and turn the incident into a golden-set slice.",
    objectives: [
      "Define detection signals and alert thresholds for groundedness and citation failures",
      "Rank trace attributes by failure lift and share to locate a root cause quickly",
      "Choose a reversible mitigation and close the incident with a regression slice",
    ],
    notes: `
## Why this matters in production
Hallucination incidents rarely raise errors: status codes look normal while unsupported claims double because a reranker times out or an index stopped refreshing. A runbook and the right trace attributes find the cause within an hour.

## Detect
- **Groundedness pass rate** from an online judge on sampled traffic (Lesson 55), calibrated against human labels.
- **Citation failure rate:** cited IDs outside the packed set, or claims the citation check marks unsupported.
- **Abstention rate** in both directions: a drop can mean the model stopped admitting weak evidence.
- **Retrieval health:** empty results, timeouts, rerank fallbacks.

User feedback confirms but lags. Alert on rates with a volume floor, such as citation failures above 4% over 15 minutes with at least 500 answers, against a 1.5% baseline, after confirming the judge or grader did not change.

## Triage by trace attributes
Answer spans carry explanatory attributes (Module 8): prompt version, model, empty retrieval, rerank fallback, length bin, compaction, cache hit, index version, tenant. Rank attribute values by **lift** (group failure rate over overall rate) and **share** (the group's portion of all failures).

Worked example: 20,000 answers with 1,200 citation failures is a 6.0% rate. Answers with \`app.rerank.fallback_used=true\` number 3,000 with 900 failures: a 30% rate, lift 5.0, and 75% of all failures. The other 17,000 answers have 300 failures, 1.76%, near baseline. The fallback path is the cause, not the model.

~~~text
 alert: citation failures 6.0% > 4% --> confirm judge unchanged --> triage by attributes
                                                                          |
                              top: app.rerank.fallback_used=true (lift 5.0, share 75%)
                                                                          |
 mitigate, reversible first <---------------------------------------------+
        |
        v
 verify on live rate + replayed failing traces --> postmortem --> golden slice + CI gate
~~~

~~~python
from collections import Counter

DIMENSIONS = [
    "app.prompt.version", "gen_ai.response.model", "app.retrieval.empty",
    "app.rerank.fallback_used", "app.context.length_bin", "app.compaction.ran", "app.index.version",
]

def triage(traces: list[dict], min_group: int = 200) -> list[dict]:
    """Rank attribute values by failure lift; each trace has attrs and a failed flag."""
    total = len(traces)
    failures = sum(t["failed"] for t in traces)
    if total == 0 or failures == 0:
        return []
    base_rate = failures / total
    rows = []
    for dim in DIMENSIONS:
        seen, failed = Counter(), Counter()
        for t in traces:
            value = str(t["attrs"].get(dim, "missing"))  # a missing attribute is a finding too
            seen[value] += 1
            failed[value] += int(t["failed"])
        for value, n in seen.items():
            if n < min_group:
                continue  # tiny groups produce noisy lifts
            rate = failed[value] / n
            rows.append({"dimension": dim, "value": value, "count": n,
                         "lift": round(rate / base_rate, 2),
                         "share": round(failed[value] / failures, 2)})
    # lift points at the mechanism; share says whether fixing it ends the incident
    return sorted(rows, key=lambda r: (r["lift"], r["share"]), reverse=True)
~~~

## Root causes and mitigations
- **Retrieval fallback:** reranker or vector-store timeouts silently fall back to unreranked context.
- **Stale index:** ingestion failed; the index version stops changing.
- **Compaction dropped facts:** failures concentrate in long sessions (Lesson 24).
- **Model or prompt change:** failures split by model or prompt version.
- **Context growth:** inputs shift into longer length bins where context rot shows (Lesson 6).

| Mitigation | Time to apply | Risk | Reverse by |
| --- | --- | --- | --- |
| Roll back the prompt label | Minutes | Loses the new version's fixes | Re-promote the label |
| Pin the previous model snapshot | Minutes | Snapshot must still be served | Unpin after the fix |
| Force abstention below an evidence threshold | Minutes | More "not found" answers | Lower the threshold |
| Raise the rerank score threshold | Minutes | Fewer citations | Restore the value |
| Fail closed on rerank timeout | Hours | Abstentions during timeouts | Feature flag |

Verify mitigations on the live rate and replayed failing traces, then add the redacted failures as a golden-set slice (Lesson 36) with a CI threshold.

## Production failure modes
- **Judge drift reported as an incident:** groundedness drops the day the judge model changes. Fix: version and re-calibrate judges.
- **Feedback-only detection:** the incident runs three days before thumbs-down volume crosses a threshold. Fix: alert on citation failures.
- **Confounded triage:** long queries both trigger reranker timeouts and fail more. Fix: compare with and without fallback inside each length bin.
- **Mitigation hides the cause:** forced abstention cuts failures and nobody fixes the timeout. Fix: the postmortem tracks both.

## Using the resource
The video explains why large language models hallucinate. Map each cause to a context mechanism (missing, stale or ignored evidence) and to the trace attribute that would reveal it; causes without one are instrumentation gaps.

## Interview drill
"At 14:00 the citation failure rate of your research assistant rises from 1.5% to 6%. Nothing was deployed today. Walk me through the first hour."

**Strong answer.** Confirm the signal: same judge, enough volume, real user impact. Open an incident with an owner, run attribute triage for a group with high lift and share, such as rerank fallbacks after a reranker latency regression, and check confounders within length bins. Apply a reversible mitigation such as abstaining when reranking fails, verify on live rates and replays, then schedule the root-cause fix, the golden slice and a fallback-rate alert.

**Weak answer.** "Tell the prompt to use only the sources, and roll back the last deploy." Nothing was deployed, and wording cannot repair context retrieval never delivered.

## Lab
Generate 5,000 synthetic trace records with the attributes above, injecting a cause: 15% of traces with \`app.rerank.fallback_used=true\` failing at 30% and the rest at 1.5%. Pass criterion: \`triage\` ranks the injected value first with a share above 50% (expected about 78%), and you write a one-page incident note naming the mitigation and the new golden slice.
`,
    quiz: [
      [
        "20,000 answers include 1,200 citation failures. The fallback group has 3,000 answers with 900 failures. What are its lift and share?",
        "Lift 5.0 and 75% of all failures.",
        [
          "Lift 30.0 and 25% of all failures.",
          "Lift 1.5 and 30% of all failures.",
          "Lift 5.0 and 30% of all failures.",
        ],
        "With 1,200 failures in 20,000 answers the base rate is 6%; a group with 900 failures in 3,000 answers has a 30% rate, a lift of 5.0, and holds 75% of all failures.",
      ],
      [
        "Groundedness pass rate drops sharply on the day the online judge model was upgraded, and nothing else changed. What comes first?",
        "Check and re-calibrate the judge before declaring an incident.",
        [
          "Roll back the most recent prompt label straight away.",
          "Reindex the corpus in case the vector index stopped refreshing overnight.",
          "Force abstention below a stricter evidence threshold.",
        ],
        "Before declaring a hallucination incident, confirm that the judge or grader did not change, since a new judge model can shift scores without any change in answers.",
      ],
      [
        "Why is forcing abstention a good first mitigation but a poor final fix?",
        "It is fast and reversible but hides the root cause if nobody fixes it.",
        [
          "It is slow to apply, because it requires reindexing the whole corpus first.",
          "It permanently deletes the prompt version that was failing.",
          "It raises citation failures because answers become longer.",
        ],
        "Forcing abstention below an evidence threshold is a minutes-level reversible mitigation, but the postmortem must still track the root-cause fix and the rollback of the abstention setting.",
      ],
      [
        "Failures concentrate in long sessions where compaction ran, while short sessions stay healthy. What is the likely root cause?",
        "Compaction dropped a fact or constraint that later answers needed.",
        [
          "The provider's floating model alias moved to a new snapshot.",
          "The ingestion job failed and the search index went stale for every tenant.",
          "The reranker started timing out on short, simple queries.",
        ],
        "When failures concentrate in long sessions where compaction ran, summarization likely dropped facts or constraints, which the compaction attribute on the span makes visible.",
      ],
      [
        "Long queries both trigger reranker timeouts and fail more often. How do you avoid wrongly blaming the fallback?",
        "Compare failure rates with and without fallback inside each length bin.",
        [
          "Drop length bins from triage to reduce the number of groups.",
          "Raise min_group until only the fallback group remains in view.",
          "Use thumbs-down counts in place of citation failure rates.",
        ],
        "Triage is confounded when one attribute drives both the suspected cause and the failures, so compare the fallback effect within context length bins before assigning the root cause.",
      ],
    ],
  }),
];
