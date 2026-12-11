import { lesson } from "./material.ts";

export const concurrency = [
  lesson({
    key: "sync-locks",
    title: "Critical sections and choosing synchronization primitives",
    minutes: 42,
    summary:
      "Reproduce a lost update, protect its actual invariant, and pick a lock or permit with workload evidence.",
    objectives: [
      "Trace a data race and a check-then-act race",
      "Compare mutexes, semaphores, spinlocks, and reader-writer locks",
    ],
    model: `
~~~text
T1: read 8 -------- write 9
T2:       read 8 -------- write 9    expected final value: 10
~~~

Shared mutable state needs a protocol. An individual read or write can be indivisible while the larger read-modify-write sequence still loses updates. A data race describes unsynchronized conflicting memory accesses in applicable memory models. A race condition can also arise through valid operations in the wrong order, such as checking capacity outside the lock.
`,
    trace: `
1. Split two increments into read, compute and write. Draw the interleaving above and repeat with one mutex over the complete operation.
2. For a pool with four resources, acquire one of four permits before borrowing and return it even on cancellation. Protect the data structure tracking individual resource identities separately if necessary.
3. Compare read-heavy and write-heavy workloads using lock wait, hold time and CPU. Inject a slow lock holder and check whether high CPU reflects useful work or spinning.
`,
    tradeoffs: `
| Primitive | Use | Failure mode |
| --- | --- | --- |
| Mutex | Exclusive ownership of an invariant | Convoy or priority inversion |
| Counting semaphore | Bound concurrent usage | Permit leak or over-release |
| Spinlock | Very short holds with a running owner | Wasted CPU when the owner is descheduled |
| Reader-writer lock | Frequent, sufficiently long concurrent reads | Writer starvation, upgrade deadlock or excessive bookkeeping |

Under priority inversion, a high-priority waiter can be held back by a low-priority lock owner whose progress is preempted. Shorter critical sections and supported priority inheritance address different causes.
`,
    interview: `
**Question.** Threads correctly increment an atomic counter but oversell inventory. What remains broken?

**Weak.** Replace the counter with a faster atomic. **Strong.** Draw the availability-check and reservation interleaving, define the conservation invariant and move the entire state transition behind one compare-and-update or a lock. If inventory is shared across hosts, put the invariant in the durable storage transaction.
`,
    quiz: [
      [
        "How do two increments of 8 end at 9?",
        "Both read the old value before either writes",
        [
          "The CPU rounds the addition",
          "A mutex serializes them",
          "The scheduler executes only one instruction globally",
        ],
        "A read-modify-write interleaving can lose an update.",
      ],
      [
        "What primitive directly models four identical permits?",
        "A counting semaphore initialized to four",
        [
          "One mutex held by four threads",
          "An unlocked condition variable",
          "One reader-writer lock in write mode",
        ],
        "A counting semaphore limits simultaneous acquisitions to available permits.",
      ],
      [
        "What makes spinning a poor choice for a long hold?",
        "Waiters burn CPU while the owner has yet to release",
        [
          "It always moves tasks to disk",
          "The lock becomes a file descriptor",
          "It protects only immutable data",
        ],
        "Spinning consumes CPU while waiting and is especially costly if the owner cannot run.",
      ],
      [
        "Can atomic counter operations alone enforce inventory reservation?",
        "Only if the complete check and update are one valid state transition",
        [
          "Always",
          "Only with more readers",
          "Only when counters fit in one byte",
        ],
        "The invariant must cover the whole check-then-act sequence.",
      ],
      [
        "What can a reader-biased lock starve?",
        "Waiting writers",
        [
          "All running readers",
          "The entire process after each read",
          "Only signal handlers",
        ],
        "A steady stream of readers can indefinitely delay a writer under reader preference.",
      ],
    ],
  }),
  lesson({
    key: "condition-queues",
    title: "Condition variables and bounded producer-consumer queues",
    minutes: 43,
    summary:
      "Design a queue that remains bounded and wakes correctly during contention, timeouts, and shutdown.",
    objectives: [
      "Use a predicate loop and explain atomic unlock-and-wait",
      "Specify queue shutdown and reader-writer fairness",
    ],
    model: `
~~~text
mutex protects: queue, closed
notEmpty predicate = queue has items or closed
notFull predicate  = queue has space or closed
~~~

A condition variable coordinates waiters around a state predicate. While holding the mutex, test the predicate and wait in a loop. Wait atomically releases the mutex and parks, then reacquires it before returning. A notification announces a possible predicate change. Wakeups can be spurious, and another waiter may consume the state first.
`,
    trace: `
1. With capacity 2 and a full queue, producer P waits while full and open. Consumer C removes one item under the mutex and notifies notFull. P reacquires the mutex and checks again.
2. Close sets closed under the same mutex and wakes both producer and consumer wait sets. Reject new items, drain existing items, then report closed to consumers. Use the remaining time on a monotonic deadline in repeated timed waits.
3. In a readers-writers variation, stop admitting new readers when a writer queues, let active readers finish and wake writers. Compare reader-biased, writer-biased and FIFO admission under a continuous stream of reads and a burst of writes.
`,
    tradeoffs: `
| Choice | Benefit | Risk |
| --- | --- | --- |
| Notify one on one new item | Low wakeup churn | Needs a compatible waiter predicate |
| Notify all on close | Releases all shutdown waiters | Herd if used on every item |
| Bounded queue | Controls memory | Must define timeout and overload behavior |

Test capacity one, two awakened waiters, producer cancellation and close racing with enqueue. Never block a consumer indirectly while asking it to free space that the producer is holding a lock over.
`,
    interview: `
**Question.** The service occasionally removes from an empty queue after a wakeup. Why?

**Weak.** Add more notifications. **Strong.** Two consumers can wake for one item. Demonstrate how the second rechecks under the mutex and returns to waiting. Define the separate shutdown predicate and test it without fixed sleeps.
`,
    quiz: [
      [
        "What must a waiter do after a wakeup?",
        "Recheck the state predicate while holding the mutex",
        [
          "Assume it owns the next item",
          "Release the mutex forever",
          "Reset the queue",
        ],
        "A wakeup does not guarantee the predicate remains true when the mutex is reacquired.",
      ],
      [
        "Why is unlock-and-wait atomic?",
        "To prevent missing a change between unlock and parking",
        [
          "To keep the mutex held while asleep",
          "To assign the waiter a CPU",
          "To flush all queue records to disk",
        ],
        "Atomic release and wait close the lost-wakeup gap.",
      ],
      [
        "Who needs to wake on close?",
        "Blocked producers and consumers",
        [
          "Only the oldest consumer",
          "Only the producer that first filled the queue",
          "Nobody until the next enqueue",
        ],
        "Shutdown changes the predicate for both sets of waiters.",
      ],
      [
        "How should a timed waiter handle repeated wakes?",
        "Recompute remaining time against a monotonic deadline",
        [
          "Restart the full timeout each time",
          "Use the first wall-clock timestamp forever",
          "Treat every wake as timeout",
        ],
        "A fixed monotonic deadline bounds total wait across repeated wakeups.",
      ],
      [
        "What helps prevent reader traffic from starving a writer?",
        "Block new readers when a writer is already queued",
        [
          "Allow all new readers to bypass the queue",
          "Restart every reader",
          "Increase all timeouts indefinitely",
        ],
        "Writer-aware admission allows existing readers to drain.",
      ],
    ],
  }),
  lesson({
    key: "deadlock",
    title: "Deadlock detection, prevention, and safe recovery",
    minutes: 44,
    summary:
      "Reconstruct a wait-for cycle from timed-out workers and distinguish deadlock from starvation, livelock, and saturation.",
    objectives: [
      "Identify all four Coffman conditions",
      "Build a wait-for graph from evidence",
      "Recover without duplicating a side effect",
    ],
    model: `
~~~text
T1 holds inventory -> waits payment
T2 holds payment   -> waits inventory
wait-for graph: T1 -> T2 -> T1
~~~

The Coffman conditions are mutual exclusion, hold and wait, no preemption of the resource, and circular wait. Under single-owner resource semantics a wait-for cycle establishes deadlock. A queue with many waiters on an owner still making progress is contention. Livelock shows activity with no completion and starvation denies one participant while others progress.
`,
    trace: `
1. Capture two stack snapshots while the service is stuck. Record worker, lock held, lock requested and time first observed. Map the ownership above and check whether the cycle persists.
2. Stop admitting new work, then cancel a victim only where its operation can roll back. A process restart can release memory locks but may leave externally committed work. Reconcile using a durable idempotency key.
3. Define a total acquisition order. For operations on two accounts of one class, order by stable account ID. Use a deterministic barrier test to reproduce the former ordering without sleeps, then show completion under the new rule.
`,
    tradeoffs: `
| Approach | Strength | Limitation |
| --- | --- | --- |
| Global lock order | Breaks circular wait | Must cover all paths and resources |
| Try-lock with bounded jitter | Can release partial acquisitions | Bad retry policy can livelock |
| Detection and rollback | Supports dynamic ordering | Requires reliable ownership and a safe victim |

An individual timeout is weak evidence. Compare repeat stack samples, owner progress, queue age and completion rate before labeling the problem.
`,
    interview: `
**Question.** Half your checkout threads wait on a mutex and p99 rose. Is it deadlock?

**Weak.** Many threads waiting proves deadlock. **Strong.** Resolve each lock to its holder and each holder to its current wait target. Show a cycle, or show the owner still making progress. Describe containment before restart and protect durable writes.
`,
    quiz: [
      [
        "Which Coffman condition does total lock order break?",
        "Circular wait",
        ["Mutual exclusion", "No preemption", "Resource scarcity"],
        "Globally increasing acquisition order prevents a circular wait.",
      ],
      [
        "Two workers repeatedly yield and retry, with no completions. What fits?",
        "Livelock",
        [
          "Idle capacity",
          "Successful backpressure",
          "Necessarily a lock wait cycle",
        ],
        "Livelock consumes activity without forward progress.",
      ],
      [
        "Which observation best supports a single-owner deadlock?",
        "A persistent wait-for cycle with identified holders",
        [
          "A high waiting-thread count alone",
          "Increasing heap capacity",
          "One slow request",
        ],
        "A wait-for graph links each waiter to the owner it depends on.",
      ],
      [
        "What matters before aborting a victim?",
        "Whether its work can roll back or be reconciled",
        [
          "The numerical order of its PID alone",
          "The machine's DNS TTL",
          "The order in which logs were viewed",
        ],
        "Recovery must account for side effects already committed outside the process.",
      ],
      [
        "How should locks for two accounts be ordered?",
        "By stable account ID",
        [
          "By transfer direction",
          "By which event arrives first",
          "By random choice per operation",
        ],
        "Ordering same-class locks by stable IDs gives competing paths the same order.",
      ],
    ],
  }),
  lesson({
    key: "runtime-reactors",
    title: "Event loops, OS threads, coroutines, and bounded pools",
    minutes: 50,
    summary:
      "Use a readiness trace to debug an event-loop stall and budget a worker pool under load.",
    objectives: [
      "Compare kernel-scheduled threads with runtime tasks",
      "Trace epoll and kqueue readiness",
      "Size and isolate a bounded pool using workload data",
    ],
    model: `
~~~text
socket -> readiness set -> reactor -> nonblocking operation
                                 \-> bounded pool -> completion
coroutines/n language tasks ---runtime---> m OS threads
~~~

Kernel threads are scheduled by the OS. Green threads or coroutines are scheduled by a runtime, cooperatively or with runtime preemption depending on implementation. A suspended coroutine typically releases its executor only at supported suspension points. epoll on Linux and kqueue on BSD-family systems notify about registered events. Readiness permits an attempt; another consumer or a stale notification can still lead to EAGAIN.
`,
    trace: `
1. On a nonblocking socket, consume available data and preserve partial messages. For edge-triggered epoll, drain to EAGAIN or explicitly arrange rearming or rescheduling so unread data is handled. On writes, register interest only as needed to avoid busy loops.
2. A resolver library unexpectedly blocks the event-loop thread for 120 ms. Compare loop lag against CPU and request spans. Move blocking work to an isolated bounded pool and leave ready socket handling responsive.
3. At 200 jobs/s and 30 ms mean service time, average active work is six under steady load. Eight workers offer theoretical capacity near 267 jobs/s at that average, but check bursts, queueing p99 and downstream limits.
`,
    tradeoffs: `
| Model | Strength | Failure |
| --- | --- | --- |
| Thread per connection | Simple blocking control flow | Stack memory and high runnable overhead |
| Reactor | Many mostly idle connections | Blocking work and hot descriptors can stall peers |
| Coroutine runtime | Cheap task concurrency | Hidden blocking and cancellation complexity |
| Bounded pool | Isolates expensive work | Queue saturation must shed or apply backpressure |

Do not block an executor waiting for a task submitted to the same saturated executor. Test queue limits, cancellation, partial I/O and shutdown.
`,
    interview: `
**Question.** A single event loop handles 20,000 idle connections but stalls under a few DNS calls. What happened?

**Weak.** The runtime can only serve one connection. **Strong.** The loop multiplexes I/O readiness but a blocking call prevents service for all ready work on that thread. Measure lag, route blocking work through a bounded pool and budget deadlines across both queues.
`,
    quiz: [
      [
        "What does read readiness promise?",
        "A chance to attempt a nonblocking read",
        [
          "That a full application message is ready",
          "A dedicated CPU",
          "That all future reads complete immediately",
        ],
        "Readiness is a notification and operations must still handle EAGAIN and partial I/O.",
      ],
      [
        "How many jobs are active on average in the example?",
        "Six",
        ["Two", "Eight", "Sixty"],
        "Average in-service work equals rate times mean service time, so 200 times 0.030 is six.",
      ],
      [
        "Which observation points to event-loop blockage?",
        "Loop-lag spikes align with a blocking resolver call",
        [
          "TCP advertises one extra byte",
          "A client opens a second tab",
          "A request contains two headers",
        ],
        "A blocking operation on the reactor delays handling other ready work.",
      ],
      [
        "Which action avoids missing unread data after an epoll edge?",
        "Drain to EAGAIN or arrange explicit follow-up",
        [
          "Always read one byte and sleep",
          "Disable nonblocking mode",
          "Discard all partial frames",
        ],
        "Edge-triggered processing must account for unread data before relying on another edge.",
      ],
      [
        "What happens when a saturated pool waits for its own queued work?",
        "Workers can starve pending work",
        [
          "The OS guarantees immediate execution",
          "The application stops allocating virtual memory",
          "The pool becomes a semaphore with unlimited permits",
        ],
        "Pool workers that synchronously wait for tasks on the same pool can prevent those tasks from ever starting.",
      ],
    ],
  }),
  lesson({
    key: "atomics",
    title: "CAS, memory ordering, and progress guarantees",
    minutes: 105,
    summary:
      "Trace a compare-and-swap loop, reason about publication and ABA, and defend a simpler design when contention is high.",
    objectives: [
      "Trace the linearization point in a CAS loop",
      "Distinguish acquire/release and relaxed ordering",
      "Compare lock-free and wait-free progress",
    ],
    model: `
~~~text
read expected -> compute desired -> CAS(expected, desired)
                    ^                   |
                    +------ retry <-----+ fail, refresh expected
~~~

CAS changes a value only if it still matches the expected value. A successful atomic transition can be the linearization point. Acquire/release can publish prior writes when the acquire observes the corresponding release (under the memory model). Relaxed accesses can be sufficient for an independent count but do not publish related non-atomic payload. A lock-free operation ensures system-wide progress, while wait-free guarantees each operation progresses in a bounded number of steps.
`,
    trace: `
1. T1 reads 17. T2 successfully changes 17 to 18. T1's CAS from 17 to 18 fails. T1 reloads 18, recalculates and publishes 19. Keep side effects outside the retry body.
2. For publication, write the payload and then release-store ready. The reader acquire-loads ready and reads the published payload only after observing the release. Prevent the writer from modifying a published buffer concurrently unless there is another protocol.
3. On a stack, T1 reads head A. T2 removes A and B, then installs an address equal to A. Pointer equality alone misses the intervening change. Version tags help detect reuse; a safe reclamation scheme is also required.
`,
    tradeoffs: `
| Choice | Advantage | Cost |
| --- | --- | --- |
| Mutex | Simple compound invariants | Blocking under contention |
| CAS loop | Fast uncontended state change | Retries, cache-line traffic and starvation |
| Sharded counters | Reduce hot line contention | Aggregation is not an exact atomic snapshot |

Measure failed CAS, p99 and cache contention. Distinguish true sharing from false sharing of independent counters placed on the same cache line.
`,
    interview: `
**Question.** Switching to lock-free counters made throughput worse at 32 cores. Explain.

**Weak.** That is impossible because there are no locks. **Strong.** A hot cache line moves among cores and failed retries increase work. Compare sharded counters, padding and a mutex under the actual load, while stating required exactness and progress guarantees.
`,
    quiz: [
      [
        "After T2 publishes 18, what should T1 do?",
        "Refresh expected and recompute the update",
        [
          "Retry expected 17 indefinitely",
          "Restore 17 without checking",
          "Publish the old result via a plain write",
        ],
        "A failed CAS requires recomputing against current state.",
      ],
      [
        "What establishes publication from producer to consumer?",
        "An acquire that observes the matching release",
        [
          "Two relaxed operations on arbitrary variables",
          "A comment labeling ready as volatile",
          "Reading payload before checking ready",
        ],
        "The observing acquire pairs with release to order preceding payload writes.",
      ],
      [
        "What is ABA?",
        "A value returns to its original representation after intervening changes",
        [
          "A failed cache lookup",
          "A mutex unlock that wakes two threads",
          "A counter reaches its maximum throughput",
        ],
        "CAS can miss intervening transitions if the value becomes equal again.",
      ],
      [
        "What does lock-free progress promise?",
        "Some operation progresses system-wide",
        [
          "Every thread completes in a fixed bound",
          "No atomic operation retries",
          "No cache traffic occurs",
        ],
        "Lock-free and wait-free distinguish system-wide from per-operation progress.",
      ],
      [
        "What causes false sharing?",
        "Independent writable values share one cache line",
        [
          "Two processes have the same page size",
          "Two threads share one expected value",
          "The application logs only one counter",
        ],
        "Coherence can move a cache line even when cores modify different words.",
      ],
    ],
  }),
];
