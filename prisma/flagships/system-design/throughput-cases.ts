import { study } from "./material.ts";
import type { ModuleMaterial } from "./material.ts";

export const throughputCases = {
  streaming: study(
    "Design a video upload and global playback service around object storage, transcoding, and edge delivery.",
    [
      "Estimate delivery bandwidth and distinguish it from uploads and storage.",
      "Walk resumable upload, multi-rendition processing, and adaptive playback.",
    ],
    `
## Scope and scale
Creators upload and publish on-demand video. Viewers start playback, seek and select quality automatically. Target p95 startup under two seconds and low rebuffer ratio, with processing time tracked separately. Exclude live streaming initially. At 200,000 uploads/day and 200 MB/upload, intake is about 40 TB/day. With 500,000 concurrent viewers averaging 3 Mb/s, playback demand is about 1.5 Tb/s. A 97% CDN byte hit ratio would leave about 45 Gb/s to origin tiers before shield and fill effects.

## Contracts and state
POST /uploads returns a multipart upload session and scoped object permissions. POST /uploads/{id}/complete verifies owner, size and integrity and moves Video(video_id, owner, state, source_object, publish_version) to processing. Workers consume a durable transcode plan, generate segments and renditions keyed by video and version, and publish the manifest only after required outputs are ready. Resume partial uploads by persisted part identity. Render content from protected object storage, with public catalog metadata in an indexed store and private entitlements checked at playback.

Viewer → playback service → authorized manifest → CDN → region shield → object origin. Versioned segments support long cache lifetime. Adaptive bitrate trades visual quality for startup and rebuffer resilience; short segments improve switching and seek granularity but increase request overhead. Use a signed, scoped access policy and expiry and keep mutable manifests separate from immutable segments.

## Drill
A viral video saturates an origin and one rendition is corrupt. Plan an immutable manifest rollover, selective prewarming and safe fallback to a lower available quality. Compare reactive CDN caching, proactive regional replication and extra transcode renditions using measured byte hits, startup, rebuffer and cost per watched hour.
    `,
    [
      [
        "What is aggregate playback egress for 500,000 viewers at 3 Mb/s?",
        "About 1.5 Tb/s",
        "About 150 Gb/s",
        "About 1.5 Gb/s",
        "About 500 Tb/s",
        "Multiply concurrent viewers by average selected bitrate.",
      ],
      [
        "At 97% byte hits, how much of 1.5 Tb/s remains for origin tiers under the simple model?",
        "About 45 Gb/s",
        "About 450 Gb/s",
        "About 1.45 Tb/s",
        "About 4.5 Gb/s",
        "Three percent of 1,500 Gb/s is 45 Gb/s before fill and shield effects.",
      ],
      [
        "When should a new video manifest become available?",
        "After the required rendition outputs are durably present",
        "Before the uploader sends all parts",
        "After one viewer reaches the CDN",
        "Exactly when a processing message first enters the queue",
        "Publishing only valid assembled outputs protects playback from missing segments.",
      ],
      [
        "What does adaptive bitrate do when a viewer's throughput falls?",
        "Select a lower sustainable rendition",
        "Require every viewer to use the highest rendition",
        "Force a new upload",
        "Send uncompressed source segments",
        "Adaptive clients shift quality to preserve continuous delivery under changing bandwidth.",
      ],
      [
        "What is a trade-off of shorter segments?",
        "Faster adaptation and finer seeks at the cost of more requests",
        "Less frequent adaptation and no cache needed",
        "Fewer requests regardless of video duration",
        "Guaranteed zero startup latency",
        "More segment boundaries improve switching granularity while increasing request and manifest overhead.",
      ],
    ],
  ),
  rides: study(
    "Design ride matching with a geospatial candidate path and authoritative assignment transitions.",
    [
      "Size location ingestion and bound the impact of hot geographic cells.",
      "Separate approximate candidate search from exclusive driver assignment.",
    ],
    `
## Scope and estimates
Ingest online driver positions, accept pickup requests, match a driver, and deliver trip state updates. Target a candidate response within a few seconds and prevent a driver from holding two active trip assignments. At 200,000 online drivers and one update per four seconds, the ingest path sees 50,000 updates/s. At 200 bytes/update the raw stream is roughly 10 MB/s before protocol overhead. Treat latest location as ephemeral and keep durable trip state separate.

## Contracts and geography
PUT /drivers/{id}/location carries sequence, timestamp and coordinates; reject older updates and expire stale presence. POST /trips accepts rider and pickup coordinates with an idempotency key. Store DriverPosition(driver_id, cell, coords, last_seen, version) in regional geo buckets and Trip(trip_id, rider_id, assigned_driver, state, version) durably. Query the pickup cell and neighbors then rank on travel time and availability; a cell boundary or road layout makes geometric proximity insufficient. Dense areas may need smaller cells, adaptive expansion, or subdivision while keeping candidate retrieval bounded.

Dispatch → candidate search → expiring offer → versioned driver claim → trip state. The claim service conditionally reserves the driver before confirming assignment. If trip and driver ownership differ, make the reservation a durable token with TTL and reconcile or compensate failures. Strongly coordinate final assignment; location and ETA may be approximate. Partition by city or dispatch zone with separate regional fallback for a city outage. Carry status over socket or notification plus pull-based lookup on reconnect.

## Drill
Two riders select the same driver, who accepts just as an offer expires. Mark the legal state transitions and exact conflict response. Then lose the location pipeline for a minute. Show stale-position admission, overflow routing, and how to avoid assigning a driver from an invalid cached record.
    `,
    [
      [
        "What location rate comes from 200,000 active drivers reporting every four seconds?",
        "50,000 updates/s",
        "800,000 updates/s",
        "20,000 updates/s",
        "5,000 updates/s",
        "Divide concurrent drivers by the update interval in seconds.",
      ],
      [
        "Why query neighboring geographic cells?",
        "A close driver can lie just across a cell boundary",
        "All drivers are guaranteed equally spaced",
        "Every trip uses the exact same pickup point",
        "Cell lookup is equivalent to a final assignment",
        "Partition boundaries are discrete while distance and travel paths are continuous.",
      ],
      [
        "What ensures a driver is assigned to at most one active trip?",
        "An authoritative conditional reservation or equivalent serialized claim",
        "A nearby cached location",
        "A shared default ETA",
        "Two independent regional writes with later merge",
        "An exclusive claim must be granted before a trip confirms the driver.",
      ],
      [
        "How should a delayed location update be handled?",
        "Compare sequences and age before accepting it",
        "Always overwrite the latest location",
        "Assign the driver to a second trip",
        "Backdate the durable trip state",
        "Out-of-order position updates must not make a driver's latest view regress.",
      ],
      [
        "What does a durable offer token help coordinate?",
        "Expiring a provisional driver claim across service boundaries",
        "Caching every global road route forever",
        "Moving all drivers to the rider's shard",
        "Using local device clocks as authoritative trip order",
        "A versioned reservation token defines who may complete a claim and when it expires.",
      ],
    ],
  ),
  crawl: study(
    "Design a polite web crawler with a durable frontier, host scheduling, and deduplication.",
    [
      "Estimate fetch throughput, bandwidth and corpus retention.",
      "Prevent retry floods, host starvation and infinite crawl expansion.",
    ],
    `
## Scope and scale
Discover and revisit allowed public documents within a freshness policy, record provenance, and export metadata for indexing. Obey site rules, keep one operator-controlled policy per host, and bound byte and page budgets. At 1 billion pages over 30 days, the average is about 386 fetches/s. With 200 KB transferred per fetched page, demand is about 77 MB/s on average and full corpus bodies would occupy about 200 TB raw. Separate body retention from metadata and deduplicate repeated bytes.

## Architecture and contracts
Seeds enter a sharded frontier. Canonicalize URLs conservatively; some queries change content. Store Frontier(url_key, canonical_url, origin_host, priority, next_time, attempt, state) and FetchResult(url_key, fetched_at, outcome, content_hash, object_ref). Use a seen filter as a fast hint backed by durable exact keys when omission is unacceptable. Schedule by host to enforce politeness, cache robots policy and honor disallow rules and backoff. Per-host ownership must survive worker churn without concurrent over-admission. Use safe destination eligibility and check redirects against the same policy. Store page bytes in object storage and emit parsing tasks that discover links; cap extracted links, depth and host budget.

## Scale and failure
Hold leases while work runs and requeue expired work under bounded policy. Separate transient timeouts from permanent outcomes and respect server-provided delays. Short adaptive schedules improve freshness and consume host and bandwidth budgets. Content hashes catch duplicates at different URLs, while URL deduplication prevents repeated fetches of one canonical key. A probabilistic seen check may skip new URLs through false positives. Compare aggregate crawler capacity with per-host ceilings; a single slow or congested host should not block other hosts.

## Drill
Draw host-ready queues and a frontier owner after a worker crash. Trace a redirected URL, a duplicate body, and a long sequence of calendar pages. Propose freshness tiers and show how a strict crawl budget prevents an infinite frontier from growing without bound.
    `,
    [
      [
        "What is the average rate for one billion fetches in 30 days?",
        "About 386 fetches/s",
        "About 39 fetches/s",
        "About 3,860 fetches/s",
        "About 38,600 fetches/s",
        "One billion divided by 30 × 86,400 is approximately 386 per second.",
      ],
      [
        "Why schedule admission by host?",
        "To enforce politeness and host-specific readiness",
        "To maximize simultaneous requests to every site",
        "To bypass a published disallow policy",
        "To store every body inline in the frontier",
        "A host-specific schedule bounds pressure on each origin while other hosts continue independently.",
      ],
      [
        "What risk comes from treating a Bloom filter as an authoritative seen set?",
        "False positives may skip genuinely new URLs",
        "Every previously seen URL is forced to be fetched",
        "It unfolds every redirect automatically",
        "It guarantees complete duplicate-body detection",
        "A probabilistic positive can be wrong and should be verified when omissions matter.",
      ],
      [
        "Which identifiers distinguish URL from content deduplication?",
        "Canonical URL key and response content hash",
        "HTTP status and worker hostname",
        "Queue priority and retry count",
        "Request deadline and DNS TTL",
        "One identifies a retrieval target and the other identifies bytes that may appear at multiple targets.",
      ],
      [
        "What limits a crawler caught in an infinite calendar?",
        "Depth, URL and host budgets with conservative canonicalization",
        "Unbounded retries and link extraction",
        "Ignoring scheduling limits",
        "A longer history for every URL",
        "Budgets and discovery limits bound expansion even when each document generates more links.",
      ],
    ],
  ),
  ledger: study(
    "Design a payment workflow with idempotent commands, immutable double-entry postings, and reconciliation.",
    [
      "Separate payment lifecycle, provider outcomes and authoritative accounting.",
      "Design failure handling for ambiguous outcomes, callbacks and settlement mismatches.",
    ],
    `
## Scope and guarantees
Create an intent, authorize, capture, refund and inspect status. Require no duplicate economic effects for one intent, balanced postings per currency, and auditable corrections. At 5 million intents/day the average is about 58/s, roughly 580/s at 10× peak. Six posting or event records at 500 bytes each is about 15 GB/day before indexes and replicas. Confirm expected currency and represent amounts in integer minor units. A 202 accepted response means custody and progress visibility; provider timeouts leave the outcome unknown.

## Contracts and state
POST /payment-intents takes a stable merchant-scoped key, order reference, amount_minor and currency. Capture and refund are separate operations with their own identities. Store Intent(owner, amount, state, request_digest, provider_ref, version), Journal(transaction_id, effective_at, external_ref) and Posting(transaction_id, account_id, currency, signed_amount). Each journal transaction balances within a currency, and postings are immutable. Derive a balance projection that can be reconciled to the journal. Protect balances with transaction isolation and per-account serialization where needed. A reversal appends compensating entries; it preserves the original trail. Cross-account or cross-shard atomic money moves require a coherent ledger transaction protocol or a single ownership domain.

## Failure and operations
Do not call the provider while holding the ledger transaction. A durable workflow stores intent before outbound activity, uses the same provider operation ID on retry, verifies authoritative callback authenticity and legally advances state, and writes journal plus outbox in one local commit where applicable. Run reconciliation against provider settled records with stable references, totals, currency and date. Raise exceptions for missing or mismatched records and apply corrections after review. Use field-level access and redaction; raw payment credentials stay in the provider's secure collection path.

## Drill
An authorization completes during a timeout, a duplicate capture callback arrives, and one settlement amount differs. Draw the status transitions, journal and exception workflow. Compare immediate capture, deferred capture and authorization-first to justify when application inventory can safely finalize.
    `,
    [
      [
        "What must a journal transaction guarantee?",
        "Postings balance per currency in one atomic entry set",
        "Every posting can be silently edited afterwards",
        "All currencies can be summed without conversion",
        "Every provider callback is visible exactly once",
        "Balanced atomic posting sets make money movements auditable and prevent partial accounting.",
      ],
      [
        "How should a posted accounting error be corrected?",
        "Append a reversal or adjustment with a stable reference",
        "Delete the original posting",
        "Rewrite every prior balance without evidence",
        "Retry the charge using a new key",
        "An append-only correction keeps both the original entry and the correction in the audit trail.",
      ],
      [
        "What should a timeout after provider submission become?",
        "An unknown or pending outcome until status is reconciled",
        "A guaranteed rollback",
        "A guaranteed capture",
        "A new unrelated intent",
        "The provider can finish after the connection times out, so a deterministic reconciliation path is required.",
      ],
      [
        "How much raw event/posting data grows at 5 million intents/day with six 500-byte records each?",
        "About 15 GB/day",
        "About 2.5 GB/day",
        "About 150 GB/day",
        "About 1.5 GB/day",
        "Five million multiplied by six and 500 bytes is 15 billion bytes per day.",
      ],
      [
        "What reliably reveals a missing settlement entry?",
        "Reconciliation of provider records to journal and intent references",
        "A cached list of successful browser redirects",
        "A load balancer connection count",
        "The order of HTTP callbacks alone",
        "Comparing stable references and amounts across independent records reveals omissions and mismatches.",
      ],
    ],
  ),
} satisfies ModuleMaterial;
