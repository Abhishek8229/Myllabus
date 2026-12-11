import { lesson } from "./material.ts";

export const retrievalExtra = [
  lesson(
    "filtered-search",
    "Filtered ANN debugging from a pgvector Q&A case",
    45,
    "Inspect a real index-selection question, then reproduce candidate starvation under a selective filter.",
    [
      "Match the distance operator and operator class",
      "Compare filtered ANN against exact eligible search",
    ],
    `
Start with the accepted troubleshooting answer, then inspect the actual plan on your database. A cosine index requires compatible distance ordering; sorting a derived similarity expression can produce a different plan. Planner choice also depends on statistics and the estimated cost of the filtered query.

A global ANN path can exhaust its candidates before finding k eligible rows. Compare with exact eligible results. Try iterative scans, a selective partition or an exact fallback under a measured work limit. Every alternate path must preserve the same authorization predicate.
`,
    `
ranked = [("a", "finance"), ("b", "finance"), ("c", "legal"), ("d", "legal")]

def eligible(limit: int, team: str, k: int) -> list[str]:
    return [key for key, owner in ranked[:limit] if owner == team][:k]

assert eligible(2, "legal", 2) == []
assert eligible(4, "legal", 2) == ["c", "d"]
assert eligible(4, "research", 2) == []
`,
    "Compare actual pgvector plans for a direct distance sort, a derived score and a narrow eligible partition. Report filter selectivity and p95 alongside recall. Measure the empty eligible case separately.",
    "Differentiate an unused index, early ANN termination and an empty eligible corpus using plans, eligible counts and an exact baseline.",
    [
      [
        "What reveals the chosen access path?",
        "The actual query plan",
        ["The source title", "The answer length", "The token budget"],
        "Execution plans show whether the expected index is used.",
      ],
      [
        "What can invalidate the expected ordering?",
        "A derived similarity sort that does not match the index operator",
        [
          "A compatible distance sort",
          "A stable row key",
          "A unit-normalized vector",
        ],
        "Vector index applicability depends on the ordered distance expression.",
      ],
      [
        "What can expose candidate starvation?",
        "An exact eligible search returning more evidence",
        ["A faster generator", "A larger prompt", "A shorter user query"],
        "An exact eligible search separates missing data from search breadth limits.",
      ],
      [
        "When can exact search win?",
        "When the eligible partition is small",
        [
          "When auth is disabled",
          "When every vector is missing",
          "Whenever the raw corpus is huge",
        ],
        "A small eligible partition can make exact distance ranking inexpensive.",
      ],
      [
        "What is invariant across fallbacks?",
        "Document access scope",
        ["Result count", "P95 latency", "Order of all results"],
        "Every fallback must preserve document access restrictions.",
      ],
    ],
  ),
  lesson(
    "reranking",
    "Cross-encoder reranking and latency budgets",
    60,
    "Improve ranking of a short list using joint query-passage scoring and a bounded fallback.",
    [
      "Compare independent and joint encoding",
      "Select candidate counts with quality and latency measurements",
    ],
    `
A bi-encoder precomputes document embeddings. A cross-encoder jointly reads each query-passage pair for richer interactions. Batch scores over a capped shortlist and track candidate recall before reranking. Monitor relevant spans lost to truncation and measure final nDCG or MRR separately.

Time queueing and scoring independently. Use authorized fused ranks if the scorer exceeds its share of the request deadline. More candidates can raise quality up to a point while dominating p95 under load.
`,
    `
def rerank(query: str, rows: list[tuple[str, str]], k: int) -> list[str]:
    # Deterministic stand-in; use a deployed cross-encoder for real pair scoring.
    def score(row: tuple[str, str]) -> int:
        return len(set(query.lower().split()) & set(row[1].lower().split()))

    return [key for key, _ in sorted(rows, key=score, reverse=True)[:k]]

assert rerank("deploy approval", [
    ("overview", "deploy build"), ("policy", "deploy requires approval")
], 1) == ["policy"]
`,
    "Replace the fixture scorer with a pinned sentence-transformers CrossEncoder where weights are available. Compare shortlist sizes 10, 30 and 80 with warm and cold p95 and nDCG.",
    "If recall is weak before reranking, invest in retrieval. If it drops after reranking, inspect passage truncation and final k before enlarging the model.",
    [
      [
        "Why is cross-encoding expensive?",
        "Every candidate pair needs joint scoring",
        [
          "It rebuilds the vector index",
          "It always calls two judges",
          "It retrains the embedder",
        ],
        "Cross-encoders score each supplied query-passage pair.",
      ],
      [
        "Can reranking recover an absent item?",
        "It only reorders the supplied pool",
        [
          "It searches the entire corpus by default",
          "Higher temperature recovers it",
          "It can fabricate a replacement",
        ],
        "Reranking cannot recover evidence outside its input set.",
      ],
      [
        "Which metric rewards early relevant items?",
        "nDCG or MRR",
        ["Token count", "Queue length", "Cache misses"],
        "Ranking metrics reward relevance near the top.",
      ],
      [
        "Why measure queue wait separately?",
        "Batch delay may dominate p95",
        [
          "It changes the query language",
          "It normalizes scores",
          "It proves authorization",
        ],
        "Queue wait and pair inference have different tuning knobs.",
      ],
      [
        "What is a bounded fallback?",
        "Serve the already authorized fused ranking",
        [
          "Run unfiltered lookup",
          "Retry without deadline",
          "Generate a plausible citation",
        ],
        "Authorized fused ranks preserve service without relying on reranking.",
      ],
    ],
  ),
  lesson(
    "query-grounding",
    "Query rewriting, decomposition and citation grounding",
    60,
    "Expand search without losing literal constraints and verify cited evidence before rendering.",
    [
      "Preserve identifiers and scopes across rewrites",
      "Validate citation IDs and quoted spans",
    ],
    `
Keep the original query with capped variants. Rewrite references and synonyms; decompose multi-part questions. HyDE supplies hypothetical text to retrieval, never as source evidence. Retain exact codes, dates and application access scope. Deduplicate overlapping hits by versioned passage ID.

Verify citations against the evidence supplied to generation. A matching quote can still fail to support the claim. Evaluate claim coverage and entailment separately from ID and quote validation. Abstain when authorized evidence is insufficient or contradictory.
`,
    `
def variants(original: str, rewrites: list[str], identifier: str) -> list[str]:
    return list(dict.fromkeys([original, *(q for q in rewrites if identifier in q)]))[:3]

def citation_ok(source: str, quote: str, evidence: dict[str, str]) -> bool:
    return bool(quote.strip()) and quote in evidence.get(source, "")

assert variants("R7 limit?", ["What is the R7 cap?", "What is the cap?"], "R7") == [
    "R7 limit?", "What is the R7 cap?"
]
assert not citation_ok("p8", "two reviewers", {"p7": "R7 needs two reviewers."})
`,
    "Compare exact identifier and follow-up slices with original-only search. Check whether the recall gain earns the latency. Add a genuine quote that contradicts the associated claim.",
    "Describe the difference between citing a real source and grounding a factual claim. Give a strategy for conflicting versions and identify which component is allowed to select the effective version.",
    [
      [
        "Why keep the original query?",
        "A rewrite can lose terms or intent",
        [
          "It makes embeddings unnecessary",
          "It disables filtering",
          "It forces every source to rank",
        ],
        "The original preserves literal constraints that a rewrite might lose.",
      ],
      [
        "How is HyDE text used?",
        "As retrieval input",
        ["As verified evidence", "As reliable authorization", "As policy text"],
        "Hypothetical text can shape search but cannot ground a claim.",
      ],
      [
        "What does matching a quote establish?",
        "The span exists in supplied evidence",
        [
          "The claim is logically entailed",
          "The corpus is correct",
          "The ranking is optimal",
        ],
        "Quote matching and claim entailment are separate properties.",
      ],
      [
        "Who owns access scope?",
        "The application",
        [
          "The rewritten query",
          "The highest-ranked passage",
          "The output model",
        ],
        "Generated text cannot change the access scope.",
      ],
      [
        "What controls rewrite cost?",
        "A variant cap and shared deadline",
        [
          "Unlimited decomposition",
          "A fresh index each time",
          "A bigger context window",
        ],
        "Bounded variants limit retrieval fan-out.",
      ],
    ],
  ),
  lesson(
    "graph-rag",
    "GraphRAG with provenance and bounded traversal",
    70,
    "Answer multi-hop questions with graph retrieval and trace every relation to its source.",
    [
      "Compare local entity expansion and community summaries",
      "Apply access checks and work bounds during traversal",
    ],
    `
Connect resolved entities with typed, sourced edges. False alias merges can produce false paths or leak relationships. Local retrieval starts from a matched entity. Global retrieval can aggregate community summaries for thematic questions, with higher refresh cost and summary-level access rules.

Bound fan-out and depth. Filter node and edge visibility before adding a path to model context. Carry relation source IDs and revisions through generation. Measure graph search on multihop questions before paying indexing and maintenance costs on the whole corpus.
`,
    `
edges = {"app": [("queue", "runbook"), ("payroll", "private")],
         "queue": [("worker", "ops-spec")]}

def expand(start: str, allowed: set[str], hops: int) -> set[str]:
    seen, frontier = {start}, {start}
    for _ in range(hops):
        frontier = {target for node in frontier
                    for target, source in edges.get(node, [])[:20]
                    if source in allowed} - seen
        seen.update(frontier)
    return seen

assert expand("app", {"runbook", "ops-spec"}, 2) == {"app", "queue", "worker"}
`,
    "Add an alias collision and an inaccessible middle node. Extend the lab to check node ACLs as well as edge source ACLs. Benchmark high-degree hubs and compare retrieval with the hybrid baseline.",
    "Explain when relationships justify extra ingestion cost. Separate relation-extraction errors from traversal errors and discuss refreshing summaries after a policy revision.",
    [
      [
        "What favors local graph search?",
        "A dependency question about a known entity",
        [
          "A global token limit",
          "A model price lookup",
          "A latency percentile",
        ],
        "Local search expands relations near specific entities.",
      ],
      [
        "What can support global theme questions?",
        "Community summaries with provenance",
        [
          "A random entity neighbor",
          "Unversioned model memory",
          "A public cache of private data",
        ],
        "Community summaries aggregate themes and need source lineage.",
      ],
      [
        "What can a bad entity merge do?",
        "Invent relationships or weaken isolation",
        [
          "Always safely improve recall",
          "Only change display",
          "Make search exact",
        ],
        "False merges attach unrelated or unauthorized relationships.",
      ],
      [
        "What bounds hub traversal?",
        "Depth and fan-out caps",
        [
          "Following all edges",
          "Higher model temperature",
          "Logging every passage",
        ],
        "Traversal limits protect tail latency around high-degree entities.",
      ],
      [
        "What should support a relation citation?",
        "The source span and revision",
        [
          "Any mention of the entity",
          "A generated rationale",
          "The graph node count",
        ],
        "An edge claim needs the precise evidence behind the relationship.",
      ],
    ],
  ),
  lesson(
    "agentic-rag",
    "Corrective and agentic RAG with bounded decisions",
    70,
    "Add evidence-driven correction while retaining a safe terminal outcome.",
    [
      "Model accept, rewrite, clarify and abstain transitions",
      "Keep authorization outside a relevance judge",
    ],
    `
Start with a one-pass pipeline. When coverage is weak, a typed evaluator can request a rewrite, approved secondary search, clarification or abstention. Preserve the authorized evidence set by stable ID and stop on equivalent queries, deadlines and round caps.

Judges are noisy and can be influenced by retrieved text. Keep source allowlists, permissions and cost controls in application code. Record transition reasons so evaluation can separate a bad route from missing evidence or unsupported generation.
`,
    `
def decide(coverage: float, round_number: int, repeated: bool) -> str:
    if coverage >= 0.8:
        return "answer"
    if round_number >= 2 or repeated:
        return "abstain"
    return "rewrite"

assert decide(0.9, 2, True) == "answer"
assert decide(0.4, 1, False) == "rewrite"
assert decide(0.4, 2, False) == "abstain"
`,
    "Implement the loop over deterministic retrieval fixtures. Add one approved fallback source and compare ordinary and hard queries to the one-pass baseline. Count the extra calls per improved answer.",
    "Describe a confidence band where a second pass pays for itself. If coverage stays low, a clarification or abstention can beat repeated calls even with a powerful model.",
    [
      [
        "Who can authorize a new corpus?",
        "Trusted application policy",
        [
          "The relevance judge alone",
          "A document header",
          "A retrieved snippet",
        ],
        "A relevance suggestion cannot authorize access.",
      ],
      [
        "How stop equivalent retries?",
        "Detect repeated queries and cap rounds",
        [
          "Remove halt conditions",
          "Use larger answers",
          "Lower selection thresholds indefinitely",
        ],
        "Repeat detection and bounded rounds keep correction finite.",
      ],
      [
        "When is correction most valuable?",
        "Weak first-pass evidence with measured upside",
        ["Every request", "Only known answers", "After a write is committed"],
        "Extra retrieval needs quality gains large enough to justify cost.",
      ],
      [
        "What should happen if evidence is still inadequate?",
        "Clarify or abstain",
        [
          "Invent a source ID",
          "Repeat indefinitely",
          "Mark unsupported content verified",
        ],
        "A bounded flow needs a safe outcome without evidence.",
      ],
      [
        "How evaluate correction?",
        "Compare quality and latency to one-pass retrieval",
        [
          "Count only steps",
          "Pick a successful demo",
          "Exclude no-answer cases",
        ],
        "Baseline comparisons show where correction earns its extra work.",
      ],
    ],
  ),
];
