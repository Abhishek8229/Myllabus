import { study } from "./material.ts";
import type { ModuleMaterial } from "./material.ts";

export const foundations = {
  interview: study(
    "Turn an open-ended prompt into a scoped design, a testable set of guarantees, and a focused interview discussion.",
    [
      "Translate a product prompt into prioritized requirements and measurable targets.",
      "Use a critical-path walkthrough to decide where to spend interview time.",
    ],
    `
## A 45-minute interview
Use the first five minutes to confirm users, the top two or three journeys, workload, geography, and what is out of scope. Separate functional requirements ("a customer can reserve a seat") from non-functional requirements ("a successful reservation is acknowledged within 300 ms at p99"). Write one invariant that survives outages, such as one confirmed sale per seat. Specify what "available" means for each operation: a listing can load from stale data while a seat purchase can safely return a retryable error.

Spend five minutes on the numbers that could change the architecture, five on API and data access patterns, ten on the end-to-end read and write paths, and about fifteen on selected bottlenecks. Reserve five to summarize the baseline, known weaknesses and the trigger for the next design. Ask which part the interviewer wants to explore before going deep.

## One whiteboard, three levels
For a concert listing service, start with Client → Gateway → Listing Service → Listings Store. Model Listing(id, venue, starts_at, status) and GET /listings with a cursor. At 10,000 reads/s and a 95% cache hit rate, roughly 500 reads/s reach the store in steady state. Make staleness explicit: listings can be 30 seconds behind, but cancellations need a faster invalidation path. Trace cache hit, cache miss, and origin outage on the same drawing.

- **SDE-1:** Make the baseline correct, explain the keys and endpoints, and trace one failure.
- **SDE-2:** Quantify the first bottleneck and pick a scaling strategy with a measurable trigger.
- **Senior:** Bound blast radius, discuss migration and operating cost, and distinguish customer-facing guarantees during failure.

## Whiteboard exercise
Answer "design a venue availability service" in ten minutes. On your second attempt, assume one venue suddenly accounts for half the traffic. Identify the first saturated resource, defend one mitigation, and explain what new operational responsibility you accept.
    `,
    [
      [
        "Which question should come before selecting a data store?",
        "Which operations and guarantees are required?",
        "Which engine do competitors use?",
        "What should the cache be named?",
        "How many shard routers should exist?",
        "Required operations and guarantees determine the access patterns and correctness that storage must support.",
      ],
      [
        "Which requirement is directly verifiable?",
        "Successful reservation p99 is at most 300 ms at the specified peak load",
        "The app feels fast",
        "The service scales well",
        "The region is resilient",
        "A percentile, operation, latency bound, and load make the target measurable.",
      ],
      [
        "What should the system do if seat ownership cannot be verified?",
        "Return a retryable failure for confirmation",
        "Confirm and reconcile duplicate winners later",
        "Use the listing cache as ownership authority",
        "Silently extend every client's hold",
        "Serving a retryable error preserves the one-sale invariant when authority is unavailable.",
      ],
      [
        "What should an SDE-2 candidate add to a working baseline?",
        "Evidence for the first bottleneck and a scaling trigger",
        "A different datastore for every endpoint",
        "A global service mesh before estimating traffic",
        "A diagram with every vendor feature",
        "A quantified bottleneck and trigger make the scaling choice defensible.",
      ],
      [
        "What should the final recap include?",
        "The key trade-off and the condition that would change it",
        "A list of unconnected technologies",
        "Every unused feature",
        "Only the happy path",
        "Recap why the baseline fits and identify the observation that would justify revisiting it.",
      ],
    ],
  ),
  estimation: study(
    "Turn traffic, object size, retention and peak assumptions into a defensible capacity envelope.",
    [
      "Estimate requests, bytes, active concurrency, and headroom with explicit units.",
      "Use a sensitivity calculation to choose what to benchmark first.",
    ],
    `
## Put units on every line
Start with 10 million daily active users and 20 item reads per active user. There are 200 million reads/day, or about 2,315 reads/s averaged over 86,400 seconds. With a measured or assumed 5× peak, plan around 11,575 reads/s. A 4 KB response is about 46 MB/s or 370 Mb/s at peak before transport overhead. At 80 ms mean service residence time during that steady peak, Little's Law gives about 926 in-flight reads. Little's Law uses means and a stable interval. Track p95 and p99 separately for the user experience.

At 2 million writes/day and 2 KB per record, raw growth is 4 GB/day and 360 GB over 90 days. Three copies give about 1.08 TB before indexes, backups, compression and compaction headroom. State decimal versus binary units. For media, keep encoded size, replication and CDN egress separate. For streaming delivery, concurrent viewers × average chosen bitrate often dominates object storage spend.

## Turn estimates into decisions
A 95% effective cache hit rate sends about 579 steady peak reads/s to the database. At 80%, roughly 2,315 reads/s reach it. Plan for a warm-up miss surge, test the hottest key, and include the traffic failover will transfer. If a 3,000 reads/s safe database limit is measured, prewarm and protect origin with concurrency limits before scaling the client tier. Only divide aggregate QPS by node throughput after applying target utilization and failure headroom.

## Interview exercise
Write low, base and high cases for packet size, peak factor and cache hit ratio. Identify which change forces a different design. Redo the estimate for a 24-hour backlog of events and a two-hour recovery deadline. Distinguish new arrivals from the extra throughput needed to drain the backlog.
    `,
    [
      [
        "What is 200 million reads/day in average requests/s?",
        "About 2,315",
        "About 232",
        "About 11,575",
        "About 200,000",
        "Divide 200 million by 86,400 seconds to get about 2,315 reads/s.",
      ],
      [
        "What is the peak egress for 11,575 responses/s at 4 KB each?",
        "About 46 MB/s before overhead",
        "About 46 Mb/s before overhead",
        "About 370 MB/s before overhead",
        "About 4.6 GB/s before overhead",
        "11,575 × 4,000 B is about 46 MB/s, or roughly 370 Mb/s.",
      ],
      [
        "What does Little's Law use for an in-flight estimate?",
        "Arrival rate times mean time in system",
        "Peak rate times p99 as an exact average",
        "Stored rows divided by latency",
        "Retention time times replicated bytes",
        "Under stable conditions, mean in-flight work equals throughput multiplied by mean residence time.",
      ],
      [
        "How much raw data is retained at 4 GB/day for 90 days?",
        "360 GB before replication",
        "120 GB before replication",
        "1.08 TB before replication",
        "36 GB before replication",
        "Raw retained data is 4 GB/day × 90 days, before multiplying by the number of copies.",
      ],
      [
        "What changes when cache hit rate drops from 95% to 80%?",
        "Origin read traffic quadruples",
        "Origin traffic increases by 15%",
        "Origin traffic doubles",
        "Origin traffic stays flat",
        "The miss ratio moves from 5% to 20%, which quadruples database read load at fixed incoming QPS.",
      ],
    ],
  ),
  "latency-lab": study(
    "Use an interactive latency reference to compare orders of magnitude and model a request's critical path.",
    [
      "Distinguish fixed round-trip waits from payload transmission time.",
      "Compare sequential calls, fan-out, and batching against a latency target.",
    ],
    `
## Explore three wait types
On the interactive timeline compare CPU cache or memory, local storage, and regional or cross-continent networking. Move between an older and newer year and record the relative ranking. Hardware, workload, and path determine actual values. Treat the chart as a baseline to challenge with measurement. Express everything in milliseconds before adding it. One millisecond is one million nanoseconds.

For a service with a 5 ms local call and a 75 ms remote round trip, three sequential remote calls cost about 225 ms in network waits before compute and transfer. Two independent calls that start together cost about the slower call plus coordination, assuming capacity is available. Parallel fan-out raises tail sensitivity: if twenty independent backends each have a 1% probability of missing a threshold, the chance at least one misses is about 18%. Real failures can be correlated.

## Split wait from distance
On a 100 Mb/s link, transmitting a 5 MB object takes about 400 ms before RTT and other overhead. Moving the client nearer the edge helps repeated small request/response exchanges. Compressing, caching or prepositioning the object can matter more for large transfers. Compression trades CPU and memory for network savings.

## Record the design
Draw a waterfall for GET /catalog with authentication, a cache lookup, and three downstream reads. Annotate connection reuse and the timeout for optional recommendations. Compare batching by entity with parallel per-entity calls, then name the trace spans and histogram that would validate your budget.
    `,
    [
      [
        "What do three sequential 75 ms network waits cost?",
        "About 225 ms before compute",
        "About 75 ms before compute",
        "About 150 ms before compute",
        "About 25 ms before compute",
        "Sequential waits add along the request critical path.",
      ],
      [
        "How long does 5 MB take to transfer at 100 Mb/s, ignoring overhead?",
        "About 400 ms",
        "About 50 ms",
        "About 4 seconds",
        "About 5 ms",
        "Five megabytes is forty megabits; dividing by 100 Mb/s gives 0.4 seconds.",
      ],
      [
        "Which bound best models two independent parallel RPCs?",
        "The slower call plus coordination",
        "The sum regardless of scheduling",
        "The faster call only",
        "The average of both calls",
        "If both results are required, the slower branch dominates the parallel stage.",
      ],
      [
        "With twenty independent calls each 99% on time, how often does at least one miss?",
        "About 18% of requests",
        "Exactly 1% of requests",
        "Exactly 20% of requests",
        "About 0.2% of requests",
        "The chance all are on time is 0.99 to the twentieth power, about 82%.",
      ],
      [
        "What is the right use of a historical latency chart?",
        "Estimate scale and measure the real path",
        "Set an SLO equal to every chart entry",
        "Treat estimated throughput as latency",
        "Assume hardware improvements remove network RTT",
        "The chart grounds estimates in orders of magnitude, while traces and benchmarks validate the actual system.",
      ],
    ],
  ),
  network: study(
    "Follow a request from connection establishment to multiplexed HTTP and reason about its latency and failure behavior.",
    [
      "Compare HTTP/1.1, HTTP/2, and HTTP/3 for different workloads.",
      "Allocate a request deadline across connection setup, application work, and transfer.",
    ],
    `
## Trace the layers
A client resolves the hostname, reaches an IP route and establishes transport. TCP offers reliable ordered bytes, so a lost segment can block delivery of later bytes. TLS authenticates peers and protects data in transit. HTTP/1.1 commonly uses persistent connections and multiple parallel sockets. HTTP/2 multiplexes HTTP streams over a TCP connection, so TCP packet loss can stall streams sharing that connection. HTTP/3 runs over QUIC over UDP, with TLS integrated and reliability per stream. Shared congestion and flow control still couple stream performance.

## Walk a request
For GET /media/manifest, draw client → edge → API gateway → origin. Distinguish a fresh connection from a reused one and measure DNS, connection, TLS, first-byte and download separately. A mobile network change may leave a TCP connection broken. QUIC can support connection migration if the path and deployment allow it. Establish fallback for networks blocking UDP. Safe replay limits matter for early data on resumed connections. Keep state-changing requests outside replayable early data unless their semantics explicitly tolerate replay.

## Trade-offs and interview drill
Use a deadline to bound slow connection attempts and a streaming or WebSocket connection only when the workload needs persistent delivery. Budget file descriptors and memory per connection. A region with 500,000 sockets and 20,000 safe connections/server needs 25 servers before failure headroom. Compare connection count, request rate, packet loss and connection reuse for streaming updates versus short reads.
    `,
    [
      [
        "Which layer provides reliable ordered bytes for HTTP/2?",
        "TCP",
        "UDP",
        "DNS",
        "The CDN cache",
        "HTTP/2 multiplexes application streams on a reliable, ordered TCP byte stream.",
      ],
      [
        "What failure can stall unrelated HTTP/2 streams on one connection?",
        "A lost TCP segment preceding their bytes",
        "Expiration of a different DNS record",
        "An application cursor tie",
        "The expiry of an unrelated cache key",
        "TCP must fill the gap before delivering later bytes to HTTP/2.",
      ],
      [
        "What does HTTP/3 use for transport?",
        "QUIC over UDP",
        "TLS over DNS",
        "HTTP/2 over UDP",
        "Raw unreliable datagrams only",
        "QUIC supplies transport reliability and stream management on top of UDP.",
      ],
      [
        "What is the baseline server count for 500,000 sockets at 20,000 per server?",
        "25 before headroom",
        "10 before headroom",
        "250 before headroom",
        "50 before headroom",
        "Divide the fleet's concurrent sockets by demonstrated per-server capacity.",
      ],
      [
        "Which timing validates whether connection reuse is helping?",
        "Connection and TLS setup rates plus request latency",
        "Object retention only",
        "Total inventory entries",
        "Number of HTTP verbs",
        "Separating setup and request timing distinguishes handshake savings from origin improvements.",
      ],
    ],
  ),
  dns: study(
    "Use DNS for naming and coarse global routing, and design around cached answers and slow failover.",
    [
      "Explain recursive resolution, authoritative answers, TTL, and negative caching.",
      "Compare DNS-based routing with a health-aware edge.",
    ],
    `
## From name to address
An application normally asks a recursive resolver. On a miss, it follows referrals from root and top-level-domain servers to an authoritative server. An A or AAAA record gives an address. A CNAME points to another name that must be resolved. Resolvers cache answers and may cache negative responses. DNS directs new connections; existing TCP sessions can outlive a change.

## Global traffic design
Map a public hostname to an edge or load balancer, and keep regional health checks and failover routing at the edge when fast recovery matters. A 60-second TTL is a cache instruction, not a promise of 60-second cutover for every client. Stale answers, OS or app caching, and established connections can preserve traffic to the failed destination. Lower TTL before a planned cutover and keep the old target healthy during overlap. Use independent names or config for a rollback target; exercise failover before it matters.

## Whiteboard exercise
Design reads for 20,000 peak requests/s normally split 60:40 across regions. Model the surviving region taking up to the full 20,000/s, then distinguish that capacity from a faster health-check interval. Compare weighted DNS, nearest healthy edge routing, and a client retry with an alternate endpoint. Describe where to put tests for stale records and how to prevent routing traffic into a region that can serve reads but has lost write authority.
    `,
    [
      [
        "Who usually walks referrals on a client-side cache miss?",
        "A recursive resolver",
        "The TLS certificate issuer",
        "The HTTP origin handler",
        "The database primary",
        "Recursive resolvers follow referrals to find authoritative answers on behalf of clients.",
      ],
      [
        "What does a CNAME record contain?",
        "Another DNS name",
        "A numeric port",
        "A certificate fingerprint",
        "A worker ID",
        "CNAME aliases one DNS name to another name that must be resolved.",
      ],
      [
        "What does a DNS cutover change immediately for an open connection?",
        "Nothing about its existing destination",
        "It moves the socket to the new region",
        "It forces application retries globally",
        "It drains every load balancer",
        "Established connections continue using their existing destination until they close or migrate through transport-specific mechanisms.",
      ],
      [
        "How much capacity must a surviving region have for full failover?",
        "Up to 20,000 requests/s before headroom",
        "Exactly its original 8,000 requests/s",
        "Exactly its original 12,000 requests/s",
        "No origin capacity if DNS changes",
        "A region carrying the full failed-region workload must handle the global peak.",
      ],
      [
        "What reduces stale DNS overlap during a planned move?",
        "Lower the TTL in advance and keep both targets usable",
        "Lower it only after turning off the old target",
        "Use a longer TTL at cutover",
        "Leave clients permanently pinned to the old address",
        "Pre-lowering TTL allows old high-TTL records to age out before switching targets.",
      ],
    ],
  ),
  edge: study(
    "Design an edge cache and CDN delivery path with intentional cache keys, freshness controls, and origin protection.",
    [
      "Compute origin traffic and compare immutable assets with mutable or private responses.",
      "Explain invalidation, origin shielding, range reads, and cache-key isolation.",
    ],
    `
## Design the delivery path
Client → closest healthy edge → optional regional shield → origin. A 96% byte hit ratio on 50 Gbps of delivery yields about 2 Gbps of miss traffic to the origin tier, assuming no extra fill costs. A request hit ratio can differ from a byte hit ratio when misses tend to be large. The shield coalesces misses across edges but adds a hop. Size the origin for a release stampede or a missing region.

Use content-addressed or versioned immutable paths for public static objects. For mutable public content, set an explicit TTL, validator and invalidation strategy. Conditional revalidation can save transfer while still consuming origin requests. If freshness allows, serve stale during validation or origin failure. A cache key must include every input that changes an authorized response. For private media, choose a signed entitlement checked at the edge with carefully scoped object caching, or keep user-specific responses private. Avoid mixing viewer-specific data into shared objects.

## Interview exercise
For GET /assets/{version}/{object}, draw the request for cache hit, cold fill and purged asset. Separate the entitlement decision from immutable byte delivery. Add byte ranges or pre-sized segments for video, and defend what happens after access is revoked. Test with two identities and different encodings to catch response sharing and unbounded cache variants.
    `,
    [
      [
        "With 50 Gbps delivered at a 96% byte hit ratio, what reaches the origin tier?",
        "About 2 Gbps before fill overhead",
        "About 48 Gbps before fill overhead",
        "Exactly 50 Gbps",
        "About 0.2 Gbps before fill overhead",
        "Four percent of 50 Gbps is 2 Gbps under the stated miss assumptions.",
      ],
      [
        "What suits a versioned immutable asset?",
        "A long cache lifetime and a new path on content change",
        "A forced purge for every read",
        "One stable path for unrelated versions",
        "A viewer ID in every public cache key",
        "Versioned paths allow long-lived cached bytes without confusing different releases.",
      ],
      [
        "What protects personalized data in a shared cache?",
        "Partition by all relevant authorized variants or mark the response private",
        "Ignore credentials when constructing the key",
        "Include only the file extension",
        "Share by HTTP status alone",
        "An edge must keep authorization-sensitive variants from being shared across identities.",
      ],
      [
        "What does an origin shield trade?",
        "An extra tier for coalesced fills and fewer origin connections",
        "Less storage for stronger write consistency",
        "Private authentication for faster DNS",
        "Guaranteed cache hits for slower invalidation",
        "A shared shield can absorb concurrent misses that would otherwise reach origin independently.",
      ],
      [
        "Why track byte hit ratio alongside request hit ratio?",
        "Large misses may dominate bandwidth despite many small hits",
        "The two ratios always match",
        "Only byte hits measure replica lag",
        "Request hits count egress at twice its size",
        "Different object sizes mean the miss fraction by volume may differ from the miss fraction by count.",
      ],
    ],
  ),
  balance: study(
    "Choose a balancing layer, routing policy, and failure strategy for both short requests and long-lived connections.",
    [
      "Compare transport-level routing with application-aware routing.",
      "Size healthy capacity and plan connection draining and load shedding.",
    ],
    `
## Decide where routing needs context
A Layer 4 load balancer can distribute network connections by address/port tuples and transport state. It can preserve end-to-end TLS where appropriate. A Layer 7 proxy can terminate TLS, route by host or path, apply request budgets, and observe application status. It adds per-request processing and becomes a trust boundary. Round robin fits similar request costs. Least outstanding requests can help with variable durations. Power of two choices approximates load-aware routing with limited sampling. Consistent hashing improves affinity and brings hot-key risk.

## Walk the failure path
Routes for GET /catalog and POST /checkout go to separate backend pools. Distinguish readiness (can serve) from liveness (process is alive). On deploy, stop admitting new work, drain existing connections to a deadline, and reconnect long-lived streams with jitter. A health check should avoid cascading failures from shared dependencies. Use outlier detection and shed load by priority rather than moving every request onto the last healthy host.

## Capacity exercise
Eight servers each handle 2,000 requests/s at the safety target. Losing two leaves 12,000 requests/s. With a 13,000 requests/s failover peak, provision more capacity or intentionally shed at least 1,000 requests/s before retry amplification. Compare path-based routing at a central Layer 7 gateway with separate hostnames and regional balancing.
    `,
    [
      [
        "Which layer can route by an HTTP path after terminating TLS?",
        "Layer 7",
        "Layer 4 using only flow tuples",
        "DNS caching alone",
        "The storage index",
        "Application-aware balancing can route requests using HTTP metadata.",
      ],
      [
        "When is round robin a good starting point?",
        "Similar host capacity and request cost",
        "One shard serves every hot tenant",
        "Requests differ by orders of magnitude and pools are unequal",
        "Every connection requires the previous server",
        "Round robin works best when evenly distributed requests represent comparable work.",
      ],
      [
        "What is the capacity with six healthy servers at 2,000 requests/s each?",
        "12,000 requests/s",
        "16,000 requests/s",
        "13,000 requests/s",
        "10,000 requests/s",
        "Six healthy servers multiplied by their safe capacity provide 12,000 requests/s.",
      ],
      [
        "What is the first operation when draining a host?",
        "Stop assigning new traffic to it",
        "Kill every existing socket at once",
        "Disable all health checks region-wide",
        "Reuse its capacity in another region instantly",
        "Removing a host from admission gives in-flight work a bounded chance to finish.",
      ],
      [
        "What does a readiness probe primarily answer?",
        "Can this instance serve traffic now?",
        "Did the last deployment succeed everywhere?",
        "Is every dependency in every region healthy?",
        "What is the current database shard key?",
        "Readiness determines whether the balancer should send traffic to that instance.",
      ],
    ],
  ),
  "api-contracts": study(
    "Design language-agnostic contracts with stable errors, ownership checks, pagination and safe retries.",
    [
      "Choose REST, RPC, or GraphQL based on access and evolution constraints.",
      "Specify idempotency, deadlines, authorization, and API compatibility.",
    ],
    `
## Design around stable entities
For an order workflow, POST /orders creates an order with a client-supplied idempotency key scoped to customer and operation. Store key, normalized request digest, order ID, outcome, and retention deadline with the mutation. A matching replay returns the previous outcome. Reusing the key with a different body is a conflict. A transient in-progress response can point to GET /orders/{order_id}. GET /orders uses an opaque cursor and bounded page size. Check ownership per order on every access even when the gateway has authenticated a token.

## Choose a surface and error contract
REST benefits conventional HTTP caching and resource semantics. RPC supports typed internal operations and explicit deadlines; compatible schema changes still need care. GraphQL lets diverse clients choose fields and requires query-cost controls, appropriate caching, and batching to avoid resolver fan-out. Use a gateway for routing, authentication, coarse rate limits and tracing. Keep business invariants in the owning service. Return useful errors for validation, conflict, throttling and transient failure. For asynchronous requests, return an accepted state and an operation resource rather than imply completion.

## Exercise
Design order creation and cancellation with an out-of-order retry and a rolling schema change. Add optional fields before changing required behavior. Cap payload and request duration, carry an end-to-end request ID, and sketch a test in which the response is lost after commit.
    `,
    [
      [
        "What should happen when an idempotency key is reused for a different body?",
        "Reject with a conflict",
        "Create a new order silently",
        "Return success for the new payload",
        "Overwrite the original request digest",
        "One key scoped to an operation must represent a single request intent.",
      ],
      [
        "Which response fits queued work whose result is pending?",
        "Accepted with a status resource",
        "Final success for the downstream work",
        "A permanent invalid request error",
        "An unbounded open client connection",
        "An accepted response acknowledges receipt while the status resource exposes later progress.",
      ],
      [
        "Where should the order ownership check run?",
        "In the order use case on each resource access",
        "Only at DNS",
        "Only on a cache miss",
        "Only when the client first signs in",
        "Authentication identifies the actor, and resource ownership must be checked for each access.",
      ],
      [
        "What limits expensive nested GraphQL requests?",
        "Query complexity limits and resolver batching",
        "Longer DNS TTLs",
        "Changing response headers only",
        "Randomly dropping cursors",
        "Cost limits constrain worst-case work, and batching reduces repeated backend reads.",
      ],
      [
        "What does the lost-response test need to prove?",
        "A replay returns the same durable outcome without a second order",
        "The client never retries a request",
        "The new order always uses a different key",
        "A cache hit is the only evidence of commit",
        "A safe retry observes the committed outcome without repeating the mutation.",
      ],
    ],
  ),
  "architecture-primer": study(
    "Use an established architecture repository to critique a design and explain how assumptions affect each diagram.",
    [
      "Identify responsibilities, state ownership and failure boundaries in a reference diagram.",
      "Revise a reference design for concrete workload and reliability targets.",
    ],
    `
## Read the repository as a design review
Use the English README's system design topics and example index. Pick a reference diagram with clients, a load balancer, application nodes and storage. Reconstruct the synchronous and asynchronous paths from the diagram and list what the diagram leaves implicit: data owner, read freshness, queue semantics, and the failure policy for each hop. The practice tasks here use diagrams and contracts only.

## Apply the diagram to catalog reads
Assume 8,000 read requests/s, 2 KB responses and a 99.9% availability objective. Sketch a stateless API behind a balancer, a key-value cache for public items, and durable SQL with one writer. At 90% cache hits the store sees about 800 read requests/s while the warm path saves 14.4 MB/s of origin response traffic. Cover updates with a version and cache expiry. On cache outage, shed optional list traffic if measured store capacity is below 8,000 requests/s, and verify authoritative owner checks on private reads.

## Review and defend
Draw a boundary around each failure domain. Compare one regional deployment to a second-region read replica. State how replication lag affects a just-edited listing and how the design falls back to the leader for read-your-writes. End with a table of assumptions, design decisions, and conditions for revisiting each. Include one capacity test and one dependency failure test.
    `,
    [
      [
        "What should every architecture review identify first for writes?",
        "The authoritative owner and success boundary",
        "The logging vendor",
        "The UI bundle size",
        "The DNS record alias",
        "Without a write authority and acknowledgment boundary, durability and conflicts are underspecified.",
      ],
      [
        "How much steady read load reaches the store at a 90% hit rate?",
        "About 800 reads/s",
        "About 7,200 reads/s",
        "About 8,000 reads/s",
        "About 80 reads/s",
        "Ten percent of 8,000 reads/s reaches the store on a cache miss.",
      ],
      [
        "What can a lagging read replica violate after a user edits a listing?",
        "Read-your-writes",
        "TLS confidentiality",
        "A host's DNS TTL",
        "Transport checksum validation",
        "The replica may not have applied the user's acknowledged update yet.",
      ],
      [
        "What is the defensible response when a failed cache would overload storage?",
        "Protect storage and shed optional work",
        "Replay every miss twice",
        "Treat all missing cached records as deleted",
        "Unlimited retries against the primary",
        "Load shedding keeps shared storage available for required operations while caches recover.",
      ],
      [
        "What makes a diagram's proposed scale change testable?",
        "A measured trigger tied to a bottleneck",
        "Using an extra database regardless of workload",
        "Adding more arrows",
        "Replacing every API path",
        "A quantitative threshold tied to a known bottleneck explains when the added complexity pays off.",
      ],
    ],
  ),
} satisfies ModuleMaterial;
