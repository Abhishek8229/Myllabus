import type { LessonDraft } from "./draft.ts";

export const foundations = {
  complexity: {
    summary:
      "Derive time and space bounds from operations, loop invariants, and sequences of updates.",
    objectives: [
      "Distinguish worst-case, average-case, and amortized bounds",
      "Use invariants and input constraints to justify an implementation",
    ],
    explanation: [
      "Count the operation that scales with the input. A loop that halves its remaining search space performs at most floor(log₂ n) + 1 steps for n > 0. Independent nested loops multiply their counts, while dependent loops need a sum. For example, a triangular loop with inner lengths 0 through n−1 performs n(n−1)/2 operations.",
      "Big-O bounds growth from above and Θ is a tight asymptotic bound. State which input size, cost model, and case you mean. Track auxiliary memory separately from input and output. Recursion uses one frame per active call, not one per node in the recursion tree.",
      "For geometric capacity growth, relocating elements costs a geometric sum bounded by a constant times the final size. Measure steady-state operations and expensive transitions separately. Contiguous storage can beat a pointer-heavy structure at the same asymptotic cost.",
    ],
    code: `std::size_t halvings(std::size_t n) {
    std::size_t steps = 0;
    while (n > 0) { n /= 2; ++steps; }
    return steps;
}`,
    lab: "Instrument a doubling vector and a triangular loop. Record work for n = 0, 1, 1024, and 2048. Explain the observed ratios and prove an invariant for the halving loop.",
    checks: [
      [
        "What is the tight count order for a loop that halves n each iteration?",
        "Θ(log n)",
        "Θ(n)",
        "Θ(n²)",
        "Θ(1)",
        "Repeated halving takes Θ(log n) steps.",
      ],
      [
        "Which bound describes append across many vector appends?",
        "Amortized O(1)",
        "Worst-case O(1) for every append",
        "Amortized O(log n)",
        "Worst-case O(n²) per append",
        "A sequence of vector appends has amortized O(1) cost per append.",
      ],
      [
        "What determines stack space for a recursive traversal?",
        "Maximum active call depth",
        "Total number of completed calls",
        "Number of output bytes",
        "Number of local loop iterations",
        "Stack usage follows the maximum active call depth.",
      ],
      [
        "What does Θ(n²) say about work?",
        "It is bounded above and below by constant multiples of n² for large n",
        "It is always exactly n²",
        "Only a lower bound is known",
        "Runtime is independent of n",
        "A tight asymptotic bound combines an upper and a lower bound.",
      ],
      [
        "How many operations do inner loops of lengths 0 to n−1 perform?",
        "n(n−1)/2",
        "n−1",
        "n log₂ n",
        "2ⁿ",
        "The triangular sum is n(n−1)/2.",
      ],
    ],
  },
  math: {
    summary:
      "Use integer bounds, modular arithmetic, binary exponentiation, and bit operations safely.",
    objectives: [
      "Normalize residues and derive binary exponentiation",
      "Choose integer widths and unsigned bit operations from input bounds",
    ],
    explanation: [
      "Use signed types where negative values are valid and prove every intermediate bound before writing the expression. Convert before a multiplication that would overflow a narrower type. Use an unsigned type for bit masks and keep each shift below the bit width. The C++20 bit header supplies popcount, bit_width, and countr_zero for unsigned integers.",
      "With positive modulus m, normalize r = x % m by adding m only when r is negative. The product of two normalized residues fits in int64_t when m ≤ 1,000,000,007. For larger moduli use a checked wide product or modular multiplication that bounds intermediate sums. A modular inverse exists exactly when gcd(a,m) = 1. Use Euclid for gcd and the extended algorithm for a general inverse.",
      "Binary exponentiation maintains accumulator × base^remaining ≡ original power. Move an odd factor into the accumulator, then square the base and halve the exponent. The identity accumulator is 1 % m, including the case m = 1.",
    ],
    code: `std::int64_t power(std::int64_t a, std::uint64_t n) {
    constexpr std::int64_t m = 1'000'000'007;
    a %= m;
    if (a < 0) a += m;
    auto out = std::int64_t{1};
    while (n) {
        if (n & 1u) out = out * a % m;
        a = a * a % m;
        n >>= 1;
    }
    return out;
}`,
    lab: "Compare against repeated multiplication for exponents below 32 and bases from −12 to 12. Implement a sieve and verify that primes from 2 through 100 agree with trial division.",
    checks: [
      [
        "How should C++ residue −2 be normalized modulo 7?",
        "Add 7 to obtain 5",
        "Keep −2",
        "Multiply by 7",
        "Take its absolute value",
        "Add the positive modulus only when the remainder is negative.",
      ],
      [
        "When does a have an inverse modulo m?",
        "gcd(a,m) equals 1",
        "a is smaller than m",
        "m is even",
        "a is negative",
        "A residue has a multiplicative inverse exactly when it is coprime to the modulus.",
      ],
      [
        "What is binary exponentiation's number of modular multiplications?",
        "O(log n) for positive exponent n",
        "O(n)",
        "O(n²)",
        "Exactly one",
        "Squaring and halving limit binary exponentiation to logarithmically many steps.",
      ],
      [
        "What type is suitable for bit masks and unsigned shifts?",
        "An unsigned integer of known width",
        "Any signed type with negative values",
        "A float",
        "A std::string",
        "Use an unsigned integer and a shift count strictly below its width.",
      ],
      [
        "Where should operands be widened to prevent narrow multiplication overflow?",
        "Before multiplying",
        "After taking the remainder",
        "After multiplying",
        "Only when printing",
        "A cast after an overflowing expression cannot repair the intermediate product.",
      ],
    ],
  },
  "cpp-stl": {
    summary:
      "Select STL containers and views by their ownership, iterator guarantees, and operation costs.",
    objectives: [
      "Manage lifetimes with RAII, owning containers, and bounded views",
      "Select containers and use C++20 ranges projections",
    ],
    explanation: [
      "Build examples with C++20 and explicit standard headers. Read input with checked stream extraction and pass read-only sequences as std::span<const T> when ownership stays with the caller. Prefer value semantics and RAII. A std::string_view or std::span is a borrowed view and requires the underlying storage to outlive it.",
      "Use std::string to own a byte sequence. std::getline reads a line including interior spaces, and std::string_view::substr creates a subview without copying. Validate offsets against size before indexing. ASCII examples treat one byte as one character. For UTF-8 input, agree on a normalization and indexing contract before porting those examples.",
      "std::vector gives contiguous storage and constant-time random access. std::deque provides efficient mutation at both ends without promising contiguous memory. std::map keeps keys sorted. std::unordered_map gives average constant-time lookup under a suitable hash. Check invalidation per operation: vector reallocation invalidates all referring iterators, references, pointers, and views.",
      "Use std::ranges algorithms with a projection to express which field is compared. A C++23 compiler can also support std::expected for operations with explicit errors. Avoid storing unbounded borrowed views in long-lived model objects.",
    ],
    code: `struct Sample { int station; int delay; };
std::vector<Sample> largest_first(std::span<const Sample> input) {
    std::vector<Sample> sorted(input.begin(), input.end());
    std::ranges::sort(sorted, std::ranges::greater{}, &Sample::delay);
    return sorted;
}`,
    lab: "Build a small file reader that validates each integer and returns an owning vector. Sort a copy through a projection. Use the <algorithm>, <ranges>, <span>, and <vector> headers for this example. Compile with warnings and run under memory and undefined-behavior sanitizers where available.",
    checks: [
      [
        "Which container guarantees contiguous int elements?",
        "std::vector<int>",
        "std::deque<int>",
        "std::map<int, int>",
        "std::list<int>",
        "std::vector<int> stores elements contiguously.",
      ],
      [
        "What happens to a span of a vector after vector reallocation?",
        "It points at invalid storage",
        "It grows with the vector",
        "It takes ownership of the old vector",
        "It is automatically rebound",
        "Vector reallocation invalidates borrowed views of the former storage.",
      ],
      [
        "What does reserve change on successful growth?",
        "Capacity",
        "Size and initialized element count",
        "The number of initialized elements only",
        "The element type",
        "reserve changes capacity without changing size.",
      ],
      [
        "Which STL container maintains sorted keys?",
        "std::map",
        "std::unordered_map",
        "std::vector used without sorting",
        "std::queue",
        "std::map maintains keys in comparator order.",
      ],
      [
        "What does the projection in a ranges sort select?",
        "The value compared for each element",
        "The storage allocator",
        "The pivot algorithm",
        "The output container",
        "A ranges projection extracts the field passed to the comparator.",
      ],
    ],
  },
  sorting: {
    summary:
      "Choose full sorting, stable sorting, or partial selection and enforce comparator contracts.",
    objectives: [
      "Write a strict weak ordering with explicit tie-breaking",
      "Identify when partitioning suffices for top-K or a median",
    ],
    explanation: [
      "Start with the required postcondition. Full sort orders every element in O(n log n) comparisons. Stable sort preserves the input order of equivalent keys. Selection puts the desired rank at its final index and partitions the rest. Use partial_sort when the leading K must also be ordered.",
      "A comparator used by the STL must be irreflexive and transitive, and its induced equivalence must be transitive as well. Never compare by subtraction because it can overflow. Compare tuples to make tie-breaking explicit. Define an order for NaN if the input can contain it.",
      "Study stable merge sort and randomized quickselect as reference implementations. Merge combines sorted runs in linear time using a buffer. Randomized selection repeatedly partitions only the part that contains the desired rank, giving expected linear time with adverse quadratic cases.",
    ],
    code: `struct Job { int deadline; int id; };
auto earlier = [](const Job& a, const Job& b) {
    return std::tie(a.deadline, a.id) < std::tie(b.deadline, b.id);
};
// Precondition: k < jobs.size().
std::nth_element(jobs.begin(), jobs.begin() + k, jobs.end(), earlier);`,
    lab: "Implement merge sort and compare its output with stable_sort for duplicated keys. Compare the top 10 IDs from a full sort and partial_sort, and check nth_element only for its rank and partition guarantees.",
    checks: [
      [
        "What must comp(x,x) return?",
        "false",
        "true",
        "x's index",
        "A random Boolean",
        "A strict ordering is irreflexive, so comp(x,x) is false.",
      ],
      [
        "What does stable sorting preserve?",
        "Original order among equivalent keys",
        "Original order among unequal keys",
        "Exact memory addresses",
        "The number of inversions",
        "Stable sorting preserves the relative order of equivalent elements.",
      ],
      [
        "Which algorithm places the median without sorting both halves?",
        "std::nth_element",
        "std::binary_search",
        "std::unique",
        "std::merge",
        "nth_element fixes the selected rank and partitions the rest.",
      ],
      [
        "What is the comparison complexity guarantee for std::sort?",
        "O(n log n)",
        "O(n)",
        "O(n²)",
        "O(log n)",
        "std::sort uses O(n log n) comparisons.",
      ],
      [
        "How should two signed keys be compared to avoid overflow?",
        "Use relational comparison directly",
        "Subtract and test the sign",
        "Double both keys first",
        "Convert everything to an unsigned difference",
        "Direct relational comparison avoids an overflowing signed subtraction.",
      ],
    ],
  },
} satisfies Record<string, LessonDraft>;
