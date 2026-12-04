import { z } from "zod";
import type { Candidate, Document, SourceContext } from "../document.ts";
import {
  documentSchema,
  normalizeUrl,
  ProviderError,
  sourceTitle as title,
} from "../document.ts";
import { getTranscript } from "../transcript/builtin.ts";
const videoId = z.string().regex(/^[a-zA-Z0-9_-]{11}$/);
function youtubeUrl(id: string) {
  return "https://www.youtube.com/watch?v=" + videoId.parse(id);
}
/** search.list costs 100 units, videos.list 1 unit for up to 50 IDs (AGENTS.md section 10). */
async function youtube(
  ctx: SourceContext,
  part: "search" | "videos",
  params: Record<string, string>,
) {
  return ctx.guard.capped(
    "youtube",
    part === "search" ? { searches: 1, units: 100 } : { units: 1 },
    () =>
      ctx.guard.paid("youtube", 0, () =>
        ctx.http(
          "https://www.googleapis.com/youtube/v3/" +
            part +
            "?" +
            new URLSearchParams({
              ...params,
              key: ctx.config.YOUTUBE_API_KEY,
            }).toString(),
        ),
      ),
  );
}
const videoItem = z.object({
  id: videoId,
  status: z.object({
    embeddable: z.boolean(),
    privacyStatus: z.string(),
    uploadStatus: z.string().optional(),
  }),
  snippet: z.object({
    title,
    channelTitle: z.string(),
    description: z.string(),
    liveBroadcastContent: z.string().optional(),
  }),
  contentDetails: z.object({ duration: z.string() }),
  statistics: z.object({ viewCount: z.string().optional() }).optional(),
});
type VideoItem = z.infer<typeof videoItem>;
export function durationSeconds(iso: string) {
  const timing = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso);
  if (!timing) return 0;
  return (
    Number(timing[1] ?? 0) * 86400 +
    Number(timing[2] ?? 0) * 3600 +
    Number(timing[3] ?? 0) * 60 +
    Number(timing[4] ?? 0)
  );
}
/**
 * Why a video cannot be a lesson, or null when it can: not embeddable or public, still
 * processing, live, a Short (under three minutes or tagged #shorts), longer than an hour, or a
 * low-quality clip with fewer than YOUTUBE_MIN_VIEWS views.
 */
export function rejectVideo(item: VideoItem, minViews: number) {
  if (!item.status.embeddable) return "not-embeddable";
  if (item.status.privacyStatus !== "public") return "not-public";
  if (item.status.uploadStatus && item.status.uploadStatus !== "processed")
    return "processing";
  if (
    item.snippet.liveBroadcastContent &&
    item.snippet.liveBroadcastContent !== "none"
  )
    return "live";
  const seconds = durationSeconds(item.contentDetails.duration);
  if (seconds < 180 || /#shorts?\b/i.test(item.snippet.title)) return "short";
  if (seconds > 3600) return "too-long";
  const views = Number(item.statistics?.viewCount ?? NaN);
  if (Number.isFinite(views) && views < minViews) return "low-quality";
  return null;
}
/** One videos.list call for up to 50 IDs: one quota unit for the whole module. */
async function videoDetails(ctx: SourceContext, ids: string[]) {
  if (!ids.length) return [];
  const data = z.object({ items: z.array(z.unknown()) }).parse(
    await youtube(ctx, "videos", {
      id: ids.slice(0, 50).join(","),
      part: "snippet,contentDetails,status,statistics",
      maxResults: "50",
    }),
  );
  return data.items.flatMap((item) => {
    const parsed = videoItem.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}
/**
 * Module-level discovery: one search.list call (maxResults YOUTUBE_MODULE_RESULTS, 50 by default),
 * then one bulk videos.list check that drops Shorts, low-quality clips and non-embeddable videos.
 * The `topic` scope is the targeted backup search for one uncovered lesson.
 */
export async function searchYoutube(
  ctx: SourceContext,
  query: string,
  scope = "",
): Promise<Candidate[]> {
  if (!ctx.config.YOUTUBE_API_KEY && ctx.config.GENERATION_MODE === "live")
    return [];
  const maxResults =
    scope === "topic"
      ? ctx.config.YOUTUBE_TOPIC_RESULTS
      : ctx.config.YOUTUBE_MODULE_RESULTS;
  const data = z
    .object({
      items: z.array(
        z.object({
          id: z.object({ videoId }),
          snippet: z.object({ title }),
        }),
      ),
    })
    .parse(
      await youtube(ctx, "search", {
        q: query,
        part: "snippet",
        type: "video",
        videoEmbeddable: "true",
        videoSyndicated: "true",
        maxResults: String(maxResults),
      }),
    );
  const ids = [...new Set(data.items.map((i) => i.id.videoId))];
  const details = new Map(
    (await videoDetails(ctx, ids)).map((item) => [item.id, item]),
  );
  const checkedAt = new Date().toISOString();
  return ids.flatMap((id) => {
    const item = details.get(id);
    if (!item || rejectVideo(item, ctx.config.YOUTUBE_MIN_VIEWS)) return [];
    return [
      {
        url: youtubeUrl(id),
        type: "YOUTUBE_VIDEO" as const,
        externalId: id,
        title: item.snippet.title,
        video: {
          durationSeconds: durationSeconds(item.contentDetails.duration),
          channel: item.snippet.channelTitle.slice(0, 200),
          description: item.snippet.description.slice(0, 5000),
          checkedAt,
        },
      },
    ];
  });
}
/** videos.list results from discovery stay valid for verification for this long. */
const checkTtlMs = 24 * 3600000;
export async function fetchYoutube(
  ctx: SourceContext,
  candidate: Candidate,
): Promise<Document> {
  const url = normalizeUrl(candidate.url);
  const id = videoId.parse(candidate.externalId);
  if (url !== youtubeUrl(id)) throw new ProviderError(422);
  let meta = candidate.video;
  if (!meta || Date.now() - Date.parse(meta.checkedAt) > checkTtlMs) {
    const item = (await videoDetails(ctx, [id])).find((i) => i.id === id);
    if (!item || rejectVideo(item, ctx.config.YOUTUBE_MIN_VIEWS))
      throw new ProviderError(422);
    meta = {
      durationSeconds: durationSeconds(item.contentDetails.duration),
      channel: item.snippet.channelTitle,
      description: item.snippet.description,
      checkedAt: new Date().toISOString(),
    };
  }
  const seconds = meta.durationSeconds;
  if (seconds < 180 || seconds > 3600) throw new ProviderError(422);
  const transcript = await getTranscript(ctx, id);
  return documentSchema.parse({
    url,
    type: candidate.type,
    externalId: id,
    title: candidate.title,
    author: meta.channel.slice(0, 200) || null,
    minutes: Math.ceil(seconds / 60),
    durationSeconds: seconds,
    text: (transcript || meta.description || candidate.title).slice(0, 100000),
    completeness: transcript ? "FULL_TEXT" : "METADATA_ONLY",
    license: null,
    fetcher: "YOUTUBE_DATA_API",
  });
}
