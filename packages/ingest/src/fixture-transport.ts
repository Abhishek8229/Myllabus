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
    // Native-provider fixtures use the same lesson subjects as the planner.
    const native = nativeResponse(u);
    if (native !== undefined) return native;
    if (u.pathname.endsWith("/search") && u.hostname === "www.googleapis.com") {
      const n = group(q);
      return {
        items: [{ id: { videoId: id(n) }, snippet: { title: row(n)[0] } }],
      };
    }
    if (u.pathname.endsWith("/videos")) {
      // Bulk videos.list: one call checks every ID from a module search.
      return {
        items: (u.searchParams.get("id") ?? "")
          .split(",")
          .filter(Boolean)
          .map((vid) => ({
            id: vid,
            status: { embeddable: true, privacyStatus: "public" },
            snippet: {
              title: row(Number(vid.at(-1)))[0],
              channelTitle: "Fixture channel",
              description: "A recorded lesson",
              liveBroadcastContent: "none",
            },
            contentDetails: { duration: "PT10M" },
            statistics: { viewCount: "25000" },
          })),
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
      if (
        (body.query ?? q).includes("official documentation") ||
        (body.query ?? q).includes("performance standard")
      )
        return u.hostname === "s.jina.ai"
          ? { code: 200, data: [] }
          : { success: true, data: { web: [] } };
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

function nativeResponse(url: URL): unknown {
  const path = url.pathname;
  if (url.hostname === "dev.to") {
    const [title, text] = row(1);
    const article = {
      id: 101,
      title,
      url: "https://dev.to/fixture/join-order",
    };
    if (path.endsWith("/101"))
      return {
        ...article,
        body_markdown: "---\ntags: sql\n---\n" + text + "\n{% embed fixture %}",
        user: { name: "DEV fixture author", username: "fixture" },
      };
    return url.searchParams.get("tag") === "javascript" ? [article] : [];
  }
  if (url.hostname === "api.stackexchange.com") {
    const site = url.searchParams.get("site");
    const [title, text] = row(2);
    const question = {
      question_id: 202,
      accepted_answer_id: 302,
      title: title + " &amp; partitions",
      link:
        "https://" +
        (site === "stackoverflow"
          ? "stackoverflow.com"
          : String(site) + ".stackexchange.com") +
        "/questions/202/window-frames",
    };
    if (path.endsWith("/302"))
      return {
        items: [
          {
            answer_id: 302,
            question_id: 202,
            is_accepted: true,
            owner: { display_name: "Fixture &amp; Answerer" },
            content_license: "CC BY-SA 4.0",
            body: "<p>" + text + "</p><script>discard this script</script>",
          },
        ],
      };
    if (path.endsWith("/202")) return { items: [question] };
    return {
      items:
        ["dba", "stackoverflow"].includes(site ?? "") &&
        url.searchParams.get("q")?.includes("source coverage module 1")
          ? [question]
          : [],
    };
  }
  if (url.hostname === "api.openalex.org") {
    const [title, text] = row(4);
    const review = {
      title: "Curriculum review of query planning",
      id: "https://openalex.org/W9100",
    };
    if (url.searchParams.get("search")?.endsWith(" curriculum review"))
      return { results: [review] };
    if (path.endsWith("/W9100"))
      return {
        ...review,
        is_retracted: false,
        abstract_inverted_index: {
          Planning: [0],
          requires: [1],
          selectivity: [2],
          estimates: [3],
          and: [4, 10],
          knowledge: [5],
          of: [6],
          index: [7],
          access: [8],
          methods: [9],
          cardinality: [11],
          statistics: [12],
        },
        authorships: [{ author: { display_name: "Fixture review authors" } }],
        primary_location: { license: "cc-by" },
      };
    const work = { title, id: "https://openalex.org/W1004" };
    if (path.endsWith("/W1004"))
      return {
        ...work,
        is_retracted: false,
        abstract_inverted_index: text
          .split(" ")
          .reduce<Record<string, number[]>>((index, word, i) => {
            (index[word] ??= []).push(i);
            return index;
          }, {}),
        authorships: [{ author: { display_name: "OpenAlex fixture author" } }],
        primary_location: { license: "cc-by" },
      };
    return {
      results:
        url.searchParams.get("search") === "JavaScript source coverage module 2"
          ? [work]
          : [],
    };
  }
  if (url.hostname === "export.arxiv.org") {
    const [title, text] = row(5);
    const query = url.searchParams.get("search_query") ?? "";
    const hasEntry =
      url.searchParams.has("id_list") ||
      (query.includes("JavaScript") && query.endsWith('all:"2"'));
    const entry = hasEntry
      ? "<entry><id>http://arxiv.org/abs/2601.01234v1</id><title>" +
        title +
        "</title><summary>\n" +
        text +
        "\n</summary><author><name>arXiv fixture author</name></author></entry>"
      : "";
    return (
      '<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">' +
      entry +
      "</feed>"
    );
  }
  if (url.hostname === "en.wikipedia.org") {
    const query = url.searchParams.get("gsrsearch") ?? "";
    const pageId = url.searchParams.get("pageids");
    const index = pageId
      ? Number(pageId) - 400
      : query.endsWith(" overview")
        ? 0
        : query === "JavaScript source coverage module 2"
          ? 3
          : /^(Quantum error correction|Volcanic soil chemistry|Cryptographic certificates|Physics source coverage|Renaissance source coverage) module [12]$/.test(
                query,
              )
            ? query.endsWith("2")
              ? 4
              : 1
            : -1;
    if (index < 0) return { query: { pages: [] } };
    const [title, extract] = row(index);
    return {
      query: {
        pages: [
          {
            pageid: 400 + index,
            title,
            fullurl:
              "https://en.wikipedia.org/wiki/" + title.replace(/ /g, "_"),
            ...(pageId ? { extract } : { index: 1 }),
          },
        ],
      },
    };
  }
  return undefined;
}
