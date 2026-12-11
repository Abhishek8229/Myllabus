import { lesson } from "./material.ts";

export const transactions = [
  lesson({
    key: "storage-indexes",
    title: "B-Trees, B+ Trees, and LSM storage engines",
    minutes: 49,
    summary:
      "Use access patterns and amplification to choose a storage layout for mixed reads, writes, and ordered scans.",
    objectives: [
      "Trace B+ Tree navigation and LSM flush and compaction",
      "Estimate amplification and explain engine-specific clustering",
    ],
    model: `
~~~text
B+ Tree: root -> internal separator -> ordered leaves
LSM: append log -> memtable -> sorted runs -> compaction
~~~

B-Trees can store entries in internal nodes; B+ Trees organize records or record pointers at leaves with internal separators. Large fan-out cuts tree height. Sorted leaves support ranges. In an LSM family, updates accumulate in memory, flush as sorted runs and are merged in background. Bloom filters help rule out negative point lookups but do not resolve every range read.
`,
    trace: `
1. Assume fan-out 200 and about 200 entries per leaf. Two internal branching steps can address 8 million entries at three page levels before considering fill factors. A 1,000-entry range touches roughly five full leaves after navigation, with boundary and fill effects.
2. Trace an LSM update from WAL and memtable to a table file, then compaction. A newer run can shadow an older value; a tombstone needs retention until all covered older versions can be removed safely.
3. Given 10 GiB of logical writes and 55 GiB of physical engine bytes written including log and compaction, the defined write amplification is 5.5x. Distinguish read amplification and space amplification and state the measurement boundary.
`,
    tradeoffs: `
| Layout | Likely strengths | Failure mode |
| --- | --- | --- |
| B+ Tree | Fast ordered lookup and range access | Page splits and random writes |
| Leveled LSM | Often lower read/space amplification than tiered | More compaction rewrite work |
| Tiered LSM | Often reduces rewrite work | More overlapping runs and temporary space |

Physical order depends on the engine. A clustered primary index can organize table records directly. A PostgreSQL secondary index points into the heap, and one-time CLUSTER does not continuously maintain physical order.
`,
    interview: `
**Question.** A write-heavy key-value workload suffers intermittent tail spikes. Would you move it to an LSM?

**Weak.** LSM writes are always faster. **Strong.** Quantify write and lookup patterns, inspect compaction throughput, disk headroom and read fan-out, then benchmark p99 and recovery with production-like bursts.
`,
    quiz: [
      [
        "Where do B+ Tree records or pointers normally reside?",
        "Leaves",
        ["Internal separators only", "Only the WAL", "The query planner cache"],
        "Internal nodes guide B+ Tree searches toward ordered leaves.",
      ],
      [
        "How much write amplification is shown?",
        "5.5x",
        ["0.18x", "45x", "55x"],
        "The stated ratio is 55 GiB physical to 10 GiB logical.",
      ],
      [
        "What can a Bloom filter rule out?",
        "A key absent from a candidate run",
        [
          "Every false positive",
          "The need for all range merges",
          "Every compaction event",
        ],
        "A Bloom filter may say a key is definitely absent or possibly present.",
      ],
      [
        "Why can compaction affect p99?",
        "It competes for disk bandwidth and CPU",
        [
          "It changes TCP confirmation numbers",
          "It deletes all active transactions immediately",
          "It disables every read cache permanently",
        ],
        "Background merge work can contend with foreground requests.",
      ],
      [
        "Does PostgreSQL CLUSTER maintain that order automatically?",
        "No, later changes can reduce correlation",
        [
          "Yes, each write reorders the whole heap",
          "Only when using TLS",
          "Yes, whenever the cache is warm",
        ],
        "PostgreSQL CLUSTER reorganizes once and future changes do not preserve it automatically.",
      ],
    ],
  }),
  lesson({
    key: "composite-indexes",
    title: "Composite, covering, and clustered index trade-offs",
    minutes: 47,
    summary:
      "Choose an index that serves a concrete lookup and explain when index-only scans still visit table pages.",
    objectives: [
      "Match key order to equality, range, and sort",
      "Explain covering versus physical clustering",
    ],
    model: `
~~~text
search key: (tenant_id, status, created_at DESC, order_id DESC)
payload:    INCLUDE (total)
~~~

Composite B-Tree keys are sorted lexicographically. Equality predicates on leading keys commonly narrow a useful ordered range; later-key predicates may be useful but cannot generally replace the leading prefix. Some engines can use skip scans or other planner strategies. Included payload can enable an index-only path yet increases index size.
`,
    trace: `
1. For tenant=7 and status=OPEN, retrieve the last 20 orders. The diagram's equality prefix supports a range sorted newest first. Check what changes when status is omitted, or when the same index is asked to order all tenants by time.
2. In PostgreSQL, combine index coverage with MVCC visibility. A recently updated heap page might require checking the heap even when the plan says Index Only Scan. Inspect Heap Fetches and compare all-visible pages after vacuum in a training database.
3. Explain that a clustered storage index can hold the rows in key order in some engines. A secondary index might point to a heap tuple or contain a clustered key, depending on the engine. Keep covering and clustering separate in the design.
`,
    tradeoffs: `
| Choice | Strength | Cost |
| --- | --- | --- |
| One composite index | Fits a common ordered lookup | Key order limits other queries |
| Separate indexes | Covers independent filters | Bitmap combinations may lose useful order |
| Cover with INCLUDE | Potentially fewer heap reads | Larger writes and fewer entries per cache page |
`,
    interview: `
**Question.** Why is your new Index Only Scan still doing heap fetches?

**Weak.** The query selected a different index. **Strong.** The selected index covers the columns, but some heap pages are not marked all-visible. Compare Heap Fetches under a stable read workload and after churn.
`,
    quiz: [
      [
        "Which fields are the equality prefix in the example?",
        "tenant_id and status",
        ["created_at and order_id", "total alone", "order_id and total"],
        "Equality on tenant and status fixes the prefix before the ordered range.",
      ],
      [
        "Why can an index-only plan visit the heap?",
        "It may need an MVCC visibility check",
        [
          "It cannot return any included column",
          "All indexes store rows in heap order",
          "Index scans always visit every heap page",
        ],
        "Index entries do not establish per-tuple PostgreSQL snapshot visibility by themselves.",
      ],
      [
        "What changes when status is omitted?",
        "Time order across statuses may require extra work",
        [
          "Time order is always guaranteed globally",
          "The index becomes a hash index",
          "NULL values all disappear",
        ],
        "The index places status before time, so its order is grouped by status.",
      ],
      [
        "What is the write trade-off of adding payload columns?",
        "A larger index consumes more space and maintenance",
        [
          "No additional bytes are stored",
          "WAL becomes unnecessary",
          "The transaction level changes",
        ],
        "Payload increases index footprint and can add write maintenance.",
      ],
      [
        "What does clustering describe in this lesson?",
        "Physical data organization relative to an index",
        [
          "Whether a projected field is included",
          "Whether a query uses DNS",
          "How many nodes the plan includes",
        ],
        "Clustering concerns data placement, while coverage concerns column availability.",
      ],
    ],
  }),
  lesson({
    key: "wal-recovery",
    title: "ACID, write-ahead logging, and ARIES recovery",
    minutes: 52,
    summary:
      "Read a foundational recovery reference and replay a crash without losing committed work or retaining a loser transaction.",
    objectives: [
      "Trace WAL flush ordering",
      "Separate ARIES analysis, redo, and undo",
      "Explain durability versus isolation",
    ],
    model: `
~~~text
LSN 10 A updates P    LSN 20 B updates Q
LSN 30 A commits      crash: disk P older, Q contains B's change
analysis -> redo history -> undo loser B with compensation logging
~~~

Atomicity bounds transaction effects. Consistency means valid transactions preserve declared invariants. Isolation constrains concurrent observations. Durability concerns acknowledged commits within the declared failure model. WAL requires the relevant log to be durable before a dirty data page is persisted, and durable commit acknowledgment needs the commit's log flushed according to the stated policy.
`,
    trace: `
1. Identify A as a winner and B as a loser from the durable log. Establish a starting point using analysis/checkpoint state. Redo history where page LSN shows a relevant update has not been applied. Undo B and record a compensation log record so repeated crashes during recovery can resume correctly.
2. In a steal/no-force system, uncommitted changes may reach disk and commit need not flush every data page. The former creates an undo need and the latter a redo need. Different databases use different mechanisms; PostgreSQL is not an ARIES undo implementation.
3. For a shared log flush taking 3 ms with 12 commits ready, compare individual flushes against group commit. Group commit can amortize flushes but affects perceived latency. A local fsync and a remotely replicated acknowledgment give different failure guarantees.
`,
    tradeoffs: `
| Boundary | Survives | Needs another mechanism |
| --- | --- | --- |
| Local durable log | Covered process or host restart with intact device | Loss of the storage replica |
| Synchronous replicated durability | Covered replica failures within the contract | Correlated failures above quorum assumptions |
| Asynchronous acknowledgment | Lower commit latency | Recent acknowledgments may be lost on failure |
`,
    interview: `
**Question.** The service acknowledged payment but the log was not durable. Is ACID enough?

**Weak.** Yes, it was a transaction. **Strong.** Identify the flush and replication contract used for acknowledgment. Reconcile with an idempotency key and the provider settlement record before declaring what survived.
`,
    quiz: [
      [
        "In ARIES, which transaction is a loser here?",
        "B",
        ["A", "Both A and B", "Neither even if B did not commit"],
        "Analysis identifies B as incomplete at the crash.",
      ],
      [
        "Why redo history before undo?",
        "Reconstruct the logged state before removing loser effects",
        [
          "To make every loser permanent",
          "To discard pages that contain commits",
          "To bypass the log's ordering",
        ],
        "ARIES repeats history before rolling back loser transactions.",
      ],
      [
        "What must precede a dirty page flush?",
        "Flush the relevant WAL records",
        [
          "Flush all unrelated indexes",
          "Force a DNS lookup",
          "Wait for every connection to terminate",
        ],
        "Write-ahead logging makes relevant log durable before the page it describes.",
      ],
      [
        "What does no-force permit?",
        "A commit without flushing every modified data page",
        [
          "A dirty flush without its WAL",
          "Ignoring committed records on restart",
          "An uncommitted transaction to acknowledge as durable",
        ],
        "No-force allows later data flush, so recovery needs redo.",
      ],
      [
        "What helps restart an undo interrupted by a second crash?",
        "Compensation log records",
        [
          "Deleting the entire transaction chain",
          "A larger DNS TTL",
          "Placing all records in the same page",
        ],
        "Compensation logging records undo steps so recovery can make progress after another crash.",
      ],
    ],
  }),
  lesson({
    key: "transaction-isolation",
    title: "Isolation levels, anomalies, and two-phase locking",
    minutes: 53,
    summary:
      "Compare concrete SQL schedules, detect write skew, and justify serializability with bounded retries.",
    objectives: [
      "Trace dirty, non-repeatable, phantom, and write-skew anomalies",
      "Explain growing and shrinking phases of 2PL",
    ],
    model: `
~~~text
T1 snapshot: A on call, B on call -> turn A off
T2 snapshot: A on call, B on call -> turn B off
disjoint writes can preserve row consistency but violate the group invariant
~~~

A dirty read sees uncommitted work. A non-repeatable read sees a row change between reads. A phantom is a qualifying set change for a repeated predicate. Snapshot isolation can prevent these observations in some engines but still admit write skew. Serializable execution must be equivalent to some serial ordering of successful transactions.
`,
    trace: `
1. Draw five schedules: an uncommitted update that rolls back, a repeated single-row read, a repeated range count, two same-row writers, and the on-call invariant. Mark snapshot start, commit and each read.
2. In standard textbook descriptions Read Uncommitted admits dirty reads, Read Committed prevents those, Repeatable Read prevents non-repeatable reads, and Serializable excludes serialization anomalies. PostgreSQL maps Read Uncommitted to Read Committed and its Repeatable Read also excludes phantoms, but the write-skew example can still happen there.
3. In 2PL, acquire locks in a growing phase and release in a shrinking phase, without acquiring more after releasing. Strict variants hold write locks to commit or abort. Protect predicate ranges when needed. Distinguish 2PL from two-phase commit, which coordinates a distributed decision.
`,
    tradeoffs: `
| Option | Good fit | Risk |
| --- | --- | --- |
| Lock an invariant guardian row | Clear small contention domain | Hotspot and wait management |
| Serializable with retries | Multi-row invariants | Abort handling and full transaction retry |
| Snapshot reads | Consistent reporting | Write skew if needed constraints are omitted |

Retry only retryable failures within a bounded deadline and reconstruct the transaction from its beginning.
`,
    interview: `
**Question.** Two successful transactions left zero people on call. Each checked the count first. How?

**Weak.** Add a data read after each update. **Strong.** Show disjoint writes against overlapping snapshots. Use a shared lock/guard or serializable isolation with retries and keep outbound effects outside the retryable database body.
`,
    quiz: [
      [
        "What anomaly is demonstrated by the on-call timeline?",
        "Write skew",
        ["Dirty read", "Phantom by definition", "Page split"],
        "Write skew can violate a cross-row invariant even with disjoint writes.",
      ],
      [
        "How does PostgreSQL treat Read Uncommitted?",
        "As Read Committed",
        ["As Serializable", "As Repeatable Read", "As disabled syntax"],
        "PostgreSQL maps Read Uncommitted to Read Committed.",
      ],
      [
        "What can a predicate re-query observe after a matching insert?",
        "A phantom",
        [
          "A dirty read in all cases",
          "A data race in kernel memory",
          "A TLS replay",
        ],
        "New or removed matching rows can change a predicate's result set.",
      ],
      [
        "What restriction defines 2PL's shrinking phase?",
        "No new locks after releasing a lock",
        [
          "No more commits",
          "No reads during the whole transaction",
          "No locks may be released",
        ],
        "Two-phase locking separates acquisition from release.",
      ],
      [
        "What should a serialization retry replay?",
        "The complete transaction within the retry policy",
        [
          "Only the final write from the stale snapshot",
          "Every external side effect unconditionally",
          "Only the previous COMMIT command",
        ],
        "A fresh full transaction reconstructs decisions from a fresh snapshot.",
      ],
    ],
  }),
  lesson({
    key: "mvcc-horizons",
    title: "MVCC visibility, lock waits, and vacuum horizons",
    minutes: 45,
    summary:
      "Diagnose a database that shows rising lock waits alongside old snapshots and growing heap fetches.",
    objectives: [
      "Read a blocker chain and separate it from vacuum lag",
      "Design short transactions and safe retries",
    ],
    model: `
~~~text
row R: v1 [older, visible to S0] <- v2 [committed, visible to S1]
long-lived S0 -> older versions retained -> cleanup horizon stalls
writer W2 -> waits on row held by writer W1
~~~

MVCC keeps versions and chooses visible tuples based on snapshot rules. Ordinary snapshot reads can proceed while versions change, yet writers on the same row can still wait. Old transactions or held snapshots can prevent removal of versions needed by earlier readers. In PostgreSQL vacuum also updates visibility map information.
`,
    trace: `
1. Start a PostgreSQL Repeatable Read transaction and do an initial select. From another session update and commit. The older transaction keeps its view. Repeat with Read Committed and show that the next statement can see the newer committed version.
2. Simulate a writer that holds a row lock while awaiting an upstream response. Inspect pg_stat_activity wait_event_type, transaction age, and pg_blocking_pids(pid). Compare blocked writer, lock holder, and a separate old snapshot. One may prolong locks while another prolongs tuple retention.
3. Move the upstream call outside the short write transaction. Use an idempotency record and durable state transition. Track oldest transaction, dead tuples, lock wait p99, heap fetches and write overhead across equivalent load.
`,
    tradeoffs: `
| Mitigation | Addresses | Cost |
| --- | --- | --- |
| Bound transaction and lock wait | Long-lived blockers | Retries or explicit conflict results |
| Refresh cleanup settings using measurements | Dead tuple and visibility management | Background work |
| Batch bounded updates | Reduces long lock windows | Requires resumable checkpoints |
`,
    interview: `
**Question.** Vacuum is running but dead tuple counts and checkout timeouts grow. Do you turn vacuum up?

**Weak.** Double vacuum workers. **Strong.** Inspect retained snapshots, blocking PIDs and transaction ages, and distinguish cleanup horizon from row lock duration. Fix opened transactions before measuring vacuum changes.
`,
    quiz: [
      [
        "Can MVCC writers block one another?",
        "Yes, on conflicting writes",
        [
          "Never, by definition",
          "Only if reads are uncommitted",
          "Only when the disk is full",
        ],
        "MVCC versioned reads do not eliminate writer conflicts.",
      ],
      [
        "What can keep an old tuple version from being reclaimed?",
        "A snapshot that can still see it",
        [
          "An expired browser DNS entry",
          "A larger terminal window",
          "A successful TCP handshake",
        ],
        "Cleanup must preserve versions visible to retained snapshots.",
      ],
      [
        "What does pg_blocking_pids help identify?",
        "Blocking database sessions",
        [
          "Which network frame contains ARP",
          "Which tuples hit a TLB",
          "The plan's SQL grammar",
        ],
        "PostgreSQL can report backend PIDs blocking another backend's lock acquisition.",
      ],
      [
        "How can application code reduce held locks during an upstream wait?",
        "Avoid the network wait inside the write transaction",
        [
          "Increase the thread pool without bounds",
          "Hold all inventory rows globally",
          "Retry forever inside the same transaction",
        ],
        "Short write transactions keep database locks away from unpredictable upstream latency.",
      ],
      [
        "When can a second Read Committed statement see a concurrent commit?",
        "When it begins after that commit and uses a new statement snapshot",
        [
          "Never in the same transaction",
          "Only after disabling MVCC",
          "Only by reading uncommitted data",
        ],
        "PostgreSQL Read Committed uses a fresh statement snapshot.",
      ],
    ],
  }),
];
