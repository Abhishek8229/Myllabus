import type { Plan } from "@myllabus/ai";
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
  if (keys.length < 5 || keys.length > 40 || all.size !== keys.length)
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
  const connected: Edge[] = [];
  for (const from of nodes)
    for (const to of nodes)
      if (from !== to && reachable(edges, from, to))
        connected.push({ from, to, confidence: 1 });
  return connected.filter(
    (e) =>
      !reachable(
        connected.filter((other) => other !== e),
        e.from,
        e.to,
      ),
  );
}
