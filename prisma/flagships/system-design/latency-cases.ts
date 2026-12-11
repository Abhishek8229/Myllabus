import { study } from "./material.ts";
import type { ModuleMaterial } from "./material.ts";

export const latencyCases = {
  shortener: study(
    "Design Bitly-style short links from alias allocation through cached redirects and abuse controls.",
    [
      "Size a read-heavy redirect service and choose an alias strategy.",
      "Explain caching, link updates, deletions, and analytics delivery under failure.",
    ],
    `
## Scope and scale
Create a short link, redirect by alias, and allow owners to expire or disable it. Require p99 redirect below 100 ms in a warm region, 99.95% redirect availability, and a fast takedown path. Exclude custom domains and real-time analytics in the baseline. At 1 million creates/day and 100 redirects per create, average writes are about 12/s and average reads about 1,157/s. With a 5× peak, expect about 5,800 redirects/s. At 500 bytes/link, one year is about 183 GB raw before replicas.

## Contracts, storage and path
POST /links accepts a destination, optional expiration and idempotency key; normally return 201 with the code. GET /{alias} returns a redirect or a documented not-found/expired result. Store Link(alias primary key, owner, target, status, expires_at, version). Use a random Base62 code and conditional insert, backed by an independent collision retry budget. Seven Base62 characters provide about 3.52 trillion possible codes; uniqueness still needs enforcement. A seeded numeric sequence is simpler but is enumerable and can reveal activity. Use longer identifiers or explicit access control when the short link is intended to be confidential.

Edge → Redirect API → cache-aside → alias shard. Cache by alias and version when possible; use short TTLs, invalidation and a revocation path for harmful links. A 302/307 with explicit cache policy makes mutable redirects easier to change than a heavily cached 301/308. At 95% hits, peak origin reads are about 290/s in steady state. For popular links, coalesce misses and serve from edge if freshness permits. Emit click events asynchronously; sample or buffer analytics independently of redirect success.

## Interview drill
Draw create and redirect, then trace two clients choosing the same code and a revocation racing a stale edge fill. Estimate the mitigation delay from propagation plus cache policy. Explain how to handle a write-region outage and whether an existing short link can still redirect.
    `,
    [
      [
        "What is the approximate peak redirect rate at 100 million/day and a 5× peak?",
        "About 5,800 requests/s",
        "About 580 requests/s",
        "About 58 requests/s",
        "About 58,000 requests/s",
        "100 million divided by 86,400, multiplied by five, is about 5,800 redirects/s.",
      ],
      [
        "How do random aliases maintain uniqueness?",
        "Conditional insert under a unique key and bounded retry on collision",
        "Assume seven characters make collisions impossible",
        "Overwrite the existing destination",
        "Cache the alias before all checks",
        "A conditional unique insert resolves concurrent attempts safely regardless of collision probability.",
      ],
      [
        "With peak 5,800/s and 95% cache hits, what reaches origin?",
        "About 290 reads/s",
        "About 2,900 reads/s",
        "About 5,510 reads/s",
        "About 58 reads/s",
        "The miss fraction is five percent, so origin sees about 290 reads/s under steady conditions.",
      ],
      [
        "Which response is generally easier to revise for a mutable destination?",
        "A temporary redirect with an explicit cache policy",
        "A permanent redirect with a very long cache lifetime",
        "A permanent redirect followed by an unrelated log entry",
        "A 200 with no navigation information",
        "A temporary redirect and controlled freshness reduce the persistence of old targets.",
      ],
      [
        "Where should best-effort click analytics run?",
        "An asynchronous path outside redirect success",
        "A synchronous full-history scan before each redirect",
        "Only inside the alias uniqueness transaction",
        "The caller's DNS resolver",
        "Separating analytics prevents a slow collector from delaying or failing redirects.",
      ],
    ],
  ),
  "limiter-design": study(
    "Design multi-tenant throttling with a clear global quota, bounded overshoot, and failure policy.",
    [
      "Choose a decision path for gateway and business-operation limits.",
      "Quantify the consistency and latency trade-offs of regional leases.",
    ],
    `
## Scope and scale
Limit by tenant, user, route and weighted operation cost. Support dynamic policy and return stable retry hints. Target p99 gate time under 10 ms for regional admissions and make any overshoot explicit. Assume 120,000 peak requests/s across six regions. With even spread the gate sees 20,000 decisions/s per region, but one large tenant can receive a burst in several regions. A global quorum round trip per call would violate the local latency target.

## Contracts and architecture
At the gateway, express CheckAndConsume(tenant, policy_version, resource, units, intent_id) returning allow, remaining estimate, retry_at and policy epoch. Store Policy(scope, rate, burst, cost_class, effective_at, version). The quota owner atomically decrements granted allowance. Cache compiled policy at the gateways but make epoch migration and emergency limits explicit. Add backend concurrency limits separately. If a caller retries the enforcement request itself, handle duplicate intent accounting according to the operation contract and deduplication window.

For strict financial caps, use centralized reservation or preallocate disjoint tokens from the authoritative pool; deny when leases are exhausted. For a soft abuse limit, local token buckets admit more with lower latency, and independent capacity may overshoot. Suppose six regions each hold 100 unexpired tokens. If the allocator incorrectly reissues all outstanding tokens while the old leases remain valid, as many as 600 extra requests could be allowed. Track lease expiry and fence epochs before reissue, or treat the outstanding tokens as spent until expiry. A hot tenant can use fine-grained disjoint grants; measure stranded allowance and rebalancing.

## Failure drill
Partition one region, move its traffic, then show how its existing leases are drained or invalidated. Compare fail-open, fail-closed, and a small degraded allowance for safe reads. Sketch policy propagation checks, a shadow rollout, and tests at a window boundary and during a region loss.
    `,
    [
      [
        "Why avoid one WAN quorum call per decision for the stated service?",
        "WAN coordination can exceed the 10 ms regional gate budget",
        "A global call guarantees the gateway has no traffic",
        "WAN writes eliminate every tenant and user ID",
        "The QPS becomes exactly zero",
        "Fast local decisions can use explicitly budgeted authority rather than synchronously contacting another region each time.",
      ],
      [
        "What is the duplicate allowance if six outstanding grants of 100 are all reissued unsafely?",
        "Up to 600 extra units",
        "Up to 100 total",
        "Up to 20,000 total",
        "Exactly zero if the clock ticks once",
        "Each still-valid grant could be spent in parallel with its replacement.",
      ],
      [
        "What supports a strict global spending cap without a WAN call on every request?",
        "Authoritative disjoint preallocated grants",
        "Identical full-size local quotas in every region",
        "Blind retries at every gateway",
        "Trust all clients to count their own tokens",
        "Disjoint escrowed grants bound global spend when issuance and expiry are correctly managed.",
      ],
      [
        "What should an atomic Consume operation include for weighted routes?",
        "The appropriate number of units for the operation",
        "The DNS answer count",
        "An arbitrary amount regardless of policy",
        "The browser's viewport dimensions",
        "Weighted unit cost prevents expensive operations from consuming the same budget as cheap ones.",
      ],
      [
        "What should be measured before enforcing a changed policy?",
        "Shadow decisions, expected blocks and backend effect",
        "Only login page response size",
        "Only the number of regional domains",
        "Export file length",
        "Shadow mode exposes unexpected rejection and capacity effects before policy enforcement.",
      ],
    ],
  ),
  "cache-design": study(
    "Design a sharded cache service with predictable miss behavior and safe recovery.",
    [
      "Size memory with replicas, skew and headroom.",
      "Specify cache semantics through partition changes and invalidation races.",
    ],
    `
## Scope and scale
Expose Get, Put and Delete plus bounded multi-get over an authoritative backing store. Clients tolerate a miss, and a public object can be up to 30 seconds stale. Require p99 hit latency below 5 ms within a region. Assume 4 million live keys at 2 KB/key including overhead, about 8 GB for primary data, and 100,000 peak gets/s. With a replica per shard, working bytes reach about 16 GB before reserve. At 97% hits, origin still sees 3,000 requests/s and must survive or shed traffic in cold recovery.

## State and critical path
Store Entry(namespace, key, value, version, expires_at) with bounded entry size. Route through a versioned shard map or a ring with logical partitions. Each partition owns a memory budget and admission/eviction policy. Clients group multi-get by shard and cap total requests. Put with a version prevents a fill from overwriting a newer value. Invalidate after durable origin updates and protect the operation with compare-by-version. Offer misses or slightly stale public data during failure, depending on the caller's contract. Keep authorization and balance decisions on the authoritative path.

## Failure, demand, and migration
For a hot key, use edge or local replication, coalesced fills, and jittered expiration. Replicating every read cache write synchronously increases p99; asynchronous replicas are acceptable where a failover can miss or observe bounded staleness. Across 8 equal shards averaging 12,500 reads/s, one key drawing 30,000/s still needs a dedicated mitigation. Move small partitions under throttled copy or warm the destination, switch the routing version, and make old writers lose authority or use lower-priority versions. Run churn and shard-loss tests against a protected origin.

## Drill
Walk an update during rebalancing and a hot-key expiry while a replica is unavailable. Compare cache-aside with write-through, and explain whether the service should respond with a miss, stale value, or overload error.
    `,
    [
      [
        "What memory do one primary and one replica need for 4 million 2 KB entries?",
        "About 16 GB before reserve",
        "About 8 GB total",
        "About 32 GB raw for two copies",
        "About 2 GB total",
        "The primary set is about 8 GB, and one additional copy doubles its footprint.",
      ],
      [
        "What is origin demand at 100,000 gets/s and 97% hits?",
        "About 3,000 requests/s",
        "About 97,000 requests/s",
        "About 300 requests/s",
        "About 30,000 requests/s",
        "Three percent of the peak reads miss the cache.",
      ],
      [
        "What should a multi-get implementation avoid?",
        "Unbounded shard fan-out per request",
        "Grouping reads by shard",
        "A consistent limit on requested keys",
        "Recording partial failures",
        "Grouped and bounded fan-out keeps one large request from overloading the whole cache fleet.",
      ],
      [
        "How should the design handle a single 30,000 reads/s key?",
        "Coalesce fills and selectively replicate or serve it locally where safe",
        "Assume uniform hashing distributes one key's requests by itself",
        "Raise TTL for every key without testing",
        "Add unrelated partitions and keep all reads on one owner",
        "Placement balances key counts, so hot reads need their own load-distribution strategy.",
      ],
      [
        "What protects newer entries during route migration?",
        "Map epochs and version checks on fills",
        "Randomly overwrite old and new copies",
        "Retain old routing indefinitely without a fence",
        "Remove expiration for all values",
        "Routing epochs choose the intended owner and versions prevent stale fills from trumping newer data.",
      ],
    ],
  ),
  chat: study(
    "Design durable real-time chat with offline sync, multi-device delivery and per-conversation ordering.",
    [
      "Separate persistent connections from message durability and history reads.",
      "Reason about duplicate delivery, ordering, reconnect storms and large groups.",
    ],
    `
## Scope and estimates
Support one-to-one and group messages, offline history, and delivery/read receipts. Aim for p99 online delivery under 500 ms within a region and no acknowledged message loss under a single server failure. End-to-end encryption changes key distribution and server search; keep message bodies opaque to the server where required. At 5 million daily users sending 20 messages each, average send rate is about 1,160/s and a 10× peak about 11,600/s. Size persistent sockets separately: one million live connections at 25,000/node need 40 nodes before failure reserve.

## API and storage
Send over a WebSocket or POST /conversations/{id}/messages with client_message_id and encrypted body or attachment reference. Acknowledge after the DurableMessage(conversation_id, sequence, message_id, sender, envelope) append meets the contract. Assign a monotonically increasing sequence within a conversation and deduplicate (sender, client_message_id). Use GET /conversations/{id}/messages?after=sequence for reconnect. Model DeviceReceipt(conversation_id, device_id, last_delivered, last_read) as monotonic positions where the product supports contiguous reads. Validate membership before history access and before forwarding.

Gateway → message service → conversation shard → log/outbox → delivery fan-out → online socket or offline notification. Presence is soft state; a durable mailbox or sequence-based history is the recovery route. Group fan-out can stage online delivery and leave offline devices to pull. A single room's ordering requirement limits sharding; for very large rooms, consider subdividing delivery or relaxing global order while keeping the durable append separate.

## Drill
A message commits, its acknowledgment is lost, the recipient switches regions, and the sender retries. Trace replay, duplicate suppression and the recipient cursor. Then add regional failover, backpressure on slow devices, and jittered reconnects that do not exhaust the authentication or history tier.
    `,
    [
      [
        "Which boundary is safe for acknowledging a durable send?",
        "After the conversation append meets its persistence contract",
        "When the sender first opens a socket",
        "When the recipient becomes online",
        "When a push notification is scheduled without storing the message",
        "A durable acknowledgment follows persistence; online fan-out can be retried separately.",
      ],
      [
        "How many nodes initially for one million live sockets at 25,000 each?",
        "40 before reserve",
        "25 before reserve",
        "400 before reserve",
        "4 before reserve",
        "Connection count divided by per-node capacity gives 40 nodes before failover allowance.",
      ],
      [
        "What preserves a conversation's visible order?",
        "An authoritative conversation sequence",
        "A sort by local device clocks alone",
        "Arrival at a push provider",
        "A global index on message body text",
        "Conversation-local sequence provides a stable history ordering even when delivery is out of order.",
      ],
      [
        "How does the server identify a retried send?",
        "The same scoped client_message_id",
        "Its current WebSocket IP alone",
        "A new anonymous identity",
        "The client's latest receipt position only",
        "A scoped stable sender intent ID allows safe deduplication after an ambiguous acknowledgment.",
      ],
      [
        "How should an offline client fill a history gap?",
        "Fetch from its last confirmed sequence",
        "Assume presence is the source of truth",
        "Read an unrelated group history",
        "Request only the last notification payload",
        "A durable sequence cursor recovers missed events without depending on transient presence or push delivery.",
      ],
    ],
  ),
  feed: study(
    "Design a social home timeline that adapts to follower skew and enforces visibility changes.",
    [
      "Compare push fan-out, pull on read and hybrid timelines.",
      "Specify cursor, ranking and deletion behavior under concurrent updates.",
    ],
    `
## Scope and estimates
Users post, follow and read a chronological feed; ranking is an extension. Target p99 first-page reads below 200 ms with fresh posts appearing within seconds. At 2 million posts/day, average posting is about 23/s. If each reaches 200 followers, naive push creates 400 million entries/day, about 4,630/s on average before peak and skew. A user with 10 million followers dominates a fan-out pipeline even if the average writer is small.

## Contracts and data paths
POST /posts stores Post(author_id, post_id, created_at, visibility, version) and publishes a durable change. GET /feed?after uses a stable (score_or_time, post_id) tie-breaker; for changing scores freeze a ranking generation or accept movement and dedupe. Store Follow(follower_id, author_id) and materialized Inbox(viewer_id, sort_key, post_id, post_version). Hydrate cached post references and check current access policy. For read-mostly users and ordinary authors, asynchronously materialize recent inbox entries. Pull celebrity posts and merge at read time. Inactive-user fan-out can be skipped and rebuilt when users return.

## Failure and privacy
Deduplicate inbox writes by viewer and post. On a privacy change publish a tombstone and enforce a current visibility check at hydration; if authority is unavailable for private content, omit it. Rank or filter over a bounded candidate set; cap both fan-out and per-read fan-in. A celebrity spike shifts cost from writes to reads and may require short-lived merge caches. Track oldest unprocessed event, feed staleness, dropped items and high-follower work separately.

## Drill
Compare push, pull and hybrid with a celebrity who posts during a queue outage. Show pagination under concurrent inserts and a delete between pages. State the trigger for migrating an author to pull and how to backfill or reconcile prior inbox entries.
    `,
    [
      [
        "How many naive timeline entries/day are created at 2 million posts and 200 followers each?",
        "400 million",
        "40 million",
        "4 billion",
        "2 million",
        "Each post creates one entry for each follower, so 2 million × 200 is 400 million.",
      ],
      [
        "Why read-merge high-follower authors?",
        "Avoid writing millions of inbox rows for each celebrity post",
        "Eliminate every read cost",
        "Make all feeds globally serializable",
        "Never check post visibility",
        "Hybrid fan-out trades some read merge work for a bounded write burst.",
      ],
      [
        "What keeps mutable ranked pagination more stable?",
        "A ranking generation plus a unique cursor tie-breaker",
        "A fresh arbitrary order for every page",
        "An unbounded page size",
        "Sorting by arrival at the gateway only",
        "A generation preserves a ranking context and the tie-breaker defines an unambiguous continuation.",
      ],
      [
        "How should a stale inbox entry be handled after privacy changes?",
        "Recheck authorization at hydration and omit unauthorized content",
        "Return the cached body until it naturally expires",
        "Force the author to delete their account",
        "Skip tombstones for popular posts",
        "Derived references can lag, so the read path still needs a current visibility decision.",
      ],
      [
        "What measures delayed push fan-out directly?",
        "Oldest unprocessed event age by workload class",
        "Total bucket storage alone",
        "The number of DNS records",
        "Follower count of one arbitrary user",
        "Work age shows freshness risk even when queue length varies with the workload mix.",
      ],
    ],
  ),
  notify: study(
    "Build asynchronous multi-channel delivery with consent, provider limits, and attempt reconciliation.",
    [
      "Model a notification intent and channel-specific delivery state.",
      "Diagnose backlog, duplicates, and out-of-order callbacks.",
    ],
    `
## Scope and scale
Support transactional and marketing push, email and text, with preferences, quiet hours and delivery status. Target p99 acceptance under 150 ms and 99% of transactional intents submitted to the channel provider within 60 seconds under normal service. Provider acceptance is separate from device delivery. At 10 million notifications/day, average is about 116/s; a 20× peak is about 2,315/s. If a provider permits 1,000/s, cap that channel and plan backlog or alternate delivery under explicit preferences.

## API and persistent state
POST /notification-intents receives a business intent ID, recipient, event type, channel policy and template version. Store Intent(intent_id, recipient, classification, template_version, state) and Delivery(intent_id, channel, provider_attempt_id, next_attempt, status, version). Use an outbox for acceptance and durable scheduling. Recheck preferences at send time, distinguish transactional policy from promotional consent, and avoid exposing message content in logs. Defer messages outside quiet hours according to recipient timezone and product policy.

Place channel and priority queues behind schedulers with provider-specific rate and concurrency limits. Workers claim with leases, send using provider idempotency when available, and process verified callbacks with replay and out-of-order tolerance. Define sent precisely and record accepted, delivered, bounced and unknown separately. After a timed-out send, query provider state or use reconciliation. An alternate channel may duplicate a user-visible message. Use one when urgency and preferences justify the risk.

## Drill
Give transactional events reserved capacity so a marketing blast cannot starve them. Trace opt-out after enqueue, provider timeout after send, and duplicate callbacks. If 600,000 messages are queued and there is 500/s spare throughput, estimate 20 minutes to drain and decide whether some messages expire first.
    `,
    [
      [
        "What evidence supports accepted status immediately after POST?",
        "Durable persistence of the intent and delivery work",
        "Every handset has seen it",
        "Any provider published a success event",
        "An email is already read by the user",
        "A durable accepted response confirms system custody while downstream delivery remains pending.",
      ],
      [
        "When should preferences be checked for a delayed notification?",
        "Again at dispatch",
        "Only before the account exists",
        "Only after a delivery receipt",
        "Only once at template publication",
        "Consent can change while work is queued, so the sending decision needs current policy.",
      ],
      [
        "How do you prevent marketing traffic from starving critical deliveries?",
        "Reserve capacity and isolate priority queues",
        "Put all messages in one unlimited queue",
        "Retry marketing forever without limits",
        "Send all messages through one unbounded thread",
        "Priority and provider-capacity isolation preserve the urgent workload under floods.",
      ],
      [
        "How long will 600,000 messages take at 500/s spare capacity?",
        "About 20 minutes",
        "About 2 minutes",
        "About 10 seconds",
        "About 200 minutes",
        "Backlog divided by spare throughput gives 1,200 seconds.",
      ],
      [
        "How should duplicate or reordered callbacks affect delivery state?",
        "Deduplicate and permit only legal forward or corrective transitions",
        "Overwrite the status with every arriving callback",
        "Always create an unrelated delivery",
        "Erase all previous attempt records",
        "Provider callbacks can repeat or arrive late, so recorded attempts and transitions need versioned reconciliation.",
      ],
    ],
  ),
} satisfies ModuleMaterial;
