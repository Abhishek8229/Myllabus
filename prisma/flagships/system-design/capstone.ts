import { study } from "./material.ts";
import type { ModuleMaterial } from "./material.ts";

export const capstone = {
  "cap-overview": study(
    "Scope and size a three-region ticket marketplace that remains usable during an on-sale surge and preserves inventory and money invariants.",
    [
      "Produce an operations matrix, capacity envelope, and annotated architecture.",
      "Separate high-volume browse from authoritative inventory, checkout, and settlement.",
    ],
    `
## The brief
A venue marketplace runs concerts and sports ticket releases in North America, Europe, and Asia-Pacific. Buyers discover local events, join a waiting room, attempt to hold up to four adjacent seats in one section, pay, and receive a receipt. Venue operators import events and inventory, pause a sale, and review payouts and discrepancies. Assume a small team can operate services and a managed durable data platform in each region, regardless of implementation language.

Launch scope includes public browse and search, sale queues, assigned seating, checkout, notifications, verified partner inventory imports, and a support status view. Use short shareable event links, a chronological or ranked event feed and coarse location search. Keep resale, currency conversion, multi-section atomic holds and live video out of the first release. Each order has one currency. Venue data imports may be late or duplicated; the inventory import must preserve any seats that are held, allocated, or sold.

## Observable requirements
- Public event and seat-map reads target 99.95% correct availability and warm regional p99 under 200 ms. Event metadata may be 30 seconds stale. A seat map is a hint; the hold transaction is authoritative. Old seat hints should become visibly stale or unavailable rather than displayed as current.
- Queue entry acknowledges within 300 ms at p99 under admitted load. Show queue status through a scoped stream or bounded polling fallback. Under a region failure, preserve durable queue ordering for committed entries and explain any tie-breakers. Admit by event capacity, account policy and stable position. Never let a heartbeat or reconnect create a new entry.
- Holds acknowledge a success or expected conflict within p99 400 ms under the licensed load assumptions. Hold time is 120 seconds. A seat can belong to at most one live hold or allocated/sold order. A stale region cannot commit holds.
- Accept checkout intent with p99 400 ms, then expose pending or final status. Target 99% terminal within 30 seconds excluding documented prolonged provider incidents, with error and unknown-outcome rates visible separately. At most one capture for an order and currency; every posted accounting transaction balances in minor units per currency. A capture of uncertain outcome must remain pending for reconciliation.
- In a one-region loss, committed inventory, checkout intents and journal entries have RPO zero and target RTO under 120 seconds where a surviving quorum and provider dependencies are healthy. Public browse should recover within 15 seconds. Derived search can temporarily serve a 30-second-old snapshot; if older, show degraded search or direct catalog links. Two-region loss may stop sales. Reconciliation, queue replay and key access are part of recovery.

## Milestone 1: prove the load model
| Signal | Planning value | Consequence |
| --- | ---: | --- |
| Global browse peak | 180,000 requests/s at 4 KB average | 720 MB/s, or 5.76 Gb/s response volume before overhead |
| Effective request hit ratio | 95% normal, 80% during a cold incident | 9,000 vs 36,000 origin reads/s, so isolate origin and shed optional views |
| Queue arrivals | 15,000 joins/s for 120 seconds on a big release | 1.8 million users can arrive; persist entries and avoid one hot counter |
| Queue watchers | 600,000 concurrent | Polling every 5 seconds yields 120,000 status reads/s; use coarse jittered updates and local stream fan-out |
| Inventory admission | Global 2,000 new hold attempts/s; one hot event capped at 500/s initially | Leave headroom below an assumed measured 600/s for that event and protect retries and expiry separately |
| Checkouts | 400 new intents/s at peak, 3,000 state events/s | Asynchronous provider calls and separate budgets for provider, ledger and replay |
| Durable event retention | 12 million attempts/month × 5 events × 1 KB | 60 GB/month raw and 300 GB/month with five copies before indexes or compression; size broker and ledger separately |
| Regional headroom | Two survivors after one region failure | 90,000 browse requests/s each at even split; budget 110,000/s each as a skew target and verify gateway and origin scaling independently |

A 15,000 joins/s burst for two minutes with 500 admissions/s can leave up to 1.74 million queued if all traffic is for one event, there are enough tickets, and nobody leaves. At 500/s and no arrivals or abandonment, draining would take another 58 minutes. A nearly sold-out event should stop promoting and communicate outcome rather than imply every user will receive inventory. Model an optimistic abandonment curve and a pessimistic reconnect storm instead of promising a fixed place-to-time conversion.

## Overview and deliverables
Sketch Edge/CDN → regional gateways → catalog cache or browse replica. In parallel, route queue through regional entry API and event-cohort allocator, then attach signed admission to hold and checkout. Route authoritative writes to the event or order owner backed by a regional quorum. Send committed outbox records to broker for search, notifications and reconciliation. Keep an explicit trust boundary at the edge, a data ownership boundary at each store and a provider boundary outside transactions.

Submit a context diagram, prioritized operations matrix, capacity table, status/error model and one written decision comparing a simpler one-region baseline to the required three-region design. Add 2× demand, a cold cache, and lost-region rows. Run a 45-minute mock: scope, calculate, draw, then ask the reviewer which bottleneck to examine.
    `,
    [
      [
        "What is healthy origin load at 180,000 browse requests/s with 95% hits?",
        "9,000 reads/s",
        "36,000 reads/s",
        "171,000 reads/s",
        "900 reads/s",
        "Five percent of 180,000 requests/s reach origin in the steady-state estimate.",
      ],
      [
        "What does 600,000 watchers polling every five seconds generate?",
        "120,000 requests/s before synchronization effects",
        "12,000 requests/s",
        "3 million requests/s",
        "600,000 requests/s exactly",
        "Average raw status polling rate is watcher count divided by the interval.",
      ],
      [
        "What is the simplest two-survivor browse baseline after one region is lost?",
        "90,000 requests/s each before skew and reserve",
        "60,000 requests/s each",
        "180,000 requests/s each by definition",
        "30,000 requests/s each",
        "If the surviving regions split the global demand evenly, each serves half.",
      ],
      [
        "Which system decides that a cached seat hint can become a hold?",
        "The authoritative inventory transaction",
        "The edge cache that served the seat map",
        "The notification worker",
        "The browse ranking process",
        "A seat view may lag; only a conditional authoritative write can award it.",
      ],
      [
        "How many event bytes are stored monthly at 12 million attempts, five 1 KB records and five full copies?",
        "About 300 GB before overhead",
        "About 60 GB including all copies",
        "About 12 TB before overhead",
        "About 1.5 TB before overhead",
        "The raw monthly event bytes are 60 GB and the stated five copies multiply that to 300 GB.",
      ],
    ],
  ),
  "cap-contracts": study(
    "Design the authoritative ticket, payment and ledger contracts, including concurrency and failure boundaries.",
    [
      "Specify a partition key, transaction and idempotency scope for each critical operation.",
      "Walk hold expiry, failed capture, and late authorization without double selling or charging.",
    ],
    `
## Milestone 2: contracts
| Operation | Contract and failure |
| --- | --- |
| GET /events?city&after | Public cursor bound to filters and stable sort; return event and approximate inventory version |
| POST /queues/{event_id}/entries | Idempotent join keyed by authenticated account and event; return entry ID and status/stream handle |
| POST /events/{event_id}/holds | Scoped admission token, section, up to four adjacent seat IDs, idempotency key; return hold ID and authoritative expiry, 409 on conflict, 429 on capacity, retryable error on lost authority |
| POST /holds/{hold_id}/checkout | Validate owner and inventory intent, return accepted with order status handle; repeated request with same payload and key returns the same intent |
| GET /orders/{order_id} | Owner-only authoritative status or version-aware read; return payment pending when ambiguous |
| Provider callback | Verify authenticity and provider reference, deduplicate by event ID, reconcile out-of-order or mismatched outcomes |

## Logical data model and placement
Seat(event_id, section_id, seat_id, state, hold_id, order_id, version), Hold(hold_id, account_id, event_id, section_id, expires_at, state, version), and OrderRef(order_id, hold_id, inventory_state, version) share the event/section authority. Store the durable idempotency record and inventory outbox with the write. Ordinary events fit one partition; hot events split by section with a versioned directory. A hold spans only one section, so all seats transition in one transaction. Add indexes for public section reads, active expiry by time, and unique seat sale. Use range or hash routing for different access patterns. Section placement can spread a hot event but cannot fix one wildly popular row. Re-evaluate admission and section boundaries before adding distributed seat transactions.

PaymentIntent(order_id, merchant_id, amount_minor, currency, provider_ref, phase, version), Journal(transaction_id, order_id, operation, currency, external_ref), and Posting(transaction_id, account_id, signed_minor) live in a payment ownership domain. Group the postings for each operation into one atomic journal transaction and enforce the per-currency zero sum. Place seller and platform postings in the same ledger transaction or use a ledger that coordinates across account partitions; an async balance projection is queryable but never authority. Use stable intent IDs, distinct authorization/capture/refund IDs, and matching request digests. Keep provider payment material out of storage and observability paths.

## State transitions and failure cases
1. Inventory atomically creates HELD seats with a fenced version and authoritative expiry. An expiry sweeper conditionally releases only the same still-HELD version. Reject stale retries and recheck buyer ownership.
2. Checkout records a stable order and requests authorization asynchronously. Inventory atomically transitions a live matching hold to ALLOCATED after verified authorization. Capture is emitted only for this durable allocation. A hold that expired while authorization was pending stays expired; void the late authorization and never schedule capture. No provider call occurs inside the inventory transaction.
3. The payment domain records a captured result and balanced journal plus outbox atomically. Inventory marks ALLOCATED seats SOLD upon durable captured evidence and exposes the receipt through order status. If capture is definitively declined or voided, an idempotent compensation can release allocation. If the capture is unknown, keep allocation pending and reconcile by stable provider reference. Escalate breaches of the pending-age target. Do not recycle the seat on a timeout when capture may have occurred.
4. Failed handoff between domains is replayable: each consumes the same order and version, legal transitions apply once, and periodic reconciliation compares the authoritative tables and provider totals. For buyer support, preserve state and event history. Adjustments append entries rather than rewriting posted amounts.

## Submit and defend
Provide contract examples for duplicate requests, boundary expiry and mismatched payload. Draw sequence diagrams for the normal sale, late authorization after expiry, an ambiguous capture, and two concurrent requests for adjacent seats. Compare single-event placement, section sharding and cross-partition coordination against complexity, contention, RPO and user-visible guarantees.
    `,
    [
      [
        "Why constrain adjacent seats to a single section?",
        "All claimed seats can change in one authoritative transaction",
        "It ensures every region independently sells identical seats",
        "It makes the CDN an authority",
        "It permits allocating seats after confirming any payment",
        "Co-locating the seats avoids introducing distributed transactions into the baseline hold path.",
      ],
      [
        "A provider authorizes after the hold expired. What should happen?",
        "Void authorization and never schedule capture for the expired hold",
        "Resurrect the old hold regardless of current ownership",
        "Mark the seats sold from the callback alone",
        "Capture first and try to find replacement seats",
        "The hold can only move to allocated while it is current; expiry remains final for that hold.",
      ],
      [
        "When may the system recycle an allocation after capture began?",
        "After authoritative evidence of a definitive no-capture outcome and an idempotent release",
        "Immediately when an HTTP request times out",
        "As soon as the second region receives a cache miss",
        "After a fixed wait regardless of provider state",
        "A timeout leaves economic state ambiguous, so releasing early can produce paid-but-unfulfillable orders.",
      ],
      [
        "Which pair shares an atomic transaction on the capture success path?",
        "The durable captured outcome and balanced journal with its outbox",
        "The browser's redirect and Cloud DNS",
        "Notification display and edge invalidation",
        "The provider's external request and a remote SQL lock",
        "One local commit links the verified economic outcome to accounting and durable publication.",
      ],
      [
        "Why store a request digest beside an idempotency key?",
        "Reject reuse of the key for a different intent payload",
        "Replace order-level authorization",
        "Guarantee payment execution without a provider",
        "Compute the buyer's location from the digest",
        "A stable operation ID must bind to one normalized intended mutation.",
      ],
    ],
  ),
  "cap-events": study(
    "Build a surge-tolerant waiting room, versioned cache, and asynchronous pipeline with bounded replay.",
    [
      "Design regional fan-out while preserving event-specific admission and ordering contracts.",
      "Budget cache misses, broker partitions, consumer throughput, and replay behavior.",
    ],
    `
## Milestone 3: flow and backpressure
Draw three flows on one page. Browse uses DNS plus health-aware edge routing. The CDN caches versioned seat-map geometry and event media. A regional cache serves public event metadata and a short-lived, versioned availability projection. The write path never takes ownership from that projection. Checkout intents use authoritative transaction plus outbox, broker delivery, and independent search, settlement and notification consumers. Do not cache private order status globally. Purge tombstones and scope tenant/authorization cache keys.

At 95% browse hits, origin sees roughly 9,000 reads/s; at 80%, about 36,000/s. Assume load testing shows 20,000/s safe origin capacity during region loss. Preserve checkout and direct event details, shield origin and coalesce popular event fills. Serve stale public metadata within budget, disable optional ranking, and drop at least 16,000/s of cold origin demand or redirect it to validated cache capacity. Reserve private and authoritative datastore pools independently. Use TTL jitter, adaptive TTL based on freshness classes, and bounded versioned invalidations.

## Waiting room and stream
Generate one durable queue entry per event and account and bind it to buyer identity. Assign cohorts with a monotonically committed ordering and a documented stable tie-break within a cohort. During an initial window, a randomized tie-break within a published cohort can improve fairness versus racing network RTT, but makes auditability and clear policy important. Allocate queue ranges across ingress workers and persist progress in an ordered event/segment authority so global per-user increments do not bottleneck ingress. Never claim exact arrival order across regions; document treatment of late arrivals and missing cohort shards.

The allocator spends disjoint per-event admission grants. A short-lived admission token carries event, account, epoch, allowance, and expiration. Bind its redemption to the hold intent and record it atomically with the authoritative claim. Region failover or retry must not grant duplicate live ownership. Use regional WebSocket/SSE fan-out and a version cursor for reconnect. Deliver coarse progress windows and provide bounded, randomized polling fallback. One publish per cohort can notify many watchers without 600,000 authoritative queries.

## Event envelope, consumers, and repair
Use Event(event_id, type, aggregate_id, version, occurred_at, producer_epoch, trace_context). Keep inventory events ordered by section aggregate where required and payment events ordered by order ID. Distribute unrelated keys, and test hottest-partition throughput. Consumers store stable operation keys and version checkpoints. Search supports snapshot plus replay and handles tombstones. Notifications have priority, preferences, provider quotas and deduplication. Ledger reconciliation reads authoritative intent and postings and raises exceptions; it never guesses from an ordered stream alone. Use bounded retries, park poison messages with context, and control replay by age and priority.

At 3,000 events/s and 1 KB/event, the peak primary broker ingress is 3 MB/s before overhead. During 20 minutes of downtime at that arrival rate, the backlog is 3.6 million events. A 5,000/s recoverable consumer rate while arrivals remain 3,000/s takes 30 minutes to catch up. Take transactional notifications off the best-effort feed backlog and monitor oldest eligible age. Defend queue partitioning and consumer counts with actual hotspot benchmarks.

## Submit and defend
Hand in cache-key and TTL tables, an admission-state trace, event envelope and consumer offset model, burst and retry budgets, and a plan to rebuild search from a snapshot and log. Inject duplicate, delayed and reordered events. Test a cold event release, a provider outage and a reconnect stampede. Explain which path is allowed to shed work first and which guarantees it protects.
    `,
    [
      [
        "With 36,000 potential origin reads/s and safe capacity of 20,000/s, what cold load must be removed at minimum?",
        "16,000 requests/s",
        "4,000 requests/s",
        "20,000 requests/s",
        "None if queues remain unbounded",
        "Subtract safe capacity from potential load before accounting for extra reserve.",
      ],
      [
        "What should a reconnect reuse?",
        "The buyer's durable queue identity and last status version",
        "A new place in line on each socket",
        "The edge cached claim of another buyer",
        "An unscoped admission grant",
        "Reconnecting should restore progress without changing queue position or consuming another admission.",
      ],
      [
        "Where should a token redemption be recorded?",
        "Atomically with its authoritative hold intent",
        "Only in the browser",
        "Only after a customer reads a notification",
        "On every cache replica with no shared guard",
        "Token replay must be checked at the write authority so retries cannot create independent holds.",
      ],
      [
        "How long to clear 3.6 million events with 2,000/s net consumer spare capacity?",
        "30 minutes",
        "12 minutes",
        "20 minutes",
        "60 minutes",
        "3.6 million divided by 2,000 equals 1,800 seconds.",
      ],
      [
        "Why should a consumer apply event version checks as well as deduplication?",
        "Distinct events may arrive late or out of order",
        "Event IDs can serve as automatic TLS keys",
        "Version checks eliminate all need for replay",
        "A message can never duplicate if it carries a version",
        "An idempotency key catches repeats and a version check also stops an older distinct event from regressing state.",
      ],
    ],
  ),
  "cap-failover": study(
    "Prove the marketplace's single-region failure behavior using quorum placement, fenced failover, SLOs and failure injections.",
    [
      "Produce an operation-by-operation failover matrix and testable runbook.",
      "Show how regional loss affects quorum, p99 latency, queue recovery and unknown payments.",
    ],
    `
## Milestone 4: place the authorities
Use five voters for each selected critical shard distributed 2/2/1 across the three regions, with distinct local failure domains, durable storage and independently reachable regional gateways. A majority is three. Any loss of one region removes at most two voters, leaving a possible majority. This topology's RPO-zero claim is for acknowledged commands committed by the quorum under stable storage, correct consensus and single-region loss. It does not cover corruption, loss of multiple regions, or provider-side ambiguity. Regional leader placement per hot event can reduce one WAN component but still requires a reachable remote acknowledgment for a majority. Budget roughly 20 ms gateway/app plus a representative 75 ms WAN RTT plus storage and queueing, and verify actual p99 from each client region under load.

Browse reads from the nearest healthy replica or edge. Inventory, durable queue ordering, and journal writes route to elected owners; use epochs at the transaction and downstream resource boundaries to reject a stale writer. Payment processing can continue for already allocated seats if the order authority and payment provider are reachable. Unknown provider responses remain pending. Derived search, geospatial discovery and marketing notifications can slow or temporarily degrade. Keep durable critical notification intents until recovery.

## Runbook and checks
1. Detect through synthetic journey probes, regional path latency, quorum health and error-budget burn. Confirm whether this is regional slowness, a network split, a provider incident, or a primary data issue. Reduce traffic into the impaired path without interrupting independent catalog reads.
2. Require majority election and an applied-position check. Fence the previous authority. Resume only the writes whose inventory and payment dependencies are verified; expire old admissions under their policy. Validate current broker and consumer ownership before resuming delivery.
3. Shift traffic gradually with healthy regional capacity, cache prewarming and reserved critical priority. Rebuild status streams from durable entries. Compare client-visible p99 and queue age before successive ramps. Test 110,000 browse requests/s at one survivor under imbalance and throttle origin above 20,000/s in the modeled cold scenario.
4. Rejoin the old region as a follower. Compare committed positions, inbox/outbox offsets, provider accounts, journals and sample receipts before enabling normal routing. For logical corruption, restore a verified snapshot and replay an appropriate point-in-time boundary. Keep region recovery roles, deployment configuration, backups and access secrets independently tested.

## Observability and failure injection
Instrument goodput, p99 hold/acceptance by region, ready-voter count, failover elapsed time, stale leader rejection, ticket conflicts, cache hit and stale age, queue denial and fairness, oldest event age, reconciliation mismatches, and duplicate capture/seat invariant counters. Trace a stable order through provider operation ID without logging confidential payment material. Establish a single-page incident view and an escalation path for zero-tolerance invariants. Check availability and eventual completion separately, and include partial failures that present as success.

Simulate region loss, asymmetric partition, dependency slowness, disk lag, old-leader reads, stale DNS, and failback. Interrupt checkout after durable authorization and after provider capture before local acknowledgment. Publish evidence of RPO, RTO and intended degradation, list assumptions never exercised, and show a rollback threshold.
    `,
    [
      [
        "After any one region is lost in a 2/2/1 five-voter placement, what is the minimum number of remaining voters?",
        "Three",
        "Two",
        "Four",
        "One",
        "Losing the largest region removes two of five, leaving a possible majority of three.",
      ],
      [
        "What should a surviving API check before accepting authoritative writes?",
        "A verified current quorum authority with an enforced epoch",
        "Only a low DNS TTL",
        "A cache hit for a seat map",
        "A provider email reporting normal operation",
        "Writes must be fenced and confirmed by the current authority, even when health routing already moved.",
      ],
      [
        "What does the RPO-zero claim cover?",
        "Quorum-acknowledged critical commands under the tested single-region loss model",
        "All external outcomes including unrecorded provider requests",
        "Arbitrary data corruption and any number of failed regions",
        "All search replicas at the exact latest version",
        "The durability claim is tied to acknowledged, correctly committed authoritative data and its defined failure domain.",
      ],
      [
        "How should a recovered region rejoin?",
        "As a follower that catches up and passes validation before traffic ramps",
        "As an eager independent leader",
        "By overwriting healthy replicas with its local state",
        "By trusting stale queues until their logs diverge",
        "A follower can synchronize to current committed history before serving eligible traffic.",
      ],
      [
        "What deliberately stays pending during ambiguous capture?",
        "The allocation and payment outcome until reconciliation proves status",
        "DNS routing for unrelated catalog reads",
        "Every other buyer's queue status",
        "All notifications forever",
        "Preserving the allocation avoids selling a seat again while the customer may already have paid.",
      ],
    ],
  ),
  "cap-defense": study(
    "Defend the complete marketplace design in a timed senior-level mock, audit the invariants, and prioritize the next architecture changes.",
    [
      "Use a 100-point rubric to evaluate scope, math, data correctness, operations, and trade-off reasoning.",
      "Apply the design to extension scenarios without weakening its core guarantees.",
    ],
    `
## Milestone 5: final design package
Deliver a one-page context and components diagram, operation/guarantee matrix, capacity worksheet with baseline and stress cases, API example requests and responses, data/sharding map, two normal sequence diagrams and at least four failure sequences, SLO dashboard and failover runbook. Include a brief decision record for regional quorum placement, cache staleness, queue fairness, and external payment reconciliation. Label each important premise as measured, modeled, or still unverified. Present a baseline for a smaller launch, triggers for adopting the full design, and one safe migration and rollback sequence.

## 45-minute evaluation
- Minutes 0–5: clarify scale, hottest event, fairness, and inventory and money invariants.
- Minutes 5–10: estimate browse peak, origin cold load, queue watchers and hot-event admission.
- Minutes 10–20: show client flows, APIs, storage access paths, ownership, and regional routing.
- Minutes 20–35: walk a high-contention hold, ambiguous capture, and one-region loss. Identify the first saturated resource, preserve the critical invariants, and show how traffic or latency changes.
- Minutes 35–45: defend a simpler alternative, state operational cost and risk, and give a specific rollout, rollback and test threshold.

| Dimension | Points | Full-credit evidence |
| --- | ---: | --- |
| Requirements and scope | 15 | Clear actors and non-goals, separate acceptance and completion, explicit error, freshness and failure contracts |
| Capacity and sensitivity | 15 | Units, hot-key and cold-cache checks, regional failover and backlog math, validation of the limiting assumption |
| API and authoritative data | 25 | Complete idempotency and state transitions, single ownership for seats, balanced append-only accounting, no capture or release on an ambiguous outcome |
| Distributed architecture and performance | 20 | Read/write path isolation, reasoned partition and quorum placement, event replay, admission fairness and bounded origin demand |
| Reliability, incident response and operation | 15 | Per-operation RPO/RTO, fenced failover, observable customer and invariant signals, recovery and rollback based on evidence |
| Communication and trade-offs | 10 | Baseline and threshold for change, at least one competing design judged on latency, correctness, cost and complexity |

SDE-1 practice target: 60 with a correct request path and inventory invariant. SDE-2 target: 75 with demonstrated capacity math, one failure trace, and safe retries. Senior target: 85 plus defensible allocation, reconciliation and failover. A double-sale, duplicate-capture path, or missing accounting invariant is a design stop regardless of score. Revise the shortest diagram or contract that exposes the issue, then rerun the scenario.

## Stretch challenges
- **Multi-section baskets:** Compare a coordinator and reservation saga with a single event owner. Explain what happens after partially acquired holds and how fairness changes.
- **Hospitality and media:** Add authenticated preview clips or a synchronized live presale feed. Estimate CDN bytes, signed access, stream fan-out and graceful degradation independently of checkout.
- **Event discovery:** Add a consented partner feed or crawl of public event listings with per-origin bounds, and a geospatial index for nearby venues. Keep derived entries from changing authoritative availability and purge stale referrals.
- **Ledger and chargeback:** Add seller payouts, disputes and a second provider. Specify journal accounts, settlement, duplicate callbacks, audit trails and how a provider migration avoids double charges.
- **Progress under a partition:** Compare escrowed regional seat inventory with a cross-region quorum. Define token transfer, stranded capacity, buyer choice and the precise fairness property you can still uphold.
- **Privacy and operations:** Add residency requirements and isolated tenant cells. Map stored data, key ownership, access auditing, delete policy and safe failover with jurisdiction constraints.

## Review the submitted design
Spot check the hot event under double demand and a simultaneous regional outage. Trace a buyer whose seat view is stale, who retries after receiving no payment response, and whose status stream reconnects with an old cursor. For each step write the state owner, allowed next state, user-visible response and metric.
    `,
    [
      [
        "A stale seat map shows an available seat claimed elsewhere. Which action is correct?",
        "Attempt the authoritative hold and return a conflict if it is unavailable",
        "Accept the reservation locally and merge after the sale",
        "Use cached availability to capture payment first",
        "Extend every stale listing indefinitely",
        "Browsing can be stale; exclusivity is decided only on a current authoritative claim.",
      ],
      [
        "A survivor has three eligible voters after one region is lost. What allows writes to resume?",
        "The surviving voters elect a current owner, validate state and fence the old epoch",
        "Lowering TTL alone grants current write authority",
        "The old isolated owner promises to forward duplicate orders",
        "A consumer sees any one pending event",
        "Safe failover requires current authority, state and fencing in addition to traffic steering.",
      ],
      [
        "The provider timed out after a capture call. What is the next business action?",
        "Keep the existing allocation pending and reconcile by the original operation ID",
        "Create a new capture with a different identity",
        "Sell the seats to another buyer immediately",
        "Mark capture definitively refused",
        "The processor may have captured successfully; pending reconciliation protects both monetary and inventory invariants.",
      ],
      [
        "What should a senior answer compare before introducing region-local escrowed inventory?",
        "Latency, stranded capacity, authority transfer and the changed fairness contract",
        "Only the number of regions on the diagram",
        "Whether catalog responses are in alphabetical order",
        "Only provider callback payload size",
        "Escrow trades wait and availability for partitioned inventory and more complex transfer and fairness behavior.",
      ],
      [
        "A design scores highly but permits duplicate capture. How should the rubric be applied?",
        "Treat it as a design stop, fix the transition, and rerun the failure trace",
        "Pass because the overall score offsets money errors",
        "Delete the ledger history to conceal the duplicate",
        "Raise the rate limit until the issue disappears",
        "Core safety invariants are mandatory independent of presentation and scale scores.",
      ],
    ],
  ),
} satisfies ModuleMaterial;
