import { lesson } from "./material.ts";

export const memory = [
  lesson({
    key: "page-walk",
    title: "Virtual addresses, page tables, and the TLB",
    minutes: 43,
    summary:
      "Translate a virtual address by hand and isolate page walks from faults.",
    objectives: [
      "Decode a four-level address translation",
      "Compare paging with segmentation",
      "Interpret TLB misses separately from page faults",
    ],
    model: `
~~~text
VA [9 | 9 | 9 | 9 | 12] -> virtual page lookup -> [physical frame | unchanged offset]
                           TLB hit or page-table walk
~~~

A virtual address names a process-local location. An MMU translates the virtual page to a physical frame and checks permissions. Fixed-size paging trades external fragmentation for page metadata and some internal fragmentation. Segmentation maps variable-size logical regions using a base and bounds or descriptor and can leave external holes. Four 9-bit levels with 4 KiB pages are one conventional 48-bit example, not a universal hardware format.
`,
    trace: `
1. For an address ending in hex 12A, the 12-bit offset is 0x12A. If the page table selects physical frame 0x12345, the physical address is 0x1234512A.
2. On a TLB miss, walk each level. A present valid leaf can refill the TLB without the OS handling a fault. A non-present or disallowed mapping causes a fault. A protection fault may be expected for copy-on-write.
3. If 99% of accesses hit a fast path taking 1 ns and misses take 81 ns in a simplified measurement, the weighted mean is 1.8 ns. Repeat with scattered accesses over more pages while holding data footprint steady.
`,
    tradeoffs: `
| Choice | Gain | Cost |
| --- | --- | --- |
| Multi-level table | Leaves empty address ranges largely unallocated | Additional walk levels on a cold miss |
| Huge pages | Greater TLB reach | Higher allocation granularity and fragmentation risk |
| Small pages | Fine-grained protection and allocation | Lower reach per entry |

Context switches may invalidate translations when tagging cannot preserve them. Cache-line misses, TLB misses and major faults require different measurements.
`,
    interview: `
**Question.** TLB misses rose 30 times but major faults stayed flat. What do you test?

**Weak.** Buy faster storage. **Strong.** Measure page-walk cost and access locality, check data layout and large-page effects, and verify that walk misses are serviced from present page entries.
`,
    quiz: [
      [
        "What stays fixed across mapping?",
        "Page offset",
        ["Virtual page number", "Process ID", "Physical frame number"],
        "Translation changes the page number while preserving the offset.",
      ],
      [
        "What address results in the trace?",
        "0x1234512A",
        ["0x0001212A", "0x12345000", "0x12345123"],
        "Combining frame 0x12345 with offset 0x12A yields 0x1234512A.",
      ],
      [
        "Can a TLB miss complete without a fault?",
        "Yes, if the page walk resolves a valid mapping",
        [
          "No, all misses read swap",
          "Only if the process exits",
          "Only for segmented memory",
        ],
        "A present valid page-table entry can refill the TLB without a page fault.",
      ],
      [
        "Why use a multi-level table?",
        "Sparse regions need fewer lower-level tables",
        [
          "It guarantees a one-level lookup",
          "It eliminates all permissions",
          "It prevents internal fragmentation",
        ],
        "Lower-level tables are allocated for mapped portions of the address space.",
      ],
      [
        "What is the weighted mean in the example?",
        "1.8 ns",
        ["0.81 ns", "8.1 ns", "81 ns"],
        "The simplified mean is 0.99 times 1 plus 0.01 times 81.",
      ],
    ],
  }),
  lesson({
    key: "replacement",
    title: "Page replacement and working-set thrashing",
    minutes: 44,
    summary:
      "Compare page eviction policies and recognize the feedback loop behind reclaim-driven tail latency.",
    objectives: [
      "Simulate LRU, LFU, and Clock",
      "Separate file refaults from swap traffic",
    ],
    model: `
~~~text
resident hot pages <-> reclaim <-> file reload or swap
 working set grows -> evictions -> refaults -> longer requests
~~~

LRU prefers eviction of the oldest recent access. LFU uses frequency and often needs aging to avoid preserving previously hot pages. Clock scans a circular list and clears reference bits, giving recently accessed pages another chance. Operating systems approximate these ideas with implementation-specific reclaim.
`,
    trace: `
1. Under LRU with three empty frames, replay A B C A D B. A on the fourth access is a hit; D evicts B. The final B then evicts C. Count five misses.
2. For Clock, start at A with reference bits [1, 1, 0]. Clear A and B, then evict C. For LFU, add a history with many past C accesses and contrast the choice.
3. A cgroup reads 6 GiB of hot files while memory pressure leaves 3 GiB usable for cache. Compare file working-set refaults and read I/O with swap-in and swap-out. Clean file-cache eviction can persist with near-zero swap activity.
`,
    tradeoffs: `
| Signal | Interpretation to check |
| --- | --- |
| High file refaults and reads | File working set exceeds available cache |
| High swap-in/out | Anonymous memory may be under pressure |
| High RSS alone | Resident size without evidence of harmful reclaim |

Limit concurrent large scans, reduce working set, or change memory budget after measurement. Check cold and warm latency with the same input.
`,
    interview: `
**Question.** Why is adding swap unlikely to cure your file-cache thrash?

**Weak.** Every major fault means swap. **Strong.** Track file versus anonymous refaults and disk reads. Find who evicts the working set and test scan isolation or a more appropriate budget.
`,
    quiz: [
      [
        "How many LRU misses does the trace have?",
        "Five",
        ["Three", "Four", "Six"],
        "Only the fourth access to A hits under the stated LRU trace.",
      ],
      [
        "Which page does Clock evict?",
        "C",
        ["A", "B", "All three"],
        "Clock clears A and B before reaching C with a clear reference bit.",
      ],
      [
        "Why consider aging LFU counts?",
        "Old popularity can outlive current reuse",
        [
          "It removes all need for a cache",
          "It turns page faults into TLB hits",
          "It guarantees zero I/O",
        ],
        "Aging stops historically frequent pages from occupying frames indefinitely.",
      ],
      [
        "Can files thrash without swap traffic?",
        "Yes, clean pages can repeatedly evict and reload",
        [
          "No, all file pages use swap",
          "Only when the TLB is disabled",
          "Only after process exit",
        ],
        "Clean file-backed memory can be reloaded from its backing file.",
      ],
      [
        "Which change tests the scan hypothesis?",
        "Limit scans and compare refaults at matched load",
        [
          "Delete paging configuration immediately",
          "Add retries without a deadline",
          "Watch RSS alone",
        ],
        "Changing scan concurrency while holding load steady tests its contribution to pressure.",
      ],
    ],
  }),
  lesson({
    key: "mapped-memory",
    title: "Demand faults, copy-on-write, and memory mapping",
    minutes: 40,
    summary:
      "Explain why memory reservation can be cheap and why writing after fork or reading a mapping can become expensive.",
    objectives: [
      "Trace demand faults and copy-on-write",
      "Compare shared and private file mappings",
    ],
    model: `
~~~text
parent PTE --+--> frame F [shared, protected]
child PTE  --+
child writes --> protection fault --> copy F --> child frame G
~~~

A virtual mapping reserves address-space meaning even before pages become resident. A minor fault can be satisfied without loading the page from storage. A major fault requires I/O under ordinary Linux accounting. After fork, private writable pages are commonly shared until a write triggers a private copy. Address-space setup and page-table work can still cost time.
`,
    trace: `
1. Fork a process with a shared set of private mapped pages and immediately exec in the child. Contrast with a child that writes one byte in each of 10,000 distinct 4 KiB resident pages. Budget about 39 MiB of extra data frames if every write creates a copy, before metadata.
2. Map a file and touch successive pages cold, then warm. Compare major/minor faults, RSS and read latency. A mapped read can stall on a subsequent fault even though mapping setup succeeded.
3. Contrast MAP_PRIVATE, where local writes do not update the backing file, with MAP_SHARED, where writes can become visible through shared mappings. Discuss synchronization, explicit flush/error handling and truncation races.
`,
    tradeoffs: `
| Option | Gain | Risk |
| --- | --- | --- |
| Explicit read | Error and retry boundary is visible | Copies and system calls |
| File mapping | Convenient random access and shared cache | Fault latency is implicit |
| Fork then exec | Avoids eager copying of most data | Inherited descriptors and setup cost |

A mapped file truncated underneath a reader can fault with SIGBUS on Linux when accessing pages beyond the new end. Prefer stable files and atomic publication for concurrent readers.
`,
    interview: `
**Question.** Our parent and child show the same RSS. Did we double physical RAM?

**Weak.** Add their RSS. **Strong.** Shared pages can be counted by both. Compare proportional set size, private dirty growth and the actual post-fork write set.
`,
    quiz: [
      [
        "What triggers a copy of a private shared page?",
        "A write dealt with by the copy-on-write mechanism",
        [
          "The first read by either process",
          "Every context switch",
          "Opening an unrelated descriptor",
        ],
        "Copy-on-write delays the private copy until a write requires it.",
      ],
      [
        "How much data can 10,000 distinct copies consume?",
        "About 39 MiB",
        ["About 4 MiB", "About 400 KiB", "Exactly 10,000 bytes"],
        "Each first write can copy a full 4 KiB page.",
      ],
      [
        "What distinguishes a major fault in this Linux trace?",
        "Storage I/O is needed",
        [
          "The address used hexadecimal",
          "A mutex was acquired",
          "At least two threads exist",
        ],
        "Major faults require I/O to satisfy the fault in this accounting model.",
      ],
      [
        "Which mapping supports visibility of writes through a shared file mapping?",
        "MAP_SHARED",
        [
          "MAP_PRIVATE",
          "A fake address reservation",
          "Any mapping without permissions",
        ],
        "Shared file mappings can propagate writes through the shared backing.",
      ],
      [
        "Why can summed RSS overstate physical consumption?",
        "Shared frames can be counted in multiple processes",
        [
          "RSS excludes resident pages",
          "RSS measures only TLB size",
          "RSS always uses compressed units",
        ],
        "RSS includes resident shared frames in each process reporting them.",
      ],
    ],
  }),
  lesson({
    key: "filesystem",
    title: "VFS, inode lifetimes, links, and journaling",
    minutes: 95,
    summary:
      "Trace pathname resolution and distinguish filesystem consistency from application durability.",
    objectives: [
      "Explain VFS and inode identity",
      "Predict hard and symbolic link behavior",
      "Design a crash-safe file replacement",
    ],
    model: `
~~~text
path -> directory entry -> inode -> data blocks
fd   -> open file state ----^
symlink inode -> path text -> resolve again
~~~

The virtual filesystem provides a common operation model over concrete filesystems. Directories map names to inode references. A hard link adds another name for an inode on the same filesystem. A symbolic link stores a path and may cross filesystems or dangle. Open descriptors can retain an unlinked inode until the last relevant reference is released.
`,
    trace: `
1. Create names a and b as hard links to one inode and s as a symlink to a. Open a, then unlink it. b and the open descriptor still access the data. s can dangle.
2. Track a deleted yet open log with lsof +L1. Distinguish reclaimed directory entries from reclaimable data blocks and coordinate a controlled log reopen.
3. For a crash-safe same-filesystem replacement, write a temporary file, sync it, rename to the destination and sync the parent directory where supported. Discuss different directory requirements for cross-directory edits and verify expected power-loss behavior on the selected filesystem.
`,
    tradeoffs: `
| Mechanism | Guarantees to verify |
| --- | --- |
| Atomic rename | Readers see old or new name binding, subject to filesystem semantics |
| File sync | File content and required metadata reach the intended durability boundary |
| Metadata journal | Crash-consistent metadata recovery under configured mode |

Journaling and rename do not by themselves guarantee the latest payload is durable. Inspect errors and mount semantics.
`,
    interview: `
**Question.** Why did deleting a 30 GiB log recover no disk space?

**Weak.** The directory entry cache is stale. **Strong.** Check open-but-unlinked file descriptors and remaining hard links, then safely reopen or rotate the writer and verify free blocks.
`,
    quiz: [
      [
        "What keeps data alive after unlink with a live descriptor?",
        "The open-file reference",
        [
          "The symlink target text",
          "The old filename alone",
          "The current TLB entry",
        ],
        "An open descriptor can retain an inode after its directory entry is removed.",
      ],
      [
        "Where can a hard link to a file be created?",
        "On the same filesystem as the inode",
        [
          "Only on a different mount",
          "Only in the original directory",
          "Across any host on the network",
        ],
        "Hard links name the same inode and are restricted to the same filesystem.",
      ],
      [
        "What does a symlink store?",
        "A target pathname",
        [
          "An owned copy of all target blocks",
          "The target process registers",
          "A permanent alias immune to rename",
        ],
        "A symbolic link resolves its stored pathname at lookup time.",
      ],
      [
        "What durability action follows rename in the stated replacement pattern?",
        "Sync the parent directory where supported",
        [
          "Close a random descriptor",
          "Invalidate the TLB",
          "Delete the replacement",
        ],
        "Directory sync makes the name change durable under the stated filesystem semantics.",
      ],
      [
        "Does metadata journaling guarantee the latest file payload survived?",
        "Only if the relevant data durability requirements were also met",
        [
          "Always",
          "Never, even after successful sync",
          "Only if the file has two hard links",
        ],
        "Journal guarantees depend on mode and do not substitute for application durability steps.",
      ],
    ],
  }),
];
