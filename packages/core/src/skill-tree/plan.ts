import type { Plan } from "@myllabus/ai";
import { supportedCourseLessonLimit } from "@myllabus/config";
type Edge = Plan["edges"][number];
function reachable(edges: Edge[], from: string, to: string): boolean {
  const pending = [from],
    seen = new Set<string>();
  while (pending.length) {
    const node = pending.pop();
    if (node === to) return true;
    if (!node || seen.has(node)) continue;
    seen.add(node);
    for (const e of edges) if (e.from === node) pending.push(e.to);
  }
  return false;
}
export function planEdges(plan: Plan, retained?: Set<string>) {
  const keys = plan.modules.flatMap((m) => m.lessons.map((l) => l.key));
  const all = new Set(keys);
  // Reconstruct saved graphs even if the operator lowered the limit for new courses.
  if (
    keys.length < 1 ||
    keys.length > supportedCourseLessonLimit ||
    all.size !== keys.length
  )
    throw new Error("INVALID_PLAN");
  const edges: Edge[] = [];
  for (const e of [...plan.edges].sort((a, b) => b.confidence - a.confidence)) {
    if (
      all.has(e.from) &&
      all.has(e.to) &&
      !reachable(edges, e.to, e.from) &&
      !reachable(edges, e.from, e.to)
    )
      edges.push(e);
  }
  const nodes = retained ?? all;
  const closure = compileGraph(keys, edges).closure;
  const connected: Link[] = [];
  for (const from of nodes)
    for (const to of nodes)
      if (from !== to && closure.get(from)?.has(to))
        connected.push({ from, to });
  return compileGraph([...nodes], connected).reducedHardEdges.map((edge) => ({
    ...edge,
    confidence: 1,
  }));
}

export interface Link {
  from: string;
  to: string;
}
/** Kahn orders dependencies. Mutual reachability partitions only blocked vertices into SCCs. */
export function compileGraph(keys: string[], claims: Link[]) {
  const incoming = new Map(keys.map((k) => [k, 0]));
  const successors = new Map(keys.map((k) => [k, new Set<string>()]));
  for (const { from, to } of claims) {
    const next = successors.get(from);
    if (!next || !incoming.has(to)) throw new Error("UNKNOWN_EDGE_ENDPOINT");
    if (next.has(to)) continue;
    next.add(to);
    incoming.set(to, (incoming.get(to) ?? 0) + 1);
  }
  const order = keys.filter((k) => !incoming.get(k));
  for (const node of order) {
    for (const k of successors.get(node) ?? []) {
      const count = (incoming.get(k) ?? 0) - 1;
      incoming.set(k, count);
      if (!count) order.push(k);
    }
  }
  function descendants(start: string) {
    const seen = new Set<string>(),
      todo = [...(successors.get(start) ?? [])];
    while (todo.length) {
      const k = todo.pop();
      if (k === undefined || seen.has(k)) continue;
      seen.add(k);
      todo.push(...(successors.get(k) ?? []));
    }
    return seen;
  }
  const closure = new Map(keys.map((k) => [k, descendants(k)]));
  const blocked = new Set(keys.filter((k) => closure.get(k)?.has(k)));
  const cycles: string[][] = [];
  for (const k of blocked) {
    const component = [...blocked].filter(
      (v) => closure.get(k)?.has(v) && closure.get(v)?.has(k),
    );
    cycles.push(component);
    for (const v of component) blocked.delete(v);
  }
  const reducedHardEdges: Link[] = [];
  if (!cycles.length)
    for (const [from, next] of successors)
      for (const to of next)
        if (![...next].some((v) => v !== to && closure.get(v)?.has(to)))
          reducedHardEdges.push({ from, to });
  return { order, cycles, reducedHardEdges, closure };
}
