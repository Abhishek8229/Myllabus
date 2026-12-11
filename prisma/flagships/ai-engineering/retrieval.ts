import { lesson } from "./material.ts";
import { retrievalExtra } from "./retrieval-extra.ts";

export const retrieval = [
  lesson(
    "rag-foundation",
    "The RAG architecture and its retrieval contract",
    55,
    "Read the foundational RAG paper and separate retrieval quality from answer generation.",
    [
      "Explain non-parametric memory",
      "Measure retrieval before scoring the answer",
    ],
    `
The paper combines a learned retriever and generator over an external index. RAG-Sequence conditions each sequence-level likelihood term on a document. RAG-Token can mix over different documents at each token. A typical production API instead packs retrieved passages as input to a separate model. It can reuse the architecture without reproducing the joint training objective.

Index path: approved documents → extracted passages → versioned index. Request path: authorized query → retrieve → rank → pack evidence → answer or abstain → verify. Use a typed boundary and budget for each stage. If the index cannot supply gold evidence, changing the prompt has limited value.
`,
    `
def recall_at_k(gold: set[str], ranked: list[str], k: int) -> float:
    if not gold:
        raise ValueError("score no-answer queries separately")
    return len(gold.intersection(ranked[:k])) / len(gold)

assert recall_at_k({"r1", "r3"}, ["r2", "r1", "r3"], 2) == 0.5
assert recall_at_k({"r1", "r3"}, ["r2", "r1", "r3"], 3) == 1.0
`,
    "Read the abstract and architecture figure. Label five local questions with supporting passage IDs and two with no answer. Compute recall at multiple depths and track false answers separately for the unanswerable slice.",
    "Compare RAG with fine-tuning for policies that change weekly. Discuss freshness, provenance, indexes and why model weights alone make it hard to cite the effective policy version.",
    [
      [
        "Where is non-parametric knowledge held?",
        "An external retrieval index",
        ["The optimizer only", "The HTTP session", "Model weights only"],
        "Non-parametric memory is obtained from the external index.",
      ],
      [
        "What is distinct about RAG-Token?",
        "It can use a different document mixture per token",
        [
          "It indexes a single token per document",
          "It skips retrieval",
          "It enforces exact citation spans",
        ],
        "RAG-Token marginalizes document choice at token granularity.",
      ],
      [
        "What should be measured if gold evidence is absent?",
        "Retriever recall at the supplied depth",
        ["Output temperature", "Streaming speed", "Sentence length"],
        "Retrieval recall checks whether evidence was available to the generator.",
      ],
      [
        "What does recall divide by?",
        "The number of relevant evidence IDs",
        [
          "The number of incorrect IDs",
          "The number of answer tokens",
          "The document byte length",
        ],
        "Recall divides found relevant IDs by the number of relevant IDs.",
      ],
      [
        "How score cases with no evidence?",
        "Track abstention quality separately",
        [
          "Always assign full recall",
          "Force a citation",
          "Remove every such case",
        ],
        "An empty target requires a separate abstention metric.",
      ],
    ],
  ),
  lesson(
    "embedding-index",
    "Embeddings, cosine search and vector stores",
    90,
    "Build an exact vector baseline, then compare approximate search and storage trade-offs.",
    [
      "Use a consistent metric and preprocessing",
      "Plan a versioned embedding migration",
    ],
    `
A bi-encoder maps documents and queries into comparable vectors. Some models require different prefixes for each side. Record model revision, dimension, normalization and distance metric in the index manifest. Dot product equals cosine for unit vectors. Reject zero vectors or mismatched dimensions at the boundary.

Exact ranking serves as a ground truth for approximation. pgvector is attractive when permissions and document updates already share PostgreSQL. FAISS suits local experiments. Dedicated vector services may justify themselves when specialized scaling or operations matter. On model upgrades, dual-index, evaluate frozen queries and switch a versioned alias with a rollback path.
`,
    `
from math import sqrt

def unit(vector: tuple[float, ...]) -> tuple[float, ...]:
    norm = sqrt(sum(value * value for value in vector))
    if norm == 0:
        raise ValueError("zero vector")
    return tuple(value / norm for value in vector)

def cosine(left: tuple[float, ...], right: tuple[float, ...]) -> float:
    return sum(a * b for a, b in zip(unit(left), unit(right), strict=True))

rows = {"policy": (9.0, 1.0), "billing": (0.0, 3.0)}
assert max(rows, key=lambda key: cosine((1.0, 0.0), rows[key])) == "policy"
`,
    "Reproduce this exact baseline using a fixed vector fixture, then compare approximate top-k from pgvector or FAISS. Add version labels so results across two embedding models cannot accidentally be mixed.",
    "Estimate raw storage for ten million 768-dimensional float32 vectors as 30.72 GB. Add graph, metadata and replicas. Compare exact scans of small eligible partitions with global approximate search under a p95 latency target.",
    [
      [
        "When does dot product equal cosine?",
        "When both vectors have unit norm",
        [
          "When dimensions differ",
          "When either vector is zero",
          "When distances are rounded",
        ],
        "Dot product equals cosine similarity for unit vectors.",
      ],
      [
        "What isolates approximate-search recall?",
        "Exact eligible ranking in the same vector space",
        [
          "Answer fluency",
          "Mean latency alone",
          "A different model on new queries",
        ],
        "The exact baseline isolates ranking approximation error.",
      ],
      [
        "What identifies a compatible embedding?",
        "Model revision, dimension and preprocessing",
        [
          "Its row key alone",
          "Only its byte length",
          "Only the corpus language",
        ],
        "Vectors of equal dimension can still belong to incompatible spaces.",
      ],
      [
        "How migrate embeddings?",
        "Build a parallel versioned index and evaluate before switching",
        [
          "Mix old and new vectors",
          "Delete the old index before testing",
          "Use old vectors with every new query",
        ],
        "A parallel versioned index supports measurement and rollback.",
      ],
      [
        "What does a raw vector estimate omit?",
        "Index overhead, metadata and replicas",
        ["Vector dimensions", "Vector count", "Element size"],
        "Operational storage includes more than the raw vector payload.",
      ],
    ],
  ),
  lesson(
    "hnsw",
    "HNSW graph internals and recall trade-offs",
    45,
    "Use the HNSW reference to design a tuning sweep and interpret recall at different query budgets.",
    [
      "Distinguish build-time and query-time settings",
      "Report ANN recall separately from evidence relevance",
    ],
    `
HNSW connects vectors in layered proximity graphs. The upper layers offer sparse routes across the space, then search refines the candidate set near the bottom. More graph links increase memory. Construction breadth trades indexing time for better candidate connections. Query breadth buys potential recall with extra work per request.

Evaluate exact and approximate neighbors under the same tenant filter and chosen distance metric. Sweep several settings under realistic concurrency, because memory pressure and queueing distort p95. High ANN recall can coexist with low gold-passage recall if the embedding geometry itself is wrong for the workload.
`,
    `
exact = {"a", "b", "c"}
runs = [(20, {"a", "z", "y"}, 12), (80, {"a", "b", "c"}, 32)]
passing = [(breadth, p95_ms) for breadth, hits, p95_ms in runs
           if len(exact & hits) / len(exact) >= 0.95]
assert min(passing, key=lambda row: row[1]) == (80, 32)
`,
    "Measure recall and latency for several graph settings and corpus sizes. Record vector and graph memory separately. Run the same sweep on an exact small-partition baseline.",
    "If ANN recall already exceeds target while gold evidence recall is weak, investigate embedding relevance and chunk boundaries. Increasing exploration addresses an approximation problem only.",
    [
      [
        "What is HNSW built from?",
        "A hierarchy of proximity graphs",
        [
          "A lexical posting list",
          "A single sorted array",
          "A cache of completions",
        ],
        "HNSW uses graph layers for navigable proximity search.",
      ],
      [
        "Which setting can usually change without rebuilding?",
        "Query exploration breadth",
        [
          "Indexed dimensionality",
          "Model revision",
          "Graph construction degree",
        ],
        "Query breadth is applied during search.",
      ],
      [
        "What costs more with denser graph links?",
        "Memory for the index",
        ["Tokenizer vocabulary", "Answer schema size", "Embedding dimensions"],
        "Each additional graph link consumes index memory.",
      ],
      [
        "What should be held fixed when measuring ANN recall?",
        "The search space and eligibility filter",
        [
          "The output model style",
          "The network connection count only",
          "The Python shell version",
        ],
        "Same-space exact neighbors isolate approximate-index loss.",
      ],
      [
        "What should you inspect for high ANN recall and low evidence recall?",
        "Embedding and chunk relevance",
        ["Only graph breadth", "The model's output cap", "The SSE MIME type"],
        "Good approximate neighbor recall does not guarantee evidence relevance.",
      ],
    ],
  ),
  lesson(
    "chunking",
    "Ingestion, chunking and document lineage",
    100,
    "Preserve claim boundaries with versioned passages and evaluate chunk structure on realistic questions.",
    [
      "Compare structural splitting, overlap and parent expansion",
      "Keep revisions and citations consistent during ingestion",
    ],
    `
Split at headings or paragraphs first; fall back to token windows for oversized units. Preserve heading path and source offsets before normalization. Overlap recovers cross-boundary facts at the cost of repeated candidates and storage. Parent-child search retrieves narrow child passages and expands to a bounded parent only when additional context is necessary.

Build a new version in staging and activate it after counts, ACLs and extraction quality pass. Deactivate deleted or superseded documents before physical cleanup. Propagate tombstones through sparse and dense indexes. Use source identity, revision and stable offsets to resolve cited spans.
`,
    `
from hashlib import sha256

def chunks(document: str, revision: str, words: list[str], size: int, stride: int):
    if not 0 < stride <= size:
        raise ValueError("invalid stride")
    for start in range(0, len(words), stride):
        part = words[start:start + size]
        key = sha256(repr((document, revision, start, part)).encode()).hexdigest()
        yield key, start, part
        if start + size >= len(words):
            break

words = "all changes require prior review unless declared emergency".split()
items = list(chunks("p7", "v1", words, 5, 3))
assert items[0][2][-2:] == items[1][2][:2]
assert items != list(chunks("p7", "v2", words, 5, 3))
`,
    "Index a section containing a general rule, an exception and a table. Compare heading splits versus fixed token splits and test queries close to cuts. Add a tombstone and assert old passages are neither supplied nor cited.",
    "Small chunks improve localization but can lose qualifiers. Large chunks spend context on irrelevant text. Defend an index design using labeled spans, parent expansion, recall, token cost and measured latency.",
    [
      [
        "What should survive splitting?",
        "Source identity, revision and offsets",
        [
          "Only the generated heading",
          "Only retrieval rank",
          "Only the model name",
        ],
        "Passage lineage lets the reader reproduce and validate citations.",
      ],
      [
        "Why use parent-child retrieval?",
        "Find narrow matches and expand context as needed",
        [
          "Always return the longest document",
          "Remove section structure",
          "Use only one embedding for the corpus",
        ],
        "Parent expansion restores surrounding evidence after localized search.",
      ],
      [
        "What does overlap trade?",
        "Boundary recall for duplication and cost",
        [
          "OAuth for authentication",
          "P95 for index model version",
          "Deduplication for stronger permissions",
        ],
        "Overlap improves boundary coverage while adding repeated material.",
      ],
      [
        "How prevent mixed document versions?",
        "Activate a new version atomically after checks",
        [
          "Expose chunks as they complete",
          "Keep all revisions active indefinitely",
          "Depend on prompt cache TTL",
        ],
        "Atomic activation protects against half-indexed document versions.",
      ],
      [
        "What catches deleted content reappearing?",
        "A tombstone test across dense and sparse retrieval",
        [
          "A single unit test for token counts",
          "A longer prompt",
          "A model benchmark alone",
        ],
        "Deactivation must be tested across each serving index.",
      ],
    ],
  ),
  lesson(
    "hybrid-search",
    "Dense, sparse and hybrid retrieval with RRF",
    95,
    "Combine lexical and semantic retrieval without relying on raw score calibration.",
    [
      "Explain BM25 term rarity and length normalization",
      "Fuse authorized rankings and measure degraded behavior",
    ],
    `
BM25 rewards rare lexical matches with diminishing gains for repeated terms and normalization for document length. It often wins on exact identifiers. Dense retrieval can find paraphrases with little lexical overlap. Run both against the same eligibility scope and merge ranked IDs.

Reciprocal rank fusion sums inverse ranks with a smoothing constant. This avoids assuming cosine and BM25 magnitudes are comparable. Track branch success, candidate overlap and per-slice recall. If one branch times out, preserve scope on the surviving branch and mark results degraded.
`,
    `
from collections import defaultdict

def fuse(*rankings: list[str], constant: int = 60) -> list[str]:
    scores: dict[str, float] = defaultdict(float)
    for ranking in rankings:
        for rank, key in enumerate(dict.fromkeys(ranking), 1):
            scores[key] += 1 / (constant + rank)
    return sorted(scores, key=lambda key: (-scores[key], key))

assert fuse(["exact", "shared"], ["concept", "shared"]) == [
    "shared", "concept", "exact"
]
`,
    "Compare BM25, cosine and fused search on exact IDs, paraphrases and mixed queries. Simulate a lexical outage and measure how far exact-ID recall drops. Keep source and version metadata from the authorized passage lookup.",
    "Explain why adding raw cosine and BM25 scores can destabilize rankings. Consider calibration only after measuring a rank-only baseline and identifying lost signal in well-labeled queries.",
    [
      [
        "What tends to favor BM25?",
        "Rare literal identifiers",
        [
          "All paraphrases with no shared terms",
          "Long completions",
          "Vector normalization",
        ],
        "Lexical retrieval can recover exact terms dense retrieval misses.",
      ],
      [
        "What does RRF combine?",
        "Positions in ranked candidate lists",
        [
          "Raw model prices",
          "Uncalibrated distances directly",
          "Final answers",
        ],
        "RRF fuses rankings through reciprocal positions.",
      ],
      [
        "What does a larger RRF constant change?",
        "It flattens relative differences between early ranks",
        [
          "It adds new candidates",
          "It alters tokenization",
          "It removes the lexical branch",
        ],
        "A larger constant reduces relative differences between adjacent ranks.",
      ],
      [
        "Where must scope be enforced?",
        "Inside both retrieval branches",
        [
          "Only after displaying the answer",
          "In the browser alone",
          "Only on the highest rank",
        ],
        "Both branches must preserve authorization before returning evidence.",
      ],
      [
        "What should degraded results expose?",
        "Which branch failed and what fallback was used",
        [
          "A fabricated confidence score",
          "Unredacted raw inputs",
          "The model's password",
        ],
        "Branch telemetry explains partial retrieval coverage.",
      ],
    ],
  ),
  ...retrievalExtra,
];
