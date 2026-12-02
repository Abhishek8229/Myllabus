import type { SourceContext } from "../document.ts";
import { z } from "zod";
export async function getTranscript(ctx: SourceContext, id: string) {
  if (
    ctx.config.TRANSCRIPT_PROVIDER === "none" ||
    !(await ctx.guard.units("transcript:rpm", 1, ctx.config.TRANSCRIPT_RPM, 60))
  )
    return "";
  try {
    const data = z
      .object({
        events: z.array(
          z.object({
            segs: z.array(z.object({ utf8: z.string() })).optional(),
          }),
        ),
      })
      .parse(
        await ctx.http(
          "https://www.youtube.com/api/timedtext?" +
            new URLSearchParams({
              v: id,
              lang: "en",
              fmt: "json3",
            }).toString(),
        ),
      );
    return data.events
      .flatMap((e) => e.segs?.map((s) => s.utf8) ?? [])
      .join(" ")
      .trim();
  } catch {
    return "";
  }
}
