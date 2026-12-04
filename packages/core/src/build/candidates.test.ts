import { describe, expect, it } from "vitest";
import {
  assignResources,
  needsTopicVideoSearch,
  pickSources,
  selectTopicCandidates,
  topicScore,
} from "./candidates.ts";

const topic = (key: string, title: string) => ({
  key,
  title,
  objectives: ["Explain " + title],
});
const indexes = topic("lesson-0", "Index scans");
const joins = topic("lesson-1", "Join order");
const video = (
  title: string,
  url = "https://www.youtube.com/watch?v=" + title.slice(0, 11).padEnd(11, "x"),
) => ({
  url,
  title,
  type: "YOUTUBE_VIDEO",
});
const article = (title: string, url: string) => ({
  url,
  title,
  type: "WEB_ARTICLE",
});

describe("topic candidate selection", () => {
  it("scores title words above objective words", () => {
    expect(
      topicScore(video("Index scans explained"), indexes),
    ).toBeGreaterThanOrEqual(6);
    expect(topicScore(video("Join order"), indexes)).toBe(0);
  });

  it("skips locked sources and leaves sources that a waiting topic matches better", () => {
    const pool = [
      video("Join order in practice"),
      article("Index scans in depth", "https://docs.example.test/index"),
      article("Database overview", "https://docs.example.test/overview"),
      article("Index scans, again", "https://docs.example.test/locked"),
    ];
    const chosen = selectTopicCandidates(pool, indexes, {
      locked: new Set(["https://docs.example.test/locked"]),
      waiting: [indexes, joins],
      max: 6,
    });
    expect(chosen.map((c) => c.candidate.url)).toEqual([
      "https://docs.example.test/index",
    ]);
    // Once the join topic is built (no longer waiting), its video becomes available.
    const later = selectTopicCandidates(pool, indexes, {
      locked: new Set(),
      waiting: [indexes],
      max: 2,
    });
    expect(later).toHaveLength(2);
    expect(later[0]?.candidate.url).toBe("https://docs.example.test/index");
  });

  it("asks for a targeted topic video search only when no video matches and quota remains", () => {
    const unmatched = [{ candidate: video("Join order"), score: 0 }];
    const matched = [{ candidate: video("Index scans"), score: 6 }];
    const quota = { searchesLeft: 3, unitsLeft: 500 };
    expect(needsTopicVideoSearch(unmatched, quota)).toBe(true);
    expect(needsTopicVideoSearch(matched, quota)).toBe(false);
    expect(
      needsTopicVideoSearch(unmatched, { searchesLeft: 0, unitsLeft: 500 }),
    ).toBe(false);
    expect(
      needsTopicVideoSearch(unmatched, { searchesLeft: 3, unitsLeft: 100 }),
    ).toBe(false);
  });

  it("locks one primary and up to two alternates, following the ranker's order", () => {
    const verified = ["a", "b", "c", "d"].map((id, i) => ({
      source: { id },
      score: 4 - i,
    }));
    expect(pickSources(["c", "a", "d", "b"], verified)).toEqual({
      primary: { id: "c" },
      alternates: [{ id: "a" }, { id: "d" }],
    });
    // A ranker that names only a primary gets relevant alternates filled by score.
    expect(pickSources(["d"], verified)).toEqual({
      primary: { id: "d" },
      alternates: [{ id: "a" }, { id: "b" }],
    });
    const irrelevant = verified.map((v) => ({ ...v, score: 0 }));
    expect(pickSources(["b"], irrelevant)).toEqual({
      primary: { id: "b" },
      alternates: [],
    });
    expect(pickSources(["unknown"], verified)).toBeNull();
    expect(pickSources([], verified)).toBeNull();
  });
});

it("reassigns the shared best resource to a niche topic before awarding alternates, including across mirrors", () => {
  const topics = [
    topic("broad", "Index scans"),
    topic("niche", "Index selectivity"),
  ];
  const pool = [
    article("Index scans and index selectivity", "shared"),
    article("Index scans and index selectivity", "mirror"),
    article("Scans explained", "dedicated"),
  ];
  const result = assignResources(pool, topics, new Set(), (u) =>
    u === "mirror" ? "shared" : u,
  );
  expect(result.get("broad")?.map((c) => c.candidate.url)).toEqual([
    "dedicated",
  ]);
  expect(result.get("niche")).toHaveLength(1);
  expect(result.size).toBe(2);
});
