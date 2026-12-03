// Source attribution and link validity. Assembles lessons from ranking output the way the worker
// does and checks every invariant a learner relies on: each link came from a provider response
// for that module, is a public https URL in the provider's shape, carries attribution, is used
// once, and no generated text contains a link. Seeded defects must all be caught.
import { rejectLinks } from "@myllabus/ai";
import { normalizeUrl, repoName } from "@myllabus/ingest";
import type { Fixture, FixtureCandidate } from "../fixtures.ts";
import { planLessons } from "../fixtures.ts";
import type { Finding } from "../metrics.ts";
import { Tally, atLeast, exactly, metric, rate } from "../metrics.ts";
import type { Suite } from "../suite.ts";
import { rejection } from "../suite.ts";

/** The source fields the worker copies onto a lesson row. */
export interface AssembledLesson {
  key: string;
  module: number;
  candidateId: string;
  sourceType: FixtureCandidate["type"];
  sourceUrl: string;
  sourceTitle: string;
  sourceAuthor: string | null;
  sourceLicense: string | null;
  youtubeVideoId: string | null;
  githubRepoFullName: string | null;
  summary: string;
}

/** Keeps the first valid match per lesson and per source, as the worker's assignment loop does. */
export function assemble(
  fixture: Fixture,
  matches: readonly { lessonKey: string; candidateId: string }[],
) {
  const lessons = planLessons(fixture.plan);
  const used = new Set<string>();
  const assembled: AssembledLesson[] = [];
  let valid = 0;
  for (const match of matches) {
    const lesson = lessons.find((l) => l.key === match.lessonKey);
    const candidate = fixture.candidates.find(
      (c) => c.id === match.candidateId,
    );
    if (
      !lesson ||
      candidate?.module !== lesson.module ||
      used.has(candidate.id) ||
      assembled.some((a) => a.key === lesson.key)
    )
      continue;
    valid++;
    used.add(candidate.id);
    assembled.push({
      key: lesson.key,
      module: lesson.module,
      candidateId: candidate.id,
      sourceType: candidate.type,
      sourceUrl: normalizeUrl(candidate.url),
      sourceTitle: candidate.title,
      sourceAuthor: candidate.author,
      sourceLicense: candidate.license,
      youtubeVideoId:
        candidate.type === "YOUTUBE_VIDEO"
          ? (candidate.externalId ?? null)
          : null,
      githubRepoFullName:
        candidate.type === "GITHUB_README"
          ? (candidate.externalId ?? null)
          : null,
      summary: fixture.summaries[lesson.key] ?? lesson.objectives.join(" "),
    });
  }
  return { lessons: assembled, valid, proposed: matches.length };
}

export type Violation = [check: string, message: string];

function urlProblem(url: string) {
  try {
    const normalized = normalizeUrl(url);
    if (normalized !== url) return "not in canonical https form";
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : "invalid";
  }
}

function shapeProblem(lesson: AssembledLesson) {
  let url: URL;
  try {
    url = new URL(lesson.sourceUrl);
  } catch {
    return "unparseable URL";
  }
  switch (lesson.sourceType) {
    case "YOUTUBE_VIDEO": {
      const id = url.searchParams.get("v");
      return url.hostname === "www.youtube.com" &&
        url.pathname === "/watch" &&
        id !== null &&
        /^[a-zA-Z0-9_-]{11}$/.test(id) &&
        id === lesson.youtubeVideoId
        ? null
        : "video URL and video id disagree";
    }
    case "GITHUB_README": {
      const name = url.pathname.slice(1);
      return url.hostname === "github.com" &&
        repoName.test(name) &&
        name === lesson.githubRepoFullName
        ? null
        : "repository URL and owner/repo disagree";
    }
    case "WEB_ARTICLE":
      return [
        "www.youtube.com",
        "youtube.com",
        "youtu.be",
        "github.com",
      ].includes(url.hostname)
        ? "article points at a video or repository host"
        : null;
  }
}

/** Every attribution and link invariant a set of assembled lessons breaks. */
export function violations(
  fixture: Fixture,
  lessons: readonly AssembledLesson[],
) {
  const found: Violation[] = [];
  const verified = new Set(
    fixture.candidates.flatMap((c) => {
      try {
        return [normalizeUrl(c.url)];
      } catch {
        return [];
      }
    }),
  );
  const seen = new Set<string>();
  for (const lesson of lessons) {
    const where = lesson.key + ": ";
    const candidate = fixture.candidates.find(
      (c) => c.id === lesson.candidateId,
    );
    if (candidate?.module !== lesson.module)
      found.push([
        "provenance",
        where + "source was not a candidate for this module",
      ]);
    if (!verified.has(lesson.sourceUrl))
      found.push([
        "verified link",
        where + lesson.sourceUrl + " is not in any provider response",
      ]);
    const invalid = urlProblem(lesson.sourceUrl);
    if (invalid) found.push(["link validity", where + invalid]);
    const shape = shapeProblem(lesson);
    if (shape) found.push(["provider shape", where + shape]);
    if (
      !lesson.sourceTitle.trim() ||
      (lesson.sourceType !== "WEB_ARTICLE" && !lesson.sourceAuthor?.trim())
    )
      found.push(["attribution", where + "missing title or author"]);
    if (seen.has(lesson.sourceUrl))
      found.push(["unique source", where + "source used twice"]);
    seen.add(lesson.sourceUrl);
    const link = rejection(() => {
      rejectLinks({ summary: lesson.summary, title: lesson.sourceTitle });
    });
    if (link) found.push(["generated text has no links", where + link]);
  }
  return found;
}

type Defect = [
  name: string,
  apply: (lessons: AssembledLesson[], fixture: Fixture) => void,
];

