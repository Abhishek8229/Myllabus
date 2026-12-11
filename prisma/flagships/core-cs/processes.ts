import { lesson } from "./material.ts";

export const processes = [
  lesson({
    key: "kernel-boundary",
    title: "Processes, threads, and the kernel boundary",
    minutes: 39,
    summary:
      "Trace a blocking system call and explain where the time went using process state, thread state, and scheduler evidence.",
    objectives: [
      "Separate PCB and TCB responsibilities",
      "Distinguish privilege changes from scheduling changes",
      "Measure the cost of a representative context switch",
    ],
    model: `
~~~text
process record (PCB)        thread record (TCB)
address space, fd table <-- per-thread registers, stack, state
                            RUNNABLE -> RUNNING -> BLOCKED
                                              ^------ wake --'
~~~

A process owns an address space and resources. Threads in it normally share those resources but keep separate stacks, registers and scheduling state. PCB and TCB are conceptual names. Linux represents tasks individually and shares selected structures among threads. A system call is an explicit entry into a privileged kernel path, with arguments validated at the boundary. A device interrupt is asynchronous to the interrupted instruction stream. A fault is a synchronous exception and may be recoverable.
`,
    trace: `
1. A running worker calls read on an empty blocking pipe. The CPU enters kernel mode. The kernel puts the task on a wait queue, saves its context and schedules another runnable worker.
2. The producer writes. The consumer is now runnable and must still wait for CPU time. A ready file descriptor or wakeup does not promise immediate execution.
3. Compare a cheap system call loop with a two-worker pipe ping-pong. If 100,000 round trips take 680 ms, a round trip averages 6.8 µs. It includes two pipe operations in each direction, wakeups and scheduling, so halving it is only a rough handoff estimate, with overhead included. Measure p50/p99, pinning and CPU utilization.
`,
    tradeoffs: `
| Signal | Plausible cause | Discriminating check |
| --- | --- | --- |
| High voluntary switches | Task blocks often | Compare wait channels and blocked span time |
| High involuntary switches | Preemption or competing work | Compare run queue depth and scheduler delay |
| Cost rises across cores | Migration, cache warmth or contention | Compare same-core and cross-core runs |

Avoid equating an inexpensive mode switch with a process switch. Cache, TLB and run queue costs depend on hardware, address-space tagging and workload.
`,
    interview: `
**Question.** A service had ample CPU headroom but p99 spiked after adding workers. How would you explain it?

**Weak.** Every syscall switches processes, so reduce syscalls. **Strong.** Split runnable delay from blocked time, compare voluntary and involuntary switches and check per-core utilization. Align the slow spans with I/O waits and CPU migrations before changing worker count.
`,
    quiz: [
      [
        "What state is normally private per thread?",
        "Registers and stack",
        [
          "File descriptor table",
          "Entire process address space",
          "Process working directory",
        ],
        "A thread needs its own saved registers and execution stack.",
      ],
      [
        "A nonblocking read returns immediately. What is guaranteed?",
        "The service invoked a kernel path, but may keep running on the same thread",
        [
          "A different process ran",
          "The scheduler migrated the task",
          "The file data was placed on disk",
        ],
        "A transition into kernel mode can return on the same thread without a scheduling change.",
      ],
      [
        "The producer wakes the consumer. What does that establish?",
        "The consumer can become runnable",
        [
          "The consumer is already executing",
          "The consumer has completed its read",
          "The consumer bypasses the scheduler",
        ],
        "A wakeup makes a blocked task eligible for scheduling.",
      ],
      [
        "How should 6.8 µs of pipe round-trip time be reported?",
        "An end-to-end handoff measurement including pipe work",
        [
          "The exact register-save time",
          "One TLB lookup",
          "The maximum kernel entry time",
        ],
        "Round-trip timing includes pipe operations, wakeups and scheduling costs.",
      ],
      [
        "Which signal best separates runnable from sleeping requests?",
        "Scheduler delay plus blocked wait time",
        [
          "Wall-clock duration alone",
          "Number of process IDs",
          "Maximum open files",
        ],
        "Runnable delay and blocked wait time distinguish two different latency mechanisms.",
      ],
    ],
  }),
  lesson({
    key: "process-lifecycle",
    title: "Process creation, reaping, and worker supervision",
    minutes: 55,
    summary:
      "Use fork, exec, wait, and process state to debug PID exhaustion and design a supervisor.",
    objectives: [
      "Trace child creation and program replacement",
      "Distinguish zombie and orphan processes",
      "Design reaping and shutdown for a worker pool",
    ],
    model: `
~~~text
parent --> fork --> running child --> exit --> zombie record
                     |                          |
                     +-- exec: replace image    +-- wait: reap
parent exits first --> live child is reparented
~~~

On Unix-like systems fork creates a child with a new PID. Exec replaces the calling process image and typically preserves descriptors unless marked close-on-exec. A finished child can leave exit status for its parent to collect. A living orphan is reparented to a suitable reaper, such as PID 1 or a subreaper on Linux.
`,
    trace: `
1. Snapshot PID, PPID and state with ps. In a failing service, workers 301 and 302 show Z and PPID 41. Their exit statuses await the parent. Sending another signal to a zombie cannot make it run a handler.
2. In a separate test, stop a parent while its child still sleeps, and compare the child's PPID before and after. A live child in S state is not evidence of a zombie.
3. Make the supervisor drain all available wait results after notification, because multiple child exits can coalesce. During shutdown stop accepting work, signal running children, allow a bounded grace period, then reap. Confirm baseline PID usage after many exits.
`,
    tradeoffs: `
| Choice | Gain | Cost |
| --- | --- | --- |
| Persistent workers | Less startup churn | Must detect stuck workers and recycle safely |
| Process per task | Fault isolation | PID limits and launch overhead |
| Close-on-exec inheritance rule | Avoid lingering descriptors | Explicitly pass any intended handles |

One leaked pipe write end can keep a reader from seeing EOF. In a multithreaded parent, prefer a supported spawn path because the child after fork may inherit held locks and typically should move promptly to exec.
`,
    interview: `
**Question.** The container has free RAM but cannot create workers. Two thousand tasks show Z. What do you fix?

**Weak.** Increase memory and kill the zombies. **Strong.** Correlate PID quota and PPID, confirm exits are not reaped, then fix supervision and exercise concurrent exits. Use a graceful restart as immediate containment only after recording the evidence.
`,
    quiz: [
      [
        "Which operation normally collects the exited child's status?",
        "wait or waitpid",
        ["exec", "fork", "read"],
        "Waiting reaps the exited child and releases its remaining process record.",
      ],
      [
        "How does a live orphan differ from a zombie?",
        "The orphan can still execute",
        [
          "The orphan has no PID",
          "The zombie has a runnable stack",
          "The zombie uses a separate scheduler",
        ],
        "An orphan may still be alive while a zombie has already exited.",
      ],
      [
        "What normally happens to the PID during exec?",
        "It stays the same",
        [
          "It becomes its parent's PID",
          "It is replaced with a new child PID",
          "It becomes unavailable until wait",
        ],
        "Exec replaces the program image in the same process.",
      ],
      [
        "Why loop when reaping on a child exit signal?",
        "One notification can correspond to several exits",
        [
          "Signals always carry file data",
          "waitpid otherwise launches a worker",
          "Child exit signals guarantee a single child",
        ],
        "Child exit notifications can coalesce.",
      ],
      [
        "What could keep the log reader from seeing EOF?",
        "A child inherited an open write descriptor",
        [
          "The parent invalidated one PTE",
          "A thread yielded voluntarily",
          "An unrelated process became a zombie",
        ],
        "A pipe reader sees EOF when all references to its write end are closed.",
      ],
    ],
  }),
  lesson({
    key: "ipc",
    title: "IPC, framing, and backpressure",
    minutes: 37,
    summary:
      "Choose pipes, local sockets, shared memory, or signals for a bounded interprocess data path.",
    objectives: [
      "Compare copying and ownership across IPC options",
      "Build explicit message framing",
      "Diagnose a stalled pipe or overloaded consumer",
    ],
    model: `
~~~text
producer -> [bounded kernel pipe] -> consumer
producer -> [shared region + synchronization] <- consumer
~~~

Processes share messages through kernel objects or map the same memory explicitly. A byte stream transports bytes without preserving application message boundaries. A signal is suitable as a small notification and may coalesce. Shared memory still needs synchronization, representation and ownership rules.
`,
    trace: `
1. Encode a frame as length then bytes. If the receiver reads two of four header bytes, keep the partial header. Validate the assembled length against a maximum before accepting the body. At EOF reject the incomplete frame.
2. A producer sends 600 messages/s, while the consumer handles 400/s. A 1,000-message queue fills in five seconds at that steady net rate; increasing capacity delays overflow and adds residence time.
3. Simulate a stalled reader. Record queue depth, oldest item age and sender write latency. Implement a bounded timeout and demonstrate that unrelated requests retain progress under stress.
`,
    tradeoffs: `
| Mechanism | Good fit | Main cost |
| --- | --- | --- |
| Pipe | Simple local stream | Framing and limited direction |
| Unix socket | Duplex request/response | Kernel buffering and connection lifecycle |
| Shared memory | High-rate local bulk data | Synchronization, recovery after peer death |
| Signal | Wakeup or process control | Limited data and delivery semantics |

At shutdown close inherited handles, unblock peers and terminate frames cleanly. Publish shared data before the synchronization event used to announce it.
`,
    interview: `
**Question.** Would you replace a slow local socket with shared memory?

**Weak.** Yes, shared memory is always zero-copy and faster. **Strong.** Measure copy overhead and queue delay first. Propose a bounded shared ring only if data movement dominates and both crash recovery and ownership can be defined. Show how the producer backs off when observers stall.
`,
    quiz: [
      [
        "What does a read returning half a frame imply?",
        "Buffer the partial frame and continue",
        [
          "Drop the connection as corrupt",
          "Process the partial data as a full message",
          "Assume the original send was partial",
        ],
        "A byte stream can split or coalesce application frames.",
      ],
      [
        "When does the queue fill?",
        "About 5 seconds",
        ["About 1.7 seconds", "About 2.5 seconds", "About 15 seconds"],
        "The net accumulation is 200 messages per second into a 1,000-message queue.",
      ],
      [
        "What does mapping a shared region still require?",
        "A synchronization and ownership protocol",
        [
          "A copy per receiver by definition",
          "A separate disk journal for every read",
          "A TCP handshake",
        ],
        "Shared memory transfers neither ownership nor ordering by itself.",
      ],
      [
        "What should precede accepting a peer-provided body length?",
        "Validate it against a configured limit",
        [
          "Allocate all requested bytes",
          "Signal all producers",
          "Treat it as a request priority",
        ],
        "Validate lengths before allocation to enforce memory bounds.",
      ],
      [
        "What metric directly exposes a lagging consumer?",
        "Oldest queued item age",
        [
          "Number of installed binaries",
          "Reserved virtual address width",
          "PID numeric value",
        ],
        "Oldest item age reveals how long queued work has already waited.",
      ],
    ],
  }),
  lesson({
    key: "cpu-scheduling",
    title: "Scheduling trade-offs, MLFQ, and starvation",
    minutes: 45,
    summary:
      "Solve an arrival-time trace and relate queue policy to tail latency without assuming a textbook Linux scheduler.",
    objectives: [
      "Compute response and turnaround times",
      "Compare preemptive and non-preemptive policies",
      "Explain aging and MLFQ feedback with a trace",
    ],
    model: `
~~~text
new and boosted jobs --> high queue (short quantum)
             exhaust --> lower queue (longer quantum)
periodic priority boost ------------------------^
~~~

FCFS runs jobs in arrival order. Non-preemptive SJF prefers short known jobs at each selection. Shortest remaining time can preempt. Round robin bounds waiting among runnable peers when work and context-switch costs permit. MLFQ estimates interactivity by observed CPU use; it can demote jobs that use their allotment and boost waiting jobs. Aging increases priority with wait time.
`,
    trace: `
Jobs A (arrival 0, service 8) and B (arrival 1, service 2) share one CPU. Ignore switching cost.
1. FCFS: A runs 0–8, B runs 8–10. B first responds after 7 units and completes 9 units after arrival. Average turnaround is 8.5.
2. Shortest remaining time: A runs 0–1, B runs 1–3, A runs 3–10. Average turnaround is 6. A now completes two units later.
3. Repeat with round robin quantum 2, selecting arrivals already waiting ahead of a preempted job. Compare B's response and count extra switches. With MLFQ, count cumulative CPU allotment across yields so a CPU hog cannot stay high priority by yielding just before expiry.
`,
    tradeoffs: `
| Policy | Advantage | Pathology |
| --- | --- | --- |
| FCFS | Low scheduling overhead | Convoy behind a long job |
| Shortest remaining time | Strong mean completion with reliable estimates | Starves long work under continual short arrivals |
| Round robin | Fair sharing within a class | Tiny quantum raises overhead |
| MLFQ | Adapts to interactive work | Needs aging/boost and anti-gaming rules |

For real Linux diagnosis inspect runnable time, cgroup CPU throttling and scheduler policy. A host-wide average can hide one saturated CPU or quota.
`,
    interview: `
**Question.** Batch jobs and user requests share a saturated worker. Should you lower the timeslice?

**Weak.** Shorter always means a faster service. **Strong.** Compute response, completion and switch overhead. Introduce bounded priority or separate capacity, protect batch progress, and measure runnable delay against the request SLO.
`,
    quiz: [
      [
        "What is B's FCFS turnaround?",
        "9 units",
        ["2 units", "7 units", "10 units"],
        "Turnaround equals completion minus arrival, so B has 10 minus 1.",
      ],
      [
        "What does shortest remaining time do at t=1?",
        "Preempt A for B",
        [
          "Finish A before B",
          "Run A and B on the one CPU simultaneously",
          "Wait for both jobs to age",
        ],
        "B needs two units and A has seven remaining, so the preemptive policy chooses B.",
      ],
      [
        "How can MLFQ deter yielding just before expiry?",
        "Charge cumulative CPU allotment",
        [
          "Restart the budget after every yield",
          "Remove all lower queues",
          "Ignore CPU consumption",
        ],
        "Cumulative accounting across yields prevents a task from resetting its allotment repeatedly.",
      ],
      [
        "Which tactic directly addresses starvation?",
        "Priority aging or periodic boosts",
        [
          "Never promoting waiting jobs",
          "Static highest priority for new arrivals",
          "Using a single global CPU utilization gauge",
        ],
        "Aging or periodic boosts let long-waiting jobs compete again.",
      ],
      [
        "Which check detects CPU quota saturation on a lightly loaded host?",
        "Cgroup throttling and task run delay",
        [
          "Device journal mode",
          "Total network RX bytes",
          "Count of file links",
        ],
        "A throttled cgroup can delay runnable tasks while the host has spare capacity.",
      ],
    ],
  }),
];
