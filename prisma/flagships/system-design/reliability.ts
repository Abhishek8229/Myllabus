import { study } from "./material.ts";
import type { ModuleMaterial } from "./material.ts";

export const reliability = {
  observability: study(
    "Trace real customer outcomes with metrics, structured logs, and distributed tracing.",
    [
      "Define an SLI and error budget for a critical user journey.",
      "Design bounded labels, useful traces, and symptom-driven alerts.",
    ],
    `
## Measure the outcome
For checkout, count a request as good when a valid request receives a correct terminal or explicitly documented accepted response within 400 ms, depending on the endpoint contract. Monitor acceptance latency and eventual completion separately so an accepted response cannot hide a stuck payment. A 99.9% error-free objective across 1 million eligible attempts permits 1,000 bad attempts for that window. Define eligible traffic and exclusions up front. Meaningful business declines can be healthy outcomes; incorrect approvals are always bad. Use histograms, aggregate buckets rather than average percentiles, and separate region, operation, and result class.

## Follow a missing order
Carry trace context through gateway, inventory and payment, and propagate a linked context through the asynchronous event. Use structured logs keyed by trace ID and stable order ID for investigation, with redaction for secrets and personal data. Use metrics for bounded dimensions such as route template and region. Trace sampling controls cost; preferentially retaining errors and slow traces improves diagnosis but biases raw sample distributions. Service-level p99s do not compose by addition. Measure end-to-end latency and inspect spans on tail requests.

## Diagnose and defend
Define an alert for elevated burn across short and long windows to catch both severe incidents and sustained degradation. Pair it with an action and runbook. Record saturation, queue age and dependency error rate even when top-level success is stable. For a late payment workflow, draw metrics, span links and logs that distinguish broker lag, payment timeout and a failed status index update.
    `,
    [
      [
        "How many bad eligible attempts can 99.9% allow out of one million?",
        "1,000",
        "100",
        "10,000",
        "Exactly zero",
        "A 0.1% failure budget times a million eligible attempts permits one thousand bad outcomes.",
      ],
      [
        "Why track eventual checkout outcome separately from acceptance latency?",
        "A quick acceptance can hide stalled downstream completion",
        "Acceptance is always slower than completion",
        "Every accepted request has the same payment state",
        "A queue cannot expose completion status",
        "An asynchronous boundary makes acknowledgment and successful eventual completion separate measurements.",
      ],
      [
        "Which is a safe general metrics label?",
        "Bounded route template",
        "Unique order ID",
        "Each session cookie",
        "Entire request body",
        "Route templates group many requests while maintaining controlled cardinality.",
      ],
      [
        "How should p99 be measured across services?",
        "Measure the end-to-end distribution and trace its tail",
        "Add every component's p99 to get the exact value",
        "Average regional p99s without weights",
        "Divide p99 by replica count",
        "Tail events may correlate, so component percentiles alone do not determine the end-to-end percentile.",
      ],
      [
        "What helps investigate asynchronous continuation?",
        "Trace links and the event or operation identity",
        "Reusing the same order ID as a global metric label",
        "Turning off all consumer logs",
        "Discarding the original trace context",
        "Linked trace context connects producer and consumer activity while stable identities support reconciliation.",
      ],
    ],
  ),
  "sre-reading": study(
    "Use Google's monitoring reference to design a dashboard and alerts for a real distributed workflow.",
    [
      "Apply latency, traffic, errors and saturation to checkout and event delivery.",
      "Choose actionable symptom alerts and dependency diagnostics.",
    ],
    `
## Map the four signals
Latency measures time to a defined result, including separate views for errors and successes. Traffic counts eligible demand by endpoint or event class. Errors track explicit failures, wrong results and timeouts. Saturation tracks the limiting resource, such as database connection pools or consumer backlog age. An aggregate success rate can mask one region and a black-box probe can catch wrong results that a 200 counter misses.

## Design a sale dashboard
Create panels for eligible hold attempts/s; p50, p95 and p99 completion on successful holds; errors by conflict, throttle, timeout and invariant violation; worker saturation; queue age; and authoritative write health. Separate desired sold-out conflicts from infrastructure failure. Track readiness to admit more users using the bottleneck and queue drain rate. A synthetic shopper should browse and reserve in a test event, verify the receipt, and cancel or expire the test hold.

At 250,000 eligible daily operations and a 99.95% objective, about 125 bad operations consume the ordinary daily-equivalent budget. At 10× normal error rate, that budget spends ten times faster within the observed window. Page where urgent mitigation is possible and file a ticket for gradual deterioration. Send clear links and an ownership path in the real incident system.

## Drill
Compare (a) a fast error spike, (b) slowly rising queue age with no API failures, and (c) a false green due to successful HTTP responses containing obsolete data. For each choose an alert, one diagnostic signal, and the first safe mitigation.
    `,
    [
      [
        "Which golden signal captures approaching connection pool exhaustion?",
        "Saturation",
        "Traffic only",
        "Availability budget only",
        "Cache TTL",
        "Saturation indicates how full the resource limits are before requests are necessarily rejected.",
      ],
      [
        "How many bad operations correspond to 99.95% out of 250,000?",
        "About 125",
        "About 25",
        "About 1,250",
        "About 12,500",
        "A 0.05% allowed bad fraction times 250,000 is 125.",
      ],
      [
        "What catches successful responses with an incorrect result?",
        "A black-box check that verifies the result",
        "An HTTP 5xx count alone",
        "A count of TLS sessions",
        "The average process uptime",
        "A semantic end-to-end probe can detect errors hidden behind successful transport status.",
      ],
      [
        "What does increasing age of the oldest unprocessed event indicate?",
        "Work is becoming stale even if the API accepts requests",
        "The queue is necessarily empty",
        "The cache hit rate is exactly zero",
        "All users were already notified",
        "Oldest age connects asynchronous backlog to the time the customer actually waits.",
      ],
      [
        "What warrants a page?",
        "An urgent user-facing symptom with an actionable response",
        "Every harmless threshold blip",
        "Every new process ID",
        "All ordinary sales conflicts",
        "Pages should indicate a problem that benefits from timely action by the on-call engineer.",
      ],
    ],
  ),
  resiliency: study(
    "Keep partial failures from multiplying into system-wide outages through deadlines, bulkheads, and bounded recovery.",
    [
      "Compare shedding, circuit breakers, fallbacks and dependency isolation.",
      "Reason about capacity recovery and graceful degradation.",
    ],
    `
## Bound resources before failure
Propagate an end-to-end deadline and allocate per-attempt time from the remaining budget. Limit concurrent requests to each dependency and isolate expensive or optional work with separate pools. Circuit breakers can stop calls to an unhealthy dependency and allow bounded probes in half-open state. They introduce state transitions that need testing; local limits and admission control can be simpler. Load shedding returns promptly when work would miss its deadline. A fallback is useful only when it is safe and has measured capacity.

A service with 500 concurrent slots and mean residence time 100 ms can handle approximately 5,000/s at saturation under the simple steady estimate. At one second per stalled request, the same limit supports roughly 500/s before queueing. If optional recommendations share a pool with checkout, isolate them and return an empty recommendation panel when they fail. Never invent a confirmation from cached payment status.

## Recover deliberately
Retry at one layer, with bounded attempts, jitter, and cap on aggregate retry traffic. Degrade low-priority endpoints first and avoid failing closed for unrelated services. Reintroduce traffic gradually after correcting the dependency; coordinated recovery can flood cache and storage. Test cache outage, dependency slowness and slow recovery with the production-like arrival mix. Weight success by goodput, the work completed accurately within its deadline.

## Drill
Draw a gateway with inventory, recommendations and notifications. A dependency becomes 10× slower. Mark where the first pool saturates. Compare abrupt failover, bounded probes, priority queues and dropping optional work. Include a rollback trigger and a way to observe retry amplification.
    `,
    [
      [
        "Which design prevents optional recommendations from consuming checkout's worker slots?",
        "Separate bounded dependency pools",
        "A shared unbounded pool",
        "A longer notification retention period",
        "A global retry loop per customer",
        "Bulkheads isolate optional dependency pressure from the critical request path.",
      ],
      [
        "At one second residence time with 500 slots, what is the simple maximum steady rate?",
        "About 500 requests/s before queue overhead",
        "About 5,000 requests/s",
        "About 50,000 requests/s",
        "Exactly 100 requests/s",
        "Throughput is concurrent slots divided by mean residence time in the simplified model.",
      ],
      [
        "What is a half-open circuit breaker for?",
        "Permit bounded probes to assess recovery",
        "Resume all traffic simultaneously",
        "Stop measuring latency",
        "Allow the stale write authority to commit",
        "Controlled probes let clients test recovery without an immediate traffic flood.",
      ],
      [
        "What is a safe recommendation fallback during checkout?",
        "Omit recommendations and preserve the checkout result",
        "Confirm payments without consulting authority",
        "Block all orders permanently",
        "Double the request load on a failing component",
        "Optional content can degrade independently of the correctness-critical operation.",
      ],
      [
        "Which recovery metric best reflects goodput?",
        "Correct responses completed within deadline per unit time",
        "CPU utilization alone",
        "Number of retries triggered",
        "The largest unbounded queue length",
        "Goodput excludes work that fails, arrives too late, or returns an incorrect result.",
      ],
    ],
  ),
  "retry-reading": study(
    "Use the Builders' Library to design a bounded retry policy for safe operations and overload recovery.",
    [
      "Allocate connection and request timeouts from an end-to-end deadline.",
      "Compare exponential backoff, full jitter, a retry budget and idempotency.",
    ],
    `
## Read for retry multiplication
Take a 900 ms deadline propagated through a gateway and service. Reserve time for the response, bound a first provider attempt including connection setup, and retry only if the attempt failed in a retryable way and enough time remains. Timeouts based on downstream latency distributions need a margin for network and cold connections. Preconnect when cold handshake work is frequent. Use bounded exponential backoff with jitter so callers do not synchronize.

Five layers each independently making up to three attempts can create 243 calls at the bottom in the worst case. Retry at one deliberate layer and use a bounded token bucket or budget to cap total retry amplification. If idempotency is absent, a timed-out mutation may require a status lookup and reconciliation before repeating. Authorization and malformed requests should not consume retries; a throttling response may include a delay that exceeds the deadline, in which case return promptly.

## Design a policy
Assume 600 normal provider calls/s. A 10% retry budget admits roughly 60 extra calls/s in steady state, with burst capacity declared explicitly. Design for useful work under a slow provider and compare retrying a call, enqueueing stable work, and failing fast. Simulate a synchronized outage, a late reply, and a cold connection. Record first-attempt success and success after retry separately.
    `,
    [
      [
        "What is the worst-case bottom-layer call count for five layers with three attempts each?",
        "243",
        "15",
        "125",
        "81",
        "Nested independent retry policies multiply downstream attempts as three to the fifth power.",
      ],
      [
        "What does full jitter help prevent?",
        "Large groups retrying at the same time",
        "Every possible duplicate business effect",
        "The need for an end-to-end deadline",
        "Any remote overload regardless of capacity",
        "Randomized waiting spreads retry arrivals and reduces synchronized spikes.",
      ],
      [
        "At 600 normal calls/s, what is the steady allowance of a 10% retry budget?",
        "About 60 extra calls/s",
        "About 600 extra calls/s",
        "About 6 extra calls/s",
        "About 660 extra calls/s",
        "Ten percent of baseline calls is 60 extras, before any explicitly sized burst.",
      ],
      [
        "How should a timed-out non-idempotent mutation be handled?",
        "Resolve status or reconcile the original intent before replaying",
        "Immediately issue a new operation key on every retry",
        "Always assume rollback",
        "Always assume successful completion",
        "A timeout leaves the outcome unknown, so replay without a stable operation can duplicate side effects.",
      ],
      [
        "Where must TLS setup be counted?",
        "Within the end-to-end time budget, including cold connection paths",
        "Only after the request deadline",
        "Only for DNS lookups",
        "Never in latency plans",
        "Cold connections consume elapsed time before the application response and need planned allowance.",
      ],
    ],
  ),
  "multi-region": study(
    "Choose regional placement and a recovery strategy with explicit RTO, RPO, workload capacity, and write fencing.",
    [
      "Compare active/passive, local ownership, and multi-region quorum deployment.",
      "Specify service-specific recovery objectives and validate them under regional failure.",
    ],
    `
## Design by operation and failure domain
RTO is the targeted time to restore service after disruption. RPO is the targeted point to which data can be recovered, expressed as acceptable loss measured backward in time. A region-local replicated write or backup does not alone survive loss of that region. Active/passive is simpler to reason about but standby capacity and recovery must be exercised. Active/active compute can serve users from multiple regions while authoritative writes remain single-owner per shard. Synchronously replicated regional quorum protects committed writes under the failure model and adds WAN latency. Asynchronous disaster recovery may lose recent changes on failover.

## Draw a runbook, including failback
Place stateless APIs in three regions. Route catalog to the closest healthy edge or cache, and inventory writes to their event's leader behind an authority epoch. Start failover by stopping admission into an impaired path; establish current write authority and validate committed position, then reroute reads and writes by health and consistency. The failed region must come back as a follower, catch up, and pass controlled ramps. Alert on lag, failed eligibility checks and capacity risk.

With 45,000 peak reads/s and three equally loaded regions, two survivors must average 22,500/s each after one loss before headroom, and traffic skew may push one higher. Protect checkout first and prewarm catalog paths. Check cache contents, broker replay offsets, backups, key access, and regional dependency ownership.

## Drill
Define RTO and RPO for browse, inventory writes, receipts and search. Propose zone loss, region loss, and global data corruption tests. Explain why replicated corruption still needs point-in-time recovery.
    `,
    [
      [
        "What does a 30-second RPO allow in its failure model?",
        "Up to 30 seconds of data loss",
        "Exactly 30 seconds of downtime",
        "At most 30 seconds of latency per read",
        "Zero lost work in every incident",
        "RPO expresses how far back the restored data point may be.",
      ],
      [
        "What is average read demand on each of two survivors when 45,000 reads/s is evenly redistributed?",
        "22,500 reads/s",
        "15,000 reads/s",
        "45,000 reads/s per region",
        "30,000 reads/s per region",
        "Each of two survivors receives half of the global total under even distribution.",
      ],
      [
        "What comes before reopening writes after failover?",
        "Establish and verify current fenced authority",
        "Turn on dual writes from both epochs",
        "Clear reconciliation history",
        "Trust all previously healthy regional caches",
        "Authority validation prevents split-brain writes and avoids acknowledging unsafe changes.",
      ],
      [
        "Why can active/active compute still use one write leader per shard?",
        "Compute placement and write authority are independent choices",
        "Active/active requires all stores to be leaderless",
        "A write leader only serves read-only data",
        "Quorum never crosses regions",
        "Multiple API regions can route an authoritative operation to the current shard leader.",
      ],
      [
        "What mitigates corruption that already replicated?",
        "Restore from an independently verified point in time",
        "Promote any already-corrupt follower",
        "Advance the DNS TTL",
        "Retry every write immediately",
        "Replication faithfully copies mutations including bad ones, so a tested historical restore is needed.",
      ],
    ],
  ),
} satisfies ModuleMaterial;
