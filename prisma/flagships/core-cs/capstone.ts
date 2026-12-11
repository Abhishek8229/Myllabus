import { lesson } from "./material.ts";

export const capstone = [
  lesson({
    key: "incident-trace",
    title: "Capstone I: establish impact and trace the checkout request",
    minutes: 80,
    summary:
      "Start a production checkout audit with a synthetic incident packet, a request contract, and a defensible network diagnosis.",
    objectives: [
      "Build a multi-tier request and identity trace",
      "Separate DNS, TLS, host ports, and connection pool failures",
      "Define a safe containment order",
    ],
    model: `
### Incident brief

You own a multi-tenant checkout service in two regions. At 14:02 UTC a canary changed upstream connection reuse and deployed a background file scan. Traffic also rose from 400 to 900 requests/s. Incident traffic is synthetic. At the 400 requests/s baseline, API p99 was 260 ms and 5xx 0.15%. In the affected canary at 900 requests/s, p99 is 2.8 s and 5xx 8.2%. The browser reports intermittent CORS errors and customers report ambiguous orders.

~~~text
Browser -> recursive DNS -> regional TLS edge
        -> L7 /checkout route -> API reactor -> bounded worker pool
                                  |-> DB pool -> PostgreSQL -> WAL
                                  |-> checkout provider (pooled TCP+TLS)
                                  +-> disk-backed catalog shared with file scan
Browser -> /status (GET or SSE) -> edge -> API state reader
~~~

The API takes an authenticated, tenant-scoped POST /checkout with a stable idempotency key, SKU lines and currency. Repeating identical intent returns the same durable outcome, including pending; conflicting intent with the same key returns 409. GET /status returns authorized state without a write. Concurrent reservations never make available stock negative and at most one external charge occurs for a logical checkout. Redact claims, cookies and customer fields at collection.
`,
    trace: `
### Milestones 1–2 · impact and network

1. Start a timeline, define success, and compare canary and control cohorts at matched offered load. Hold canary expansion if p99 exceeds 400 ms or 5xx exceeds 0.5% for two consecutive one-minute windows. Report failed, shed and in-flight attempts in the denominator. Split browsers by origin and distinct transport version.
2. Build a trace with request_id, trace_id, parent_span_id, region, pod, timestamp, duration_ms, dependency, outcome and remaining_budget_ms. Use monotonic durations within each process and wall-clock correlations with measured clock skew. Annotate left-to-right arrival, readiness queue, worker queue, DB acquisition, downstream dial and response. Never sum cohort percentiles or overlapping child spans.
3. Use these synthetic matched-cohort observations.

~~~text
signal                              control     canary
DNS cold p99                         18 ms      165 ms
TLS new connection p99               39 ms      330 ms
new downstream connects             110/s       610/s
provider pool lease p99              10 ms      410 ms
connect EADDRNOTAVAIL                  0/s        41/s
source candidate ports/proxy IP      28000       28000
recent tuple reuse interval           60 s        60 s
~~~

4. Resolver snapshots: one resolver still holds the old edge for 170 s; another already has the replacement. TLS samples contain both full handshakes and retries, with reused connections fast. Before changing certificates or timeouts, compare endpoint SAN/SNI, successful session reuse, RTT and capture results at both ends. Draw a TCP sequence diagram with a successful flow, a SYN-only failure, and a local allocation failure before a SYN.
5. Widening the port range is not the primary repair: at 610 new dials/s times 60 s, roughly 36,600 recent tuples can be needed under a simplified same-destination assumption, before other sockets. Verify concentrated destination tuples and distinguish host-side allocation, NAT-table pressure, and app pool waiting. Roll back per-request dialing, restore bounded connection reuse and test idle eviction and draining. Reduce retries during overload. Compare before/after connect errors and reuse without suppressing evidence.

| Request | Cohort | Synthetic milestones, elapsed ms from request start | Outcome |
| --- | --- | --- | --- |
| r-101 | Control, fresh browser connection | DNS 14, TCP 25, TLS 53, edge 57, worker starts 65, DB commit 120, provider reply 141 | 201 at 155 ms |
| r-102 | Canary, cold connection | DNS 158, TCP 182, TLS 486, edge 490, worker starts 570, DB provisional commit 630, pool acquired 950, dial fails locally at 951 with no emitted SYN | 202 pending at 963 ms |
| r-103 | Canary, reused browser connection | Existing edge socket at 0, worker starts 28, DB provisional commit 95, pool acquired 130, SYN attempts at 131 and 331, no SYN-ACK by dial deadline 631 | 202 pending at 642 ms |

Use r-102 to distinguish connection allocation from handshake loss, and r-103 as an example where a second capture is needed to localize the path failure. Treat the returned pending order as durable. The status request must report that state consistently until reconciliation reaches a terminal outcome.
`,
    tradeoffs: `
| Triage option | Main benefit | Guardrail |
| --- | --- | --- |
| Pause canary and restore pool reuse | Reduces connect churn and setup | Cap pool size and detect stale leases |
| Keep old and new edges healthy during TTL overlap | Maintains reachability with mixed caches | Test both IP families and verify upstream TLS independently |
| Lower future DNS TTL before a migration | Shortens future cache grants | Cannot shorten already cached records |
| Enlarge port range after capacity analysis | Increases one resource budget | Confirm bottleneck and bound downstream load first |

Deliver an incident timeline, an annotated layer/request diagram, three trace records with contrasting outcomes, and two rejected hypotheses with evidence. Preserve unresolved possibilities for the next milestone.
`,
    interview: `
**Question.** DNS, TLS and pool wait all rose. Which do you fix first?

**Weak.** Blame DNS and raise every timeout. **Strong.** Contain the rollout, distinguish phases by trace, and explain why correlated peaks can have separate triggers. Restore reuse safely, preserve security checks, and show which failure modes remain.
`,
    quiz: [
      [
        "What separates local port allocation failure from a dropped SYN?",
        "The failed local attempt can end before any SYN is emitted",
        [
          "Both always finish with a TLS alert",
          "Both show successful HTTP response",
          "The DNS TTL is zero in either case",
        ],
        "Correlate a local allocation error with capture showing no SYN.",
      ],
      [
        "What rough tuple demand follows from the capstone assumptions?",
        "36,600",
        ["610", "28,000 exactly", "3,660"],
        "The simplified estimate is 610 new connections per second times 60 seconds.",
      ],
      [
        "Which signal distinguishes stale recursion from failed TLS validation?",
        "Resolver answer and remaining TTL alongside handshake result for its address",
        [
          "Overall p99 alone",
          "Number of worktree files",
          "A browser's page title",
        ],
        "Per-resolver answers and per-endpoint handshakes isolate different layers.",
      ],
      [
        "What should happen when an idempotency key is reused with different intent?",
        "Return a conflict",
        [
          "Execute both when the pool is free",
          "Return success for any request",
          "Use CORS as the deduplication key",
        ],
        "Idempotency keys must match the original normalized intent.",
      ],
      [
        "Which change should be canaried before increasing raw port budget?",
        "Restore bounded upstream connection reuse",
        [
          "Remove TLS verification",
          "Disable DNS TTL caching globally",
          "Retry indefinitely",
        ],
        "Connection reuse addresses the measured churn while retaining explicit capacity bounds.",
      ],
    ],
  }),
  lesson({
    key: "incident-runtime",
    title: "Capstone II: break the worker deadlock and page-cache churn",
    minutes: 85,
    summary:
      "Reconstruct a real-looking wait cycle and working-set failure, then propose reversible runtime fixes.",
    objectives: [
      "Build a lock ownership timeline",
      "Diagnose file page-cache thrashing from counters",
      "Design bounded and cancellation-safe work scheduling",
    ],
    model: `
~~~text
queue waits -> reactor? -> executor? -> held application lock?
host latency -> runnable? -> blocked? -> page refault? -> storage?
~~~

After network containment, canary timeout rate drops but API p99 remains 1.7 s. Eight workers in one replica are blocked. Runtime thread IDs and request spans are more granular than process membership. Some requests wait on ready work that cannot run when the executor is held; separate queue pressure from established lock cycles.
`,
    trace: `
### Milestones 3–4 · concurrency and memory

1. Inspect the synthetic process and worker snapshots over two samples 500 ms apart.

~~~text
worker 21 request a holds inventory(42), waits payment(42)
worker 33 request b holds payment(42), waits inventory(42)
workers 24..29 wait on inventory(42) or the backed-up work queue
queue capacity 64/64, event-loop lag 8 ms, worker queue age p99 790 ms
process group CPU throttled 3 ms/s, blocked tasks 18, swap-in 0
catalog-reading cgroup file refaults 4100/s, major faults 1200/s
read p99 78 ms (control 4 ms), recent scanner throughput 620 MiB/s
~~~

2. Draw a wait-for graph and distinguish the two holders from downstream waiters. Stop admission before draining. Confirm whether either request made a provider call and reconcile any uncertain result using its stable external key. Test rollback/restart only after durable and in-flight outcomes are accounted for.
3. Enforce one total lock order in all paths; avoid network calls while holding locks. Use barriers to start conflicting requests deterministically and prove progress with order fixed. Inject a cancelled waiter, a full work queue and a stalled downstream. Require bounded queue capacity, a deadline, explicit overload response, and release of locks, permits and pool leases on every path. Do not let workers wait on more work in the same saturated executor.
4. Compare scanner paused versus scanner rate-limited at the same offered load. Read host and cgroup memory pressure, file refault counters, major faults and storage latency. Near-zero swap plus repeated file refaults supports file-cache churn, and does not imply anonymous memory was swapped out. Segregate the scanner's memory and I/O budget or limit scan concurrency; compare the synchronized time series.
5. Record the worker pool's observed service time and model utilization. At 900 requests/s and 40 ms mean worker service time, about 36 jobs are active across the service under steady assumptions. Check distribution across replicas and stage-specific p99. Never scale workers past the database and dependency budgets.
`,
    tradeoffs: `
| Remediation | Demonstrate | Measure separately |
| --- | --- | --- |
| Total lock order | Conflicting requests complete under deterministic interleaving | Remaining lock hold and wait durations |
| Bounded queues and admission | Memory bounded and overload reported | Dropped work and unrelated route availability |
| Scan rate control/isolation | File refaults and read p99 fall at matched load | Scan completion time and freshness |
| Warm cache carefully | Normal hot path recovers | Impact of warming on shared I/O |

Deliver a wait-for graph, before/after resource timing table, representative authorized command plan for ps/ss/lsof/vmstat and narrow strace evidence, and pseudocode for acquisition, deadline, failure, release and shutdown. Include a scenario where the suspected owner progresses to show how you ruled out saturation as the same problem.
`,
    interview: `
**Question.** After increasing connection reuse, why is checkout still timing out?

**Weak.** TCP tuning was wrong. **Strong.** The first change removed one bottleneck. Prove the wait cycle and file reclaim separately, estimate capacity, and show the p99 impact of each intervention at the same offered load.
`,
    quiz: [
      [
        "Which pair is deadlocked in the snapshot?",
        "Workers 21 and 33",
        [
          "Every blocked worker",
          "Only workers 24 and 25",
          "The reactor and kernel scheduler",
        ],
        "Workers 21 and 33 hold resources the other needs.",
      ],
      [
        "What prevents this circular wait at design time?",
        "One consistent lock acquisition order",
        [
          "An infinite lock timeout",
          "Adding retries while holding the first lock",
          "Increasing the queue capacity to unbounded",
        ],
        "Common resource ordering prevents the demonstrated wait cycle.",
      ],
      [
        "How do you interpret high file refaults and zero swap-in?",
        "File-backed pages may be repeatedly evicted and reloaded",
        [
          "All affected memory must be anonymous swap",
          "There is no memory pressure",
          "The database necessarily lost a commit",
        ],
        "File cache churn does not require anonymous swap activity.",
      ],
      [
        "What change isolates the scanner hypothesis?",
        "Limit or pause the scanner at matched offered load",
        [
          "Disable all service metrics",
          "Add database retries first",
          "Change all hosts' RAM simultaneously",
        ],
        "A matched intervention helps causally attribute reclaim and read latency.",
      ],
      [
        "What is estimated active worker demand at 900/s and 40 ms?",
        "36",
        ["9", "90", "360"],
        "The steady estimate multiplies 900 operations per second by 0.040 seconds.",
      ],
    ],
  }),
  lesson({
    key: "incident-data",
    title: "Capstone III: fix SQL contention and audit edge security",
    minutes: 100,
    summary:
      "Design a transactional and browser-safe repair for slow reservation writes, blocked MVCC cleanup, and inconsistent authorization.",
    objectives: [
      "Rewrite a hot request path and validate the plan",
      "Distinguish row locks from snapshot-induced retention",
      "Verify JWT, CORS, CSRF, and binding at the correct boundaries",
    ],
    model: `
~~~text
browser -> edge origin policy -> authenticate + authorize tenant
       -> idempotency/state transaction -> outbox -> provider adapter
                      |-> ordered inventory reservations
~~~

A request provisionally reserves stock before contacting the provider. Keep idempotency, durable order state and events in a short transaction with explicit constraints. Avoid creating fresh external intent when an acknowledgment is lost. CORS, authentication, and authorization are independent decisions made before the protected effect.
`,
    trace: `
### Milestones 5–6 · storage and security

1. In the synthetic PostgreSQL snapshot, the status lookup reads 240,000 order rows to find 17 for one tenant, while a writer holds inventory rows for 1.4 seconds while awaiting payment. Another reporting transaction has kept a snapshot for 27 minutes. Use the saved EXPLAIN (ANALYZE, BUFFERS) observations and pg_stat_activity/pg_blocking_pids evidence to distinguish scan cost, blocked writes and retained old versions. A slow lookup can make some transactions hold locks longer; an index does not itself release conflicting locks.
2. Use a staging data set with tenant skew. Use bound parameters for tenant, status and all external values. Validate result identity and compare before/after plan, buffers, wall time, lock waits and write cost.

~~~sql
SELECT order_id, total, created_at
FROM orders
WHERE tenant_id = $1 AND status = $2
ORDER BY created_at DESC, order_id DESC
LIMIT 20;

CREATE INDEX orders_tenant_status_recent
ON orders (tenant_id, status, created_at DESC, order_id DESC);

UPDATE inventory
SET available = available - $1
WHERE tenant_id = $2 AND sku = $3 AND available >= $1
RETURNING available;
~~~

3. Validate positive quantities, enforce a unique (tenant_id, sku) inventory key and backstop the conditional update with CHECK (available >= 0). Reserve multiple SKUs in deterministic key order and roll back all when one is unavailable. Enforce unique (tenant_id, idempotency_key), persist request fingerprint and result reference, and write outbox in the same commit. Perform the provider call afterward; reconcile with the same provider key. Under deadlock or serialization abort, retry the complete database transaction with jitter only when policy permits within the remaining deadline. Exercise response-loss-after-commit and failure-before-commit separately.
4. Synthetic security samples: the edge wrongly requires a bearer token on a credential-free preflight from a trusted origin, preventing the actual request; a direct client with a valid signature but wrong audience currently receives order data; an allowed browser uses a cookie without the expected CSRF protection; incorrect Vary behavior mixes origin-dependent response headers. Test an expired token on the actual request after a successful preflight and verify that it still fails.
5. Route preflight with the intended origin, method and header policy. Authenticate the actual request with trusted key/algorithm, issuer, audience and time checks, then authorize resource ownership. Credentialed cross-origin responses specify the exact permitted origin, with Vary: Origin when responses vary by origin. Use appropriate CSRF protection for cookie-backed mutations, parameters for SQL data, and context-appropriate output encoding. Fail closed during issuer outage or after trusted key retention expires.
`,
    tradeoffs: `
| Test | Expected |
| --- | --- |
| Same tenant, key and fingerprint after lost acknowledgment | Same order and no duplicate charge |
| Same key and different fingerprint | Conflict with no mutation |
| Last unit reserved concurrently | One success, one insufficient-stock result |
| Valid token from unintended audience | Authentication denied |
| Valid token but wrong resource tenant | Authorization denied, no data disclosed |
| Disallowed origin or missing appropriate CSRF proof | Browser sharing denied or mutation rejected, per request type |
| Allowed origin, valid token, pending payment | Authorized pending status with bounded follow-up |

Deliver a pair of annotated query plans or synthetic matching plan records, a three-session blocker and horizon trace, a relational invariant sketch, and a browser/origin/token outcome matrix. Include rollout/rollback for the index and code paths and an evidence-based check on data retention of telemetry.
`,
    interview: `
**Question.** Does fixing the slow query also fix wrong-audience tokens?

**Weak.** Yes, the p99 mix returns to normal. **Strong.** Database improvements shorten unsafe windows but policy correctness is independent. Prove authorization with explicit negative tests and check latency and locks separately.
`,
    quiz: [
      [
        "What makes two identical checkout requests converge?",
        "Durable tenant-scoped key plus same fingerprint and reusable outcome",
        [
          "A browser-only flag",
          "An in-memory counter reset at restart",
          "The TCP session ID alone",
        ],
        "A durable idempotency record survives timeouts, retries and process restarts.",
      ],
      [
        "How do you prevent a negative inventory balance under multiple writers?",
        "Conditional update with verified quantity and durable transaction",
        [
          "Read the value and decrement later in separate operations",
          "Use a client timer",
          "Lock a single arbitrary app instance",
        ],
        "The conditional database update applies the availability predicate atomically.",
      ],
      [
        "What can a 27-minute snapshot affect?",
        "Vacuum's ability to remove versions still visible to it",
        [
          "Only CORS header selection",
          "TLS certificate creation",
          "TCP send window alone",
        ],
        "An old snapshot can hold back removal of old row versions.",
      ],
      [
        "What should a valid signature with wrong audience produce?",
        "Authentication denial for this service",
        [
          "Access if the request is same-origin",
          "A new signed token from the API",
          "A database retry",
        ],
        "Verify the audience alongside signature and other required claims.",
      ],
      [
        "What is the evidence of a better candidate query plan?",
        "Equivalent result and measured improvement across representative inputs",
        [
          "Only lower estimated cost",
          "Only a different operator name",
          "The absence of one slow log line",
        ],
        "Change approval requires both result equivalence and observed effects.",
      ],
    ],
  }),
  lesson({
    key: "incident-defense",
    title: "Capstone IV: canary, incident report, and diagnostic defense",
    minutes: 80,
    summary:
      "Close the production audit with a staged canary, a scored portfolio, and a timed SDE-1/SDE-2 mock defense.",
    objectives: [
      "Define release gates and rollback for layered changes",
      "Communicate evidence, uncertainty, and trade-offs",
      "Score and extend a complete diagnostic portfolio",
    ],
    model: `
~~~text
hypothesis -> scoped reproduction -> one change -> canary -> compare gates
                                          failure -> rollback and reconcile
~~~

Capstone deliverables form one portfolio: architecture and sequence diagrams, incident timeline, correlation schema and synthetic traces, network and Linux evidence, lock and memory fixes, SQL changes/rollback, authentication and origin matrices, and a concise post-incident report. Include owners and evidence links inside your local portfolio using course-provided fixtures. Separate hypotheses from conclusions and note ambiguity.
`,
    trace: `
### Milestones 7–8 · validate and defend

1. Replay the baseline and every failure individually at 400 and 900 requests/s, then execute the combined incident. Compare identical offered load and route mix. If working without a live test service, use the supplied fixture and present expected outcomes with clearly labeled simulation assumptions.
2. Stage fixes behind a canary in this order: contain rollout and restore bounded transport reuse, isolate scanner and fix lock ordering, ship the short transaction and index plan, and independently verify every security policy. A security deny that closes unintended access should not be undone by a performance rollback. Keep protocol and client compatibility explicit.
3. Gate the 900 requests/s canary at p99 ≤400 ms and 5xx ≤0.5% for each of five one-minute windows. Count 429 and queued work separately and require the same test success mix. Require zero negative stock, duplicate charges, cross-tenant reads, wrong-audience acceptance, accidental early-data mutations and secret-bearing logs across the prescribed cases. Require dependency budgets, queue capacity and rollback time to be honored. Compare tail latency and saturation under measurement.
4. Submit the incident report: impact, affected versions/cohorts, timeline, corroborated causes and contributing factors, mitigations, verification, residual risks and assigned actions. Include release rollback and provider reconciliation steps. Estimate user-visible exposure with explicitly stated denominators. Mark any cause still uncertain and state its next test.
5. Conduct a 35-minute mock defense: 5 minutes to clarify constraints, 10 to trace one failed request, 10 to defend the riskiest change, 5 for failure tests and 5 for trade-offs. An SDE-1 response should accurately trace mechanisms and propose safe checks. An SDE-2 response should connect across layers, quantify budgets and present rollout and containment choices.

### Stretch investigations

- Repeat the canary with blocked UDP, degraded IPv6, or an untrusted upstream certificate. Show transport fallback without relaxing authentication.
- Use a low-memory cgroup and compare bounded scanning with working-set partitioning. Explain changes to file refaults and cache warmup.
- Model retry amplification when one dependency violates its p99 budget. Introduce a retry budget and test loss after commit.
- Add a state-machine adapter for another provider, compare recovery contracts, and exercise an outbox duplicate after a restart.
`,
    tradeoffs: `
### Interview evaluation rubric · 100 points

| Area | Points | Evidence for full credit |
| --- | --- | --- |
| Impact, trace and attribution | 15 | Phase decomposition, matched cohort, correct evidence boundaries, clear hypotheses |
| DNS, TLS and transport | 15 | TTL overlap, validated certificate legs, tuple estimate and safe reuse |
| OS, concurrency and reclaim | 20 | Complete wait graph, safe recovery, measured scheduler/queue/refault experiment |
| Database and LLD | 20 | Equivalent query, justified index, bounded transaction, order invariants and provider reconciliation |
| Security and negative tests | 15 | Correct claim and origin matrix, authorization, CSRF, parameter binding and output handling |
| Release and defense | 15 | Measured gates, clear rollback and reconciliation, precise communication and residual risks |

An invalid charge, negative inventory, wrong-audience acceptance or cross-tenant read fails the safety portion until fixed, even when latency improves. For a portfolio review, report the numeric rubric, attach evidence for every awarded point and name one defensible trade-off per area.
`,
    interview: `
**Question.** Canary p99 is green but the second identical retry produced a new charge. Ship?

**Weak.** Latency is fixed and only one retry is bad. **Strong.** Stop the canary, preserve and reconcile external outcomes and show which durable identity boundary failed. Rerun the retry and mixed-load matrix before releasing.
`,
    quiz: [
      [
        "Why test faults individually and combined?",
        "Single faults isolate attribution while the combined run tests interaction",
        [
          "Only the mixed run can show any causality",
          "Individual faults prove zero p99",
          "Combined tests replace all safety checks",
        ],
        "Isolated and combined tests answer different causality and resilience questions.",
      ],
      [
        "Does a green p99 excuse a duplicate charge?",
        "No, stop and reconcile the failed invariant",
        [
          "Yes if 5xx is below 0.5 percent",
          "Yes if the browser is same-origin",
          "Only during the first canary minute",
        ],
        "Correctness gates remain independent of latency targets.",
      ],
      [
        "How should a latency rollback treat a verified authorization repair?",
        "Keep the security boundary in force",
        [
          "Restore unintended access automatically",
          "Allow wrong-audience tokens temporarily",
          "Use CORS to replace authorization",
        ],
        "Performance rollback must not reopen known authorization failures.",
      ],
      [
        "Which observation should be included with p99 and 5xx?",
        "Offered load, shed work, saturation and route mix",
        [
          "Only the highest traffic user's ID",
          "Only maximum heap reservation",
          "Only the count of roadmap nodes",
        ],
        "Comparisons need comparable load and explicit handling of shed or queued work.",
      ],
      [
        "What distinguishes a defensible senior-level response?",
        "Quantified budgets, evidence, diagnosis, rollout and trade-offs",
        [
          "Pattern names without trace evidence",
          "Repeatedly extending timeouts",
          "A single untested root-cause claim",
        ],
        "A senior defense connects root causes to measurable decisions and their failure modes.",
      ],
    ],
  }),
];