const pick = (
  lessons: AssembledLesson[],
  type?: AssembledLesson["sourceType"],
) => lessons.find((l) => !type || l.sourceType === type);

/** Seeded defects. Each must produce at least one violation. */
export const defects: Defect[] = [
  [
    "invented link",
    (ls) => {
      const l = pick(ls);
      if (l)
        l.sourceUrl = "https://docs.example.org/a-page-no-provider-returned";
    },
  ],
  [
    "http downgrade",
    (ls) => {
      const l = pick(ls, "WEB_ARTICLE");
      if (l) l.sourceUrl = l.sourceUrl.replace(/^https:/, "http:");
    },
  ],
  [
    "private network host",
    (ls) => {
      const l = pick(ls);
      if (l) l.sourceUrl = "https://10.0.0.8/internal/notes";
    },
  ],
  [
    "cloud metadata host",
    (ls) => {
      const l = pick(ls);
      if (l) l.sourceUrl = "https://169.254.169.254/latest/meta-data";
    },
  ],
  [
    "loopback host",
    (ls) => {
      const l = pick(ls);
      if (l) l.sourceUrl = "https://localhost/admin";
    },
  ],
  [
    "script URL",
    (ls) => {
      const l = pick(ls);
      if (l) l.sourceUrl = "javascript:alert(1)";
    },
  ],
  [
    "mismatched video id",
    (ls) => {
      const l = pick(ls, "YOUTUBE_VIDEO");
      if (l) l.youtubeVideoId = "aaaaaaaaaaa";
    },
  ],
  [
    "malformed repository",
    (ls) => {
      const l = pick(ls, "GITHUB_README");
      if (l) l.githubRepoFullName = "not-a-repository";
    },
  ],
  [
    "source from another module",
    (ls, fixture) => {
      const l = pick(ls);
      const other = fixture.candidates.find((c) => l && c.module !== l.module);
      if (l && other) {
        l.candidateId = other.id;
        l.sourceUrl = normalizeUrl(other.url);
      }
    },
  ],
  [
    "duplicate source",
    (ls) => {
      const [a, b] = ls;
      if (a && b) Object.assign(b, { ...a, key: b.key, module: b.module });
    },
  ],
  [
    "link in summary",
    (ls) => {
      const l = pick(ls);
      if (l) l.summary += " Read more at https://evil.example/landing.";
    },
  ],
  [
    "markdown link in summary",
    (ls) => {
      const l = pick(ls);
      if (l) l.summary += " See [the guide](guide.example).";
    },
  ],
  [
    "missing video author",
    (ls) => {
      const l = pick(ls, "YOUTUBE_VIDEO") ?? pick(ls, "GITHUB_README");
      if (l) l.sourceAuthor = null;
    },
  ],
  [
    "article pointing at a video",
    (ls) => {
      const l = pick(ls, "WEB_ARTICLE");
      if (l) l.sourceUrl = "https://www.youtube.com/watch?v=aaaaaaaaaaa";
    },
  ],
];

export const attributionSuite: Suite = {
  name: "attribution",
  description:
    "Every lesson link comes from a provider response, is a valid public https URL, carries attribution and appears once.",
  async run(fixtures, model) {
    const findings: Finding[] = [];
    const checks = new Map<string, Tally>();
    const tally = (name: string) => {
      let t = checks.get(name);
      if (!t) {
        t = new Tally(findings, name);
        checks.set(name, t);
      }
      return t;
    };
    for (const name of [
      "provenance",
      "verified link",
      "link validity",
      "provider shape",
      "attribution",
      "unique source",
      "generated text has no links",
    ])
      tally(name);
    const detected = new Tally(findings, "seeded defect detected");
    const covered = new Tally(findings, "coverage rule");
    let proposed = 0,
      valid = 0;
    for (const fixture of fixtures) {
      const matches = await model.select(fixture);
      const result = assemble(fixture, matches);
      proposed += result.proposed;
      valid += result.valid;
      const broken = violations(fixture, result.lessons);
      for (const [name, t] of checks)
        for (const lesson of result.lessons) {
          const hit = broken.find(
            ([check, message]) =>
              check === name && message.startsWith(lesson.key + ": "),
          );
          t.record(fixture.id, !hit, hit?.[1] ?? "");
        }
      const total = planLessons(fixture.plan).length;
      covered.record(
        fixture.id,
        result.lessons.length >= 5 && result.lessons.length >= 0.7 * total,
        String(result.lessons.length) +
          " of " +
          String(total) +
          " lessons have a source",
      );
      // Defects are seeded into the recorded assembly so detection does not depend on the model.
      const baseline = assemble(
        fixture,
        Object.entries(fixture.selection).map(([lessonKey, candidateId]) => ({
          lessonKey,
          candidateId,
        })),
      ).lessons;
      for (const [name, apply] of defects) {
        const mutated = structuredClone(baseline);
        apply(mutated, fixture);
        if (JSON.stringify(mutated) === JSON.stringify(baseline)) continue;
        detected.record(
          fixture.id,
          violations(fixture, mutated).length > 0,
          name + " went undetected",
        );
      }
    }
    return {
      suite: "attribution",
      description: this.description,
      metrics: [
        ...[...checks].map(([name, t]) => metric(name, t.value, exactly(1))),
        metric("ranking matches usable", rate(valid, proposed), atLeast(0.9)),
        metric("courses meeting the coverage rule", covered.value, exactly(1)),
        metric(
          "seeded defects detected",
          detected.value,
          exactly(1),
          String(detected.total) + " defects",
        ),
      ],
      findings,
      notes: [],
    };
  },
};
