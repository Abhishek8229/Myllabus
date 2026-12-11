import { study } from "./material.ts";
import type { ModuleMaterial } from "./material.ts";

export const storage = {
  "storage-models": study(
    "Select storage from access patterns, invariants, and cost rather than from a SQL-versus-NoSQL label.",
    [
      "Match relational, key-value, document, wide-column, search, and object stores to workloads.",
      "Define an authoritative record and a rebuildable read model.",
    ],
    `
## Start with the queries
For a marketplace, model Order(order_id, buyer_id, status, total_minor, currency) and OrderItem(order_id, item_id, quantity). Writes need a transaction and constraints, and operators need flexible joins. Start with a relational store. A key-value lookup works for get-by-session-ID at predictable latency. A document store can group fields read and updated together. Wide-column layouts favor partition-local ordered range scans; an inverted index serves text search; object storage handles large immutable bytes. A data model, partition layout and guarantees matter more than the label.

For GET /orders?buyer, index buyer and creation order. For faceted listing search, derive a separate index from durable change events with entity version and tombstones. A search response may be seconds old. Authorization and purchase use the system of record. If indexing falls behind, expose lag and rebuild from a snapshot plus the durable change log.

## Storage and operational cost
At 5 million events/day and 1 KB each, 90 days represents about 450 GB raw. Discuss retention and cold archiving before reaching for a second datastore. A secondary read model adds synchronization, failure modes and staffing cost. For a new store, use outbox or CDC, backfill and compare shadow reads, then switch under a feature flag, with measured lag and a rollback window.

## Drill
Draw a storage map for catalog search, binary images, and payments. For each store state the key, access path, consistency, owner, retention and restore test. Explain which part you would defer at 100× lower workload.
    `,
    [
      [
        "Which baseline suits order creation with cross-table constraints and flexible joins?",
        "A relational store with transactional writes",
        "An eventually consistent text index",
        "A CDN edge cache",
        "One object per individual column",
        "A relational store can enforce constraints on the order and its items within a transaction.",
      ],
      [
        "Where should listing images usually live?",
        "Object storage with CDN delivery",
        "A text search inverted index",
        "An idempotency table",
        "A queue with infinite retention",
        "Large immutable blobs fit object storage and cacheable delivery.",
      ],
      [
        "Which source decides whether a purchase is valid?",
        "The authoritative transaction store",
        "The search index last seen version",
        "The browser's local cache",
        "The load balancer health record",
        "Derived indexes can lag and are unsuitable as purchase authority.",
      ],
      [
        "What is 90 days at 5 million 1 KB events/day?",
        "About 450 GB raw",
        "About 45 GB raw",
        "About 4.5 TB raw",
        "About 15 GB raw",
        "Multiply 5 million × 1 KB × 90 days before replication or compression.",
      ],
      [
        "How can a lagging search index be rebuilt?",
        "From a consistent snapshot plus ordered changes beyond its offset",
        "From cached queries alone",
        "By republishing current headlines only",
        "By deleting the source of truth",
        "A snapshot establishes a base and the log restores subsequent changes, including deletions.",
      ],
    ],
  ),
  indexes: study(
    "Explain how index layout changes query cost, write amplification, and pagination behavior.",
    [
      "Choose a composite index that matches a real filter and sort order.",
      "Compare ordered, inverted, spatial, and LSM-oriented access paths.",
    ],
    `
## Derive the access path
For GET /orders?buyer, typical access is buyer_id equality followed by a descending range on created_at and order_id. An index on (buyer_id, created_at, order_id) can seek to that buyer's range and stream the requested order given compatible sort directions. Adding small response columns may enable an index-only read in engines that can verify visibility without visiting the table. Indexes consume storage and must be maintained on writes. An index on low-selectivity status alone can cost more than a scan.

B+ tree leaves support ranges and ordered iteration. A hash lookup can be appropriate for equality with no stable range ordering. A geospatial partition index narrows candidates; precise distance filtering still matters near cell boundaries. An inverted index maps terms to documents and supports ranking after candidate retrieval. LSM trees buffer writes and compact sorted runs; bloom filters help point lookups avoid reading files, at the cost of false positives and memory. Compare write, read and space amplification for the measured workload.

## Capacity and rollout
If a 12 GB table gains a 3 GB secondary index per replica, three copies add about 9 GB before temporary build space. Index key length, write frequency and update churn affect the cost. Compare scanned rows, pages and p99 at representative cardinalities, including the hottest buyer. Roll out index construction with resource bounds and monitor replica lag.

## Drill
Design indexes for order history, pending orders by expiry, and text search on product descriptions. Write one query each proposed index cannot serve efficiently, then trim redundant indexes.
    `,
    [
      [
        "Which composite key suits orders of one buyer sorted by creation time with a stable tie-breaker?",
        "(buyer_id, created_at, order_id)",
        "(created_at, status, currency)",
        "(order_id, buyer_id, status)",
        "(status, order_id, created_at)",
        "Put the equality prefix first, then the ordered range and unique tie-breaker.",
      ],
      [
        "Which index layout naturally supports an ordered range scan?",
        "B+ tree",
        "Hash table alone",
        "A cache TTL table",
        "A message retention policy",
        "Ordered B+ tree leaves allow a seek followed by sequential traversal of a range.",
      ],
      [
        "What must follow a coarse geospatial cell lookup?",
        "Exact distance or shape filtering",
        "Record deletion",
        "A consensus round for each candidate",
        "Sorting each key by text relevance only",
        "Cell-based lookup includes nearby candidates that may lie outside the exact search area.",
      ],
      [
        "What trade-off does an LSM tree introduce?",
        "Compaction and possible read or space amplification in exchange for buffered writes",
        "A guarantee of zero disk writes",
        "Only point lookups and permanent loss of ordering",
        "No space overhead even while rewriting files",
        "Sorted runs and compaction make writes efficient while imposing background and amplification costs.",
      ],
      [
        "What space do three 3 GB index copies add?",
        "About 9 GB before build overhead",
        "About 3 GB total",
        "About 36 GB total",
        "About 1 GB total",
        "Each storage copy needs its own index bytes, so three copies total approximately 9 GB.",
      ],
    ],
  ),
  "pagination-qa": study(
    "Use a community Q&A on seek pagination to design a stable cursor for a changing collection.",
    [
      "Compare offset and keyset pagination using a deterministic sort.",
      "Specify cursor contents and consistency limits for concurrent inserts and edits.",
    ],
    `
## Evaluate the Q&A
Open the most recent revision's source to read the high-voted seek answer. Compare its boundary predicate with offset pagination. Translate it into a GET /orders request with an opaque continuation cursor and a limit of 50. Sort by (created_at, order_id) descending. The continuation predicate is lexicographically less than the final tuple from the previous page, scoped to the same buyer and filters. Sign or validate a cursor binding the tuple, sort version, and filter scope. Clamp page size and authorize every call.

Offset supports jumping to a page, but deep offsets may walk and discard earlier rows. Concurrent insertions ahead of the next offset can repeat already seen items. Keyset avoids the same displacement because it starts after a key. Edits to the ordering columns can still move a record across the cut. Use immutable ordering fields or a snapshot when repeatable results matter. A first-page high-water mark can exclude later inserts if the key is monotonic for the scope; it cannot generally freeze deletes or status changes.

## Interview experiment
List ten items with two tied timestamps. Fetch three rows, insert a newer item and delete an unseen item, then trace both schemes. Compare the query plans at 100 rows and one million prior rows. Discuss why an exact count can dominate work and why a cursor can still be valid when its original row was deleted.
    `,
    [
      [
        "What should a cursor include for deterministic continuation?",
        "The last sort tuple with a unique tie-breaker",
        "Only the page number",
        "Only the current row count",
        "Only the authenticated user's ID",
        "The last tuple gives a deterministic positional boundary even when timestamps tie.",
      ],
      [
        "What can a fresh insert before an offset boundary do?",
        "Shift positions and repeat an already seen row",
        "Always invalidate the index",
        "Freeze the result set",
        "Guarantee exactly one full-page skip",
        "Offset operates on current positions, which move when earlier rows change.",
      ],
      [
        "An item changes its sort key during pagination. What remains possible with keyset alone?",
        "The item can be skipped or appear again",
        "The cursor enforces a durable snapshot",
        "The update waits until paging completes",
        "The database refuses the update",
        "Moving records can cross a cursor boundary; immutable sorting or a snapshot addresses that requirement.",
      ],
      [
        "Which capability favors offset when the data is small or static?",
        "Jump directly to a numbered page",
        "Cheap scanning of an arbitrary deep page",
        "Exactly-once traversal while rows move",
        "Consistent ordering without a sort key",
        "A page number converts to an offset without first traversing successive cursors.",
      ],
      [
        "Why bind the cursor to its filters?",
        "To prevent continuation under incompatible query semantics",
        "To retain every prior response body",
        "To avoid using indexes",
        "To allow anonymous ownership bypass",
        "A cursor ties to the query that produced it, and every continuation still needs authorization.",
      ],
    ],
  ),
  transactions: study(
    "Map ACID and isolation choices to concrete anomalies, retries, and a reservation invariant.",
    [
      "Distinguish atomicity, isolation, durability, and application constraints.",
      "Prevent lost updates and write skew with suitable schema or isolation.",
    ],
    `
## Translate ACID into a trace
A purchase moves a seat to sold and inserts the order in one transaction. Atomicity means both commit or both roll back. Durability describes the acknowledged commit under the storage system's documented failure model. Database consistency refers to preserved constraints and business rules encoded correctly. Isolation governs what concurrent operations can observe; CAP consistency is a separate concept.

Read committed commonly gives each statement a fresh committed view. Snapshot isolation gives a stable transaction snapshot with write-conflict checks, but disjoint row changes can violate a shared predicate. Example: two doctors each see the other on duty and remove themselves by updating distinct rows. Serializable isolation prevents this history from committing as if both first read an unchanged state. It can abort transactions; retry the complete unit with a bounded budget and stable idempotency key. Exact guarantees vary by engine and isolation implementation.

## Design a seat claim
Model Seat(event_id, seat_id, state, version). Update only if state is available and version matches, or lock the authoritative seat row and recheck. Enforce uniqueness for the confirmed sale. Do not hold a database lock over a payment-provider call. Commit a hold and reconcile external authorization in a separate state machine. At high contention, compare optimistic retries with a bounded wait queue or a short lock; measure conflicting writes and wasted work.

## Drill
Show two transactions attempting the same seat, then show two transactions touching distinct rows under a shared invariant. Explain why a single-row compare-and-swap fixes the first race while the second may need a shared guard row or serializable enforcement.
    `,
    [
      [
        "What guarantees an order insert and seat update commit together?",
        "Atomicity of the transaction",
        "DNS TTL",
        "Leaderless read repair",
        "Read-only indexing",
        "Atomicity groups related writes so the whole unit succeeds or is rolled back.",
      ],
      [
        "What can occur under snapshot isolation when writers update separate rows under a shared predicate?",
        "Write skew",
        "Only dirty reads",
        "Automatic TLS rotation",
        "Guaranteed serialized execution",
        "Each writer may read a valid snapshot and then commit separate changes that jointly violate the predicate.",
      ],
      [
        "How should a serialization abort be handled?",
        "Retry the entire transaction with bounds and stable intent identity",
        "Replay only the last write after discarding earlier reads",
        "Retry forever while retaining locks",
        "Acknowledge failure as success",
        "The reads and writes must be evaluated together again using a fresh transaction.",
      ],
      [
        "Where should an external payment call occur?",
        "Outside the inventory database transaction",
        "While holding every seat row lock",
        "Before recording any stable operation ID",
        "Inside a database trigger retry loop",
        "A network call has an unpredictable deadline and outcome; use a durable hold and an explicit state transition.",
      ],
      [
        "What enforces that two buyers cannot confirm the same seat?",
        "An authoritative conditional transition backed by uniqueness",
        "Reading an available bit from the CDN",
        "A random retry delay alone",
        "Caching the first customer's browser response",
        "A storage-level guard handles races even when the read path is stale.",
      ],
    ],
  ),
  caching: study(
    "Design cache-aside and write policies with clear freshness, consistency, and cold-start bounds.",
    [
      "Quantify origin load under hit-rate changes and cache failure.",
      "Trace fill, invalidation, races, and negative caching.",
    ],
    `
## Separate the read and write paths
For GET /items/{id}, cache-aside reads the cache, fetches origin on a miss, then stores a versioned value with a TTL. The writer commits the database first and records an invalidation or version event. A concurrent miss could read the old value, race invalidation and refill stale data. A monotonic version fence can reject old fills; where occasional staleness is allowed, use a bounded TTL and measure stale age. A short negative TTL reduces repeated lookups for missing IDs. An authorization failure should never become a shared negative result for other users.

Write-through updates the cache on the write path, improving freshness at the cost of synchronous dependency or coordination. Write-behind accepts a cache update and persists later, which needs durable queuing and recovery if acknowledged data must survive failures. Process-local caches are fast but duplicate memory and require local staleness policy. A shared cache centralizes misses and adds network and availability dependencies.

## Size for miss traffic
At 40,000 reads/s with 97% hits, origin sees about 1,200 reads/s. A flush drives potential demand to 40,000/s. Coalesce identical misses, bound origin concurrency, jitter TTLs and spread prewarming. When allowed, serve stale during origin failure. If 2 million entries average 1.2 KB including metadata, the working set needs about 2.4 GB per full copy before system headroom and allocator effects.

## Drill
Trace a cache miss racing an update. Show which version each layer stores, then propose a measurable freshness SLO. Test negative cache creation and a burst of cold reads, and explain which writes bypass cached state.
    `,
    [
      [
        "What is steady origin demand for 40,000 reads/s at 97% hits?",
        "About 1,200 reads/s",
        "About 38,800 reads/s",
        "About 400 reads/s",
        "About 4,000 reads/s",
        "Origin demand is incoming reads times the three-percent miss fraction.",
      ],
      [
        "What stops an older cache fill after a new version is known?",
        "A monotonic version check or fence",
        "A longer shared lifetime alone",
        "A larger DNS cache",
        "Writing stale data twice",
        "A version fence rejects writes older than the already observed invalidation or value.",
      ],
      [
        "What improves availability during a popular key expiry?",
        "Coalesce misses and limit origin concurrency",
        "Launch a retry for each miss",
        "Refresh all cache keys simultaneously",
        "Disable the upstream deadline",
        "Single-flight reduces repeated fills while admission limits protect origin capacity.",
      ],
      [
        "What does durable write-behind require before acknowledging important data?",
        "A durable queue or log with a recovery plan",
        "A local value with no persistence",
        "Only a short TTL",
        "Only a second load balancer",
        "If data is acknowledged before reaching the final store, a durable intermediate state must survive failures.",
      ],
      [
        "What is the base memory for 2 million 1.2 KB entries?",
        "About 2.4 GB per full copy",
        "About 0.24 GB per full copy",
        "About 24 GB per full copy",
        "About 1.2 MB per full copy",
        "Multiply the effective entry footprint by the number of retained entries, then add operational headroom.",
      ],
    ],
  ),
  eviction: study(
    "Choose eviction and admission rules for recency, frequency, bursty scans and uneven cache pressure.",
    [
      "Distinguish freshness expiration, memory eviction, and admission.",
      "Diagnose scan pollution and hot partitions using production measurements.",
    ],
    `
## Three different decisions
TTL determines when a value is too old to use. Eviction decides which stored item to discard under memory pressure. Admission decides whether a newly read item is worth caching at all. LRU favors recently accessed items and adapts when the working set changes. LFU favors frequently accessed items and commonly needs aging so old popularity can diminish. FIFO is simple but ignores repeated access. Approximate policies can lower metadata contention.

A one-off scan of one million records can evict the whole working set of a 100,000-entry LRU. Give bulk reads a bypass, use an admission policy that needs repeated access, or isolate workloads into two memory pools. A single hot key still hits one shard regardless of the overall hit ratio. Use process-local read copies where staleness permits, request coalescing on misses, or explicit replication of hot read keys.

## Experiment
Replay a workload with a 20,000-key steady set, a 100,000-entry capacity, a large scan, and an hourly hot-set shift. Compare p99, hit rate by request class, evictions/s, misses/s, memory fragmentation, origin load, and one hot shard's utilization. Defend LFU with aging or a probationary admission policy against simple LRU. State how you will roll back and avoid evaluating with a cold-cache bias.
    `,
    [
      [
        "What is the purpose of TTL?",
        "Bound the age of a cached value under its freshness policy",
        "Select the least frequently used key under pressure",
        "Set the database leader epoch",
        "Stop every one-off scan from reaching storage",
        "TTL represents expiration, while memory eviction can discard an entry before its TTL.",
      ],
      [
        "Why is a large one-time scan harmful to plain LRU?",
        "Recent scan keys can displace frequently reused entries",
        "Every scan key has a higher historical frequency",
        "LRU prevents all new keys from being admitted",
        "All scanner keys automatically bypass the cache",
        "One-off recent items can crowd out the real working set in a recency-only policy.",
      ],
      [
        "Why age LFU counts?",
        "Let the cache adapt when popularity shifts",
        "Make expiration unnecessary for mutable data",
        "Prevent transport retransmission",
        "Guarantee no cold misses",
        "Aging lets past popularity fade so new recurring keys can compete.",
      ],
      [
        "What first reveals isolated hot-shard pressure?",
        "Per-shard utilization and latency",
        "Global average hit rate alone",
        "Total number of cache namespaces",
        "Total days of database retention",
        "Global aggregates can hide one shard's concentrated load.",
      ],
      [
        "Which policy reduces pollution by one-time keys?",
        "Require evidence of repeated access before admitting them",
        "Double every TTL",
        "Cache all misses immediately",
        "Randomize database primary keys on reads",
        "Admission filters can reserve memory for keys likely to be reused.",
      ],
    ],
  ),
} satisfies ModuleMaterial;
