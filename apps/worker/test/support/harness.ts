// Shared helpers for integration tests that drive the web Route Handlers and the BullMQ worker
// in one process. Stores come from test/integration.setup.ts. Only external HTTP is substituted:
// MSW serves the recorded-shape fixture responses, optionally with injected faults.
import { createHmac, randomBytes } from "node:crypto";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { expect, vi } from "vitest";
import { z } from "zod";
import { getAuth } from "@myllabus/core/auth";
import { getDatabase } from "@myllabus/db";
import { fixtureTransport } from "@myllabus/ingest";
import { getRedis } from "@myllabus/queue";
import { POST as generateRoute } from "../../../web/src/app/api/courses/generate/route.ts";

export const origin = "http://localhost:3000";

export function configureAuth() {
  vi.stubEnv("BETTER_AUTH_SECRET", randomBytes(32).toString("hex"));
  vi.stubEnv("BETTER_AUTH_URL", origin);
  vi.stubEnv("GOOGLE_OAUTH_CLIENT_ID", "fixture");
  vi.stubEnv("GOOGLE_OAUTH_CLIENT_SECRET", "fixture");
  vi.stubEnv("CLIENT_IP_HEADER", "x-forwarded-for");
  vi.stubEnv("TRUSTED_PROXY_COUNT", "1");
}

export function configureFixtureGeneration() {
  vi.stubEnv("GENERATION_MODE", "fixture");
  vi.stubEnv("FIRECRAWL_API_KEYS", "fixture-a,fixture-b");
  // These scenarios cover quiz grading; quiz generation is paused by default in production.
  vi.stubEnv("QUIZ_GENERATION_ENABLED", "true");
}

/** Creates a user and a signed Better Auth session cookie, as the Google callback would. */
export async function signIn(id: string) {
  await getDatabase().user.create({
    data: { id, email: id + "@example.test", name: id },
  });
  const auth = await getAuth()?.$context;
  if (!auth) throw new Error("Google auth is not configured");
  const session = await auth.internalAdapter.createSession(id);
  const mac = createHmac("sha256", auth.secret)
    .update(session.token)
    .digest("base64");
  return (
    auth.authCookies.sessionToken.name +
    "=" +
    encodeURIComponent(session.token + "." + mac)
  );
}

export interface CallOptions {
  cookie?: string;
  body?: unknown;
  rawBody?: string;
  ip?: string;
  contentType?: string;
  origin?: string;
}

export function call(method: string, path: string, options: CallOptions = {}) {
  const headers = new Headers({
    origin: options.origin ?? origin,
    "x-forwarded-for": options.ip ?? "192.0.2.10",
    "content-type": options.contentType ?? "application/json",
  });
  if (options.cookie) headers.set("cookie", options.cookie);
  const body =
    options.rawBody ??
    (options.body === undefined ? undefined : JSON.stringify(options.body));
  return new Request(origin + path, {
    method,
    headers,
    ...(body === undefined ? {} : { body }),
  });
}

export const route = (id: string) => ({ params: Promise.resolve({ id }) });

export async function read<T>(response: Response, schema: z.ZodType<T>) {
  return schema.parse(await response.json());
}

export function expectLimited(response: Response) {
  expect(response.status).toBe(429);
  expect(Number(response.headers.get("Retry-After"))).toBeGreaterThan(0);
}

export const accepted = z.object({
  ok: z.literal(true),
  requestId: z.uuid(),
  minRevealAt: z.iso.datetime(),
});

export async function submitIntake(
  cookie: string,
  input: unknown,
  ip?: string,
) {
  const response = await generateRoute(
    call("POST", "/api/courses/generate", {
      cookie,
      body: input,
      ...(ip ? { ip } : {}),
    }),
  );
  expect(response.status).toBe(202);
  return read(response, accepted);
}

/** Waits until the request's generation job reaches a terminal state. */
export async function settledJob(requestId: string, timeout = 90_000) {
  const db = getDatabase();
  const outcome = await vi.waitFor(
    async () => {
      const request = await db.courseRequest.findUniqueOrThrow({
        where: { id: requestId },
        include: { generationJob: true },
      });
      const job = request.generationJob;
      // A cache hit never creates a job; report it instead of waiting for one.
      if (!job) return { job: null, resolution: request.resolution };
      if (job.status !== "SUCCEEDED" && job.status !== "FAILED")
        throw new Error("Generation still running: " + String(job.stage));
      return { job, resolution: request.resolution };
    },
    { timeout, interval: 200 },
  );
  if (!outcome.job)
    throw new Error(
      "Request resolved without a generation: " + String(outcome.resolution),
    );
  return outcome.job;
}

