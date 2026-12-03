import { getAuth } from "@myllabus/core/auth";
import { admit, clientIp } from "@myllabus/core";
import { failure, sessionActor } from "../../../../../features/auth/http.ts";
import { readProgress, watchRequest } from "@myllabus/core";
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getAuth()?.api.getSession({ headers: request.headers });
  if (!session) return new Response(null, { status: 401 });
  try {
    await admit("read", session.user.id, clientIp(request.headers));
  } catch (error) {
    return failure(error);
  }
  const { id } = await context.params;
  const userId = session.user.id;
  const initial = await readProgress(userId, id);
  if (!initial) return new Response(null, { status: 404 });
  const encoder = new TextEncoder();
  const lifecycle = new AbortController();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let stopped = false,
        busy = false,
        last = "",
        unsubscribe: (() => void) | undefined;
      function close() {
        if (stopped) return;
        stopped = true;
        clearInterval(poll);
        clearInterval(heartbeat);
        unsubscribe?.();
        request.signal.removeEventListener("abort", close);
        lifecycle.signal.removeEventListener("abort", close);
        if (!lifecycle.signal.aborted) controller.close();
      }
      function send(value: typeof initial) {
        if (!value || stopped) return;
        const json = JSON.stringify(value);
        if (json !== last) {
          controller.enqueue(
            encoder.encode(
              "event: " +
                (value.status === "READY"
                  ? "ready"
                  : value.status === "FAILED"
                    ? "failed"
                    : "stage") +
                "\ndata: " +
                json +
                "\n\n",
            ),
          );
          last = json;
        }
        if (value.status !== "WAITING") close();
      }
      function refresh() {
        if (stopped || busy) return;
        busy = true;
        void sessionActor(request)
          .then((actor) => (actor === userId ? readProgress(userId, id) : null))
          .then((value) => {
            if (value) send(value);
            else close();
          })
          .catch(close)
          .finally(() => {
            busy = false;
          });
      }
      const poll = setInterval(refresh, 2000);
      const heartbeat = setInterval(() => {
        controller.enqueue(encoder.encode(": heartbeat\n\n"));
      }, 15000);
      request.signal.addEventListener("abort", close, { once: true });
      lifecycle.signal.addEventListener("abort", close, { once: true });
      if (request.signal.aborted) {
        close();
        return;
      }
      send(initial);
      if (initial.status === "WAITING")
        void watchRequest(userId, id, refresh)
          .then((stop) => {
            if (stopped) stop();
            else unsubscribe = stop;
          })
          .catch(refresh);
    },
    cancel() {
      lifecycle.abort();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "private, no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
