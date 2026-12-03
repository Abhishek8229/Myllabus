export interface Edge {
  from: string;
  to: string;
}

function adjacency(nodes: Iterable<string>, edges: readonly Edge[]) {
  const next = new Map<string, string[]>();
  for (const node of nodes) next.set(node, []);
  for (const e of edges) next.get(e.from)?.push(e.to);
  return next;
}

/** Kahn's algorithm: true when every node can be ordered. */
export function isAcyclic(nodes: readonly string[], edges: readonly Edge[]) {
  const indegree = new Map(nodes.map((n) => [n, 0]));
  for (const e of edges) indegree.set(e.to, (indegree.get(e.to) ?? 0) + 1);
  const next = adjacency(nodes, edges);
  const ready = nodes.filter((n) => indegree.get(n) === 0);
  let ordered = 0;
  while (ready.length) {
    const node = ready.pop();
    if (node === undefined) break;
    ordered++;
    for (const to of next.get(node) ?? []) {
      const remaining = (indegree.get(to) ?? 0) - 1;
      indegree.set(to, remaining);
      if (remaining === 0) ready.push(to);
    }
  }
  return ordered === nodes.length;
}

/** Number of raw edges that lie on some cycle (part of a strongly connected component). */
export function cyclicEdges(nodes: readonly string[], edges: readonly Edge[]) {
  return edges.filter(
    (e) => e.from === e.to || reaches(nodes, edges, e.to, e.from),
  ).length;
}

export function reaches(
  nodes: readonly string[],
  edges: readonly Edge[],
  from: string,
  to: string,
) {
  const next = adjacency(nodes, edges);
  const pending = [from];
  const seen = new Set<string>();
  while (pending.length) {
    const node = pending.pop();
    if (node === undefined) break;
    if (node === to) return true;
    if (seen.has(node)) continue;
    seen.add(node);
    pending.push(...(next.get(node) ?? []));
  }
  return false;
}

/** Edges that are implied by another path, so a transitive reduction would remove them. */
export function redundantEdges(
  nodes: readonly string[],
  edges: readonly Edge[],
) {
  return edges.filter((e) =>
    reaches(
      nodes,
      edges.filter((other) => other !== e),
      e.from,
      e.to,
    ),
  );
}

/** All ordered pairs (a, b) with a path from a to b. */
export function closure(nodes: readonly string[], edges: readonly Edge[]) {
  const pairs = new Set<string>();
  for (const a of nodes)
    for (const b of nodes)
      if (a !== b && reaches(nodes, edges, a, b)) pairs.add(a + ">" + b);
  return pairs;
}
