import { lesson } from "./material.ts";

export const retrieval = [
  lesson({
    key: "bm25-wiki",
    title: "Reference: BM25 lexical ranking",
    minutes: 40,
    summary:
      "Compute and debug BM25 scores by hand, tune k1 and b deliberately, and explain why lexical ranking wins on identifiers and loses on synonyms.",
    objectives: [
      "Compute a BM25 score from IDF, term-frequency saturation and length normalization",
      "Predict how changing k1 or b reorders results for a given corpus",
      "Implement a from-scratch BM25 scorer with an identifier-preserving tokenizer",
    ],
    notes: `
## Why this matters in production
Support questions are full of exact strings: error codes like E4012, config keys, ticket IDs. Dense embeddings split those strings into subword pieces and blur them into the topic, so a pure vector index returns pages about the topic instead of the page about the code. BM25 is the lexical baseline for this module.

## The formula
~~~text
score(D, Q) = sum over q in Q of   IDF(q) * f(q,D) * (k1 + 1)
                                   ---------------------------------------
                                   f(q,D) + k1 * (1 - b + b * |D| / avgdl)

IDF(q) = ln( (N - n(q) + 0.5) / (n(q) + 0.5) + 1 )
~~~

- **f(q,D)** counts the term in D; **|D|** is D's length in tokens and **avgdl** the corpus average; **N** counts documents and **n(q)** those containing q.
- **IDF** rewards rare terms. The "+ 1" form (in the reference and in Lucene) stays positive for terms in over half the corpus, where the original Robertson form goes negative.
- **k1** (usually 1.2 to 2.0) sets saturation: the tf factor approaches k1 + 1. At average length with k1 = 1.2, f = 1 gives 1.0 and f = 10 gives 1.964.
- **b** (usually 0.75) sets length normalization: b = 0 ignores length, b = 1 applies it fully. With fixed-size chunks, |D| / avgdl stays near 1 and b barely matters; tune k1 and b by grid search on labeled queries only when lengths vary.

## Worked example
N = 1,000 chunks, avgdl = 100, k1 = 1.2, b = 0.75. Query "ERR_CONN_RESET timeout". The identifier is in 5 chunks, "timeout" in 200.

- IDF(err_conn_reset) = ln(995.5 / 5.5 + 1) = ln(182) = 5.204, and IDF(timeout) = ln(800.5 / 200.5 + 1) = ln(4.993) = 1.608.
- Chunk A (50 tokens, identifier once): length factor 0.25 + 0.75 * 0.5 = 0.625, tf factor 2.2 / (1 + 1.2 * 0.625) = 2.2 / 1.75 = 1.257, score 5.204 * 1.257 = 6.54.
- Chunk B (200 tokens, "timeout" six times): length factor 0.25 + 0.75 * 2 = 1.75, tf factor 13.2 / (6 + 2.1) = 1.630, score 1.608 * 1.630 = 2.62.

One mention of a rare identifier beats six mentions of a common word. Blind spot: "cancel my membership" scores 0 against a chunk that only says "terminate subscription".

~~~text
 query --> analyzer (lowercase, keep identifiers whole)
              |                          |
       [err_conn_reset]              [timeout]
         5 postings                 200 postings
              |                          |
              +--> sum IDF * tf factor <-+   (tf, |D| per chunk; N, avgdl global)
                            |
                 top-k by score --> fusion (lesson 19)
~~~

~~~python
import math
import re
from collections import Counter

TOKEN = re.compile(r"[a-z0-9_]+")  # keeps ERR_CONN_RESET whole; splitting on "_" kills its IDF

def tokenize(text: str) -> list[str]:
    return TOKEN.findall(text.lower())

class BM25:
    def __init__(self, docs: dict[str, str], k1: float = 1.2, b: float = 0.75):
        self.k1, self.b = k1, b
        self.tf = {d: Counter(tokenize(text)) for d, text in docs.items()}
        self.length = {d: sum(c.values()) for d, c in self.tf.items()}
        self.avgdl = sum(self.length.values()) / max(len(self.length), 1)
        df = Counter(term for counts in self.tf.values() for term in counts)
        n = len(self.tf)
        # Lucene-style IDF: the +1 keeps very common terms from scoring negative.
        self.idf = {t: math.log((n - x + 0.5) / (x + 0.5) + 1) for t, x in df.items()}

    def score(self, query: str, doc_id: str) -> float:
        counts, total = self.tf[doc_id], 0.0
        norm = 1 - self.b + self.b * self.length[doc_id] / self.avgdl
        for term in set(tokenize(query)):
            f = counts.get(term, 0)
            if f:  # no shared term adds nothing: the synonym blind spot
                total += self.idf[term] * f * (self.k1 + 1) / (f + self.k1 * norm)
        return total
~~~

| Setting | Effect | Risk |
| --- | --- | --- |
| k1 = 0 | Binary match, frequency ignored | Passing and detailed mentions tie |
| k1 = 1.2, b = 0.75 | Standard saturation and length penalty | Needs per-corpus tuning |
| b = 0 | No length penalty | Long chunks win by sheer volume |
| b = 1 | Full length normalization | Long but relevant documents sink |

## Production failure modes
- **Identifier split by the analyzer:** error-code queries return generic pages -> the analyzer splits on underscores or dots, so the rare token never exists -> an exact-identifier eval slice with recall@5 -> index identifiers whole and also split.
- **Zero-hit paraphrases:** natural phrasing returns nothing -> no vocabulary overlap -> zero-result rate per query class -> a dense leg (lesson 18), not synonym lists.
- **Scores differ across shards:** one query ranks differently between replicas -> IDF and avgdl computed per shard -> global term statistics (in Elasticsearch, the dfs_query_then_fetch search type).

## Using the resource
The reference article defines the scoring function, its parameters and variants such as BM25F. Recompute the worked example in its notation, and confirm which variant your engine implements before tuning k1 or b.

## Interview drill
"Our support bot uses only dense retrieval. Users who paste 'E4012 after upgrade' get generic upgrade advice. Why, and what changes?"

**Strong answer.** The tokenizer splits E4012 into subword pieces, the pooled vector is dominated by "upgrade", and embeddings carry no corpus statistics, so rarity earns nothing and the E4012 chunk ranks below upgrade guides. BM25 with an identifier-preserving analyzer gives E4012 a very high IDF. Add a lexical leg, fuse it with dense results, and gate the change on recall@5 for an identifier slice.

**Weak answer.** Switch to a larger embedding model. It still has no notion of corpus rarity, and nobody measured the identifier slice.

## Lab
Build a synthetic corpus matching the worked example: 5 chunks contain \`err_conn_reset\`, 200 contain \`timeout\`, and filler brings the average length to exactly 100 tokens. Pass criterion: chunk A scores 6.54 and chunk B 2.62 within 0.01, and an underscore identifier matches only chunks that contain it.
`,
    quiz: [
      [
        "With k1 = 1.2 and a document of average length, what value does the BM25 term-frequency factor approach as a term repeats many times?",
        "2.2, because the factor saturates toward k1 + 1.",
        [
          "It grows without limit, linearly with frequency.",
          "1.2, because the factor saturates toward k1.",
          "1.0, because length normalization cancels it.",
        ],
        "In BM25 the term-frequency factor saturates toward k1 + 1, so with k1 = 1.2 at average length it moves from 1.0 at one mention to about 1.96 at ten mentions and never exceeds 2.2.",
      ],
      [
        "A query for ERR_CONN_RESET returns chunks about generic connection resets. The index analyzer splits tokens on underscores. What is the most likely cause?",
        "The identifier became three common tokens, so its high IDF as one rare term was lost.",
        [
          "k1 is too low, so a single mention of the identifier earns almost no term-frequency credit.",
          "Length normalization with b = 0.75 penalizes every chunk long enough to mention an error code.",
          "IDF goes negative for tokens that contain underscores, which pushes exact matches below others.",
        ],
        "When an analyzer splits an identifier such as ERR_CONN_RESET into common parts, the rare whole token never exists in the index and its high IDF cannot rank the right chunk first.",
      ],
      [
        "Users ask to cancel their membership, but the docs only say terminate subscription, and BM25 returns nothing relevant. Which fix addresses the root cause?",
        "Add a dense retriever and fuse it with BM25 so paraphrases are recalled.",
        [
          "Raise k1 so that partial and near-miss term matches earn more credit in the score.",
          "Set b to 0 so that long documents covering cancellations stop being penalized.",
          "Add a stemming analyzer so that cancel and terminate reduce to one shared root.",
        ],
        "BM25 only scores shared terms, so a query with no vocabulary overlap scores exactly 0; paraphrase recall comes from adding a dense leg in a hybrid retriever.",
      ],
      [
        "Someone set b = 0 and long manuals now dominate the results by sheer volume of matches. What does restoring b = 0.75 do?",
        "It scales term frequency by relative length, so long chunks need more matches.",
        [
          "It raises IDF for terms that appear mostly in long documents, favoring short ones.",
          "It truncates every document to 75 percent of the average length before scoring.",
          "It disables term-frequency saturation so that frequent terms count linearly again.",
        ],
        "The b parameter controls length normalization: b = 0 ignores length, while b = 0.75 divides term frequency by most of the relative length so long chunks do not win by volume.",
      ],
      [
        "Why does the Lucene-style BM25 IDF add 1 inside the logarithm?",
        "It keeps IDF positive for terms found in over half the documents.",
        [
          "It prevents division by zero when a term is missing from the corpus.",
          "It gives the first query term extra weight over the others.",
          "It makes BM25 scores directly comparable to cosine similarity.",
        ],
        "The original Robertson IDF goes negative for terms in more than half the corpus; adding 1 inside the logarithm, as Lucene does, keeps every IDF positive.",
      ],
    ],
  }),
  lesson({
    key: "hybrid-retrieval",
    title: "Hybrid BM25 plus dense vector retrieval",
    minutes: 91,
    summary:
      "Run lexical and dense retrievers in parallel with security filters inside each query, size the candidate pool against a latency budget, and prove the gain with per-class recall@k.",
    objectives: [
      "Explain why sparse and dense retrievers recall different query classes",
      "Apply tenant and permission filters inside each retriever and justify why post-filtering fails",
      "Size per-leg candidate pools and a parallel latency budget from measured recall@k",
    ],
    notes: `
## Why this matters in production
BM25 misses paraphrases and embeddings miss identifiers (lesson 17), so production systems run both. Most hybrid incidents come from plumbing: a tenant filter applied after the top-k cut, a leg that silently times out, or two indexes that disagree on chunk IDs.

## Sparse and dense, side by side
- **Sparse (BM25):** an inverted index with one dimension per term. Exact, explainable, cheap to update, blind to synonyms.
- **Dense (bi-encoder):** each chunk becomes a fixed-length vector searched by cosine distance in an approximate nearest neighbor (ANN) index such as HNSW. Robust to paraphrase, weak on identifiers, numbers and negation, and tied to one embedding model, because vectors from two models are not comparable.

Recall@k is relevant chunks found in the top k over all relevant chunks, averaged per query class. Suppose 40 identifier queries with one relevant chunk each: BM25 finds it in its top 20 for 36, dense for 22, and the union of both top-20 lists (up to 40 candidates) for 38, so union recall is 0.95. Paraphrase queries usually flip the order, which a blended number hides.

In PostgreSQL, the built-in \`ts_rank\` is not BM25: it has no corpus-wide IDF. True BM25 needs an extension (ParadeDB's pg_search is one) or an external engine.

## Filters belong inside each retriever
Tenant, permission and document-type filters run inside both queries and are enforced by the store, never by the prompt. Post-filtering is a recall bug: if a tenant's rows are spread like everyone else's, a tenant with 2% of rows keeps about 50 * 0.02 = 1 hit from a global top 50. Even a WHERE clause in the vector query can underfill: a plain HNSW scan yields at most \`hnsw.ef_search\` (default 40) candidates before filtering. pgvector 0.8 added \`hnsw.iterative_scan\` (\`strict_order\` or \`relaxed_order\`), which keeps scanning until enough rows pass or \`hnsw.max_scan_tuples\` (default 20,000) is reached. Per-tenant partitions also stop BM25 statistics from mixing across tenants.

## Pool sizing and latency
Each leg returns 30 to 100 candidates, and reranking cost (lesson 20) grows linearly with the pool, so measure recall@k at 10, 20, 50 and 100 per class and stop where the curve flattens. BM25 needs no query embedding, so start it at once. With illustrative timings of 40 ms to embed, 45 ms for ANN and 30 ms for BM25, the critical path is max(30, 40 + 45) = 85 ms instead of 115 ms sequentially.

~~~text
                 +--> analyzer --> BM25 (WHERE tenant = t) 30 ms --------> top 50 --+
 query, filters  |                                                                  +--> RRF
 --------------->+--> embed 40 ms --> HNSW (WHERE tenant = t) 45 ms -----> top 50 --+   (lesson 19)
                 |
                 +--> per-leg timeout --> degraded flag, never hidden
~~~

~~~python
import asyncio
from dataclasses import dataclass
from typing import Protocol

@dataclass(frozen=True)
class Filters:
    tenant_id: str                    # required field: no call can omit the tenant
    doc_types: tuple[str, ...] = ()

@dataclass(frozen=True)
class Hit:
    chunk_id: str                     # one ID space shared by both indexes
    rank: int

class Retriever(Protocol):
    name: str
    async def search(self, query: str, filters: Filters, k: int) -> list[Hit]: ...

async def hybrid_search(query: str, filters: Filters, legs: list[Retriever],
                        k_each: int = 50, timeout_s: float = 0.12
                        ) -> tuple[dict[str, list[Hit]], list[str]]:
    async def run(r: Retriever) -> list[Hit] | None:
        try:
            return await asyncio.wait_for(r.search(query, filters, k_each), timeout_s)
        except (TimeoutError, ConnectionError):
            return None               # a slow leg degrades the turn instead of failing it
    results = await asyncio.gather(*(run(r) for r in legs))
    hits = {r.name: h for r, h in zip(legs, results) if h is not None}
    degraded = [r.name for r, h in zip(legs, results) if h is None]  # span attribute (Module 8)
    if not hits:
        raise RuntimeError("all retrievers failed")  # caller abstains
    return hits, degraded
~~~

| Mode | Wins on | Loses on | Operational cost |
| --- | --- | --- | --- |
| BM25 only | Identifiers, codes, rare terms | Paraphrase, cross-language | Low, no model dependency |
| Dense only | Paraphrase, conceptual questions | Exact strings, numbers, negation | Re-embed everything on model change |
| Hybrid | Both query classes | Fusion tuning, more moving parts | Two indexes kept consistent per chunk ID |

## Production failure modes
- **Small tenants get empty results:** large tenants are fine -> ANN post-filtering -> results-per-query sliced by tenant size -> filter inside the scan, iterative scans or per-tenant partitions.
- **Embedding model mismatch:** relevance collapses after a deploy -> queries embedded with a new model against old vectors -> stored model name differs from the query model -> store the model with every vector, filter on it, re-embed before switching.
- **Silent single-leg mode:** identifier queries regress at peak -> one leg times out unseen -> degraded-leg rate -> alert and size capacity for peak.

## Using the resource
The video builds keyword and vector search in PostgreSQL. Note where each filter sits relative to ORDER BY and LIMIT and which engine computes the keyword score.

## Interview drill
"In our multi-tenant SaaS, a newly onboarded small tenant says search returns nothing useful, while large tenants are happy. Hybrid search is in place. Diagnose it."

**Strong answer.** Check where the tenant filter runs. If the ANN query fetches a global top-k and filters afterwards, a tenant with 2% of rows keeps about one hit in 50; even an in-query filter underfills once ef_search candidates run out. Move the filter into both queries, enable iterative scans or partition by tenant, slice results-per-query by tenant size, and add a cross-tenant isolation test.

**Weak answer.** Raise the global top-k to 1,000. That multiplies latency and cost for everyone and leaves the smallest tenants' recall to chance.

## Lab
Label 45 queries in three classes (identifier, paraphrase, multi-concept) over a two-tenant corpus. Pass criterion: a recall@20 table per class for BM25, dense and their union, a chosen k_each justified by recall and measured latency, and a test proving no tenant A query returns a tenant B chunk ID.
`,
    quiz: [
      [
        "A tenant owns 2% of all rows. The ANN index returns the global top 50 and the application then filters by tenant. How many hits survive on average?",
        "About 1 hit.",
        ["About 10 hits.", "About 25 hits.", "All 50 hits."],
        "Post-filtering a global top 50 for a tenant that owns 2% of rows leaves about 50 * 0.02 = 1 hit, which is why filters must run inside each retriever.",
      ],
      [
        "Relevance from the dense leg collapses right after a deploy, while BM25 results are unchanged. The deploy switched the query embedding model. What is the root cause?",
        "Query vectors and stored vectors come from different models and are not comparable.",
        [
          "The HNSW graph was rebuilt on deploy with a lower ef_construction and lost recall.",
          "BM25 statistics were recomputed on deploy, and fusion now ranks lexical hits first.",
          "The tenant filter moved inside the vector query, so HNSW returns fewer candidates.",
        ],
        "Vectors from two embedding models live in different spaces, so each stored vector needs its model name, queries must filter on it, and a model switch requires re-embedding first.",
      ],
      [
        "BM25 takes 30 ms, embedding the query takes 40 ms and the ANN search takes 45 ms. BM25 starts in parallel with the embedding. What is the critical path?",
        "85 ms.",
        ["115 ms.", "45 ms.", "70 ms."],
        "BM25 does not need the query embedding, so with parallel legs the critical path is max(30, 40 + 45) = 85 ms instead of 115 ms sequentially.",
      ],
      [
        "Hybrid search raised blended recall@20 by only one point, and the team wants to remove the BM25 leg. What should you check first?",
        "Recall per query class, since BM25 may carry the identifier slice.",
        [
          "Whether raw BM25 scores exceed the cosine scores of the dense hits.",
          "Whether the BM25 index uses more disk and memory than the HNSW index.",
          "Whether a larger k1 would let BM25 match the paraphrase queries too.",
        ],
        "Sparse and dense retrievers recall different query classes, so a blended recall number can hide a large gain on one slice; measure recall@k per class before removing a leg.",
      ],
      [
        "During peak load, identifier queries regress, yet no errors are logged. Traces show the lexical leg returned nothing on many requests. What design gap allowed this?",
        "Leg timeouts degraded silently without a recorded degraded flag or an alert.",
        [
          "The dense leg needed a longer timeout, because embedding dominates its critical path.",
          "Fusion should have weighted dense results more heavily whenever BM25 runs slowly.",
          "The lexical leg should have waited for the query embedding before it started.",
        ],
        "A hybrid retriever should record which leg timed out as a degraded flag on the trace and alert on its rate, because silent single-leg mode looks healthy while one query class regresses.",
      ],
    ],
  }),
  lesson({
    key: "rank-fusion",
    title: "Reciprocal rank fusion and result deduplication",
    minutes: 43,
    summary:
      "Fuse ranked lists with reciprocal rank fusion, explain why rank-based fusion beats mixing raw scores, and remove duplicates and over-represented sources before reranking.",
    objectives: [
      "Compute RRF scores by hand and explain the effect of the k constant",
      "Explain why adding raw BM25 and cosine scores produces biased rankings",
      "Apply exact, near-duplicate and per-parent or per-source caps in a fixed order",
    ],
    notes: `
## Why this matters in production
Hybrid retrieval (lesson 18) returns two lists scored on unrelated scales. The merge decides which evidence reaches the reranker, and duplicates waste token budget. Letting one retriever dominate, or one manual fill the pool, degrades answers quietly.

## Reciprocal rank fusion
RRF (Cormack, Clarke and Buettcher, 2009) ignores scores and uses only ranks:

~~~text
RRF(d) = sum over retrievers r of  w_r / (k + rank_r(d))      k = 60, w_r = 1 by default
~~~

A list that misses a document contributes nothing. Worked example with k = 60, BM25 ranking A, B, C, D and dense ranking C, E, F, A:

| Chunk | BM25 rank | Dense rank | RRF score |
| --- | --- | --- | --- |
| C | 3 | 1 | 1/63 + 1/61 = 0.032266 |
| A | 1 | 4 | 1/61 + 1/64 = 0.032018 |
| B | 2 | - | 1/62 = 0.016129 |
| E | - | 2 | 1/62 = 0.016129 |
| F | - | 3 | 1/63 = 0.015873 |
| D | 4 | - | 1/64 = 0.015625 |

Chunks found by both legs dominate, and C edges out A. B and E tie exactly, so a deterministic tie-break by chunk ID gives C, A, B, E, F, D and keeps eval replays and prompt caches (Module 9) reproducible.

With k = 60, rank 1 is worth 1/61 = 0.0164 and rank 10 is worth 1/70 = 0.0143, a ratio of 1.15, so agreement between legs outweighs first place. With k = 1 the ratio is 0.5 / 0.091 = 5.5.

## Why not add the scores?
BM25 scores are unbounded and corpus-dependent (6.54 and 2.62 in lesson 17), while cosine similarities from many embedding models sit in a narrow band such as 0.7 to 0.9, so an equal-weight sum is decided almost entirely by BM25. Per-query min-max normalization lets one outlier squash the rest. Ranks are comparable by construction. With a few hundred labeled queries, a convex combination of normalized scores tuned per corpus can match or beat RRF in published comparisons; without labels, RRF is the robust default and the leg weights w_r are its tuning knob.

## Deduplication and diversity caps
Fusion merges identical IDs, not copied text or one document flooding the list. After fusion, walk best first so the top copy survives:

1. **Exact duplicates:** SHA-256 of normalized text.
2. **Near duplicates:** MinHash over word shingles estimates Jaccard similarity; with 128 hash functions the standard error at J = 0.8 is sqrt(0.8 * 0.2 / 128) = 0.035. Embedding cosine catches paraphrased copies.
3. **Caps:** at most 2 chunks per parent document and 3 per source.

~~~text
 BM25 list --+
             +--> RRF k = 60 --> exact hash --> near-dup --> parent and source caps
 dense list -+    tie: chunk ID                                         |
                                             reranker (lesson 20) <-- top 50 pool
~~~

~~~python
import hashlib
import re
from collections import defaultdict

def rrf(rankings: dict[str, list[str]], k: int = 60) -> list[tuple[str, float]]:
    scores: dict[str, float] = defaultdict(float)
    for ids in rankings.values():
        for rank, chunk_id in enumerate(ids, start=1):
            scores[chunk_id] += 1 / (k + rank)        # ranks only, so scales never mix
    # Deterministic ties: replayable evals and stable cached prompts.
    return sorted(scores.items(), key=lambda s: (-s[1], s[0]))

def dedupe_and_cap(fused, chunks, per_parent=2, per_source=3, limit=50):
    seen, parents, sources, kept = set(), defaultdict(int), defaultdict(int), []
    for chunk_id, score in fused:
        c = chunks[chunk_id]
        norm = re.sub(r"\\s+", " ", c["text"].lower()).strip()
        fp = hashlib.sha256(norm.encode()).hexdigest()
        if fp in seen or parents[c["parent"]] >= per_parent or sources[c["source"]] >= per_source:
            continue
        seen.add(fp)
        parents[c["parent"]] += 1
        sources[c["source"]] += 1
        kept.append((chunk_id, score))
        if len(kept) == limit:
            break
    return kept
~~~

| Dedup method | Catches | Cost | Risk |
| --- | --- | --- | --- |
| Exact hash | Identical normalized text | Negligible | Misses one-word edits |
| MinHash shingles | Mirrors, boilerplate-heavy copies | Signatures at ingest | Low threshold merges distinct versions |
| Embedding cosine | Paraphrased copies | Vector comparisons | Merges texts differing in one number |
| Parent and source caps | One document or site flooding | Negligible | May drop a relevant section |

## Production failure modes
- **Score mixing regression:** paraphrase answers degrade after a refactor -> a weighted score sum replaced RRF, so BM25 dominates -> dense-only slice recall drops -> restore RRF and gate fusion changes on per-class evals.
- **Version collapse:** the bot quotes last year's policy -> near-dup removal merged two versions differing in one figure and kept the older one -> a version-sensitive eval slice -> never dedupe across version IDs.
- **Pool flooding:** one manual fills the pool -> no per-parent cap -> distinct parents per pool on the trace -> caps.

## Using the resource
The video implements reciprocal rank fusion for RAG. Check its k and whether it truncates each list to the same depth, recompute one fused ranking by hand, and add any missing dedup and cap steps.

## Interview drill
"A teammate proposes final_score = 0.7 * cosine + 0.3 * bm25 because 'dense is better for us'. Evaluate it."

**Strong answer.** The scales are incomparable: unbounded BM25 will usually decide the order despite its 0.3 weight, the opposite of the intent. Use RRF with k = 60, and if dense should count more, tune an RRF leg weight, or a convex combination of normalized scores, on labeled per-class data and keep whichever wins on every slice.

**Weak answer.** Accept it and tune weights by eye. The weights mean something different per query, and slice regressions stay invisible.

## Lab
Reproduce the worked order C, A, B, E, F, D. Add a duplicate text under a new ID, a one-number variant and five chunks from one parent. Pass criterion: the exact copy is removed, the one-number variant survives, and at most 2 chunks per parent remain.
`,
    quiz: [
      [
        "With k = 60, chunk X is ranked 1 by BM25 and 4 by dense, and chunk Y is ranked 3 by BM25 and 1 by dense. Which ranks higher after RRF?",
        "Y, because 1/63 + 1/61 is larger than 1/61 + 1/64.",
        [
          "X, because a first place always outweighs any other ranks.",
          "They tie, because both appear in both ranked lists.",
          "X, because BM25 is the first list in the fusion input.",
        ],
        "In RRF each list adds 1/(k + rank), so with k = 60 a chunk at ranks 3 and 1 scores 0.032266 and edges out a chunk at ranks 1 and 4, which scores 0.032018.",
      ],
      [
        "A team ranks by 0.5 * BM25 + 0.5 * cosine similarity and finds that the dense leg seems to have no effect. Why?",
        "Unbounded BM25 scores swamp cosine values that sit in a narrow band.",
        [
          "Cosine similarity must be negated into a distance before it is added.",
          "Equal weights cancel out, so only the chunk ID tie-break decides order.",
          "The dense leg returns fewer candidates, so its scores are rarely added.",
        ],
        "BM25 scores are unbounded and corpus-dependent while cosine similarities cluster in a narrow band, so a weighted sum of raw scores is decided mostly by BM25; RRF avoids this by using ranks only.",
      ],
      [
        "What does lowering the RRF constant from 60 to 1 change?",
        "Top ranks gain weight sharply, so agreement between legs matters less.",
        [
          "Documents missing from one of the lists start receiving negative scores.",
          "Every rank contributes the same amount, so list order is ignored entirely.",
          "Only documents that both retrievers found can appear in the fused output.",
        ],
        "With k = 60 rank 1 is worth only 1.15 times rank 10, so consensus dominates; with k = 1 rank 1 is worth 5.5 times rank 10, so first places dominate.",
      ],
      [
        "After adding embedding-based near-duplicate removal, the assistant quotes an outdated refund limit. Two policy versions differ by one number. What went wrong?",
        "The dedup step merged two versions and kept the older, higher-ranked one.",
        [
          "The per-source cap of 3 removed every chunk of the current policy page.",
          "Exact SHA-256 hashing judged the two versions identical after normalization.",
          "MinHash with 128 hash functions has too much error to separate two versions.",
        ],
        "Near-duplicate removal by embedding similarity can merge documents that differ in one critical number, so dedup must never collapse chunks with different version IDs or effective dates.",
      ],
      [
        "Which ordering of post-fusion steps is sound for building a 50-chunk rerank pool?",
        "Walk fused results best first, drop duplicates, apply caps, stop at 50.",
        [
          "Apply caps to each list first, then fuse, then drop duplicates at random.",
          "Remove duplicates by keeping the lowest-ranked copy, then apply the caps.",
          "Truncate the fused list to 50 first, then deduplicate whatever remains.",
        ],
        "Deduplication and per-parent or per-source caps run after fusion while walking results best first, so the highest-ranked copy survives and the pool still fills to its target size.",
      ],
    ],
  }),
  lesson({
    key: "reranking",
    title: "Cross-encoder reranking under a latency budget",
    minutes: 63,
    summary:
      "Add a cross-encoder reranker that cuts a fused pool to the few chunks worth packing, prove its lift with MRR and nDCG, and keep it inside a latency budget with a visible fallback.",
    objectives: [
      "Contrast bi-encoder and cross-encoder scoring and their cost models",
      "Compute MRR and nDCG to measure rerank lift on a labeled set",
      "Implement a reranker call with a deadline, an abstention threshold and an observable fallback",
    ],
    notes: `
## Why this matters in production
First-stage retrieval optimizes recall, so its top results are noisy. A reranker spends compute on a small pool to pick the 5 to 10 chunks worth the token budget, on the critical path, where a silent fallback causes hallucination spikes.

## Bi-encoders and cross-encoders
A **bi-encoder** embeds query and chunk separately, so chunk vectors are precomputed and searching millions is cheap, but the model never sees the pair. A **cross-encoder** reads query and chunk jointly, every query token attending to every chunk token: sharper judgments, at a cost of pool size times pair length. Retrieve 50 to 100 with hybrid search and RRF, rerank, keep 5 to 10.

## Latency, cost and abstention
A pool of 50 chunks truncated to 300 tokens plus a 20-token query is 50 * 320 = 16,000 reranker tokens per question, 16 billion per day at 1M questions. With batch size 16, 50 pairs need ceil(50 / 16) = 4 batches and 100 pairs need 7; at an illustrative 25 ms per sequential batch that is 100 ms versus 175 ms.

Calibrate raw rerank scores into probabilities on labeled data (Platt or isotonic scaling) and set the threshold at a target precision, such as 90% of top chunks above it being relevant. If the best chunk falls below it, return "no good evidence" so the answer contract (Module 2) abstains. Record the reranker version on traces.

## Measuring lift
- **MRR** averages 1 / rank of the first relevant chunk. First relevant ranks 3, 1 and 2 give (0.333 + 1 + 0.5) / 3 = 0.611; after reranking to 1, 1 and 3 it is (1 + 1 + 0.333) / 3 = 0.778.
- **nDCG@k** divides DCG = sum of rel_i / log2(i + 1) by the ideal DCG. Binary relevance, relevant at positions 2 and 4, two relevant in total: DCG = 0.631 + 0.431 = 1.062, ideal = 1 + 0.631 = 1.631, nDCG = 0.651.

Pool recall@50 is a ceiling: no reranker recovers a chunk that is not in the pool.

~~~text
 fused pool (50) --> truncate 300 tok --> cross-encoder, deadline 150 ms
                                             |                 |
                          best < threshold? -+          timeout or error
                             yes |     | no                    |
                                 v     v                       v
                        no_evidence   top 8          fused top 8, fallback flagged
~~~

~~~typescript
import { truncateTokens } from "./tokens";

type Ranked = { chunkId: string; score: number | null };
type ScoreFn = (query: string, docs: string[], signal: AbortSignal) => Promise<number[]>;

export type RerankOutcome =
  | { kind: "reranked"; top: Ranked[] }
  | { kind: "fallback"; top: Ranked[]; reason: "timeout" | "error" }
  | { kind: "no_evidence"; bestScore: number };

export async function rerank(
  query: string,
  fused: { chunkId: string; text: string }[],
  score: ScoreFn,
  opts = { pool: 50, keep: 8, maxDocTokens: 300, timeoutMs: 150, minScore: 0.35 },
): Promise<RerankOutcome> {
  const pool = fused.slice(0, opts.pool); // cost is linear in pool size
  try {
    const docs = pool.map((c) => truncateTokens(c.text, opts.maxDocTokens));
    const signal = AbortSignal.timeout(opts.timeoutMs);
    // A scorer that ignores the signal must not stall the turn.
    const deadline = new Promise<never>((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
    const scores = await Promise.race([score(query, docs, signal), deadline]);
    if (scores.length !== pool.length) throw new Error("score count mismatch");
    const ranked = pool
      .map((c, i) => ({ chunkId: c.chunkId, score: scores[i] ?? 0 }))
      .sort((a, b) => b.score - a.score || a.chunkId.localeCompare(b.chunkId));
    const best = ranked[0]?.score ?? 0;
    if (best < opts.minScore) return { kind: "no_evidence", bestScore: best };
    return { kind: "reranked", top: ranked.slice(0, opts.keep) };
  } catch (err) {
    const timedOut = err instanceof DOMException && err.name === "TimeoutError";
    const top = pool.slice(0, opts.keep).map((c) => ({ chunkId: c.chunkId, score: null }));
    return { kind: "fallback", top, reason: timedOut ? "timeout" : "error" };
  }
}
~~~

On \`fallback\` no threshold check is possible, so pack fewer chunks and flag the answer for online evals.

| Option | Quality | Latency and cost | Burden |
| --- | --- | --- | --- |
| No reranker | Fused order only | Lowest | None |
| Self-hosted cross-encoder | Strong lift on most corpora | Tens of ms per GPU batch | Capacity, batching |
| Hosted rerank API | Strong, vendor-tuned | Network hop, per-call price | Quotas, data review |
| LLM listwise reranker | Best on reasoning-heavy queries | Hundreds of ms, token-priced | Position bias |

## Production failure modes
- **Silent fallback:** hallucinations rise at peaks -> timeouts fall back to fused order unseen -> fallback rate and a custom \`rerank.fallback\` span attribute (not a GenAI convention) -> alert and add capacity.
- **Truncated answers:** a relevant chunk scores low -> the answer sits after token 300 -> low scores on labeled positives -> smaller chunks or passage windows.
- **Threshold drift:** abstentions jump from 3% to 30% after an upgrade -> thresholds belong to one model version -> recalibrate before rollout.

## Using the resource
The video asks whether rerankers improve RAG. Note how it measures improvement, then reproduce one comparison with MRR and nDCG on your labeled queries.

## Interview drill
"A cross-encoder raised offline nDCG@10 from 0.61 to 0.72, but p95 latency went from 1.1 s to 1.6 s against a 1.3 s budget. What do you do?"

**Strong answer.** Break down the 500 ms: pool size, pair length, batches, queueing. Measure nDCG at pools of 20, 30 and 50; the gain often holds at a smaller pool. Truncate pairs, try a distilled model, cache scores per (query hash, chunk hash, reranker version), and keep a hard deadline with an observable fallback.

**Weak answer.** Remove the reranker or accept the latency. Neither tests a smaller pool, where latency is usually recovered.

## Lab
Rerank 30 labeled queries with a small open cross-encoder. Pass criterion: MRR, nDCG@8 and p95 latency at pools of 20, 50 and 100, a chosen pool size with its reason, and a forced timeout returning the fallback outcome.
`,
    quiz: [
      [
        "Why can a cross-encoder not be used to search an entire corpus of millions of chunks?",
        "It scores each query and chunk pair jointly, so nothing can be precomputed.",
        [
          "Its vectors exceed the 2,000-dimension limit that pgvector HNSW indexes allow.",
          "It only accepts chunks shorter than the query, so long chunks must be split.",
          "It returns binary relevance labels, so there is no score an index can sort.",
        ],
        "A cross-encoder reads the query and chunk together, so every candidate costs a full model pass at query time; that is why it reranks a pool of 50 to 100 instead of searching a corpus.",
      ],
      [
        "A reranker scores 50 pairs per question with a batch size of 16. How many sequential batches does one question need?",
        "4 batches.",
        ["3 batches.", "16 batches.", "50 batches."],
        "With a batch size of 16, scoring 50 pairs needs ceil(50 / 16) = 4 batches and 100 pairs needs 7, so batch count rather than pair count drives sequential latency.",
      ],
      [
        "Before reranking, the first relevant chunk is at ranks 3, 1 and 2 for three queries. After reranking it is at 1, 1 and 3. What happens to MRR?",
        "It rises from about 0.611 to about 0.778.",
        [
          "It stays at 0.667, because the ranks only moved around.",
          "It falls from about 0.778 to about 0.611.",
          "It rises from about 0.500 to about 0.833.",
        ],
        "MRR averages 1 / rank of the first relevant result: ranks 3, 1 and 2 give 0.611, and ranks 1, 1 and 3 give 0.778.",
      ],
      [
        "After a traffic spike, the hallucination rate climbs while every request returns 200. Traces show reranker calls hitting their deadline. What is the most likely mechanism?",
        "Timeouts fell back to unreranked fused order without any visible signal.",
        [
          "The reranker returned inflated scores under load and passed weak chunks.",
          "Autoscaling changed the fusion constant k on the new replicas mid-spike.",
          "The packing budget doubled because the reranker returned no scores in time.",
        ],
        "When a reranker times out, falling back to fused order is acceptable only if the fallback is recorded on the span and as a metric, because a silent fallback sends noisier context to the model.",
      ],
      [
        "After upgrading the reranker model, the no-evidence abstention rate jumps from 3% to 30%. What is the right fix?",
        "Recalibrate the score threshold for the new model on the labeled set.",
        [
          "Lower the threshold to zero so that the new model never has to abstain.",
          "Increase the pool size to 100 so more chunks clear the old threshold.",
          "Revert to fused order permanently, since rerank scores are unreliable.",
        ],
        "Rerank score thresholds are specific to one model version, so an upgrade changes the score distribution and the threshold must be recalibrated on labeled data before rollout.",
      ],
    ],
  }),
  lesson({
    key: "context-assembly",
    title: "Token-budget packing and citation grounding",
    minutes: 107,
    summary:
      "Pack reranked evidence into a fixed token budget by utility per token, order it for position effects, and enforce citations by chunk handle with verification and abstention.",
    objectives: [
      "Pack chunks under a token budget with density-greedy selection and explain its guard",
      "Assign citation handles after final ordering and require them in the structured output",
      "Verify that cited handles exist and that claims are supported, and abstain on weak evidence",
    ],
    notes: `
## Why this matters in production
The model sees only the evidence that fits the budget, in the order you choose, and users trust an answer only when each claim points to a source that says it. Packing and citation checks turn retrieval quality into answer quality and catch fabricated citations.

## Section budgets
An illustrative 16,000-token input budget: 1,500 instructions and output contract (required, fail closed), 1,000 tools, 1,000 memory, 2,500 history, 9,000 evidence, 500 question and 500 slack for tokenizer error. An evidence floor stops long chats from starving it.

## Packing is a knapsack problem
Maximize total utility (calibrated rerank probability) within the evidence budget. Exact dynamic programming costs O(n * B); greedy by utility per token is near-optimal here and explainable on a trace. Budget 1,200 tokens:

| Chunk | Utility | Tokens | Utility per 1k tokens |
| --- | --- | --- | --- |
| c1 | 0.90 | 800 | 1.13 |
| c2 | 0.70 | 300 | 2.33 |
| c3 | 0.60 | 400 | 1.50 |
| c4 | 0.50 | 500 | 1.00 |

Greedy by score takes c1 and c2 (1,100 tokens) for utility 1.60. Greedy by density takes c2 and c3, skips c1 (1,500 would exceed the budget), then takes c4: exactly 1,200 tokens and utility 1.80, the optimum. Density greedy can lose when one large chunk outweighs everything else, so the packer compares its set with the best single chunk; that modified greedy is guaranteed at least half the optimum.

## Ordering and handles
Following Lost in the Middle (lesson 5), put the strongest chunk first, the second strongest last and the question after the evidence. Only then assign handles S1..Sn. The model cites handles, never URLs; the application maps them to chunk IDs and verified sources.

~~~text
 reranked --> utility >= 0.35 --> density greedy + guard --> order 1, 3, 5, ..., 4, 2
                                                                   |
           verify handles, then support <-- {claims, citations} <-- handles S1..Sn
              |            |            |
            pass     retry once      abstain
~~~

~~~python
from dataclasses import dataclass
from typing import Literal
from pydantic import BaseModel, Field

@dataclass(frozen=True)
class Chunk:
    chunk_id: str
    tokens: int
    utility: float                      # calibrated rerank probability, 0 to 1

def pack(chunks: list[Chunk], budget: int, min_utility: float = 0.35) -> list[Chunk]:
    eligible = [c for c in chunks if c.utility >= min_utility and c.tokens <= budget]
    chosen, used = [], 0
    for c in sorted(eligible, key=lambda c: (-c.utility / c.tokens, c.chunk_id)):
        if used + c.tokens <= budget:
            chosen.append(c)
            used += c.tokens
    best = max(eligible, key=lambda c: c.utility, default=None)
    if best and best.utility > sum(c.utility for c in chosen):
        chosen = [best]                 # guard: never worse than the best single chunk
    chosen.sort(key=lambda c: -c.utility)
    return chosen[0::2] + chosen[1::2][::-1]   # strongest first, second strongest last

class Claim(BaseModel):
    text: str
    citations: list[str] = Field(min_length=1)   # handles such as "S2"

class Answer(BaseModel):
    kind: Literal["answer", "abstain"]
    claims: list[Claim] = []

def verify(answer: Answer, packed: list[Chunk]) -> list[str]:
    # Final packed order, so S1 here is S1 in the prompt.
    handles = {f"S{i}": c.chunk_id for i, c in enumerate(packed, start=1)}
    errors = [f"claim {n} cites unknown {h}"
              for n, claim in enumerate(answer.claims, start=1)
              for h in claim.citations if h not in handles]
    if answer.kind == "answer" and not answer.claims:
        errors.append("answer without claims")
    return errors
~~~

If \`pack\` returns nothing, abstain without a model call. A per-request enum of packed handles in the citation schema makes S9 impossible to generate under strict structured output (Module 2) when 8 chunks were packed. Handles always run S1..Sn, so there are only as many distinct schemas as packed counts, which keeps any provider-side compiled-schema cache warm.

## Support, not just membership
A valid handle proves only that the source was in context. Support checking asks whether the cited chunk entails the claim, with an NLI model or a binary LLM judge (Module 6) per claim and citation pair, inline for high-stakes flows and sampled elsewhere. On failure, regenerate once with the errors as feedback, then abstain.

| Packing strategy | Strength | Weakness | Use when |
| --- | --- | --- | --- |
| Fixed top-k | Simple, predictable | Ignores chunk size | Uniform chunk sizes |
| Greedy by score | Keeps the strongest chunk | Large chunks crowd out others | Few large authoritative documents |
| Density greedy with guard | Near-optimal, explainable | Needs calibrated utilities | Default for mixed sizes |

## Production failure modes
- **Phantom citations:** S9 cited with 8 chunks packed -> free-form citation strings -> verifier error rate -> per-request handle enum plus the verifier.
- **Handle drift:** citations point at the wrong source -> handles assigned before reordering -> a test comparing prompt order with the map -> assign handles last.
- **Evidence starvation:** long chats lose grounding -> history consumed the evidence section -> evidence tokens per call on spans -> an evidence floor.

## Using the resource
The lecture walks from BM25 to agentic RAG. Map each stage onto this module's pipeline and list which checks above it still lacks.

## Interview drill
"Our assistant cites sources on every answer, but an audit found 12% of claims are not supported by the cited text. Design the fix."

**Strong answer.** Separate two checks. Membership: handles assigned after ordering, constrained by a per-request enum and verified. Support: a calibrated grader per claim and citation pair, inline for regulated answers and sampled elsewhere, with regenerate-once-then-abstain. Track the unsupported-claim rate as a metric.

**Weak answer.** Add "only state facts found in the sources" to the prompt. Instructions verify nothing, and without a grader the 12% is unmeasured.

## Lab
Implement \`pack\` and \`verify\`. Pass criterion: the worked example selects c2, c3 and c4 for 1.80 while score-order greedy reaches 1.60, an unknown handle is reported, and all utilities below 0.35 produce an abstention without a model call.
`,
    quiz: [
      [
        "Evidence budget 1,200 tokens. Chunks: c1 (0.90, 800 tokens), c2 (0.70, 300), c3 (0.60, 400), c4 (0.50, 500). What total utility does density-greedy packing reach?",
        "1.80, by packing c2, c3 and c4.",
        [
          "1.60, by packing c1 and c2.",
          "1.50, by packing c1 and c3.",
          "2.70, by packing all four chunks.",
        ],
        "Greedy by utility per token packs c2, c3 and c4 into exactly 1,200 tokens for a utility of 1.80, while greedy by raw score stops at c1 and c2 for 1.60.",
      ],
      [
        "Answers sometimes cite handle S9 although only 8 chunks were packed. Which change prevents this at generation time?",
        "Build the citation schema per request as an enum of packed handles.",
        [
          "Tell the model in the system prompt to cite only sources that exist.",
          "Sort the packed chunks by chunk ID so handle numbers stay contiguous.",
          "Raise the evidence budget so that at least nine chunks always fit.",
        ],
        "Constraining citations to an enum of the handles actually packed lets strict structured output prevent phantom citations at decode time, and the verifier still checks membership afterwards.",
      ],
      [
        "Citations are valid handles, but users report that sources often point at the wrong document. Prompts show chunks in a different order from the handle map. What is the bug?",
        "Handles were assigned before the final reordering of the packed chunks.",
        [
          "The rerank threshold was too low, so weakly related chunks got handles.",
          "The density guard replaced the packed set with the best single chunk.",
          "Exact-hash dedup removed the cited document after its handle was set.",
        ],
        "Citation handles must be assigned after the final ordering step, so that S1 in the prompt and S1 in the handle map refer to the same chunk.",
      ],
      [
        "What does verifying that every cited handle exists in the packed set prove?",
        "Only that the cited source was in context, not that it supports the claim.",
        [
          "That every claim is entailed by the specific packed chunk that it cites by ID.",
          "That the model used no knowledge from pretraining when writing the answer.",
          "That no relevant evidence was left out of the packed set by the budget.",
        ],
        "Membership checks prove only that a cited source was present; support needs a separate per-claim check with an NLI model or a calibrated judge.",
      ],
      [
        "When is density-greedy packing a poor default compared with greedy by raw score?",
        "When one large authoritative chunk outweighs all the smaller ones combined.",
        [
          "When chunk sizes vary widely and the evidence budget is only a few thousand tokens.",
          "When utilities are calibrated rerank probabilities rather than raw logits.",
          "When several medium chunks each carry distinct facts the answer needs.",
        ],
        "Density greedy can lose when one large chunk is worth more than everything else, which is why the packer compares its result against the best single chunk.",
      ],
    ],
  }),
  lesson({
    key: "jit-context",
    title: "Just-in-time tool and file loading versus static pre-loading",
    minutes: 40,
    summary:
      "Choose between pre-loading context and letting an agent fetch it on demand through guarded tools, using latency, cost, caching and relevance trade-offs instead of habit.",
    objectives: [
      "Compare static pre-loading and just-in-time loading on round trips, tokens and caching",
      "Implement a read tool with allowlisted roots, size caps and line ranges",
      "Select static, JIT or hybrid loading for a task with a decision table",
    ],
    notes: `
## Why this matters in production
Agents can pull context themselves with search, grep and read tools. Pre-loading everything floods the window (lesson 6); loading on demand adds round trips and gives the model a path to files it should never see. Choosing the mix is a latency, cost and security decision.

## Two strategies and a hybrid
- **Static pre-loading:** the assembler puts likely-relevant material into the first call. One round trip, a large prompt, relevance guessed before the model knows what it needs.
- **Just-in-time (JIT):** the context holds lightweight identifiers (paths, document IDs, one-line descriptions) and the agent calls \`search\`, \`grep\` or \`read_file\` on demand. Context stays small, but each fetch costs a round trip: decode the tool call, run it, process the result next call.
- **Hybrid:** pre-load small, stable, always-needed material (instructions, an identifier index) and fetch the rest.

## The arithmetic
At an illustrative $3 per 1M input tokens, one static call of 60,000 tokens costs $0.18. JIT with four calls growing to 8,000, 10,000, 12,000 and 14,000 tokens sends 44,000 tokens, or $0.132, plus three extra round trips. JIT is not automatically cheaper, because every turn re-sends the growing prefix.

Prefix caching (Module 9) shifts this: an identical static prompt is mostly a discounted cache read, and JIT turns reuse the previous turn as a cached prefix when nothing earlier changes. Either way, stable content goes first and per-deploy identifier lists after it.

~~~text
 STATIC  [system | tools | 60k docs | question] --> answer          (1 round trip)
 JIT     [system | tools | id index | question] --> read_file --> grep --> answer
                                                                     (4 round trips)
 HYBRID  [system | tools | summary | id index | question] --> 0 to 2 reads --> answer
~~~

## Guarding JIT reads
Read-tool arguments are model output, possibly steered by injected text. Resolve the real path under an allowlisted root, deny secret-bearing files, cap bytes and lines per read and reads per turn, and label results as data, never instructions (Module 2).

~~~typescript
import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

const ROOT = await realpath("/srv/corpus");   // resolve once: the root may be a symlink
const MAX_FILE_BYTES = 4 * 1024 * 1024;      // bigger files must go through search
const MAX_READ_BYTES = 64 * 1024;            // one read cannot flood the window
const DENY = [/\\.env$/, /\\.pem$/, /(^|\\/)secrets?\\//];

const ReadFileArgs = z.object({
  path: z.string().min(1).max(512),
  startLine: z.number().int().min(1).default(1),
  maxLines: z.number().int().min(1).max(400).default(200),
});

export async function readFileTool(raw: unknown) {
  const args = ReadFileArgs.parse(raw);      // model output is untrusted input
  const real = await realpath(path.resolve(ROOT, args.path)).catch(() => null);
  if (real === null) return { ok: false as const, error: "not_found" };
  // Check the resolved path, so ".." segments and symlinks cannot escape ROOT.
  const inside = real === ROOT || real.startsWith(ROOT + path.sep);
  if (!inside || DENY.some((rx) => rx.test(real))) return { ok: false as const, error: "denied" };
  if ((await stat(real)).size > MAX_FILE_BYTES) return { ok: false as const, error: "use_search" };
  const lines = (await readFile(real, "utf8")).split("\\n");
  const start = args.startLine - 1;
  const slice = lines.slice(start, start + args.maxLines).join("\\n");
  return {
    ok: true as const,
    totalLines: lines.length,
    truncated: Buffer.byteLength(slice) > MAX_READ_BYTES,
    content: Buffer.from(slice).subarray(0, MAX_READ_BYTES).toString("utf8"),
  };
}
~~~

The caller wraps \`content\` in tool-output delimiters and records path, range and bytes on the tool span.

| Situation | Static | JIT | Hybrid |
| --- | --- | --- | --- |
| Small, stable corpus every task needs | Best: one cacheable call | Wasted round trips | Same as static |
| Large repository or document store | Floods the window | Best relevance | Best overall |
| Strict single-turn latency budget | Best | Too many round trips | At most one read |
| Mixed permissions on sensitive files | All exposed up front | Guarded per read | Public summaries only |

## Production failure modes
- **Read loops:** tasks hit 40 tool calls -> the agent re-reads ranges after compaction -> duplicate path and range pairs per trace -> a per-turn read cap and a cache that answers "already loaded".
- **Path escape:** a secret appears in a trace -> a \`..\` segment or symlink checked as a string -> traversal and symlink fixtures -> realpath, then allowlist, then deny list.
- **Context flood:** a 2 MB log lands in the window -> no byte cap -> byte and line caps, or offload to artifacts (Module 4).

## Using the resource
The video compares skills, MCP, RAG and memory for agents. Classify each as static, just-in-time or hybrid, note the guards it needs, and check against the decision table. In MCP terms, resources are application-controlled (the host decides what to pre-load) while tools are model-controlled, which makes them the JIT path.

## Interview drill
"A coding agent pre-loads the 40 most relevant files, about 120,000 tokens, on every task. Cost and latency are high, and large refactors still fail. Redesign it."

**Strong answer.** Move to a hybrid: pre-load a stable instructions file, a repository map of paths with one-line summaries and any files the user named, then let the agent grep and read ranges through a guarded tool. Keep the stable prefix first for caching, cap reads per turn, and compare both designs on a task suite for pass rate, tokens, tool rounds and p95 latency.

**Weak answer.** Use a bigger window and pre-load more files. That raises cost, worsens context rot, and leaves relevance unmeasured.

## Lab
Implement \`readFileTool\` with tests for \`..\` traversal, a symlink outside the root, a \`.env\` file and a 5 MB file, then run 10 tasks in static and hybrid modes. Pass criterion: every guard test returns its expected error, and a table compares pass rate, input tokens, tool rounds and latency per mode.
`,
    quiz: [
      [
        "At $3 per 1M input tokens, static loading sends one 60,000-token call. JIT sends four calls of 8,000, 10,000, 12,000 and 14,000 tokens. What is the JIT input cost?",
        "$0.132, versus $0.18 for the static call.",
        [
          "$0.042, versus $0.18 for the static call.",
          "$0.024, versus $0.18 for the static call.",
          "$0.18, the same as the static call.",
        ],
        "JIT re-sends its growing context on every turn: 8,000 + 10,000 + 12,000 + 14,000 = 44,000 input tokens, which costs $0.132 at $3 per 1M tokens against $0.18 for one 60,000-token static call.",
      ],
      [
        "A support agent must answer in one turn under a strict latency budget, and the needed runbook summary is small and the same for every request. Which strategy fits?",
        "Pre-load the summary statically and allow at most one read.",
        [
          "Pure JIT, so the agent fetches the summary fresh on every turn.",
          "Pre-load the whole runbook archive so no read is ever needed.",
          "Disable prompt caching so the summary is always freshly loaded.",
        ],
        "Small, stable, always-needed material is best pre-loaded, because each just-in-time fetch adds a model round trip that a strict single-turn latency budget cannot afford.",
      ],
      [
        "A trace shows the contents of a credentials file outside the corpus, read through read_file. The tool checks that the requested path string starts with the root. What allowed the escape?",
        "A symlink or dot-dot segment resolved outside the root after the string check.",
        [
          "The 64 KB byte cap was too high, so the credentials file fit in one read.",
          "The model was allowed too many reads per turn and found the file by search.",
          "The Zod schema allowed paths up to 512 characters, long enough to hide an escape.",
        ],
        "A safe read tool resolves the real path, following symlinks and dot-dot segments, before checking it against the allowlisted root, then applies the deny list.",
      ],
      [
        "After switching an agent to JIT loading, the prompt cache hit ratio drops to near zero. The identifier index changes on every deploy and sits at the top of the prompt. What is the fix?",
        "Move the changing index after the stable system and tool sections.",
        [
          "Remove the system prompt so the identifier index becomes the prefix.",
          "Shorten the cache time-to-live so entries refresh after each deploy.",
          "Switch back to static pre-loading of the full corpus on every call.",
        ],
        "Prefix caches need an identical prefix, so content that changes per deploy or per request must come after the stable system and tool sections.",
      ],
      [
        "An agent makes 40 tool calls per task, and traces show the same file range read repeatedly. Which pair of controls addresses this?",
        "A per-turn read cap and a cache that reports ranges already loaded.",
        [
          "A larger context window and a higher byte cap for each single read.",
          "A deny list for log files and a longer timeout on every tool call.",
          "A smaller identifier index and a lower sampling temperature for reads.",
        ],
        "Read loops show up as duplicate path and range pairs on a trace and are fixed with a per-turn read cap plus a read cache that tells the agent the content is already loaded.",
      ],
    ],
  }),
];
