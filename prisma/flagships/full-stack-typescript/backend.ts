import { lesson } from "./material.ts";

export const backend = [
  lesson(
    "node-runtime",
    "Node.js runtime, deadlines and backpressure",
    55,
    "Design a TypeScript service that bounds work and propagates cancellation.",
    [
      "Distinguish CPU blocking from I/O",
      "Bound concurrency and resource lifetimes",
    ],
    "Request → bounded parser → service → connection pool → response. Node can wait on I/O without tying up the JavaScript thread, but an expensive synchronous loop delays unrelated requests. Offload sustained CPU work to a worker thread or background job. Keep each pool's connection budget small enough for a rolling deployment. Apply backpressure when a slow client or dependency cannot keep up. Put deadlines on requests and release streams, queries and listeners on abort. Validate configuration on boot and keep secrets server-side.",
    `\`\`\`ts
import { pipeline } from "node:stream/promises";
import type { Readable, Writable } from "node:stream";

export async function copy(source: Readable, target: Writable, signal: AbortSignal) {
  await pipeline(source, target, { signal: AbortSignal.any([signal, AbortSignal.timeout(2_000)]) });
}
\`\`\``,
    "Pipe Readable.from into a deliberately slow Writable and assert abort tears down both streams. Compare memory usage against accumulating every chunk before writing. Observe event-loop delay while adding a synchronous CPU-bound transformation and separate it into a worker thread.",
    "Should a large export stream in the web process or run as a job? Compare time to first byte, peak memory, resumability and what happens when a client disconnects after receiving part of its output.",
    [
      [
        "What blocks other JavaScript on that same thread?",
        "A synchronous CPU loop",
        [
          "A suspended database await",
          "An idle open socket",
          "An unloaded stylesheet",
        ],
        "Synchronous CPU work occupies the JavaScript thread.",
      ],
      [
        "What does backpressure do?",
        "Slows a producer when its consumer cannot keep up",
        [
          "Starts all queued requests at once",
          "Retains all chunks forever",
          "Ignores consumer demand",
        ],
        "Backpressure controls queued work to match downstream capacity.",
      ],
      [
        "What does Node pipeline manage?",
        "Error propagation and stream teardown",
        ["Replay of written bytes", "TLS rebinding", "Database foreign keys"],
        "Pipeline connects streams and propagates errors while tearing them down.",
      ],
      [
        "Why bound connection pools per replica?",
        "Database connections add up across replicas",
        [
          "React limits every pool",
          "Larger pools always reduce latency",
          "The browser controls the server pool",
        ],
        "The fleet shares one finite database connection budget.",
      ],
      [
        "What makes a deadline effective downstream?",
        "The transport or dependency honors cancellation",
        [
          "It runs inside a Promise by itself",
          "The response has a title",
          "It is defined in CSS",
        ],
        "Abort signals must reach cancellation-aware boundaries.",
      ],
    ],
  ),
  lesson(
    "rest",
    "REST constraints and stable public HTTP contracts",
    65,
    "Apply Fielding's architectural constraints to a versioned TypeScript API.",
    [
      "Model representations and cursor pagination",
      "Protect resource versions with conditional requests",
    ],
    "REST combines a uniform interface, stateless interactions, layers and explicitly cacheable representations where appropriate. HTTP JSON alone does not establish REST. Use resource-oriented URIs, stable request semantics and independently evolvable representations. A cursor for a feed follows a deterministic sort with a unique tie-breaker. Treat the cursor as input, then establish authority from the session. An If-Match precondition lets a client specify the version it intends to replace. Return 412 for a failed precondition, and put the predicate inside the atomic storage operation.",
    `\`\`\`ts
export function requireVersion(request: Request, version: number): Response | undefined {
  const tag = request.headers.get("If-Match");
  if (tag === null) return new Response(null, { status: 428 });
  const expected = '"v' + version + '"';
  return tag.trim() === expected
    ? undefined
    : new Response(null, { status: 412, headers: { ETag: expected } });
}
\`\`\``,
    "This lab accepts a single strong application ETag. Document that restricted contract or use a compliant parser for match lists and wildcard. Simulate two clients trying to replace version 4 and implement the conditional write after the database lesson. Compare offset with keyset pagination while concurrent inserts occur. Use the linked research record for provenance and the notes for practical implementation.",
    "Explain what a uniform interface buys an independently deployed consumer. Distinguish stateless request handling from persistent domain state and describe a backwards-compatible response change.",
    [
      [
        "Which response is used for a failed If-Match precondition?",
        "412",
        ["304", "201", "502"],
        "A failed HTTP precondition returns 412.",
      ],
      [
        "What makes a cursor sort deterministic?",
        "A unique tie-breaker such as ID",
        [
          "A fixed error message",
          "Credential material in the cursor",
          "An offset without order",
        ],
        "A sort tuple with a unique tie-breaker avoids ties across pages.",
      ],
      [
        "Where should the version condition be checked for the write?",
        "In the same atomic operation as the update",
        [
          "In browser state only",
          "In a separate unchecked GET",
          "In the CSS theme",
        ],
        "An atomic version predicate avoids a race between the comparison and mutation.",
      ],
      [
        "What does a uniform interface improve?",
        "Consistent request interpretation across components",
        [
          "Guaranteed lowest latency",
          "Automatic authorization",
          "Unlimited schema changes",
        ],
        "Common semantics let intermediaries and different clients reason about requests.",
      ],
      [
        "Does statelessness forbid durable records?",
        "No, each request carries the context needed to interpret it",
        [
          "Yes, persistent application state is forbidden",
          "Only with JSON responses",
          "Only with an active CDN",
        ],
        "Stateless interactions can work with durable application state.",
      ],
    ],
  ),
  lesson(
    "runtime-validation",
    "Zod 4, trust boundaries and contract evolution",
    60,
    "Parse unknown payloads into explicit domain inputs and design stable errors.",
    [
      "Separate input and output schema types",
      "Test malformed, oversized and unexpected input",
    ],
    "Parse JSON, form, cursor and webhook payloads at ingress. Mark them unknown before validation. Use strict mutation schemas to reject unintended fields, and give response readers a documented policy for additive fields during rollout. Bound size before decoding and validate shape after decoding. Use safeParse for expected errors and return stable public codes without stack traces. Authorization and database constraints still matter because valid shape alone cannot prove who owns a row or whether another write conflicts.",
    `\`\`\`ts
import { z } from "zod";

const project = z.strictObject({
  title: z.string().trim().min(2).max(80),
  visibility: z.enum(["team", "private"]).default("team"),
});

export function parseProject(body: unknown) {
  const result = project.safeParse(body);
  return result.success ? { ok: true, value: result.data } as const
    : { ok: false, code: "INVALID_PROJECT" } as const;
}
\`\`\``,
    "Install Zod 4 and run tests for whitespace-only title, extra ownerId, omitted visibility, overlong title and malformed JSON. Compare z.input and z.output for the defaulted field. Wrap request decoding in an expected error path and log unexpected infrastructure faults without exposing them to callers.",
    "Compare what validation, authorization and storage uniqueness each guarantee. Describe how a rolling deploy might break a strict reader when a field is added, then design a test for the overlap.",
    [
      [
        "What rejects an unexpected ownerId?",
        "The strict runtime object schema",
        ["TypeScript inference alone", "An ETag", "Next.js file naming"],
        "Strict object parsing rejects fields outside the input contract.",
      ],
      [
        "When should an oversized JSON body be rejected?",
        "Before or while reading the body",
        [
          "After inserting it into the database",
          "Only in the browser",
          "Only after returning 200",
        ],
        "An early size limit bounds work before decoding and validation.",
      ],
      [
        "What makes safeParse useful for invalid input?",
        "It returns an expected discriminated failure",
        [
          "It automatically retries decoding",
          "It assumes authorization",
          "It modifies the database",
        ],
        "safeParse exposes success or a validation failure as a value.",
      ],
      [
        "Who can guarantee uniqueness during concurrent submissions?",
        "A database constraint",
        ["A frontend check alone", "A type alias", "A redirect"],
        "Storage constraints arbitrate competing writes.",
      ],
      [
        "What can change between z.input and z.output?",
        "A default or transformation",
        [
          "Only an error code",
          "A database plan",
          "The project's TypeScript version",
        ],
        "Schema defaults and transformations can alter the parsed output shape.",
      ],
    ],
  ),
  lesson(
    "typed-rpc",
    "Typed RPC with tRPC and shared domain services",
    60,
    "Build a validated TypeScript procedure and choose between RPC and a public resource API.",
    [
      "Create an authenticated typed procedure",
      "Preserve compatibility across overlapping deployments",
    ],
    "Caller → transport adapter → procedure → runtime schema → common domain service. tRPC can infer a TypeScript client's contract from the application router and still needs server-validated context and authorization. Do not trust a userId supplied as an input. Share a validated service beneath RPC, Route Handlers and Actions. Use the Next.js fetch adapter for HTTP transport. A documented REST contract is often better for independently deployed or polyglot clients. Old JavaScript assets and long-lived mobile clients can speak an older shape during rollout.",
    `\`\`\`ts
import { initTRPC, TRPCError } from "@trpc/server";
import { z } from "zod";

const t = initTRPC.context<{ userId: string | null }>().create();
export const router = t.router({
  previewName: t.procedure.input(z.object({ title: z.string().trim().min(2).max(80) }))
    .query(({ ctx, input }) => {
      if (!ctx.userId) throw new TRPCError({ code: "UNAUTHORIZED" });
      return { title: input.title };
    }),
});
export type AppRouter = typeof router;
\`\`\``,
    "Use router.createCaller in a unit test with both anonymous and authenticated context. Add an App Router fetch adapter that derives identity from the request. Import AppRouter as a type in a browser module and test a stale client against an additive response change.",
    "Describe trade-offs between inferred RPC and independently versioned clients. Explain why a server caller belongs in a test or trusted service rather than bypassing the transport's authentication in an untrusted route.",
    [
      [
        "What does tRPC infer for a TypeScript consumer?",
        "Procedure input and output contracts",
        [
          "Database ownership",
          "Cookie validity",
          "Deployment compatibility automatically",
        ],
        "Types flow from the router but do not confer access or runtime guarantees.",
      ],
      [
        "Where does trusted identity come from?",
        "Server-validated request context",
        [
          "An arbitrary input.userId",
          "A generic parameter",
          "A client-only header label",
        ],
        "Authenticated context is derived on the server.",
      ],
      [
        "What fits a polyglot public caller?",
        "A documented HTTP contract",
        [
          "A mandatory TypeScript type import",
          "A direct reducer call",
          "An internal Action identifier",
        ],
        "A documented HTTP API is usable without TypeScript tooling.",
      ],
      [
        "How do you verify input and context without HTTP?",
        "Invoke a server caller with explicit test context",
        [
          "Turn off schema validation",
          "Deploy a browser extension",
          "Use a loading boundary",
        ],
        "A server caller exercises procedure behavior under the supplied context.",
      ],
      [
        "Why preserve compatibility during deploy?",
        "Old clients can still call the new server",
        [
          "TypeScript forces all browsers to reload",
          "RPC guarantees every client upgrades",
          "Redis stops request overlap",
        ],
        "Deployments commonly overlap with cached or independently shipped clients.",
      ],
    ],
  ),
];
