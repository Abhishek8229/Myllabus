import { lesson } from "./material.ts";

export const asyncSystems = [
  lesson(
    "realtime",
    "Server-Sent Events, WebSockets and reconnects",
    85,
    "Stream project changes and reason about authenticated replay, cleanup and transport choice.",
    [
      "Implement a typed SSE frame and reconnect protocol",
      "Contrast SSE with WebSockets for duplex features",
    ],
    "Database commit → outbox → event relay → authorized subscriber → client reconciles canonical state. SSE fits server-to-browser notifications with ordinary HTTP mutations in the other direction. WebSockets suit sustained duplex interaction, but add connection ownership, reconnect and backpressure concerns. Establish identity at subscribe time and re-check revocations on long-lived subscriptions. Use an event cursor scoped to an authorized tenant, send heartbeats when idle, clean up on abort, and close slow consumers when buffers exceed limits. Redis Pub/Sub can relay live hints but cannot replay a gap; use a durable event table or stream for replay.",
    `\`\`\`ts
type ProjectChanged = { sequence: number; projectId: string; version: number };

export function encodeEvent(event: ProjectChanged): Uint8Array {
  if (!Number.isSafeInteger(event.sequence) || event.sequence < 1) {
    throw new RangeError("Invalid event sequence");
  }
  return new TextEncoder().encode(
    "id: " + event.sequence + "\\n" +
    "event: project.changed\\n" +
    ["data", JSON.stringify(event)].join(": ") + "\\n\\n",
  );
}
\`\`\``,
    "Enqueue frames in a ReadableStream returned by a Route Handler with text/event-stream, no-store and an ingress that does not buffer. Send heartbeat comments, remove the listener when the request aborts and set a bounded queue. Simulate disconnect, replay from Last-Event-ID, duplicate frames, revoked membership and an expired retention cursor that triggers a full resync. For WebSockets, sketch a separate long-lived service that validates Origin and authorizes each subscription and message.",
    "Compare SSE, WebSockets and polling for alerts and collaborative presence. Explain how to detect gaps without relying on arrival order and what happens when a client reconnects to a different replica.",
    [
      [
        "Which transport fits one-way browser notifications with HTTP writes?",
        "SSE",
        [
          "An FTP upload",
          "A periodic database migration",
          "A database connection exposed directly",
        ],
        "SSE delivers server events over HTTP and can pair with independent mutation requests.",
      ],
      [
        "What lets a subscriber replay a missed gap?",
        "A durable event log and a scoped cursor",
        [
          "Redis Pub/Sub alone",
          "An unbounded in-memory array per web replica",
          "A cache tag only",
        ],
        "An event log and cursor let reconnects retrieve missed events.",
      ],
      [
        "What should happen on client disconnect?",
        "Release the subscription, timers and buffers",
        [
          "Retain timers until process exit",
          "Keep publishing to a dead socket",
          "Disable all other connections",
        ],
        "Disconnect cleanup releases resources the connection no longer needs.",
      ],
      [
        "What justifies WebSockets over SSE?",
        "Frequent bidirectional messages on a live connection",
        ["A marketing page", "A nightly file export", "Needed SEO metadata"],
        "WebSockets support persistent duplex traffic such as presence updates.",
      ],
      [
        "What should happen for a cursor outside replay retention?",
        "Trigger authorized snapshot resync",
        [
          "Invent events for missing IDs",
          "Forever drop new events",
          "Trust a cursor for another tenant",
        ],
        "A bounded replay buffer needs an explicit full-resync path.",
      ],
    ],
  ),
  lesson(
    "jobs",
    "BullMQ jobs, idempotency and worker failure recovery",
    75,
    "Implement a typed producer and design consumers for at-least-once execution and finite retries.",
    [
      "Use stable job identifiers and bounded retries",
      "Design idempotent effects and operational recovery",
    ],
    "PostgreSQL transaction → outbox → relay → BullMQ on Redis → Node worker → durable effect. Marking an outbox row relayed after enqueue leaves a possible repeated publish if the relay crashes in between. Stable job IDs help suppress duplicates while the job exists, but a durable effect still needs a unique event key or provider idempotency key. Bound retry count, use backoff and classify permanent failures. Keep worker concurrency aligned with dependency and pool capacity. Separate application caches from queue storage policies. Drain workers on shutdown and alert on queue age and exhausted attempts.",
    `\`\`\`ts
import { Queue } from "bullmq";

type Delivery = { outboxId: string };
export function makeQueue(connection: { host: string; port: number }) {
  return new Queue<Delivery>("workspace-events", { connection });
}
export function enqueue(queue: Queue<Delivery>, outboxId: string) {
  return queue.add("deliver", { outboxId }, {
    jobId: "outbox-" + outboxId,
    attempts: 5,
    backoff: { type: "exponential", delay: 1_000 },
    removeOnComplete: { age: 86_400, count: 10_000 },
    removeOnFail: { age: 604_800, count: 10_000 },
  });
}
\`\`\``,
    "Run with disposable Redis and generate UUID outbox IDs from stored rows. Add a worker that validates job data, resolves the event by ID and uses a unique receipt in the same database transaction as its local effect. Disrupt the worker once after committing the effect but before acknowledgment. Assert restart repeats the attempt without repeating the effect. Add finite retries for transient errors and a replay operation for failed jobs.",
    "Distinguish exactly-once business effects from delivery. Discuss when backoff protects a dependency, how to measure queue health and why increasing worker concurrency may make lag worse.",
    [
      [
        "Can a worker see the same event twice?",
        "Yes, design for at-least-once delivery",
        [
          "No, job IDs guarantee exactly-once effects",
          "No, Redis stores a unique connection",
          "Only if TypeScript is disabled",
        ],
        "Workers can retry or redeliver after a crash or missing acknowledgment.",
      ],
      [
        "What prevents repeated local side effects?",
        "A durable idempotency record in the effect transaction",
        ["An in-memory flag only", "A spinner", "Removing the job immediately"],
        "A unique durable receipt can guard the effect across retries and restarts.",
      ],
      [
        "Which should retry?",
        "A transient connection failure under a bounded policy",
        [
          "Every malformed job forever",
          "A known permanent input error",
          "A missing required field indefinitely",
        ],
        "Transient failures can benefit from bounded retries and backoff.",
      ],
      [
        "What should be monitored for delayed processing?",
        "Age of the oldest waiting work and failed attempts",
        [
          "The number of TS types",
          "Browser CSS bundle size only",
          "The process ID format",
        ],
        "Queue age and failed attempts reflect latency and recovery demand.",
      ],
      [
        "Why bound completed and failed job retention?",
        "Retained jobs consume Redis memory",
        [
          "It proves database ownership",
          "It replaces the audit log",
          "It disables backoff",
        ],
        "Retention bounds keep queue metadata from accumulating indefinitely.",
      ],
    ],
  ),
  lesson(
    "webhooks",
    "Signed webhooks and subscription reconciliation",
    75,
    "Accept signed billing events, deduplicate delivery and reconcile provider truth asynchronously.",
    [
      "Verify original request bytes before parsing",
      "Handle duplicates and out-of-order subscription updates",
    ],
    "Provider → bounded raw request body → signature and freshness validation → unique durable inbox → acknowledge → worker → subscription reconciliation. Verify the original bytes before parsing JSON. Do not use an unsigned redirect as payment proof. Key inbox receipts by provider event ID and map customer to tenant through a verified stored relationship. Providers may resend and reorder events. Let the worker reconcile the canonical subscription state, or enforce a provider-specific ordering invariant. Acknowledge after persistence and isolate side effects from the HTTP response.",
    `\`\`\`ts
import type Stripe from "stripe";

export function verifyEvent(
  stripe: Stripe, raw: Buffer, signature: string | null, secret: string,
): Stripe.Event | null {
  if (!signature) return null;
  try {
    return stripe.webhooks.constructEvent(raw, signature, secret);
  } catch {
    return null;
  }
}
\`\`\``,
    "Use the Node.js runtime. Bound the incoming request body, read its exact bytes and pass them to verifyEvent with the endpoint secret from environment configuration. Use the official SDK's test signing helpers for fixtures. Assert bad signatures produce no inbox row, two concurrent valid deliveries produce one row, and reordering events leaves entitlements aligned with authoritative provider state. Scope test accounts and never log raw webhook secrets or full payment payloads.",
    "Why acknowledge after durable receipt but before a potentially slow provider read? Compare webhook events as commands versus hints that trigger reconciliation. Explain how a worker can recover when the provider lookup temporarily fails.",
    [
      [
        "What data should be passed to signature verification?",
        "The original request bytes",
        [
          "JSON re-serialized after parsing",
          "Only the customer ID",
          "A client redirect query",
        ],
        "Signature checking requires the original payload representation.",
      ],
      [
        "When can the handler safely acknowledge an accepted event?",
        "After durable receipt is successful",
        [
          "Before validating the signature",
          "After redirecting a client",
          "After changing browser state",
        ],
        "Durable receipt protects the event if the worker or web process stops after acknowledgment.",
      ],
      [
        "Which identifier deduplicates delivery?",
        "The provider and its stable event ID",
        [
          "The arrival timestamp alone",
          "A random per-request string",
          "The event type alone",
        ],
        "A durable unique provider-event key handles duplicate delivery.",
      ],
      [
        "What is appropriate for out-of-order subscription updates?",
        "Reconcile against provider truth or use explicit ordering",
        [
          "Apply arrival order blindly",
          "Ignore every cancellation",
          "Trust payment redirects",
        ],
        "Delivery order can differ from state transition order.",
      ],
      [
        "How should a customer be mapped to a tenant?",
        "Via a verified persisted billing relationship",
        [
          "From an unchecked query parameter",
          "Through React state only",
          "By a guess from the customer name",
        ],
        "Billing actions must use the known authoritative tenant mapping.",
      ],
    ],
  ),
];
