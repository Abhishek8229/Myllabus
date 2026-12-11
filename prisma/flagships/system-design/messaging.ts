import { study } from "./material.ts";
import type { ModuleMaterial } from "./material.ts";

export const messaging = {
  broker: study(
    "Design an event backbone around delivery semantics, partition ordering, consumer capacity, and replay.",
    [
      "Compare a work queue with a partitioned Kafka-style log.",
      "Estimate storage and drain lag while maintaining consumer correctness.",
    ],
    `
## Choose semantics before the broker
A work queue usually assigns a task to one worker, retries visibility timeouts and can route repeated failures away from the main queue. A durable log retains ordered partition records independently of consumption; each consumer group makes independent progress. In Kafka, keys select partitions and order is per partition. Within a group a partition is assigned to at most one consumer at a time under normal assignment. Key order does not ensure downstream completion order when handlers run concurrently. Producer retries, offset management and rebalances affect duplicates.

For OrderStateChanged(event_id, order_id, version, occurred_at), partition on order_id so related transitions share a log order. Consumers update a view conditionally by version or persist a deduplication key in the same transaction as their side effect. Commit offset after durable processing, and assume replay after a crash. Kafka transactions can coordinate Kafka reads and writes; an external database or email endpoint needs its own cooperation to avoid duplicate business effects.

## Size and recover
At 40,000 events/s × 1 KB, peak ingestion is 40 MB/s. If sustained a day, one copy grows about 3.46 TB before compression. Three replicas require about 10.37 TB/day before margins. With 30,000 events/s arriving and 40,000/s consumed, a 3 million event backlog takes 300 seconds to drain. Watch oldest event age, partition-level lag and skew rather than only total consumer QPS. Quarantine malformed events with preserved lineage, and define who can replay or discard them.

## Drill
Draw a broker topology for search indexing and notification dispatch. Show why independent groups are useful, then choose 24 partitions only after checking measured per-partition bandwidth, desired consumer parallelism and the hottest entity.
    `,
    [
      [
        "What is Kafka's basic ordering boundary?",
        "A partition",
        "Every consumer group across the entire cluster",
        "An entire multi-topic application",
        "The producer's wall clock across all keys",
        "A partition is ordered; cross-partition or concurrent downstream completion order is separate.",
      ],
      [
        "Why partition OrderStateChanged by order ID?",
        "Keep one order's events in the same partition",
        "Make every account share one global partition",
        "Guarantee no customer ever retries",
        "Allow unbounded workers per partition",
        "A stable aggregate key keeps its log records ordered relative to each other.",
      ],
      [
        "What can happen after a side effect commits but before its offset is saved?",
        "A replay can execute the handler again",
        "The data always disappears from the broker",
        "The partition becomes permanently unavailable",
        "The event acquires a new identity automatically",
        "Acknowledgments can be lost, so handlers need durable idempotency for replay.",
      ],
      [
        "How long does a 3 million event backlog take at 10,000 events/s net?",
        "300 seconds",
        "75 seconds",
        "30 seconds",
        "3,000 seconds",
        "Net catch-up rate is consumer throughput minus new arrivals.",
      ],
      [
        "What is the uncompressed single-copy growth for 40 MB/s sustained all day?",
        "About 3.46 TB/day",
        "About 0.35 TB/day",
        "About 10.37 TB/day",
        "About 144 MB/day",
        "Multiply 40 MB/s by 86,400 seconds; additional replicas multiply the resulting footprint.",
      ],
    ],
  ),
  "event-workflows": study(
    "Make cross-service workflows resilient to duplicated, delayed, or missing messages with outbox and saga patterns.",
    [
      "Avoid the dual-write gap between a transaction and event publication.",
      "Choose orchestration, compensation, and reconciliation for irreversible steps.",
    ],
    `
## Close the dual-write gap
Order Service commits Order(status, version) and Outbox(event_id, aggregate_id, version, payload) in the same transaction. A relay polls or tails committed changes and publishes to the broker. A crash after publish and before recording progress can republish. Consumers store Inbox(consumer, event_id) with the state change or use an external stable idempotency key where supported. Monitor oldest unpublished event, retry budget, dispatch lag and poison records. Archive outbox rows only after sufficient publish and recovery guarantees.

## Write the workflow
For checkout, reserve stock, authorize payment, confirm order, then capture or fulfill according to the business policy. Model transitions and timeouts explicitly. A saga coordinates local transactions with compensations such as release, void or refund. A compensation is itself a new operation that can fail. A shipment or external funds transfer may need manual reconciliation rather than a fictional rollback. Choreography is loosely coupled but can obscure progress and loops. An orchestrator records state and deadlines centrally while adding an owner and availability dependency.

At 1,000 committed transitions/s, a 15-minute relay outage creates 900,000 outbox records. With 2,500/s relay capacity after recovery, drain takes about ten minutes. Protect checkout from cold replay load, prioritize nearer deadlines, and reconcile external state by stable operation ID.

## Drill
Draw a success and a timeout where authorization completed externally. Decide who can finalize or compensate, what a status read returns, and what happens when the same callback arrives twice or after expiration.
    `,
    [
      [
        "What must be atomic in transactional outbox?",
        "The business mutation and the outbox row",
        "The cache lookup and DNS referral",
        "The consumer offset and the client's TCP handshake",
        "A provider payment and a local database lock in every case",
        "Atomic persistence ensures a committed state change has a durable event to publish.",
      ],
      [
        "Does the outbox prevent all duplicate delivery?",
        "No; a relay can publish and crash before saving progress",
        "Yes; every network acknowledgment is permanent",
        "Yes; broker retention implies exact side effects",
        "Only if the order ID is a UUID",
        "An outbox closes the missing-event gap but can publish duplicates after recovery.",
      ],
      [
        "How should a second external callback for the same payment intent be handled?",
        "Deduplicate it by stable identity and recheck the state transition",
        "Capture again without inspection",
        "Discard all future callbacks",
        "Start a second saga with a new user",
        "Stable deduplication and legal transitions prevent duplicate effects and out-of-order regressions.",
      ],
      [
        "What might a compensation for captured payment be?",
        "A separate idempotent refund operation",
        "Delete the original ledger record",
        "Assume the external state reversed automatically",
        "Wait forever without showing status",
        "Compensations express a new business effect and may need retries or reconciliation.",
      ],
      [
        "How long to clear 900,000 events with 1,500 events/s spare capacity?",
        "About ten minutes",
        "About one minute",
        "About fifteen minutes exactly",
        "About forty minutes",
        "Divide backlog by spare capacity, accounting for ongoing arrivals.",
      ],
    ],
  ),
  limits: study(
    "Apply rate-limiting algorithms and choose behavior around bursts, dependency failures, and fairness.",
    [
      "Compare fixed windows, sliding counters, token buckets and leaky buckets.",
      "Quantify burst and refill limits and distinguish admission from concurrency.",
    ],
    `
## Model the budget
A fixed-window counter is cheap, but bursts straddling a boundary can approach twice the nominal limit. An exact sliding log costs memory proportional to recent events; a sliding-window counter approximates using bucket weights. A token bucket refills at a rate R up to B tokens and spends tokens atomically per admitted request. With R=100 tokens/s and B=200, an idle client can spend 200 immediately and then sustain 100/s. A queued leaky bucket shapes output near a fixed rate but introduces wait and queue capacity decisions. Separate request rates from in-flight work when downstream latency varies.

## Decide ownership and failure policy
Enforce coarse IP controls at the edge and authenticated tenant or route quotas where identity and cost are known. For POST /render, reserve tokens proportional to estimated job cost and set a complementary concurrency budget. Store Bucket(scope, tokens, last_refill) in an atomic owner. Use monotonic elapsed time when the owner measures durations; handle clock or owner movement in distributed versions. Return 429 for policy exhaustion with useful retry hints. On limiter outage, prefer fail-closed for risky costly writes and narrowly bounded local emergency allowance for safe reads. Measure false rejects and real resource saturation.

## Drill
Compare 20 gateway instances each enforcing a local 100/s limit with one global 100/s quota. Design a local leasing scheme and derive the maximum overshoot or lost capacity during failover and reissue. Include a test that crosses a fixed window boundary.
    `,
    [
      [
        "What does a full bucket with capacity 200 allow immediately?",
        "Up to 200 one-token requests",
        "Only 100 requests",
        "Exactly 200 requests every subsequent second",
        "No requests until the next window",
        "Stored tokens allow a bounded burst up to the configured capacity.",
      ],
      [
        "Which algorithm is vulnerable to a near-2× burst across a fixed boundary?",
        "Fixed window counter",
        "Strict sliding log",
        "A zero-burst serialized admission queue",
        "A per-request concurrency slot alone",
        "A client can use one entire fixed window just before the boundary and another just after.",
      ],
      [
        "Why should token refill and spend be atomic?",
        "Concurrent requests could otherwise spend the same tokens",
        "It automatically makes global clocks identical",
        "It increases allowed traffic when the backend is down",
        "It replicates every user in DNS",
        "Admission needs a single consistent update of the bucket state for each request.",
      ],
      [
        "What complements a rate limit when request duration spikes?",
        "A concurrency limit",
        "A longer DNS TTL",
        "A larger browse cursor",
        "A fixed replica name",
        "A concurrency limit protects finite in-flight slots even when the arrival rate stays constant.",
      ],
      [
        "What status represents exhaustion of a request quota?",
        "429 with an appropriate retry hint",
        "200 with no result",
        "404 unconditionally",
        "301 to the same endpoint",
        "A throttled response can tell the caller why admission failed and when it may become eligible.",
      ],
    ],
  ),
  ids: study(
    "Generate distributed identifiers while stating guarantees about collision, ordering, clock rollback, and privacy.",
    [
      "Compare central sequences, random IDs, time-ordered IDs and Snowflake-style allocation.",
      "Size timestamp, worker and sequence fields and separate IDs from event ordering.",
    ],
    `
## Choose what the ID promises
A database sequence is compact and easy in one authority; allocating ID blocks amortizes requests and naturally leaves gaps. Random UUIDs support independent generation and make ordering incidental. Time-ordered UUIDs with randomness improve index locality but do not globally order concurrent commits. A Snowflake-style identifier typically combines time since an epoch, a worker allocation, and a sequence within the tick. A 12-bit sequence permits 4,096 IDs per millisecond per worker, before implementation limits. A 41-bit millisecond clock covers about 69.7 years. State durations and exhaustion behavior.

## Handle failure and exposure
A restarted worker must not reuse an active worker ID at the same time and sequence. Lease worker slots with fencing, persist a high watermark or stop when clock rollback breaches a bound, and throttle or wait when a per-tick sequence is exhausted. Clock drift and cross-region writes mean ID order differs from causal and commit order. Use an aggregate version or a log offset for state transitions. For public identifiers, avoid exposing machine identity, activity or timestamps when those are sensitive. Opaque IDs still require authorization.

## Drill
Design IDs for GET /orders/{id}, a money movement and a public short code. Decide which IDs must be sortable, which must be unguessable, and which are external idempotency keys. Show a clock rollback and worker restart trace and specify a retry policy without reusing an ID.
    `,
    [
      [
        "What is the theoretical sequence capacity per worker per tick with 12 bits?",
        "4,096 IDs",
        "1,024 IDs",
        "8,192 IDs",
        "12 IDs",
        "A 12-bit field has 2 to the twelfth power distinct values.",
      ],
      [
        "Why fence leased worker IDs?",
        "Concurrent use of one worker slot could create the same time and sequence tuple",
        "Fencing makes clocks globally monotonic",
        "Fencing makes randomness unnecessary in all identifiers",
        "Identifiers become automatically unguessable",
        "Independent generators using the same worker slot can collide unless ownership is enforced.",
      ],
      [
        "Which key is appropriate for ordering transitions per entity?",
        "An authoritative aggregate version",
        "A random UUID sorted lexically",
        "The user's local clock",
        "The CDN hit counter",
        "An aggregate version tracks the order accepted by the owning write path.",
      ],
      [
        "What is a trade-off of central sequence block allocation?",
        "Lower coordination per ID with gaps after unused blocks",
        "Every ID demands a global network round",
        "Guaranteed ordering across actual commits",
        "No need to track reserved blocks",
        "Allocating blocks amortizes calls, and unused portions can leave gaps.",
      ],
      [
        "A service cannot advance a rolled-back clock safely. What should it do?",
        "Wait or decline generation until uniqueness can be preserved",
        "Reset every sequence to zero and continue",
        "Let all workers share the same ID",
        "Treat the latest observed timestamp as confidential authorization",
        "Stopping or bounded waiting avoids regenerating identifiers already issued for the same time bucket.",
      ],
    ],
  ),
} satisfies ModuleMaterial;
