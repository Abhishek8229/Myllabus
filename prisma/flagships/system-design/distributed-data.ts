import { study } from "./material.ts";
import type { ModuleMaterial } from "./material.ts";

export const distributedData = {
  replication: study(
    "Select replication and read-routing policies that make durability, replica lag and failover explicit.",
    [
      "Compare single-leader, multi-leader and leaderless replication.",
      "Explain acknowledged-write loss, read-your-writes, and fencing after failover.",
    ],
    `
## Authority and acknowledgments
With a single leader, writes are ordered on the leader and shipped to followers. Asynchronous acknowledgments reduce latency and may lose recently acknowledged writes at failover if the new leader lacks them. A synchronous policy waits for a defined durable acknowledgment set; it costs a round trip and can stop writes under loss of quorum. Clarify what the storage system guarantees, including which failure domains the acknowledgments span. Multi-leader enables regional writes but concurrent changes need conflict handling. A leaderless design sends operations to multiple replicas and addresses competing versions through application semantics, reconciliation or stronger protocols.

## Route reads with a freshness contract
For POST /profiles, return the version or log position committed. For the next GET, use a follower that has applied at least that position, fall back to the leader or block within a deadline. General browse can tolerate bounded lag. At 4,000 updates/s, a ten-second interruption creates about 40,000 updates of backlog. If recovery applies 6,000/s while 4,000/s arrive, catch-up takes around 20 seconds after replication resumes.

## Failover drill
Draw leader, followers and clients across three zones. Disconnect a leader that can still receive client traffic. Show how a lease or monotonically increasing epoch fenced at the storage boundary prevents stale-leader writes. Compare region-local quorum and inter-region synchronous replication for an order system. State what acknowledged data can survive a zone outage versus loss of an entire region.
    `,
    [
      [
        "What is a risk of acknowledging before async replicas receive a write?",
        "A promoted follower may lack the acknowledged update",
        "The write always takes an extra WAN round trip",
        "Reads from every follower are linearizable",
        "There can be no write conflicts",
        "If the old leader is lost before replication, acknowledged state can disappear from the surviving replicas.",
      ],
      [
        "How can a follower serve read-your-writes?",
        "Wait until it has applied the client's committed position",
        "Choose any follower without checking lag",
        "Require a new client identity",
        "Cache the client's pre-write value",
        "The follower needs an applied position at least as recent as the client's write, or the read must be rerouted.",
      ],
      [
        "How long does a 40,000-operation backlog take to clear at 6,000 applies/s and 4,000 arrivals/s?",
        "About 20 seconds",
        "About 7 seconds",
        "About 10 seconds",
        "About 40 seconds",
        "The backlog drains at the net rate of 2,000 operations/s.",
      ],
      [
        "What prevents an old leader from committing after promotion?",
        "A new epoch enforced by the write authority",
        "A changed label in a dashboard",
        "Removing one replica from a chart",
        "A high DNS TTL",
        "Fencing makes the storage boundary reject operations carrying a stale authority token.",
      ],
      [
        "What challenge is introduced by writing to multiple leaders?",
        "Reconciling concurrent changes to the same item",
        "Preventing all local acknowledgments",
        "Making every read follow one physical cable",
        "Removing all replica lag automatically",
        "Independent writers can produce conflicting versions that require a policy or restricted ownership.",
      ],
    ],
  ),
  partitioning: study(
    "Choose a shard key and plan online migration without creating hot partitions or inconsistent writes.",
    [
      "Compare range, hash and directory-based partition routing.",
      "Design a monitored, reversible shard split with an ownership cutover.",
    ],
    `
## Put common operations on one shard
Partitioning splits data; sharding distributes partitions across nodes. Hashing user_id typically balances many similar users and supports get-by-user. Range sharding supports scans and locality, but an increasing timestamp can concentrate writes on the newest range. A directory permits custom placement and splitting; its version and availability become routing concerns. Denormalizing a read model can avoid scatter-gather at the price of propagation and repair.

At 60,000 writes/s across 24 shards, the mean is 2,500/s. One tenant doing 18,000/s can dominate a shard even if keys are otherwise uniform. Isolate it or subdivide its data by a known access key. Salting a single counter across bins spreads writes but turns reads into summations and changes snapshot semantics. For account balance authority, keep updates for an account in one ordered ownership domain or use a deliberate transaction protocol.

## Move data without splitting authority
Record range ownership and an epoch. Backfill a snapshot while tailing change events from a known offset. Compare versions, checksums and lag. Fence old writes at the boundary, activate the destination only after it catches up, then redirect requests with stale routing hints. Do not allow unfenced dual writers. Keep the old copy until rollback and reconciliation conditions are satisfied. Rebalancing costs disk, bandwidth, CPU and compaction; bound the move rate and reserve capacity.

## Exercise
Choose a shard key for chat history and for an activity timeline. For each, trace the most common request and a tenant whose traffic is ten times larger than average. Explain how to detect blocked migrations and how to handle cross-shard joins or transactions.
    `,
    [
      [
        "Why can a timestamp range key overload one partition?",
        "New writes concentrate at the newest range",
        "The timestamp forces all writes to all partitions",
        "Every range is converted to a random hash automatically",
        "Range keys cannot be indexed",
        "A monotonically increasing shard key places current inserts together.",
      ],
      [
        "What does 60,000 writes/s across 24 shards imply?",
        "A 2,500/s mean that can hide a much hotter shard",
        "Exactly 2,500/s on every shard",
        "A minimum of 18,000/s on every shard",
        "A guarantee no shard can saturate",
        "The mean says nothing about key skew or tenant distribution.",
      ],
      [
        "What is a cost of salting a counter across partitions?",
        "Reads must aggregate bins and define snapshot semantics",
        "Writes require one permanent global lock",
        "The original cache acquires stronger read guarantees",
        "A single bin becomes globally authoritative",
        "Spreading increments trades local reads and easy snapshot semantics for write distribution.",
      ],
      [
        "What should occur before a new shard owner accepts writes?",
        "Catch up the destination and fence the old owner",
        "Allow both writers indefinitely without versions",
        "Remove the routing map before copying",
        "Delete the backfill snapshot immediately",
        "Only one valid ownership epoch should accept writes at cutover.",
      ],
      [
        "Which partition strategy best supports arbitrary custom placement?",
        "A versioned routing directory",
        "Raw modulo with no metadata",
        "An unconfigurable sequential ID",
        "Round robin at the application balancer",
        "A directory maps logical ranges or tenants to physical owners at the cost of routing-state management.",
      ],
    ],
  ),
  "hash-ring": study(
    "Place keys on a consistent hash ring and reason about movement, replicas, and skew during membership changes.",
    [
      "Trace key ownership with virtual nodes and distinct replica targets.",
      "Compare consistent hashing, rendezvous hashing, and explicit partitions.",
    ],
    `
## Locate a key
Hash servers or virtual nodes onto a ring and hash the data key onto the same space. The clockwise successor owns the key. If tokens sit at 10, 40 and 80 on a ring of size 100, a key at 65 belongs to 80; a key at 92 wraps to 10. Adding a token at 60 takes the interval (40, 60] from the former owner at 80. With comparable capacity and good distribution, adding one of N+1 equal nodes moves approximately 1/(N+1) of keys in expectation, before replication. Modulo with a changed divisor can remap most keys.

Virtual nodes redistribute a physical host's intervals and support capacity weights. For replication, choose successors on distinct physical hosts and failure domains. Consistent hashing balances placement, not the request volume of one popular key. Rendezvous hashing ranks hosts per key and can be simpler with smaller membership. Explicit fixed partitions make ownership transfer observable and decouple logical partition count from host count.

## Migration exercise
Draw placements before and after adding a node. At a 2 TB working set and five similarly weighted owners after expansion, expect roughly 400 GB of primary movement before replica changes. Verify distribution and rebalance bandwidth. For a cache, treat movement as cold misses and preheat hot keys under an origin budget. For durable data, copy and verify, tail changes, fence, then switch the routing epoch.
    `,
    [
      [
        "On tokens 10, 40 and 80, who owns key position 92?",
        "Token 10 after wrapping",
        "Token 80",
        "Token 40",
        "No token",
        "Ownership follows the first clockwise token, wrapping at the end of the ring.",
      ],
      [
        "Adding token 60 moves primary keys in which interval?",
        "(40, 60]",
        "(60, 80]",
        "(80, 100]",
        "Every key below 80",
        "The new token takes the interval up to itself from its old clockwise successor.",
      ],
      [
        "What is the expected moved fraction when adding one equal owner to four?",
        "About one fifth for primary placement",
        "About four fifths in every layout",
        "Exactly one quarter for every key set",
        "Zero if replicas exist",
        "With evenly distributed ownership, the fifth node takes around one fifth of primary keys.",
      ],
      [
        "How should successor replicas be chosen?",
        "Use distinct hosts and appropriate failure domains",
        "Use any adjacent virtual tokens even on one host",
        "Put every copy in the key's process",
        "Always choose the same overloaded host",
        "Replica placement must survive the failure domains specified by the service.",
      ],
      [
        "What remains hard even with perfectly uniform key placement?",
        "A single disproportionately popular key",
        "Hashing a 100-character key",
        "Picking a valid segment boundary",
        "Assigning a name to each token",
        "Uniform key counts cannot spread the traffic to one key without additional serving or data design.",
      ],
    ],
  ),
  consistency: study(
    "Apply CAP and quorum reasoning to individual operations while keeping client-visible consistency guarantees clear.",
    [
      "Separate linearizability, eventual consistency, availability, and partition tolerance.",
      "Reason about quorum overlap, version selection, and stale reads.",
    ],
    `
## Name the guarantee
Linearizability makes each operation appear to take effect at one point between invocation and response, respecting real-time ordering. Eventual consistency promises convergence after updates stop under its assumptions. Read-your-writes and monotonic reads are session guarantees. CAP concerns linearizable consistency and formal availability during partitions; an error or timeout may be an acceptable product outcome but does not satisfy CAP availability for the operation.

In a three-replica system split into two and one, a quorum-authorized write can proceed on the two side while the isolated side refuses it. A stale-but-available read can be answered locally if the product explicitly allows it. A strict read requires a protocol that establishes current authority and freshness. For a fixed replica set, R + W > N ensures read/write set overlap, and W > N/2 ensures write set overlap. Set intersection alone does not supply ordering, atomic conflict resolution or linearizable reads. Sloppy quorums and acknowledged but unpropagated writes change the analysis.

## Interview drill
For inventory, classify browse, reserve, and receipt lookup. Allow browse to lag 30 seconds, require an authoritative conditional reserve, and return a receipt only after its commit. Draw what each operation returns to customers on either side of an isolated region. Explain why one store can expose multiple guarantees through different read and write paths.
    `,
    [
      [
        "What does CAP mean by consistency here?",
        "Linearizable behavior across distributed operations",
        "Foreign keys only",
        "Eventually convergent replicas",
        "The absence of all software bugs",
        "CAP uses a real-time single-copy consistency guarantee, distinct from database constraint consistency.",
      ],
      [
        "Which side can accept quorum writes in a three-node 2/1 split?",
        "Only the side with two nodes, if the protocol elects an authority there",
        "Both sides independently",
        "Only the singleton side",
        "Neither side even after a successful majority election",
        "A majority protocol can make progress with two of three reachable nodes.",
      ],
      [
        "With fixed N=5 and W=3, which minimum R intersects every write quorum?",
        "3",
        "1",
        "2",
        "5",
        "Read and write sets overlap whenever R + W is greater than N.",
      ],
      [
        "What does overlapping quorums alone fail to guarantee?",
        "Linearizable reads under arbitrary concurrent writes and version races",
        "Any shared replica between a read and a write",
        "The arithmetic of set sizes",
        "That five replicas is greater than three",
        "Set overlap needs a correct protocol for ordering, version visibility and completion.",
      ],
      [
        "Which reservation behavior preserves a one-sale rule in a disconnected minority?",
        "Return a retryable failure for strict reservation",
        "Accept duplicate sales and merge",
        "Confirm based on a stale list view",
        "Promise every final response is successful",
        "The disconnected minority cannot guarantee exclusivity, so it must decline authoritative writes.",
      ],
    ],
  ),
  "cap-wiki": study(
    "Use the PACELC reference to explain why replication placement has latency costs even during normal operation.",
    [
      "Classify operations during partitions and during healthy replication.",
      "Design a product-facing contract per operation instead of a blanket database label.",
    ],
    `
## Read PACELC as two questions
If there is a partition, can this operation remain available or must it preserve stronger consistency? Else, on a healthy network, does it favor lower latency or coordinate for stronger consistency? This is a reasoning aid, and a system can provide several modes. State the failure, affected operation, topology, and client-visible result each time. CAP availability is formal; a graceful product fallback may serve a different operation.

## Compare a regional profile and a reservation
For a public profile read, local replicas can return data quickly during normal operation and may serve old values during a network split. Preserve read-your-writes by routing an editing user to a sufficiently fresh replica. For an exclusive seat reservation, use a quorum-authorized conditional write. A region-local quorum can reduce steady latency when the home region is healthy; an inter-region quorum makes region loss survivable for committed writes but adds WAN latency and can reduce availability elsewhere. With a 75 ms inter-region RTT and a 20 ms local stage, one sequential remote coordination round already consumes roughly 95 ms of the budget before queuing.

## Drill
Write a four-cell table for healthy reads, healthy writes, partitioned reads and partitioned writes. For each, pick a route, maximum staleness and response. Identify a workload change that warrants synchronous WAN replication and another that favors regional ownership.
    `,
    [
      [
        "What does the E branch of PACELC describe?",
        "Latency versus consistency during normal operation",
        "Resource eviction under heap pressure",
        "Encoding overhead in a CDN",
        "The timeout duration during all partitions",
        "Else covers healthy operation, where coordination still comes at a latency cost.",
      ],
      [
        "Why can two operations over one system have different PACELC trade-offs?",
        "They can use different acknowledgment and read paths",
        "PACELC changes based only on the domain name",
        "The schema fixes all guarantees globally",
        "All operations must fail over independently",
        "A local profile read and a quorum-authorized reservation choose different visibility and coordination behavior.",
      ],
      [
        "What is the simple budget for a 20 ms local stage followed by one 75 ms WAN round?",
        "About 95 ms before queuing",
        "About 55 ms before queuing",
        "About 75 ms total always",
        "About 20 ms total always",
        "Sequential stage budgets add, and the WAN round can dominate healthy-path latency.",
      ],
      [
        "Which need justifies inter-region commit coordination?",
        "Surviving a region loss without losing acknowledged reservations",
        "A larger display font",
        "Shorter time to first byte for every local browse request",
        "Eliminating consensus from inventory",
        "A durable cross-region acknowledgment can protect committed state after loss of its original region.",
      ],
      [
        "How can an editor get read-your-writes when ordinary reads use local replicas?",
        "Route the editor to a replica that has applied the write",
        "Retry random stale replicas until they agree by chance",
        "Disable version tracking",
        "Read from the CDN immediately without a freshness check",
        "A version-aware route preserves a targeted session guarantee while the general read stays cheap.",
      ],
    ],
  ),
  "dynamo-paper": study(
    "Read the original Dynamo paper as a design for highly available key-value operations with application-aware reconciliation.",
    [
      "Compare consistent hashing, sloppy quorums, versioning and anti-entropy.",
      "Judge whether Dynamo-style conflict handling suits carts or exclusive reservations.",
    ],
    `
## Reading plan
Open the publisher page and use the abstract and design sections of the paper for a guided reading. Focus on consistent hashing, the preference list, version reconciliation and failure handling. Sketch PUT(key, context, value) and GET(key) returning one or more versions with context. The original paper describes Amazon's Dynamo, a particular internal design. Products with similar names may expose different guarantees.

## Walk a partition
A cart normally writes to preferred replicas across failure domains. With a sloppy quorum, reachable fallback nodes can accept writes and store hints for preferred owners. When the owner returns, hinted handoff routes those writes back. Concurrent cart edits can produce siblings. Version context distinguishes ancestry from concurrency; application reconciliation must define what additions and removals mean. A naive union can resurrect removed items. Merkle trees let replicas compare fingerprints and locate divergent ranges without shipping all keys for comparison.

## Evaluate the trade-off
Use three intended replicas and two write acknowledgments in a hypothetical deployment. If fallback nodes accept some writes during a partition, a read quorum need not overlap the prior write's actual participants. A cart can apply a documented merge rule; a scarce ticket claim needs one authority or an equivalent globally exclusive coordination rule. Compare local admission latency, offline behavior, repair bandwidth and end-user conflict visibility. Draw a two-path failure trace and list when to escalate unresolved versions.
    `,
    [
      [
        "Why use hinted handoff?",
        "Return writes accepted by fallback replicas to their intended owners",
        "Elect a new global leader every request",
        "Freeze the hash ring during normal reads",
        "Give every client a linearizable snapshot",
        "Fallback nodes remember intended owners and deliver their deferred replicas after recovery.",
      ],
      [
        "What do concurrent version siblings represent?",
        "Versions without an ancestry order between them",
        "A duplicate whose first writer always wins",
        "A guarantee that values are byte-identical",
        "A failed TLS handshake",
        "Version context can detect concurrent branches even when it cannot decide their business merge.",
      ],
      [
        "What can a naive cart union get wrong?",
        "A removed item can reappear",
        "Two replicas can never converge",
        "New arrivals always vanish",
        "Every item is automatically charged twice",
        "Union keeps items present on either branch unless deletion is explicitly represented.",
      ],
      [
        "What do Merkle trees help locate?",
        "Divergent key ranges for anti-entropy",
        "The newest DNS record",
        "Whether an HTTP token is authorized",
        "Which datacenter has the cheapest egress",
        "Comparing subtree hashes narrows replica repair to the ranges that differ.",
      ],
      [
        "Which workflow needs stronger coordination than cart reconciliation?",
        "An exclusive claim on the last seat",
        "A public item view count",
        "An asynchronously rebuilt suggestion list",
        "An anonymous theme preference",
        "A duplicate sale has a correctness impact that eventual application merge cannot undo safely.",
      ],
    ],
  ),
  consensus: study(
    "Explain how Raft and Paxos preserve agreement despite competing proposals, failures, and retries.",
    [
      "Trace majority election, replication, commit, and state-machine apply in Raft.",
      "Compare Raft's leader-oriented log with Paxos and Multi-Paxos.",
    ],
    `
## One ordered decision at a time
Consensus lets replicas agree on a value despite some failures; state machine replication agrees on a sequence of commands and applies them deterministically. With three voters, two form a majority; five tolerate two unavailable members if the other three can communicate. A slow or partitioned minority cannot safely claim authority. Availability requires a reachable majority and a sufficiently stable period for progress.

In Raft, candidates increment terms, solicit votes, and normally become leader by majority; voters check log freshness. Followers reconcile conflicting uncommitted suffixes using the preceding index and term. Leaders track match positions. A leader can advance commit by majority replication for an entry from its own term, which also commits preceding entries. Apply committed entries in order and deduplicate client intents so retries do not repeat a state-machine mutation.

In single-decree Paxos, prepare/promise discovers any earlier accepted value for a chosen ballot; accept requests go to a quorum, reusing the highest-ballot accepted value seen in successful prepare responses when present. Multi-Paxos reuses a stable leader to amortize preparation across log positions. Both rely on intersecting quorums. Raft emphasizes log continuity and election restrictions; both require careful membership changes and safe reads.

## Drill
Choose an authority for seat holds partitioned by event. Draw one write with three region voters and mark the acknowledgment point. Model a two-region loss and explain expected failure. Compare strong reads via a quorum-confirmed current leader with low-latency follower browse reads.
    `,
    [
      [
        "What is the majority of five voters?",
        "Three",
        "Two",
        "Four",
        "Five in all cases",
        "A majority contains more than half the configured voters.",
      ],
      [
        "Why does Raft check log freshness when voting?",
        "To prevent electing a leader missing required committed history",
        "To make all candidate clocks identical",
        "To compare server prices",
        "To let every isolated node elect itself",
        "The election restriction helps preserve committed entries across terms.",
      ],
      [
        "What is safe to overwrite after log reconciliation?",
        "A conflicting uncommitted suffix",
        "Any committed prefix",
        "The most recent durable state unconditionally",
        "Every matching entry",
        "Committed history must remain, while conflicting uncommitted entries may be truncated.",
      ],
      [
        "What value does a Paxos proposer use after successful prepare if prior accepted values are reported?",
        "The value attached to the highest reported accepted ballot",
        "The newest client request regardless of prior ballots",
        "An arbitrary value from a nonresponding acceptor",
        "A majority-weighted average of the values",
        "Following the highest accepted ballot preserves any already chosen value.",
      ],
      [
        "Why retain the request ID in the replicated state machine?",
        "To deduplicate retries after an ambiguous response",
        "To avoid electing a leader",
        "To make network partitions impossible",
        "To replace committed log indices",
        "A client may retry after a committed write whose response was lost, so replicas need a stable intent identity.",
      ],
    ],
  ),
  "raft-paper": study(
    "Study Raft's safety arguments through election restrictions, commit rules and membership transitions.",
    [
      "Explain why Raft treats current-term and older-term entries differently during commit.",
      "Reason about log matching and safe membership changes.",
    ],
    `
## Reading checkpoints
Use the paper's presentation abstract and open-access paper. Focus on election restriction, committing entries from previous terms, and membership changes. Trace an entry using index, term, and command identity. If two logs share an entry with the same index and term, the preceding entries also match under Raft's log matching property. The term/index predecessor check makes conflicting followers converge to the leader's prefix.

## Reproduce the old-term hazard
Suppose a leader in term 4 sees an earlier-term entry on a majority. Counting that replication alone does not establish the current leader's safe commit because a future leader can have a conflicting entry with a later term under the election comparison. After a term-4 entry reaches majority and commits, preceding entries in that leader's log commit indirectly. Separate match index, commit index and applied index in your diagram. A client success for a state-changing command should follow the declared durable commit and any state-machine step needed to return its result.

## Operate the quorum
Changing from old to new membership abruptly can let two independent majorities disagree. Joint consensus requires a majority of each configuration during the transition, preserving overlap with both phases. Learners or nonvoting replicas can catch up before membership changes when supported. Compare snapshot installation bandwidth with log replay, and cap concurrent changes while validating replica catch-up.

## Drill
Draw terms and logs for five nodes with one stale candidate. Find the earliest safe acknowledgment and decide if a read should wait for apply. Explain why replacing a voter during a partition could make availability worse.
    `,
    [
      [
        "When can majority replication directly advance the Raft leader's commit index?",
        "When the qualifying entry is from the leader's current term",
        "For every entry regardless of term",
        "Only for entries on one follower",
        "Only when all configured voters approve a read",
        "Raft's current-term restriction prevents treating certain earlier-term replication patterns as safe commits.",
      ],
      [
        "What happens to the earlier prefix once a current-term entry commits?",
        "Its preceding entries in that log become committed",
        "It is removed immediately from every node",
        "Each older entry requires its own new client request",
        "It becomes a speculative branch",
        "Commit of the current-term entry establishes the safe prefix through that index.",
      ],
      [
        "What does a follower check before appending new entries?",
        "The prior index and its term match",
        "The client's OS version",
        "All replicas have identical clocks",
        "Its own term is always lower than the last entry's term",
        "The predecessor check prevents appending onto a different prefix.",
      ],
      [
        "What does joint consensus require?",
        "A majority in each of the old and new configurations",
        "Only a majority of whichever configuration responds first",
        "Every leader ever elected to approve",
        "No votes while copying data",
        "The joint phase overlaps both configurations, preventing two disjoint authorities.",
      ],
      [
        "What is the difference between committed and applied?",
        "Committed is safe to include in the log; applied has executed in the state machine",
        "Applied always precedes commit",
        "Committed means one node saw it; applied means every client did",
        "The terms describe only cache state",
        "A committed entry may wait briefly before a replica applies it and can serve its derived state.",
      ],
    ],
  ),
  "raft-lab": study(
    "Use a visual Raft simulation to explain majority progress, minority isolation, and retry ambiguity.",
    [
      "Predict outcomes during a hand-traced leader loss and compare them with a visualization.",
      "Explain what the simulator demonstrates and what production guarantees need extra evidence.",
    ],
    `
## Run three traces
Use the interactive visualization to follow an election, a replicated command, and a split. For each, pause and record the configured member count, current term, leader, last log term/index and commit boundary. In a five-voter example with a 3/2 split, the reachable three can form a majority; progress follows successful election and replication. The minority can keep an old leader in local memory, but cannot commit a new command there. Once healed, stale terms and conflicting uncommitted suffixes are resolved using protocol rules.

## Add a client and a deadline
Trace a command that reaches a majority just before the response connection is lost. The client sees a timeout and cannot infer whether it committed. A stable request identity and an authoritative operation status support safe retry. For an important read routed to a follower, include a step that verifies it has applied the required position. A visualization illustrates messages; test a real deployment for disk persistence, election timing, snapshot recovery, and resharding separately.

## Drill
Build a log table for one success, one retry, and one rejected minority write. Then double the remote latency and compare the choice of election timeout with desired repair time. Explain why synchronized timeouts or too-short failure detection can create election churn.
    `,
    [
      [
        "How many reachable voters are required in a five-voter deployment?",
        "At least three",
        "At least two",
        "At least one if it is the old leader",
        "Always all five",
        "Three is the smallest quorum that intersects every other five-node majority.",
      ],
      [
        "Can the two-node minority commit a new command under normal Raft quorum rules?",
        "No, it cannot obtain a majority",
        "Yes, if its former leader still accepts TCP connections",
        "Yes, provided both clocks agree",
        "Only if the request body is small",
        "A minority leader may receive requests locally but cannot collect enough matches to commit them.",
      ],
      [
        "What does a timed-out write response prove?",
        "The client lacks a confirmed outcome",
        "The write definitely rolled back",
        "The write definitely committed",
        "The leader's disk is full",
        "A lost or late response leaves the outcome ambiguous even if the command committed.",
      ],
      [
        "How should the client resolve an ambiguous result?",
        "Retry with a stable identity or read authoritative operation status",
        "Use a new identity on every retry",
        "Infer completion from local time",
        "Retry without any limit",
        "A stable identity distinguishes replay of one intent from a second mutation.",
      ],
      [
        "What must be measured outside the illustration?",
        "Durable acknowledgments, recovery and election timing in the deployment",
        "Whether a term number can be written on paper",
        "How wide a diagram is",
        "Whether log rows have column names",
        "A model explains logical progress, while deployment tests exercise storage, timing and network failure modes.",
      ],
    ],
  ),
} satisfies ModuleMaterial;
