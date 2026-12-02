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
async function youtube(
  ctx: SourceContext,
  part: "search" | "videos",
  params: Record<string, string>,
) {
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
  }).format(new Date());
  if (
    !(await ctx.guard.units(
      "youtube:" + day,
      part === "search" ? 100 : 1,
      ctx.config.YOUTUBE_DAILY_QUOTA_UNITS,
      90000,
    ))
  )
    throw new ProviderError(403);
  return ctx.guard.paid("youtube", 0, () =>
    ctx.http(
      "https://www.googleapis.com/youtube/v3/" +
        part +
        "?" +
        new URLSearchParams({
          ...params,
          key: ctx.config.YOUTUBE_API_KEY,
        }).toString(),
    ),
  );
}
export async function searchYoutube(
  ctx: SourceContext,
  query: string,
): Promise<Candidate[]> {
  if (!ctx.config.YOUTUBE_API_KEY && ctx.config.GENERATION_MODE === "live")
    return [];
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
        maxResults: "8",
      }),
    );
  return data.items.map((i) => ({
    url: youtubeUrl(i.id.videoId),
    type: "YOUTUBE_VIDEO",
    externalId: i.id.videoId,
    title: i.snippet.title,
  }));
}
export async function fetchYoutube(
  ctx: SourceContext,
  candidate: Candidate,
): Promise<Document> {
  const url = normalizeUrl(candidate.url);
  const id = videoId.parse(candidate.externalId);
  if (url !== youtubeUrl(id)) throw new ProviderError(422);
  const data = z
    .object({
      items: z.array(
        z.object({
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
          }),
          contentDetails: z.object({ duration: z.string() }),
        }),
      ),
    })
    .parse(
      await youtube(ctx, "videos", {
        id,
        part: "snippet,contentDetails,status",
      }),
    );
  const v = data.items.find((i) => i.id === id);
  if (
    !v ||
    !v.status.embeddable ||
    v.status.privacyStatus !== "public" ||
    (v.status.uploadStatus && v.status.uploadStatus !== "processed")
  )
    throw new ProviderError(422);
  const timing = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(
    v.contentDetails.duration,
  );
  const seconds =
    Number(timing?.[1] ?? 0) * 3600 +
    Number(timing?.[2] ?? 0) * 60 +
    Number(timing?.[3] ?? 0);
  if (seconds < 180 || seconds > 3600) throw new ProviderError(422);
  const transcript = await getTranscript(ctx, id);
  return documentSchema.parse({
    ...candidate,
    url,
    title: v.snippet.title,
    author: v.snippet.channelTitle,
    minutes: Math.ceil(seconds / 60),
    durationSeconds: seconds,
    text: (transcript || v.snippet.description || v.snippet.title).slice(
      0,
      100000,
    ),
    completeness: transcript ? "FULL_TEXT" : "METADATA_ONLY",
    license: null,
    fetcher: "YOUTUBE_DATA_API",
  });
}
