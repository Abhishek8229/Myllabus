import { lesson } from "./material.ts";

export const design = [
  lesson({
    key: "oop-dispatch",
    title: "OOP contracts, runtime dispatch, and composition",
    minutes: 46,
    summary:
      "Explain four OOP principles through a checkout policy and trace how a dynamic call resolves.",
    objectives: [
      "Distinguish encapsulation, abstraction, inheritance, and polymorphism",
      "Trace vtable-style dispatch",
      "Prefer composition for independent behavior",
    ],
    model: `
~~~text
Checkout -> PricingPolicy.apply(order)
                    |--> StandardPricing
                    +--> PromotionalPricing
runtime object -> implementation table -> selected method
~~~

Encapsulation hides representation and protects invariants. Abstraction exposes the operation and contract a caller needs. Inheritance can share behavior and express subtyping when substitutes obey that contract. Polymorphism makes implementations usable through a shared contract. In common native implementations an object or descriptor can give access to a virtual dispatch table; other runtimes use different mechanisms and may devirtualize calls.
`,
    trace: `
1. Define a pricing contract: never return negative amounts, preserve currency, and expose line-level audit entries. Trace one call through an interface to a promotional implementation and test the same contract suite against both implementations.
2. Model discounts and tax calculation as independent collaborators. Compare composition with subtype combinations for region, membership and tax status. Change one policy without growing the subtype matrix.
3. Draw object lifetime and relationship ownership. Exercise invalid input, zero amount and rounding across line items. Keep monetary rounding policy explicit at the boundary where it applies.
`,
    tradeoffs: `
| Choice | Strength | Risk |
| --- | --- | --- |
| Interface and composition | Swap independent behavior | Indirection for trivial cases |
| Inheritance | Shared behavior and real substitutability | Fragile base contracts |
| Direct function/data | Clear for small stable needs | Less extension structure |
`,
    interview: `
**Question.** Explain runtime dispatch without relying on Java or C++.

**Weak.** Polymorphism means overloading. **Strong.** The interface gives the operation, and receiver identity selects the runtime implementation. A vtable is one implementation mechanism. Demonstrate that both choices preserve the same behavioral contract.
`,
    quiz: [
      [
        "What protects the internal representation of a checkout object?",
        "Encapsulation",
        ["Routing", "Clustered indexing", "Rebasing"],
        "Encapsulation assigns responsibility for access and invariant-preserving updates.",
      ],
      [
        "What selects a virtual implementation at runtime?",
        "The concrete receiver or runtime type",
        [
          "The URL fragment",
          "The row count from an earlier query",
          "The process ID alone",
        ],
        "Dynamic dispatch selects implementation based on the receiver.",
      ],
      [
        "What does abstraction emphasize?",
        "The contract consumers need",
        [
          "All internal fields and locks",
          "The exact heap layout for every runtime",
          "The address of all function tables",
        ],
        "Abstraction presents relevant behavior while hiding internal details.",
      ],
      [
        "Why compose tax and discount policies?",
        "They vary independently",
        [
          "It eliminates rounding decisions",
          "It guarantees no indirect calls",
          "It requires one subclass for every combination",
        ],
        "Composition allows collaborators to vary independently.",
      ],
      [
        "What must substitutes preserve?",
        "The behavioral contract",
        [
          "All private fields",
          "The same source text",
          "The same process stack",
        ],
        "Polymorphic substitutes must preserve caller-observable promises.",
      ],
    ],
  }),
  lesson({
    key: "solid-refactor",
    title: "SOLID refactoring under changing requirements",
    minutes: 53,
    summary:
      "Refactor a checkout workflow around real change boundaries while preserving behavior and limiting new interfaces.",
    objectives: [
      "Apply all five SOLID principles to one design",
      "Use before-and-after pseudocode and contract tests",
    ],
    model: `
~~~text
before: Checkout -> validate + price + persist + call vendor + notify
after:  Checkout -> PricingPolicy
                 -> OrderStore
                 -> PaymentGateway
                 -> Outbox in committed transaction
~~~

Single Responsibility groups behavior that changes for one reason. Open/Closed keeps stable logic open to extension through deliberate seams. Liskov Substitution keeps behavioral contracts valid. Interface Segregation narrows dependencies to what callers need. Dependency Inversion directs high-level policy toward abstractions rather than concrete infrastructure.
`,
    trace: `
1. Before refactor, draw conditionals for vendor and region scattered across Checkout. Establish characterization tests: valid purchase, duplicate retry, reservation failure and timeout with unknown outcome.
2. After refactor, define result contracts: authorized, declined, unknown. Adapter implements PaymentGateway and maps vendor behavior. A worker reads only OutboxReader, while checkout writes through OutboxWriter in the relevant transaction. A retry decorator must preserve unknown versus declined semantics.
3. Test addition of one tax region and one new provider without touching unrelated policy. Run integration against a fake adapter and verify the real adapter separately. Ensure notification publication follows durable state.
`,
    tradeoffs: `
| Pulling apart | Reason | Limit |
| --- | --- | --- |
| Pricing from persistence | Independent change cadence | Keep stable shared data definitions |
| Readers from writers | Narrow contracts | Avoid redundant one-method wrappers without need |
| Vendor adapter from workflow | Dependency inversion and testability | Preserve real timeout and error semantics |
`,
    interview: `
**Question.** A new provider returns asynchronous status. How do you preserve substitutability?

**Weak.** Return false from every pending call. **Strong.** Model pending/unknown explicitly at the contract, require callers to reconcile, and prove all providers obey the revised state transition expectations.
`,
    quiz: [
      [
        "Which principle suggests separate reasons for changes?",
        "Single Responsibility",
        [
          "Liskov Substitution",
          "Interface Segregation alone",
          "Open/Closed alone",
        ],
        "Single Responsibility groups behavior with one reason to change.",
      ],
      [
        "What breaks Liskov Substitution in this case?",
        "Mapping unknown outcomes to definite declines",
        [
          "Providing different private data layouts",
          "Using a different test runner",
          "Returning an allowed authorized result",
        ],
        "Changing the meaning of an outcome violates a caller's behavioral contract.",
      ],
      [
        "What illustrates Interface Segregation?",
        "Giving a read-only worker OutboxReader",
        [
          "Giving every caller all write operations",
          "Using one process for all workflows",
          "Making read operations public to everyone",
        ],
        "Clients should depend only on operations they need.",
      ],
      [
        "What illustrates Dependency Inversion?",
        "Checkout depends on PaymentGateway as a contract",
        [
          "Checkout reads a vendor SDK's private state",
          "Vendor infrastructure dictates the core workflow API",
          "The caller rewrites each adapter",
        ],
        "High-level policy depends on a stable abstraction.",
      ],
      [
        "How can an extension remain safe?",
        "Preserve contract tests and test the real adapter",
        [
          "Remove failure cases from tests",
          "Expose all concrete dependencies",
          "Use inheritance in every class",
        ],
        "Contract and integration tests check that extensions preserve behavior.",
      ],
    ],
  }),
  lesson({
    key: "behavioral-patterns",
    title: "Strategy, Observer, and Command",
    minutes: 62,
    summary:
      "Design replaceable policies, bounded event listeners, and retryable commands for a checkout workflow.",
    objectives: [
      "Choose between Strategy, Observer, and Command",
      "Specify delivery, ordering, and idempotency semantics",
    ],
    model: `
~~~text
Checkout -> Policy.quote(order)                     Strategy
OrderConfirmed -> ordered subscriber deliveries     Observer
ReserveStock(command_id, payload) -> handler        Command
~~~

Strategy swaps behavior behind a common operation. Observer notifies subscribers of state or events. Command packages intent and parameters so invocation can be deferred, logged or retried. A local observer notification can be synchronous; distributed delivery needs explicit persistence and duplicate handling. A compensating command has its own business constraints and cannot magically undo every side effect.
`,
    trace: `
1. Inject a fixed-price or promotional strategy and assert identical rounding promises. Switch policies without branching throughout the service.
2. Notify audit and fulfillment after an order commit. Compare local observer callbacks with durable outbox delivery. Subscriber exceptions cannot roll back an already committed reservation. Use event IDs and separate retry state per subscriber.
3. Define a ReserveStock command identifier and stable fingerprint. If retried after an uncertain response, replay the identical intent once; reject a reused identifier with a materially different payload. Keep queues bounded.
`,
    tradeoffs: `
| Pattern | Question it answers | Failure to handle |
| --- | --- | --- |
| Strategy | How do I choose an algorithm? | Incompatible contracts |
| Observer | Who should know something happened? | Slow listeners and duplicate delivery |
| Command | How do I model an operation as data? | Reexecution and lost acknowledgment |
`,
    interview: `
**Question.** Your audit observer throws after a payment succeeds. Should checkout retry the payment?

**Weak.** Retry the entire workflow. **Strong.** Distinguish the payment commit and observer effect. Recover audit through durable event delivery and reconcile payment using the same external idempotency key.
`,
    quiz: [
      [
        "Which pattern swaps a pricing algorithm?",
        "Strategy",
        ["Observer", "Command", "Singleton"],
        "Strategy selects among interchangeable behaviors.",
      ],
      [
        "Which mechanism makes an intent suitable for deferred execution?",
        "A Command carrying its identifier and arguments",
        [
          "An unrelated global mutable flag",
          "An Observer that immediately blocks every publisher",
          "A certificate renewal",
        ],
        "Command separates the description of work from immediate execution.",
      ],
      [
        "What helps safely repeat a delivered event?",
        "Idempotent subscriber handling using an event ID",
        [
          "Assuming all deliveries are exactly once",
          "Removing all retry state",
          "Publishing before the database transaction",
        ],
        "A stable event ID lets subscribers recognize repeated delivery.",
      ],
      [
        "When should an outbox event be persisted?",
        "In the same transaction as its owning state change",
        [
          "Only after success is reported to a browser",
          "Before opening an unrelated transaction",
          "Only after all subscribers finish",
        ],
        "Atomic persistence couples durable state and the event record.",
      ],
      [
        "What if the same command ID arrives with different intent?",
        "Reject the conflict",
        [
          "Run it twice automatically",
          "Treat it as an observer",
          "Select randomly",
        ],
        "Idempotency keys are meaningful only when tied to the same logical request.",
      ],
    ],
  }),
  lesson({
    key: "structural-patterns",
    title: "Factory, Singleton, Decorator, and Adapter",
    minutes: 49,
    summary:
      "Place construction, lifetime, validation, and vendor translation in a maintainable object graph.",
    objectives: [
      "Compare Factory, Singleton, Decorator, and Adapter",
      "Evaluate wrapper order, ownership, and concurrency",
    ],
    model: `
~~~text
composition root -> Factory -> Metrics(Deadline(VendorAdapter))
Checkout ---------------------------------------^ via PaymentPort
~~~

A Factory centralizes construction or chooses among implementations. A Singleton enforces a single instance within its defined scope, which could be a process, module or container; it does not create a distributed singleton. A Decorator wraps an existing contract and adds behavior. An Adapter translates incompatible interfaces and data.
`,
    trace: `
1. Build the dependency graph at startup. Validate provider configuration in a factory. Inject one process-scoped pool where shared lifetime is desired and make ownership, initialization and shutdown explicit.
2. Translate each vendor success, decline and timeout to the same port. Add metrics and a deadline as wrappers. Trace whether the metrics decorator measures total logical latency or one physical attempt depending on placement.
3. Compare an outer total deadline with per-attempt timeout. Choose retries only for a retryable result under idempotency guarantees. Test cancellation, thread safety and shutdown while resources are borrowed.
`,
    tradeoffs: `
| Pattern | Change isolated | Pitfall |
| --- | --- | --- |
| Factory | How dependencies get constructed | Hidden service locator |
| Singleton | Instance lifecycle within scope | Global state and test coupling |
| Decorator | Cross-cutting policy preserving contract | Ordering changes behavior |
| Adapter | External representation differences | Lossy error mapping |
`,
    interview: `
**Question.** Where should a total timeout sit relative to a retry wrapper?

**Weak.** Wrapper order does not matter. **Strong.** Put the total deadline outside retry and derive each attempt budget from the time remaining. Instrument both the logical call and physical attempts.
`,
    quiz: [
      [
        "Which pattern translates a vendor interface into the application port?",
        "Adapter",
        ["Singleton", "Observer", "Strategy alone"],
        "An adapter translates an incompatible contract and representation.",
      ],
      [
        "What does a process-scoped singleton guarantee?",
        "One instance in its defined process scope if initialized correctly",
        [
          "Exactly one instance in the entire fleet",
          "No mutable shared state",
          "No need for lifecycle tests",
        ],
        "A singleton's guarantee is limited to its scope and construction mechanism.",
      ],
      [
        "Which ordering bounds the total time for retries?",
        "An outer deadline around retry attempts",
        [
          "A fixed fresh deadline per retry only",
          "Counting retries after every success",
          "No time budget at all",
        ],
        "An outer deadline bounds combined attempts and backoff.",
      ],
      [
        "Which pattern centralizes constructing configured provider clients?",
        "Factory",
        ["Observer", "A lock-free list", "A CTE"],
        "A factory controls construction and implementation selection.",
      ],
      [
        "What is the defining property of the described decorator?",
        "It preserves the port and wraps additional behavior",
        [
          "It replaces public methods with vendor-only calls",
          "It creates a distribution lock",
          "It owns the database schema",
        ],
        "A decorator adds behavior behind the same interface.",
      ],
    ],
  }),
  lesson({
    key: "lld-workshop",
    title: "Low-level design workshop: reservations and checkout state",
    minutes: 55,
    summary:
      "Build a state machine and defend it with interface, concurrency, and failure timelines in a mock interview.",
    objectives: [
      "Specify object ownership and state transitions",
      "Test an LLD model against duplicate and out-of-order effects",
    ],
    model: `
~~~text
Checkout -> ReservationPort + PaymentPort + OrderStore
PENDING -> RESERVED -> PAYMENT_PENDING -> CONFIRMED
         -> REJECTED  \-> RELEASED or NEEDS_RECONCILIATION
~~~

Use the linked design repository as a reference for discussing an interview design and comparing responsibilities. For the worked design, the order aggregate owns its state transitions. Ports describe required behavior and adapters implement infrastructure. An idempotency ledger distinguishes request identity from transient process memory.
`,
    trace: `
1. State requirements: no negative stock, at most one charge per logical checkout, explicit uncertain payment status, and safe cancellation. Sketch input and output contracts before choosing patterns.
2. Use a transactional compare-and-update for reservation. Persist a durable transition and outbox event together. Move payment requests outside the database transaction and reconcile with a stable reference.
3. Play duplicate commands, an old completion after cancellation and two concurrent reservations for one unit. Use a monotonic version or conditional transition to reject stale updates and define policy for confirmed external charges.
`,
    tradeoffs: `
| Design | Strength | Failure |
| --- | --- | --- |
| In-process state object | Explicit valid transitions | Needs durable concurrency enforcement |
| Durable ledger and state | Reconcile after restart | Requires cleanup/freshness policy |
| One interface per role | Testable boundaries | Overdesign for responsibilities that never vary |
`,
    interview: `
**Question.** Sketch a five-minute LLD and then handle a late payment success.

**Weak.** Draw ten classes with no state rules. **Strong.** Start with checkout invariants, show ownership and transitions, then trace the late result through reconciliation and explain what a customer sees.
`,
    quiz: [
      [
        "Who owns the valid state transitions?",
        "The order aggregate and its durable state boundary",
        [
          "Every observer independently",
          "The network load balancer",
          "The documentation-only diagram",
        ],
        "The owning state model limits transitions and protects invariants.",
      ],
      [
        "What protects inventory shared by several instances?",
        "A durable conditional reservation",
        [
          "A process-local integer alone",
          "An in-memory singleton alone",
          "A private cache that never invalidates",
        ],
        "Cross-instance invariants need shared durable coordination.",
      ],
      [
        "What should a late success after cancellation trigger?",
        "Explicit reconciliation of the provider outcome",
        [
          "Silently discard it always",
          "Always make a brand-new charge",
          "Override all identities",
        ],
        "An out-of-order response may represent a real external effect requiring reconciliation.",
      ],
      [
        "What helps reject stale events?",
        "A conditional transition or monotonic version",
        [
          "Reversing the entire event log",
          "Ignoring current order state",
          "Timestamps from an arbitrary client alone",
        ],
        "A durable state/version precondition detects stale updates.",
      ],
      [
        "What should come first in the interview design?",
        "Requirements and invariants",
        [
          "A named design pattern picked in advance",
          "Global thread count without a workload",
          "Implementation language syntax",
        ],
        "Requirements and invariants determine the appropriate object and contract boundaries.",
      ],
    ],
  }),
];
