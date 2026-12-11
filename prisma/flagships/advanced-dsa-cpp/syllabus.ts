export const syllabus = [
  [
    "Foundations and modern C++",
    [
      ["complexity", "Complexity, invariants, and amortized analysis", 75],
      ["math", "Integer arithmetic, modular math, and bit operations", 90],
      ["cpp-stl", "Modern C++, lifetimes, and the STL", 90],
      ["sorting", "Sorting, comparators, and selection", 80],
    ],
  ],
  [
    "Arrays, strings, and search",
    [
      ["arrays", "Arrays, prefix sums, and difference arrays", 85],
      ["windows", "Two pointers and sliding windows", 85],
      ["hashing", "Hash maps, sets, and frequency counting", 75],
      ["binary-search", "Binary search and monotone predicates", 90],
    ],
  ],
  [
    "Recursion and linear structures",
    [
      ["recursion", "Recursion and divide-and-conquer", 85],
      ["backtracking", "Backtracking and pruning", 100],
      ["linked-lists", "Linked lists and pointer rewiring", 85],
      ["stacks-queues", "Stacks, queues, and monotonic deques", 100],
    ],
  ],
  [
    "Trees, heaps, and greedy methods",
    [
      ["tree-traversal", "Tree traversal and subtree aggregation", 90],
      ["bst", "Binary search trees and ordered containers", 85],
      ["heaps", "Heaps, priority queues, and top-K", 90],
      ["greedy", "Greedy algorithms and exchange arguments", 90],
    ],
  ],
  [
    "Graph foundations",
    [
      ["graph-traversal", "Graph representation, BFS, and DFS", 105],
      ["topological", "Directed cycles and topological sorting", 90],
      ["shortest-path", "Dijkstra, Bellman–Ford, and shortest paths", 110],
      ["dsu", "Disjoint-set union and minimum spanning trees", 100],
    ],
  ],
  [
    "Dynamic programming",
    [
      ["dp-foundations", "DP states, transitions, and memoization", 95],
      ["knapsack", "Knapsack and space-optimized DP", 100],
      ["sequence-dp", "Sequence DP, LCS, and LIS", 105],
      ["advanced-dp", "Advanced DP on trees, intervals, and subsets", 120],
    ],
  ],
  [
    "Indexes and range queries",
    [
      ["trie", "Tries and prefix indexes", 95],
      ["fenwick", "Fenwick trees and coordinate compression", 100],
      ["segment", "Segment trees and lazy propagation", 120],
      ["sparse-table", "Sparse tables and static range queries", 85],
    ],
  ],
  [
    "Advanced graph algorithms",
    [
      ["scc", "Strongly connected components and condensation", 100],
      ["bridges", "Bridges, articulation points, and low-link values", 105],
      ["lca", "Lowest common ancestors and binary lifting", 100],
      ["flow", "Maximum flow, minimum cut, and matching", 120],
    ],
  ],
  [
    "Advanced string algorithms",
    [
      ["kmp", "KMP and prefix functions", 95],
      ["z-function", "Z-function and exact substring search", 80],
      ["rolling-hash", "Rolling hashes and collision handling", 90],
      ["suffix-array", "Suffix arrays and longest common prefixes", 110],
    ],
  ],
  [
    "Capstone Project — TransitOps",
    [
      ["capstone-architecture", "Design the transit analysis engine", 150],
      ["capstone-routing", "Build the planner and network analysis", 210],
      ["capstone-indexes", "Implement event analytics and text search", 195],
      [
        "capstone-verification",
        "Verify, benchmark, and release the engine",
        180,
      ],
    ],
  ],
] as const;
