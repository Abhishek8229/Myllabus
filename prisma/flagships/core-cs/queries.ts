import { lesson } from "./material.ts";

export const queries = [
  lesson({
    key: "relational-model",
    title: "Relational keys, ER modeling, and normalization",
    minutes: 48,
    summary:
      "Build a schema whose keys protect checkout invariants before considering measured denormalization.",
    objectives: [
      "Map ER cardinality and keys into tables",
      "Use functional dependencies to explain 1NF through BCNF",
    ],
    model: `
~~~text
Customer 1 -- * Order 1 -- * OrderLine * -- 1 Product
OrderLine PK = (order_id, line_no)
~~~

A superkey uniquely identifies rows; a candidate key is minimal. The primary key chooses one candidate; foreign keys enforce references. Record minimum and maximum participation, and make mandatory relationships non-null. Use a bridge table for a many-to-many relationship and constrain its relationship key.
`,
    trace: `
1. Normalize an order row with a list of items into atomic values relative to use (1NF). In a line keyed by (order_id, line_no), customer_id depends only on order_id. Move it to Order for 2NF.
2. Move customer_region when the dependency is order_id -> customer_id -> customer_region, unless the stored value records a historical snapshot intentionally. For 3NF, nontrivial X -> A requires X to be a superkey or A to be prime. BCNF requires a superkey determinant for every nontrivial dependency. A studio example with candidate keys (student, subject) and (student, tutor), plus tutor -> subject, can pass 3NF and fail BCNF.
3. Explain lossless decomposition and whether dependencies remain locally enforceable. If region reporting is too expensive, define who writes a materialized projection, maximum staleness and a reconciliation query.
`,
    tradeoffs: `
| Choice | Payoff | Cost |
| --- | --- | --- |
| Normalized source of truth | Fewer update anomalies | Joins and sometimes harder queries |
| Snapshot field | Preserves historical meaning | Must distinguish it from current profile data |
| Denormalized projection | Faster repeated reads | Invalidation and reconciliation |
`,
    interview: `
**Question.** Why does a billing address appear on both customer and invoice?

**Weak.** Duplicate fields always violate normalization. **Strong.** Current customer address and the immutable billed address have different temporal semantics. Model those separately and explain who updates each.
`,
    quiz: [
      [
        "What is a candidate key?",
        "A minimal unique row identifier",
        [
          "Any set of columns including a unique key",
          "A nullable foreign key",
          "A field that determines no other field",
        ],
        "A candidate key is a minimal superkey.",
      ],
      [
        "What causes the line's customer dependency to violate 2NF?",
        "It depends on only part of the composite key",
        [
          "It depends on the entire key",
          "Its data type is numeric",
          "It is a bridge table",
        ],
        "2NF excludes a non-prime attribute depending on a proper part of a candidate key.",
      ],
      [
        "What makes BCNF stricter in the tutor example?",
        "The tutor determinant is not a superkey",
        [
          "The relation has no candidate key",
          "A prime attribute cannot exist",
          "A functional dependency always requires one column",
        ],
        "BCNF requires every determinant of a nontrivial functional dependency to be a superkey.",
      ],
      [
        "What is intentional duplication on invoices if it stores the address at purchase time?",
        "A historical snapshot",
        [
          "A second current-address authority",
          "An orphan foreign key",
          "A row that lacks atomic fields",
        ],
        "Historical facts can differ legitimately from current profile attributes.",
      ],
      [
        "What must accompany an asynchronous projection?",
        "A freshness and reconciliation contract",
        [
          "Removal of all uniqueness constraints",
          "Guaranteed instant convergence without measurement",
          "A full scan every time a user signs in",
        ],
        "A projection needs a staleness budget and repair plan.",
      ],
    ],
  }),
  lesson({
    key: "join-semantics",
    title: "SQL joins, cardinality, and NULL semantics",
    minutes: 63,
    summary:
      "Fix duplicate totals and missing rows in a checkout report by tracing cardinality and predicate placement.",
    objectives: [
      "Predict inner and outer join output",
      "Avoid aggregation fan-out and NULL traps",
    ],
    model: `
~~~text
orders 10, 11 -> payments (10: failed, 10: approved)
LEFT JOIN on order_id and approved -> (10, approved), (11, NULL)
~~~

A join evaluates a predicate over combinations. Inner joins keep matches. Left joins preserve nonmatching left rows with NULLs. Full outer joins preserve unmatched rows from both inputs, while a cross join produces all pairs. SQL predicates can be UNKNOWN. WHERE keeps TRUE rows only.
`,
    trace: `
1. Move payment status from ON to WHERE and predict which result disappears. The synthetic payment row for order 11 has NULL status and the equality predicate is UNKNOWN.
2. Joining three items and two payments per order produces six combinations if both are joined before aggregation. Aggregate each side at order grain first, or choose EXISTS for a yes/no condition.
3. Compare NOT EXISTS with NOT IN when the subquery contains NULL. Express intentional NULL equality with a supported null-safe comparison such as IS NOT DISTINCT FROM in PostgreSQL.
`,
    tradeoffs: `
| Intent | Pattern | Check |
| --- | --- | --- |
| Preserve orders without payment | LEFT JOIN with matching filters in ON | Result retains orders with no matches |
| Find orders with any successful payment | EXISTS | No row duplication |
| Combine order totals | Aggregate each child first | Verify unique order_id per subquery |

Hash, merge and nested loop joins can implement the same semantics. Resist adding DISTINCT before finding incorrect grain.
`,
    interview: `
**Question.** The report doubled revenue after adding a shipment join. What do you do?

**Weak.** Add DISTINCT everywhere. **Strong.** State the grain at every step, build a one-order fixture with multiple children, preaggregate at the intended grain and test unmatched and NULL cases.
`,
    quiz: [
      [
        "Why does order 11 vanish after moving the filter?",
        "WHERE excludes UNKNOWN on its NULL status",
        [
          "Left joins always drop unmatched rows",
          "The row duplicates its identifier",
          "The engine turns every join into a cross join",
        ],
        "The WHERE predicate runs on the NULL-extended result.",
      ],
      [
        "How many pairs result from three items and two payments?",
        "Six",
        ["Two", "Three", "Five"],
        "Independent child matches multiply before grouping.",
      ],
      [
        "What expresses a positive existence check without duplicate parent rows?",
        "EXISTS",
        [
          "CROSS JOIN",
          "Joining every payment and summing",
          "Sorting by payment status",
        ],
        "EXISTS answers whether any qualifying row exists.",
      ],
      [
        "What can make NOT IN behave unexpectedly?",
        "A NULL in the subquery",
        [
          "A primary key in the parent table",
          "The use of a numeric amount",
          "A nonempty ORDER BY in another query",
        ],
        "A comparison against NULL can make NOT IN evaluate to UNKNOWN.",
      ],
      [
        "What would you inspect first for revenue fan-out?",
        "Row grain before and after each join",
        [
          "WAL durability settings",
          "TLS session tickets",
          "Process stack limits",
        ],
        "Cardinality at each join reveals multipliers introduced ahead of aggregation.",
      ],
    ],
  }),
  lesson({
    key: "window-pipeline",
    title: "SQL windows, CTEs, and mutation semantics",
    minutes: 49,
    summary:
      "Use a deterministic query pipeline and choose an appropriate data-removal operation with engine-specific guarantees.",
    objectives: [
      "Trace logical query processing and window frames",
      "Use CTE staging and deterministic ordering",
      "Compare DELETE and TRUNCATE",
    ],
    model: `
~~~text
FROM/JOIN -> WHERE -> GROUP BY -> HAVING -> window -> SELECT -> ORDER/LIMIT
parse -> rewrite -> plan -> execute        (engine lifecycle)
~~~

Window functions compute over rows without collapsing them. PARTITION BY defines a group, ORDER BY specifies peers and order, and the frame determines which rows participate. ROW_NUMBER with a stable tiebreaker picks exactly one row; RANK can retain ties.
`,
    trace: `
~~~sql
WITH ranked AS (
  SELECT order_id, customer_id, created_at,
         ROW_NUMBER() OVER (
           PARTITION BY customer_id ORDER BY created_at DESC, order_id DESC
         ) AS position
  FROM orders
)
SELECT order_id, customer_id FROM ranked WHERE position = 1
~~~

1. Trace two rows with the same created_at and verify the tiebreaker. An earlier WHERE condition changes which input rows the window sees, while a filter in the outer query selects results after ranking.
2. For row-by-row running totals specify ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW. A peer-aware default can include both same-timestamp rows in one step. CTE inlining and materialization depend on the engine, options, and query shape.
3. Compare selective DELETE using a predicate to TRUNCATE for all rows. In PostgreSQL TRUNCATE takes ACCESS EXCLUSIVE, is transactional, and has separate trigger and identity handling. Other engines differ. Inspect replication, locks and retention requirements before deciding.
`,
    tradeoffs: `
| Choice | Good fit | Cost or caveat |
| --- | --- | --- |
| ROW_NUMBER | Exactly one deterministic winner | Specify a total order |
| RANK | Preserve ties | Gaps appear after ties |
| DELETE | Scoped removal and row triggers | Table churn or large transaction |
| TRUNCATE | Whole-table removal | Locking and engine-specific semantics |
`,
    interview: `
**Question.** Your largest orders query picks a different row on successive runs. Why?

**Weak.** The database lost rows. **Strong.** Find ties and define which row should win. Include a unique tiebreaker, distinguish window order from final output order and test peer rows.
`,
    quiz: [
      [
        "Why filter position in the outer query?",
        "The window result is computed after inner WHERE",
        [
          "It makes all filters execute first",
          "CTEs always prevent parallelism",
          "Window functions cannot assign ordering",
        ],
        "An outer stage can filter values computed by the inner window.",
      ],
      [
        "Which ranking retains equal rank for ties with gaps afterwards?",
        "RANK",
        ["ROW_NUMBER", "COUNT", "DENSE_RANK"],
        "RANK assigns equal ranks to peers and leaves gaps after them.",
      ],
      [
        "What makes the selection deterministic?",
        "A unique secondary ordering key",
        [
          "Ascending output order alone",
          "Larger result buffers",
          "Two SELECT statements in a loop",
        ],
        "A total order fixes the chosen row when timestamps tie.",
      ],
      [
        "What lock does PostgreSQL TRUNCATE require?",
        "ACCESS EXCLUSIVE",
        ["A row share lock only", "No lock", "A single tuple lock"],
        "PostgreSQL TRUNCATE takes an ACCESS EXCLUSIVE table lock.",
      ],
      [
        "Which operation deletes only selected expired records?",
        "DELETE with a predicate",
        [
          "TRUNCATE with an implicit filter",
          "A window function",
          "A read-only CTE",
        ],
        "DELETE can select rows with a predicate.",
      ],
    ],
  }),
  lesson({
    key: "plan-loops",
    title: "Reading EXPLAIN ANALYZE estimates, loops, and buffers",
    minutes: 48,
    summary:
      "Investigate a real plan-reading question and use cardinality and loop evidence to prioritize database work.",
    objectives: [
      "Interpret estimated versus actual rows",
      "Reason about multiplied work and inclusive timing",
    ],
    model: `
~~~text
Nested Loop
  -> outer scan: estimated 20, actual 8000, loops 1
  -> inner index probe: actual time 0.021..0.026 ms, rows 1, loops 8000
~~~

Planner cost units describe relative estimated costs. Actual elapsed per-loop times and rows describe observed execution. Node timings and buffer counters can include child activity. In PostgreSQL repeated-node displayed times and rows are per-loop averages.
`,
    trace: `
1. Multiply 0.026 ms by 8,000 to estimate 208 ms of cumulative inclusive elapsed time at the inner node. Do not add it to the parent's inclusive time or treat parallel worker sums as wall time.
2. The outer estimate is low by 400x. Check stale statistics and correlation or skew before forcing a join. Compare a nested loop for small selective inputs, a hash join with build memory and possible spills, and a merge join with compatible ordering.
3. Run EXPLAIN (ANALYZE, BUFFERS) on a representative sanitized read in staging. The ANALYZE option executes the statement. Use a plain EXPLAIN or an isolated disposable setup for mutations. Check shared hits vs reads and temp activity; a shared read can still hit OS cache.
`,
    tradeoffs: `
| Observation | Next experiment |
| --- | --- |
| Estimate far below actual | Refresh stats or model correlated predicates |
| Repeated expensive inner probe | Fix selectivity, indexing or plan shape |
| Temp reads/writes | Identify sort or hash spill and test bounded memory changes |
`,
    interview: `
**Question.** The inner scan is 0.026 ms. How can it dominate latency?

**Weak.** It is too small to matter. **Strong.** Multiply by loop count, explain inclusive timings, and compare actual cardinality to the estimate that led to repeated work.
`,
    quiz: [
      [
        "What does 0.026 ms usually describe here?",
        "Average per-loop end time at the node",
        [
          "Global execution time",
          "Estimated planner cost",
          "Time for 8,000 loops taken together",
        ],
        "PostgreSQL presents actual timings as averages for repeated loops.",
      ],
      [
        "What approximate cumulative time does it produce?",
        "208 ms",
        ["8 ms", "0.208 ms", "26 seconds"],
        "Multiplying 0.026 ms by 8,000 gives 208 ms.",
      ],
      [
        "What estimate error is shown?",
        "400 times too low",
        ["2 times too high", "20 times too high", "No error"],
        "The outer scan returns 8,000 rows against an estimate of 20.",
      ],
      [
        "Why avoid adding parent and child timings?",
        "The parent time can already include child work",
        [
          "All timings ignore actual execution",
          "Children always run after finishing the parent",
          "Costs cannot be recorded as numbers",
        ],
        "Plan-node timings can be inclusive.",
      ],
      [
        "What does ANALYZE do?",
        "Execute the statement",
        [
          "Read only catalog metadata",
          "Rewrite every query as SELECT",
          "Disable buffer reporting",
        ],
        "EXPLAIN ANALYZE executes the statement to collect actual measurements.",
      ],
    ],
  }),
  lesson({
    key: "plan-workbench",
    title: "Interactive plan lab and safe query tuning",
    minutes: 40,
    summary:
      "Use a plan visualizer to compare two sanitized checkout reads and document the observed trade-offs.",
    objectives: [
      "Compare matching plan captures",
      "Show evidence for improvement with invariant checks",
    ],
    model: `
~~~text
fixture -> baseline plan -> one bounded change -> candidate plan
                      \-> result identity and regression checks
~~~

Use the linked visualizer with synthetic EXPLAIN JSON or a built-in sample only. A visualizer surfaces repeated work and skew, while the engine metadata and row results remain the authority. Recheck that candidates use the same data and parameters.
`,
    trace: `
1. Create a toy orders data set with skew by customer and a small set of OPEN rows. Run EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) around a bounded read filtering customer and status, sorting newest first. Use a deterministic tiebreaker.
2. Compare a candidate index on (customer_id, status, created_at DESC, order_id DESC). Record plan shape, row estimate ratios, execution times across repeated warm and cold-like runs, buffer activity and matching result IDs.
3. Hand the reviewer two annotated plans, p50/p99 over repeated queries and index size or write impact. If a scan wins for wide result sets, record parameter ranges and measure prepared-plan behavior separately.
`,
    tradeoffs: `
| Proxy for success | Missing evidence |
| --- | --- |
| Lower cost estimate | Observed time and buffer behavior |
| Index scan appears | Stable wins across access patterns |
| One faster run | Variation, cache conditions and write costs |
`,
    interview: `
**Question.** The new index appears in the visualizer. Do you ship it?

**Weak.** The diagram is green, so yes. **Strong.** Verify output equivalence, run with skewed inputs and inspect hot/cold behavior, write overhead, and rollback. Show the evidence that supports the access pattern.
`,
    quiz: [
      [
        "What should be uploaded to a public visualizer?",
        "Synthetic plans or tool-provided samples",
        [
          "Private SQL with customer literals",
          "Credentials alongside the plan",
          "A production trace with sensitive IDs",
        ],
        "Use synthetic plan data for public tools.",
      ],
      [
        "What must remain the same between controlled comparisons?",
        "Input parameters and representative data",
        [
          "The selected physical operator",
          "The number of indexes",
          "The predicted cost",
        ],
        "Matching inputs make the before-and-after experiment interpretable.",
      ],
      [
        "What establishes correctness after tuning?",
        "Identical ordered results using the same stable key",
        [
          "Fewer estimated rows alone",
          "A change in chart color",
          "A larger index size",
        ],
        "Compare result identity, including deterministic ordering where relevant.",
      ],
      [
        "Why test common and rare customers?",
        "Skew may change the best plan",
        [
          "Rare customers cannot use indexes",
          "SQL forbids preparing queries",
          "Sort direction cannot be changed",
        ],
        "Data distribution can change selectivity and the best operator.",
      ],
      [
        "Which extra cost should an index decision include?",
        "Index maintenance on writes",
        [
          "Time spent reading the visualizer",
          "WAN DNS TTL",
          "Kernel mode count alone",
        ],
        "An index consumes space and adds maintenance to mutations.",
      ],
    ],
  }),
];
