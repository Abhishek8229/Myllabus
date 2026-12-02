import { z } from "zod";
import type { request } from "./document.ts";
// Recorded-shape offline responses. All target addresses and identifiers belong to this fixture.
const rows = [
  [
    "Index scans",
    "B-tree indexes order keys. Index scans locate matching entries. Selectivity affects the plan. Index pages contain pointers. Analyze updates estimates.",
  ],
  [
    "Join order",
    "Join order determines intermediate rows. Nested loops probe inner relations. Hash joins build buckets. Merge joins consume ordered inputs. Outer joins preserve unmatched tuples.",
  ],
  [
    "Window frames",
    "Window frames select neighboring rows. Partitions divide records. Ordering defines peers. Bounds determine frame membership. Ranking functions compare positions.",
  ],
  [
    "Row locks",
    "Row locks coordinate writers. Conflicting writes wait. Transactions release locks on commit. Deadlocks require a retry. Lock ordering reduces contention.",
  ],
  [
    "Write ahead logging",
    "Write ahead logging records changes before flushing pages. Recovery replays records. Checkpoints bound recovery work. Durable commits flush log records. Replicas consume the stream.",
  ],
  [
    "Table statistics",
    "Table statistics describe value distributions. Histograms estimate ranges. Frequencies capture common values. Sampling reduces analysis cost. Cardinality estimates guide planning.",
  ],
] as const;
function row(i: number) {
  const r = rows[i];
  if (!r) throw new Error("Unknown fixture resource");
  return r;
}
export const fixtureTransport: typeof request = (input, init) => {
  const u = new URL(input);
  const q = u.searchParams.get("q") ?? "";
  const group = (s: string) => (s.endsWith("2") ? 3 : 0);
  const id = (n: number) => "fixture000" + n.toString();
  const repo = (n: number) => ({
    full_name: "myllabus-fixtures/unit-" + n.toString(),
    html_url: "https://github.com/myllabus-fixtures/unit-" + n.toString(),
    archived: false,
    license: { spdx_id: "MIT" },
    description: row(n)[0],
  });
  const article = (n: number, suffix = "") => ({
    url: "https://docs.example.test/unit-" + n.toString() + suffix,
    title: row(n)[0],
  });
  function response(): unknown {
    if (u.pathname.endsWith("/search") && u.hostname === "www.googleapis.com") {
      const n = group(q);
      return {
        items: [{ id: { videoId: id(n) }, snippet: { title: row(n)[0] } }],
      };
    }
    if (u.pathname.endsWith("/videos")) {
      const vid = u.searchParams.get("id") ?? "";
      const n = Number(vid.at(-1));
      return {
        items: [
          {
            id: vid,
            status: { embeddable: true, privacyStatus: "public" },
            snippet: {
              title: row(n)[0],
              channelTitle: "Fixture channel",
              description: "A recorded lesson",
            },
            contentDetails: { duration: "PT10M" },
          },
        ],
      };
    }
    if (u.pathname.endsWith("/timedtext"))
      return {
        events: [
          { segs: [{ utf8: row(Number(u.searchParams.get("v")?.at(-1)))[1] }] },
        ],
      };
    if (u.hostname === "api.github.com") {
      if (u.pathname.startsWith("/search/"))
        return { items: [repo(group(q) + 1)] };
      const n = Number(/unit-(\d)/.exec(u.pathname)?.[1]);
      return u.pathname.endsWith("/readme") ? row(n)[1] : repo(n);
    }
    const body = z
      .object({ url: z.string().optional(), query: z.string().optional() })
      .parse(typeof init?.body === "string" ? JSON.parse(init.body) : {});
    if (u.pathname.endsWith("/search") || u.hostname === "s.jina.ai") {
      const n = group(body.query ?? q) + 2;
      const web = [article(n), article(n, "-mirror"), article(n, "-reordered")];
      return u.hostname === "s.jina.ai"
        ? { code: 200, data: web }
        : { success: true, data: { web } };
    }
    const url = body.url ?? u.pathname.slice(1);
    const n = Number(/unit-(\d)/.exec(url)?.[1]);
    const [title, original] = row(n);
    const text = url.endsWith("-reordered")
      ? original.split(". ").reverse().join(". ")
      : original;
    return u.hostname === "r.jina.ai"
      ? { code: 200, data: { title, content: text, url } }
      : {
          success: true,
          data: {
            markdown: text,
            metadata: { title, sourceURL: url, statusCode: 200 },
          },
        };
  }
  return Promise.resolve(response());
};
