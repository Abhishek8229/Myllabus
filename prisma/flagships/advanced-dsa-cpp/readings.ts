import type { SeedSource } from "../../seed/courses.ts";
import type { LessonDraft } from "./draft.ts";

type ReadingDraft = LessonDraft & {
  anchor: string;
  key: string;
  title: string;
  minutes: number;
  sourceType: SeedSource["type"];
};

export const readings = [
  {
    anchor: "binary-search",
    key: "lower-bound-reference",
    title: "C++ reference lab: lower_bound and equal ranges",
    minutes: 25,
    sourceType: "WEB_ARTICLE",
    summary:
      "Read the standard-library contract and implement inclusive range counts on a sorted C++ vector.",
    objectives: [
      "Distinguish lower and upper bounds on duplicate keys",
      "Choose the member search for a tree-based container",
    ],
    explanation: [
      "For ascending integers, std::lower_bound returns the first element greater than or equal to the key. std::upper_bound returns the first element strictly greater. Their difference is the multiplicity when both search the same key. An end iterator represents an empty suffix and may be compared or subtracted on a vector, but may never be dereferenced.",
      "To count values in an inclusive interval, combine lower_bound at its left endpoint with upper_bound at its right endpoint. That avoids forming an artificial right sentinel such as hi + 1, which can overflow. The input must be partitioned for each search predicate. Maintaining sorted order is the easiest way to establish that condition for arbitrary keys.",
      "The generic algorithm performs logarithmically many comparisons. A forward or bidirectional iterator may still need linear increments to reach interior positions. Use members such as std::set::lower_bound for tree containers so the implementation can follow tree links directly.",
    ],
    code: `#include <algorithm>
#include <iterator>
#include <vector>

auto count_between(const std::vector<int>& sorted, int lo, int hi) {
    if (lo > hi) return std::vector<int>::difference_type{0};
    auto first = std::lower_bound(sorted.begin(), sorted.end(), lo);
    auto last = std::upper_bound(first, sorted.end(), hi);
    return std::distance(first, last);
}`,
    lab: "Allow 7 minutes for the reference, 13 for implementation and tests, and 5 for the quiz. Check an empty vector, a duplicated endpoint, INT_MAX, and reversed bounds. Compare the result with count_if on generated sorted inputs.",
    checks: [
      [
        "Where does lower_bound(2) land in [1,2,2,4]?",
        "Index 1",
        "Index 0",
        "Index 2",
        "Index 3",
        "Lower bound selects the first element at least as large as the key.",
      ],
      [
        "Where does upper_bound(2) land in [1,2,2,4]?",
        "Index 3",
        "Index 1",
        "Index 2",
        "Index 0",
        "Upper bound skips the entire run of values equal to the key.",
      ],
      [
        "Which call safely finds the end of an interval ending at INT_MAX?",
        "upper_bound at INT_MAX",
        "lower_bound at INT_MAX + 1",
        "lower_bound at INT_MAX − 1",
        "begin at the largest value",
        "An upper bound avoids forming an overflowing endpoint sentinel.",
      ],
      [
        "What can a generic search over bidirectional iterators cost?",
        "Linear iterator movement despite logarithmic comparisons",
        "Constant iterator movement for any input",
        "Quadratically many comparisons",
        "An unconditional logarithmic number of iterator increments",
        "The comparison bound does not guarantee logarithmic movement for non-random-access iterators.",
      ],
      [
        "Which search should a std::set expose to callers?",
        "Its member lower_bound",
        "Generic lower_bound on its iterators for faster traversal",
        "A vector subscript",
        "A full sort before every lookup",
        "The set member can navigate the search tree directly.",
      ],
    ],
  },
  {
    anchor: "stacks-queues",
    key: "monotonic-extrema-reading",
    title: "Q&A lab: streaming window minima and maxima",
    minutes: 30,
    sourceType: "STACKEXCHANGE_ANSWER",
    summary:
      "Turn a monotonic deque argument into a C++ routine that tracks both extrema of each fixed-width window.",
    objectives: [
      "Explain why a dominated candidate can be forgotten",
      "Test streaming extrema against a brute-force implementation",
    ],
    explanation: [
      "The source solves a window test by maintaining the maximum and minimum independently. Store the input index with each candidate. To find a minimum, discard an older candidate at the back when a newer value is no larger. The newer value is at least as competitive and remains in future windows at least as long. Reverse the condition for maxima.",
      "Before reading the front, remove indexes that are outside the current window. Equal values may be left in the deque or collapsed to the newest index. Both policies are valid when expiration uses indexes. A series of pops in one iteration does not make the whole algorithm quadratic, because each index can enter and leave each deque at most once.",
    ],
    code: `#include <deque>
#include <span>
#include <utility>
#include <vector>

std::vector<std::pair<int, int>> window_extrema(std::span<const int> a, int k) {
    if (k <= 0 || std::cmp_greater(k, a.size())) return {};
    const auto width = static_cast<std::size_t>(k);
    std::deque<std::size_t> low, high;
    std::vector<std::pair<int, int>> out;
    for (std::size_t i = 0; i < a.size(); ++i) {
        while (!low.empty() && i - low.front() >= width) low.pop_front();
        while (!high.empty() && i - high.front() >= width) high.pop_front();
        while (!low.empty() && a[low.back()] >= a[i]) low.pop_back();
        while (!high.empty() && a[high.back()] <= a[i]) high.pop_back();
        low.push_back(i);
        high.push_back(i);
        if (i + 1 >= width) out.emplace_back(a[low.front()], a[high.front()]);
    }
    return out;
}`,
    lab: "Read the answer for 8 minutes, spend 17 implementing and testing, then allow 5 for the quiz. Compare all windows against std::minmax_element, including descending data, ties, negative values, width one, and width greater than the input length.",
    checks: [
      [
        "What should be stored to recognize expiration?",
        "Input indexes",
        "Only values",
        "Only window widths",
        "The current extremum twice",
        "Indexes let each queue recognize exactly when a candidate leaves the window.",
      ],
      [
        "Which old minimum candidate is safe to discard?",
        "An older value at least as large as the new value",
        "An older value strictly smaller than the new value",
        "The oldest candidate regardless of value",
        "The newest candidate regardless of value",
        "A newer no-larger value dominates an older minimum candidate.",
      ],
      [
        "What is the total processing cost for n elements?",
        "O(n)",
        "O(n log k) unconditionally",
        "O(n k)",
        "O(k)",
        "Each index is pushed and removed at most once per deque.",
      ],
      [
        "What is the deque space bound for width k?",
        "O(k)",
        "O(log k)",
        "O(1) for every k",
        "O(n) even when k is one",
        "The active candidate set never contains more than k indexes.",
      ],
      [
        "What can a width-one window emit?",
        "The same value as both minimum and maximum",
        "No result",
        "The minimum of the entire array",
        "The previous value and the current value",
        "A window with one element has equal extrema.",
      ],
    ],
  },
  {
    anchor: "heaps",
    key: "bottom-up-heap-reading",
    title: "Binary heap reading lab: bottom-up heap construction",
    minutes: 30,
    sourceType: "WIKIPEDIA_ARTICLE",
    summary:
      "Use the array-backed tree model to explain linear heap construction and test the C++ heap algorithms.",
    objectives: [
      "Derive array positions for parents and children",
      "Explain why bottom-up construction uses linear work",
    ],
    explanation: [
      "In a zero-based array, children of index i are at 2i+1 and 2i+2 when those positions exist. Every index from floor(n/2) onward is a leaf. Parents nearest the leaves may sink by one level. Only a small fraction of nodes can sink many levels, so the total is O(n) after summing the costs by height.",
      "A max heap promises only that every parent is at least as large as its children. It says nothing about the relative order of unrelated branches. std::make_heap creates this partial order. std::pop_heap moves the selected maximum to the back and restores the heap over the preceding elements. A separate pop_back removes that value.",
    ],
    code: `#include <algorithm>
#include <optional>
#include <vector>

std::optional<int> take_max(std::vector<int>& heap) {
    if (heap.empty()) return std::nullopt;
    std::pop_heap(heap.begin(), heap.end());
    int value = heap.back();
    heap.pop_back();
    return value;
}`,
    lab: "Read the array layout and build analysis for 10 minutes, code and trace for 15, then take the 5-minute quiz. Initialize the vector with make_heap. Check is_heap after every extraction and compare the extracted sequence with a reverse-sorted copy. Trace why sorted input does not invalidate the linear build bound.",
    checks: [
      [
        "What are the zero-based child positions of index 3?",
        "7 and 8",
        "6 and 7",
        "4 and 5",
        "1 and 2",
        "In a zero-based heap, children are 2i+1 and 2i+2.",
      ],
      [
        "What is the bound for bottom-up heap construction?",
        "O(n)",
        "O(n log n) is tight",
        "O(log n)",
        "O(n²)",
        "The sum of available sift distances over all nodes is linear.",
      ],
      [
        "Where does pop_heap leave the maximum?",
        "At the last element",
        "At the first element",
        "In an unspecified removed slot",
        "Outside vector storage",
        "pop_heap moves the maximum to the back and repairs the prefix heap.",
      ],
      [
        "What removes the value after pop_heap?",
        "vector::pop_back",
        "vector::reserve",
        "std::is_heap",
        "std::lower_bound",
        "pop_heap changes order without resizing the vector.",
      ],
      [
        "What order does a max heap enforce?",
        "Each parent is at least as large as its children",
        "Every element is globally sorted",
        "Children must match their parent",
        "Both child subtrees must be equal-sized",
        "The heap condition is local to parent-child relationships.",
      ],
    ],
  },
  {
    anchor: "knapsack",
    key: "knapsack-trace-lab",
    title: "Interactive C++ lab: trace and reconstruct 0/1 knapsack",
    minutes: 40,
    sourceType: "INTERACTIVE_RESOURCE",
    summary:
      "Predict table cells in the visualizer and reconstruct a legal set of chosen item indexes in C++.",
    objectives: [
      "Predict include and exclude transitions before they execute",
      "Reconstruct and verify a set of distinct item indexes",
    ],
    explanation: [
      "Define row i over the first i items and column w as an upper capacity bound. Compare skipping the current item with taking it from the previous row at the reduced capacity plus its value. Use the previous row in both cases. A table that includes empty prefixes can use zeros for every capacity in row zero.",
      "Preserve the full table when reconstruction is part of the contract. Work backward from the optimum and compare the current value with the previous row at the same capacity. If skipping preserves the optimum, it is a consistent tie-breaker. Otherwise record the current item's index and reduce capacity by its weight. Moving to the previous row at every step enforces uniqueness.",
    ],
    code: `#include <cstddef>
#include <vector>

std::vector<std::size_t> picked_items(
    const std::vector<int>& weights,
    const std::vector<std::vector<long long>>& dp, int capacity) {
    std::vector<std::size_t> picked;
    for (auto i = weights.size(); i > 0; --i) {
        if (dp[i][capacity] == dp[i - 1][capacity]) continue;
        picked.push_back(i - 1);
        capacity -= weights[i - 1];
    }
    return picked;
}`,
    lab: "Spend 10 minutes predicting entries in the visualizer, 25 building and testing the table and reconstruction, and 5 on the quiz. Use weights [2,3,4], values [4,5,7], and capacity 5. Expect indexes 0 and 1 in either order and value 9. Test a tie and a capacity of zero.",
    checks: [
      [
        "What does dp[i][w] represent?",
        "The best value using the first i items under capacity w",
        "An exact-fill count for w",
        "The number of chosen items",
        "The weight of item i",
        "A 0/1 capacity cell stores the best value under its bound.",
      ],
      [
        "Which row supplies the take transition?",
        "The previous row",
        "The current row",
        "The following row",
        "Always row zero",
        "Using the previous row prevents taking the same item again.",
      ],
      [
        "What can the reconstruction do if skipping leaves the same objective?",
        "Skip the item deterministically",
        "Increase capacity",
        "Take the item twice",
        "Stop before visiting any earlier rows",
        "Either optimal tie may be chosen and skipping is a deterministic policy.",
      ],
      [
        "What is the optimum value for the lab's capacity-five fixture?",
        "9",
        "7",
        "11",
        "12",
        "The items of weights two and three fit together and give value nine.",
      ],
      [
        "What guarantees distinct chosen indexes?",
        "Visiting each row once in descending order",
        "Sorting the weights during backtracking",
        "Comparing values alone",
        "Clearing the output after a tie",
        "Reconstruction visits the row for each item exactly once.",
      ],
    ],
  },
  {
    anchor: "flow",
    key: "atcoder-flow-lab",
    title: "Repository lab: certify a minimum cut in C++",
    minutes: 45,
    sourceType: "GITHUB_README",
    summary:
      "Use AtCoder Library as an independent oracle for an authored Dinic implementation and verify a cut certificate.",
    objectives: [
      "Read the C++ API for adding edges, computing flow, and accessing minimum-cut membership",
      "Validate a flow by checking the capacity of its cut",
    ],
    explanation: [
      "Use the English repository documentation to locate the max-flow graph API, then compare its behaviour with your own implementation. Define one directed capacity per input arc, keep its identity when parallel arcs occur, and use a capacity type that can represent the sum of possible outgoing flow.",
      "After a completed max-flow call, the residual vertices reachable from the source form a cut side. Sum the original capacities of arcs going from that side to its complement. A flow of equal value certifies optimality. Edges in the opposite direction do not contribute to that cut sum. Keep the original input capacities or use the library's edge details when computing the certificate.",
    ],
    code: `#include <atcoder/maxflow>
#include <cassert>

int main() {
    atcoder::mf_graph<long long> g(4);
    g.add_edge(0, 1, 3);
    g.add_edge(0, 2, 2);
    g.add_edge(1, 2, 1);
    g.add_edge(1, 3, 2);
    g.add_edge(2, 3, 3);
    auto value = g.flow(0, 3);
    auto side = g.min_cut(0);
    long long cut = 0;
    for (const auto& edge : g.edges())
        if (side[edge.from] && !side[edge.to]) cut += edge.cap;
    assert(value == 5 && value == cut);
}`,
    lab: "Budget 10 minutes for the repo, 30 to compile and compare implementations, and 5 for the quiz. Add parallel capacities, an isolated sink, and a reverse-direction edge. Reject a certificate if the source and sink land on the same side or if the original capacities do not sum to the reported flow.",
    checks: [
      [
        "What arcs contribute to a directed cut certificate?",
        "Original arcs from the source side to its complement",
        "Only reverse arcs pointing into the source side",
        "Every residual arc",
        "Only edges within the source side",
        "A directed cut counts original capacity leaving its source side.",
      ],
      [
        "What equality proves optimality for a feasible flow?",
        "Flow value equals capacity of a separating cut",
        "Flow value equals number of vertices",
        "All arcs have zero residual capacity",
        "Flow value equals indegree of the source",
        "Matching a feasible flow and cut capacity certifies both optima.",
      ],
      [
        "What set identifies the source side after maximum flow?",
        "Vertices reachable from the source in the residual graph",
        "Vertices reachable from the sink in the original graph",
        "Only vertices with outgoing original arcs",
        "The largest strongly connected component",
        "Residual source reachability identifies the minimum-cut side after termination.",
      ],
      [
        "How should parallel input arcs be handled?",
        "Preserve them as distinct capacity contributions",
        "Ignore the second occurrence",
        "Keep the smaller capacity only",
        "Treat the second arc as a reverse cancellation",
        "Each original parallel arc contributes its own capacity.",
      ],
      [
        "What flow value does the four-node C++ fixture verify?",
        "5",
        "2",
        "3",
        "6",
        "The fixture admits five units of flow and has a cut of capacity five.",
      ],
    ],
  },
  {
    anchor: "suffix-array",
    key: "induced-lcp-paper-reading",
    title: "Paper reading lab: induced sorting and LCP verification",
    minutes: 45,
    sourceType: "ARXIV_ABSTRACT",
    summary:
      "Read what the paper adds to induced suffix sorting and build a small C++ oracle for adjacent LCP values.",
    objectives: [
      "Separate the suffix permutation from the adjacent LCP array",
      "Check any candidate LCP array with an independent C++ implementation",
    ],
    explanation: [
      "The paper studies how to produce the LCP array as part of a suffix-array construction based on induced sorting. First establish the output contracts. The suffix array permutes the starting indexes in lexical order. An adjacent LCP value is the number of common leading characters between consecutive sorted suffixes. This lab aligns LCP entries with the later suffix and gives index zero a sentinel of zero.",
      "When two distinct suffixes begin with the same symbol, their common prefix length is one plus the LCP of their suffixes after dropping that symbol. The induced construction uses relationships of this kind while placing suffixes into buckets. The C++ code below is an independent small-input oracle. Its direct comparisons can be quadratic on repetitive inputs, which is suitable for tests with a deliberately small limit.",
    ],
    code: `#include <cstddef>
#include <string_view>
#include <vector>

std::vector<std::size_t> check_lcp(
    std::string_view text, const std::vector<std::size_t>& sorted_suffixes) {
    std::vector<std::size_t> lcp(sorted_suffixes.size());
    for (std::size_t i = 1; i < sorted_suffixes.size(); ++i) {
        auto left = text.substr(sorted_suffixes[i - 1]);
        auto right = text.substr(sorted_suffixes[i]);
        while (lcp[i] < left.size() && lcp[i] < right.size() &&
               left[lcp[i]] == right[lcp[i]]) ++lcp[i];
    }
    return lcp;
}`,
    lab: "Read the abstract and the construction overview for 15 minutes, implement and compare oracles for 25, then take the 5-minute quiz. Verify banana produces suffix order [5,3,1,0,4,2] and LCP [0,1,3,0,0,2]. Also test empty, single-byte, and all-equal strings. Treat the oracle's input as a validated suffix permutation.",
    checks: [
      [
        "What does a suffix array contain?",
        "Starting indexes in lexical suffix order",
        "Each possible substring in input order",
        "Only the lengths of all suffixes",
        "A prefix hash for each index",
        "A suffix array stores a permutation of suffix starting indexes.",
      ],
      [
        "What does LCP index i greater than zero describe in this lab?",
        "The match of sorted suffixes i−1 and i",
        "The match of input positions i and i+1",
        "The length of the ith suffix",
        "The number of suffixes in a bucket",
        "Each LCP entry compares two adjacent suffixes in the sorted order.",
      ],
      [
        "If two suffixes begin with the same symbol, how does their LCP relate to their tails?",
        "One plus the tails' LCP",
        "Exactly the tails' LCP",
        "Twice the tails' LCP",
        "Always one",
        "Dropping an equal leading symbol reduces their common-prefix length by one.",
      ],
      [
        "What is the largest LCP value for banana in the lab?",
        "3",
        "1",
        "5",
        "6",
        "The sorted suffixes ana and anana share three leading characters.",
      ],
      [
        "Why use the direct oracle only on short tests?",
        "Repeated input can make adjacent scans quadratic in total",
        "It allocates all suffix strings",
        "It can read past string_view on every call",
        "It computes a hash that can collide",
        "Direct comparison can repeatedly traverse long prefixes on repetitive input.",
      ],
    ],
  },
] satisfies ReadingDraft[];
