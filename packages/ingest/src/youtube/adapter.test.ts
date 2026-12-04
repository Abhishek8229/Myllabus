import { describe, expect, it, vi } from "vitest";
import { generationConfig } from "@myllabus/config";
import type { ProviderGuard } from "../firecrawl-pool/pool.ts";
import type { request } from "../document.ts";
import { fetchYoutube, rejectVideo, searchYoutube } from "./adapter.ts";

const config = {
  ...generationConfig(),
  GENERATION_MODE: "fixture",
  TRANSCRIPT_PROVIDER: "none",
  YOUTUBE_API_KEY: "test-key",
} as const;
const ids = [
  "aaaaaaaaaa1",
  "aaaaaaaaaa2",
  "aaaaaaaaaa3",
  "aaaaaaaaaa4",
  "aaaaaaaaaa5",
  "aaaaaaaaaa6",
];
function video(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    status: {
      embeddable: true,
      privacyStatus: "public",
      uploadStatus: "processed",
    },
    snippet: {
      title: "Lesson " + id,
      channelTitle: "Channel",
      description: "About " + id,
      liveBroadcastContent: "none",
    },
    contentDetails: { duration: "PT12M30S" },
    statistics: { viewCount: "40000" },
    ...overrides,
  };
}
function setup() {
  const calls: [string, unknown][] = [];
  const capped: ProviderGuard["capped"] = (provider, usage, run) => {
    calls.push([provider, usage]);
    return run();
  };
  const guard: ProviderGuard = {
    units: () => Promise.resolve(true),
    acquire: () => Promise.resolve("fallback"),
    release: () => Promise.resolve(),
    paid: (_n, _c, run) => run(),
    capped,
    record: () => Promise.resolve(),
    exhaust: () => Promise.resolve(),
  };
  const http = vi.fn<typeof request>((input) => {
    const url = new URL(input);
    if (url.pathname.endsWith("/search"))
      return Promise.resolve({
        items: ids.map((id) => ({
          id: { videoId: id },
          snippet: { title: "Search " + id },
        })),
      });
    return Promise.resolve({
      items: [
        video("aaaaaaaaaa1"),
        // A Short, a live stream, a blocked embed, a low-view clip and a #shorts upload.
        video("aaaaaaaaaa2", { contentDetails: { duration: "PT45S" } }),
        video("aaaaaaaaaa3", {
          snippet: {
            title: "Live",
            channelTitle: "C",
            description: "",
            liveBroadcastContent: "live",
          },
        }),
        video("aaaaaaaaaa4", {
          status: { embeddable: false, privacyStatus: "public" },
        }),
        video("aaaaaaaaaa5", { statistics: { viewCount: "12" } }),
        video("aaaaaaaaaa6", {
          snippet: {
            title: "Quick tip #shorts",
            channelTitle: "C",
            description: "",
            liveBroadcastContent: "none",
          },
        }),
      ],
    });
  });
  return { ctx: { config, guard, http }, http, calls };
}

describe("module-level YouTube batching", () => {
  it("uses one search.list call with maxResults=50 and one bulk videos.list check", async () => {
    const { ctx, http, calls } = setup();
    const candidates = await searchYoutube(ctx, "PostgreSQL indexes");
    expect(http).toHaveBeenCalledTimes(2);
    const [search, videos] = http.mock.calls.map(([input]) => new URL(input));
    expect(search?.pathname).toBe("/youtube/v3/search");
    expect(search?.searchParams.get("maxResults")).toBe("50");
    expect(search?.searchParams.get("videoEmbeddable")).toBe("true");
    expect(videos?.pathname).toBe("/youtube/v3/videos");
    expect(videos?.searchParams.get("id")).toBe(ids.join(","));
    expect(videos?.searchParams.get("part")).toBe(
      "snippet,contentDetails,status,statistics",
    );
    // search.list is one search and 100 units; the whole videos.list batch is one unit.
    expect(calls).toEqual([
      ["youtube", { searches: 1, units: 100 }],
      ["youtube", { units: 1 }],
    ]);
    expect(candidates.map((c) => c.externalId)).toEqual(["aaaaaaaaaa1"]);
    expect(candidates[0]?.video).toMatchObject({
      durationSeconds: 750,
      channel: "Channel",
    });
  });

  it("uses the smaller targeted size for a topic backup search", async () => {
    const { ctx, http } = setup();
    await searchYoutube(ctx, "Join order", "topic");
    expect(
      new URL(http.mock.calls[0]?.[0] ?? "").searchParams.get("maxResults"),
    ).toBe("10");
  });

  it("verifies a batched candidate without spending another quota unit", async () => {
    const { ctx, http } = setup();
    const [candidate] = await searchYoutube(ctx, "PostgreSQL indexes");
    if (!candidate) throw new Error("Missing candidate");
    http.mockClear();
    const doc = await fetchYoutube(ctx, candidate);
    // The transcript provider is off, so the only call would have been videos.list.
    expect(http).not.toHaveBeenCalled();
    expect(doc).toMatchObject({
      minutes: 13,
      durationSeconds: 750,
      completeness: "METADATA_ONLY",
    });
    const stale = {
      ...candidate,
      video: { ...candidate.video, checkedAt: "2020-01-01T00:00:00.000Z" },
    };
    await fetchYoutube(ctx, stale as typeof candidate);
    expect(http).toHaveBeenCalledTimes(1);
  });

  it("names why a video is rejected", () => {
    expect(
      rejectVideo(
        video("aaaaaaaaaa1", { contentDetails: { duration: "PT2H" } }),
        1000,
      ),
    ).toBe("too-long");
    expect(
      rejectVideo(
        video("aaaaaaaaaa1", {
          status: { embeddable: true, privacyStatus: "unlisted" },
        }),
        1000,
      ),
    ).toBe("not-public");
    expect(rejectVideo(video("aaaaaaaaaa1"), 1000)).toBeNull();
  });
});