export interface SseEvent {
  event: string;
  data: unknown;
}

/**
 * Incremental reader for a server-sent event stream. Heartbeat comments are skipped.
 * `next` resolves with the next event, or `null` when the stream ends or the timeout passes.
 */
export function eventReader(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Missing event stream");
  const decoder = new TextDecoder();
  let buffer = "",
    ended = false;
  function frame(): SseEvent | undefined {
    for (;;) {
      const boundary = buffer.indexOf("\n\n");
      if (boundary < 0) return undefined;
      const lines = buffer
        .slice(0, boundary)
        .split("\n")
        .filter((line) => !line.startsWith(":"));
      buffer = buffer.slice(boundary + 2);
      const name = lines.find((l) => l.startsWith("event: "));
      const data = lines.find((l) => l.startsWith("data: "));
      if (name)
        return {
          event: name.slice(7),
          data: data ? (JSON.parse(data.slice(6)) as unknown) : null,
        };
    }
  }
  return {
    async next(timeoutMs = 15_000): Promise<SseEvent | null> {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const ready = frame();
        if (ready) return ready;
        if (ended) return null;
        const remaining = deadline - Date.now();
        if (remaining <= 0) return null;
        let timer: NodeJS.Timeout | undefined;
        const chunk = await Promise.race([
          reader.read(),
          new Promise<"timeout">((resolve) => {
            timer = setTimeout(() => {
              resolve("timeout");
            }, remaining);
          }),
        ]).finally(() => {
          clearTimeout(timer);
        });
        if (chunk === "timeout") return null;
        if (chunk.done) {
          ended = true;
          continue;
        }
        const bytes: unknown = chunk.value;
        if (!(bytes instanceof Uint8Array))
          throw new Error("Invalid SSE chunk");
        buffer += decoder.decode(bytes, { stream: true });
      }
    },
    /** True once the server has closed the stream. */
    async closed(timeoutMs = 5_000) {
      return (await this.next(timeoutMs)) === null && ended;
    },
    async cancel() {
      await reader.cancel().catch(() => undefined);
    },
  };
}

/**
 * Clears provider rate windows, key health and BullMQ queue limiters so each scenario starts from
 * an idle pool. The windows themselves are covered by dedicated tests.
 */
export async function resetProviderWindows() {
  const redis = getRedis();
  for (const pattern of [
    "fc:*",
    "jina:*",
    "github:*",
    "youtube:*",
    "transcript:*",
    "cap:*",
    "reference:*",
    "bull:*:limiter",
  ]) {
    let cursor = "0";
    do {
      const [next, keys] = await redis.scan(
        cursor,
        "MATCH",
        pattern,
        "COUNT",
        500,
      );
      cursor = next;
      if (keys.length) await redis.del(...keys);
    } while (cursor !== "0");
  }
}

interface Fault {
  name: string;
  match: (url: URL, body: string) => boolean;
  /** Returning undefined lets the call continue to the fixture response. */
  respond: (
    request: Request,
  ) => Response | undefined | Promise<Response | undefined>;
  remaining: number;
  hits: number;
}

/**
 * MSW server for every outbound https call. Unmatched calls get the recorded-shape fixture
 * response. `inject` makes the next `times` matching calls return a fault instead, or hold them.
 */
export function providerStub() {
  const faults: Fault[] = [];
  /** Every intercepted provider URL, in order. */
  const calls: URL[] = [];
  const server = setupServer(
    http.all(/^https:\/\//, async ({ request }) => {
      const body = await request.clone().text();
      const url = new URL(request.url);
      calls.push(url);
      const fault = faults.find((f) => f.remaining > 0 && f.match(url, body));
      if (fault) {
        fault.remaining--;
        fault.hits++;
        const response = await fault.respond(request);
        if (response) return response;
      }
      const data = await fixtureTransport(request.url, body ? { body } : {});
      return typeof data === "string"
        ? HttpResponse.text(data)
        : new HttpResponse(JSON.stringify(data), {
            headers: { "Content-Type": "application/json" },
          });
    }),
  );
  return {
    server,
    calls,
    inject(
      name: string,
      match: Fault["match"],
      respond: Fault["respond"],
      times = 1,
    ) {
      const fault = { name, match, respond, remaining: times, hits: 0 };
      faults.push(fault);
      return fault;
    },
    clear() {
      faults.length = 0;
    },
  };
}
