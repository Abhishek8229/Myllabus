import type { Topic } from "@myllabus/ai";
// Topic-level source selection for long-course builds. Pure functions: the worker passes in the
// module's discovered candidates, the URLs already locked by built topics, and the topics still
// waiting, and gets back what to verify for the current topic.

export interface PoolCandidate {
  url: string;
  title: string;
  type: string;
  video?: { description: string } | undefined;
}
export interface TopicRef {
  key: string;
  title: string;
  objectives: string[];
  retrieval?: Topic["retrieval"] | undefined;
}

const stopwords = new Set(
  "the and for with how what why when explain understand describe use using used into from your this that are its introduction basics basic overview about learn learning guide tutorial".split(
    " ",
  ),
);
export function terms(text: string) {
  return new Set(
    (text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter(
      (w) => !stopwords.has(w),
    ),
  );
}
function overlap(a: Set<string>, b: Set<string>) {
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n;
}
/** Title words weigh three times as much as objective words. */
export function topicScore(candidate: PoolCandidate, topic: TopicRef) {
  const titleTerms = terms(topic.title);
  const objectiveTerms = new Set(
    [...terms(topic.objectives.join(" "))].filter((w) => !titleTerms.has(w)),
  );
  const candidateTitle = terms(candidate.title);
  const description = terms(candidate.video?.description.slice(0, 600) ?? "");
  const brief = topic.retrieval;
  const content = (
    candidate.title +
    " " +
    (candidate.video?.description ?? "")
  ).toLowerCase();
  const hits = (phrases: string[]) =>
    phrases.filter((p) => content.includes(p.toLowerCase())).length;
  if (brief && hits(brief.excludeWhenOnly) > 0 && !hits(brief.mustCover))
    return 0;
  if (
    brief &&
    !hits([...brief.mustCover, ...brief.canonicalTerms, ...brief.aliases]) &&
    !overlap(titleTerms, candidateTitle) &&
    !overlap(objectiveTerms, candidateTitle) &&
    !overlap(titleTerms, description)
  )
    return 0;
  const alignment = brief
    ? 4 * hits(brief.mustCover) +
      2 * hits([...brief.canonicalTerms, ...brief.aliases]) +
      hits(brief.desiredEvidence) +
      Number(brief.preferredResourceKinds.includes(candidate.type)) +
      (brief.targetVersion &&
      content.includes(brief.targetVersion.toLowerCase())
        ? 3
        : 0)
    : 0;
  return (
    alignment +
    3 * overlap(titleTerms, candidateTitle) +
    overlap(titleTerms, description) +
    overlap(objectiveTerms, candidateTitle) +
    overlap(objectiveTerms, description)
  );
}
/** A candidate matches a topic when at least one title word appears in its title. */
export const matchThreshold = 3;

interface Arc {
  to: number;
  reverse: number;
  capacity: number;
  cost: number;
}
/** Successive shortest augmenting paths in the residual bipartite graph. Reverse arcs allow
 * previously assigned resources to move when that unlocks a primary for a scarce topic. */
export function assignResources<C extends PoolCandidate>(
  pool: readonly C[],
  topics: readonly TopicRef[],
  locked: ReadonlySet<string>,
  identity: (url: string) => string = (u) => u,
  eligible: (candidate: C, topic: TopicRef) => boolean = () => true,
) {
  const groups = new Map<string, C[]>();
  for (const c of pool) {
    const id = identity(c.url);
    if (locked.has(id) || locked.has(c.url)) continue;
    const mirrors = groups.get(id) ?? [];
    mirrors.push(c);
    groups.set(id, mirrors);
  }
  const resources = [...groups.values()];
  const slots = topics.flatMap((t) =>
    [0, 1, 2].map((rank) => ({ topic: t, primary: rank === 0 })),
  );
  const sink = 1 + slots.length + resources.length;
  const graph: Arc[][] = Array.from({ length: sink + 1 }, () => []);
  function add(a: number, b: number, cost: number) {
    const left = graph[a],
      right = graph[b];
    if (!left || !right) throw new Error("Invalid matching vertex");
    const edge = { to: b, reverse: right.length, capacity: 1, cost };
    right.push({ to: a, reverse: left.length, capacity: 0, cost: -cost });
    left.push(edge);
    return edge;
  }
  const scores = topics.map((t) =>
    resources.map(
      (mirrors) =>
        mirrors
          .filter((c) => eligible(c, t))
          .map((candidate) => ({
            candidate,
            score: Math.min(1000, topicScore(candidate, t)),
          }))
          .sort((a, b) => b.score - a.score)[0],
    ),
  );
  const best = resources.map((_, i) =>
    Math.max(0, ...scores.map((row) => row[i]?.score ?? 0)),
  );
  const choices: {
    topic: TopicRef;
    candidate: C;
    score: number;
    edge: Arc;
    primary: boolean;
  }[] = [];
  for (const [i, { topic, primary }] of slots.entries()) {
    add(0, 1 + i, 0);
    for (const [j, choice] of (scores[Math.floor(i / 3)] ?? []).entries()) {
      if (!choice || choice.score < matchThreshold) continue;
      const { candidate, score } = choice;
      const alignment = score * 2 + Number(score === best[j]);
      // At most 40 primaries and 80 alternates; a higher-order unit dominates every lower tier.
      const utility = primary ? 1e12 + alignment * 1e6 : alignment;
      choices.push({
        topic,
        candidate,
        score,
        primary,
        edge: add(1 + i, 1 + slots.length + j, -utility),
      });
    }
  }
  for (let j = 0; j < resources.length; j++) add(1 + slots.length + j, sink, 0);
  for (;;) {
    const dist = new Map([[0, 0]]),
      via = new Map<number, { node: number; edge: Arc }>(),
      queue = [0],
      queued = new Set(queue);
    for (const node of queue) {
      queued.delete(node);
      for (const edge of graph[node] ?? []) {
        const cost = (dist.get(node) ?? Infinity) + edge.cost;
        if (!edge.capacity || cost >= (dist.get(edge.to) ?? Infinity)) continue;
        dist.set(edge.to, cost);
        via.set(edge.to, { node, edge });
        if (!queued.has(edge.to)) {
          queue.push(edge.to);
          queued.add(edge.to);
        }
      }
    }
    if ((dist.get(sink) ?? Infinity) >= 0) break;
    for (let at = sink; at !== 0;) {
      const step = via.get(at);
      if (!step) throw new Error("Missing matching path");
      step.edge.capacity = 0;
      const reverse = graph[at]?.[step.edge.reverse];
      if (!reverse) throw new Error("Missing reverse arc");
      reverse.capacity = 1;
      at = step.node;
    }
  }
  const result = new Map<string, { candidate: C; score: number }[]>();
  for (const choice of choices
    .filter((c) => !c.edge.capacity)
    .sort(
      (a, b) => Number(b.primary) - Number(a.primary) || b.score - a.score,
    )) {
    const list = result.get(choice.topic.key) ?? [];
    list.push({ candidate: choice.candidate, score: choice.score });
    result.set(choice.topic.key, list);
  }
  return result;
}
export function selectTopicCandidates<C extends PoolCandidate>(
  pool: readonly C[],
  topic: TopicRef,
  options: {
    locked: ReadonlySet<string>;
    waiting: readonly TopicRef[];
    max: number;
    normalize?: (url: string) => string;
    excludeForTopic?: ReadonlySet<string>;
  },
) {
  const topics = [topic, ...options.waiting.filter((t) => t.key !== topic.key)];
  return (
    assignResources(
      pool,
      topics,
      options.locked,
      options.normalize,
      (c, t) => t.key !== topic.key || !options.excludeForTopic?.has(c.url),
    ).get(topic.key) ?? []
  ).slice(0, options.max);
}

/**
 * The targeted topic search runs only when no offered video matches the topic and the YouTube
 * quota still covers one more search.list call (100 units) and its videos.list check (1 unit).
 */
export function needsTopicVideoSearch(
  offered: readonly { candidate: PoolCandidate; score: number }[],
  quota: { searchesLeft: number; unitsLeft: number },
) {
  const matched = offered.some(
    (o) => o.candidate.type === "YOUTUBE_VIDEO" && o.score >= matchThreshold,
  );
  return !matched && quota.searchesLeft >= 1 && quota.unitsLeft >= 101;
}

/**
 * Primary and up to two alternates from the ranking. The ranker's order wins; when it names
 * fewer than three, relevant verified candidates fill the alternate slots by score.
 */
export function pickSources<S extends { id: string }>(
  ranked: readonly string[],
  verified: readonly { source: S; score: number }[],
) {
  const byId = new Map(verified.map((v) => [v.source.id, v]));
  const order = [...new Set(ranked)].filter((id) => byId.has(id));
  const primaryId = order[0];
  if (!primaryId) return null;
  const alternates = order.slice(1, 3);
  for (const v of [...verified].sort((a, b) => b.score - a.score)) {
    if (alternates.length >= 2) break;
    if (v.source.id === primaryId || alternates.includes(v.source.id)) continue;
    if (v.score > 0) alternates.push(v.source.id);
  }
  const pick = (id: string) => {
    const found = byId.get(id);
    if (!found) throw new Error("Unknown source");
    return found.source;
  };
  return { primary: pick(primaryId), alternates: alternates.map(pick) };
}
