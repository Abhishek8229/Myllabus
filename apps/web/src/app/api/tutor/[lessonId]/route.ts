import { clientIp, prepareTutor } from "@myllabus/core";
import {
  requireActor,
  accessResponse,
  sessionActor,
  jsonBody,
  failure,
} from "../../../../features/auth/http.ts";
export async function POST(
  request: Request,
  ctx: { params: Promise<{ lessonId: string }> },
) {
  try {
    const actor = await requireActor(request);
    const admission = await prepareTutor(
      actor,
      (await ctx.params).lessonId,
      await jsonBody(request),
      clientIp(request.headers),
    );
    if (!admission.ok) return accessResponse(admission);
    const run = admission.value;
    const encoder = new TextEncoder();
    let closed = false;
    return new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          const send = (s: string) => {
            if (!closed) controller.enqueue(encoder.encode(s));
          };
          const beat = setInterval(() => {
            send(": heartbeat\n\n");
          }, 15000);
          void run()
            .then(async (reply) => {
              if ((await sessionActor(request)) !== actor) return;
              send("event: reply\ndata: " + JSON.stringify(reply) + "\n\n");
            })
            .catch(() => {
              send('event: error\ndata: {"error":"TUTOR_UNAVAILABLE"}\n\n');
            })
            .finally(() => {
              clearInterval(beat);
              if (!closed) controller.close();
            });
        },
        cancel() {
          closed = true;
        },
      }),
      {
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "private, no-store",
          "X-Accel-Buffering": "no",
        },
      },
    );
  } catch (e) {
    return failure(e);
  }
}
