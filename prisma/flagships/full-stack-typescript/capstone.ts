import { lesson } from "./material.ts";

export const capstone = [
  lesson(
    "capstone-design",
    "Capstone · StudioDesk architecture and secure core",
    420,
    "Design a multi-tenant B2B project workspace and ship its first secure, tested vertical slice.",
    [
      "Build the Next.js 16 and React 19 workspace shell",
      "Implement OIDC, scoped permissions and transactional project editing",
      "Define data, reliability and capacity budgets",
    ],
    `### Problem and deliverables

StudioDesk replaces shared spreadsheets for small agencies. An owner invites staff, editors manage projects and tasks, and viewers follow progress. Activity changes arrive live. A test-mode subscription controls limits on active projects and seats. Submit the repo, a short architecture decision log, a migration history, a threat model, test commands and a demonstration. Keep all application modules in strict TypeScript. Use SQL for schema, policies and execution plans and the normal deployment formats for infrastructure.

### Request and event architecture

Browser → Next.js shell → public cached pricing or authenticated streamed workspace
Browser form → React 19 Action → validation → domain service → tenant-scoped PostgreSQL transaction
PostgreSQL transaction → durable outbox → relay → BullMQ worker → SSE event log and optional email
Billing provider → signed Route Handler → durable inbox → worker → entitlement reconciliation

One web deploy and one worker are sufficient. Start with two agencies and three roles. Use Node.js in web and worker, local PostgreSQL and Redis in development, one migration authority, and two isolated browser tenant fixtures. Assume 100 active tenant streams and a burst of 20 writes per second for the staging drill. Use a local OIDC provider or test client configured for the project. Disable real billing in local runs.

### Milestone 1 · Build a production-shaped vertical slice

1. Bootstrap Next.js 16 App Router with React 19, strict TypeScript and Tailwind CSS v4. Create marketing and workspace route groups and async workspace params. Verify production build, semantic headings, mobile layout, keyboard focus and loading boundaries.
2. Implement public pricing with Cache Components, a tag and a published revalidation policy. Stream private workspace details under Suspense with an explicit private policy. Add public metadata and run the route with two different test sessions to detect any reuse of private content.
3. Define a starter project list with a typed DTO. Capture browser performance with a long title and a large list, and record one optimization and its trace evidence. Decide whether the compiler or smaller client component graph addresses the measured issue.

### Milestone 2 · Enforce identity and tenancy

1. Use provider-backed authorization code login and a secure server-backed session, registered redirect, state and PKCE handling through the auth library. Add owner, editor and viewer capabilities, and derive the actor from the trusted session. Record logout and revocation behavior.
2. Create tenants, memberships, projects, tasks and billing customers. Use tenant-scoped slugs and composite foreign keys. Add space for event, receipt and outbox tables. Choose Prisma 7 or Drizzle as migration owner and implement the other ORM's read projection on an isolated clone or a restricted read-only connection. Compare plans.
3. Use the non-owner app DB role and transaction-local tenant policy. Exercise unauthorized cross-tenant reads, writes and foreign-key assignments with browser and direct API tests. Check pooled connections without tenant settings and verify migration credentials never reach the app.
4. Define invitation expiry and single acceptance. Store only a digest of the invite token. Race two accept attempts and ensure they converge on one membership. Define owner departure so a workspace never loses its last owner.

### Milestone 3 · Add safe project edits

1. Put shared Zod parsing and authorization below a Next.js Server Action and an external REST Route Handler. Expose one typed RPC read as a comparison. Reject oversized input and extra ownership fields. Use stable errors with no internal stack traces.
2. Add an optimistic form that reconciles the server's canonical version. Update with a tenant, ID and expected-version condition and persist its outbox row in the same transaction. Use 412 for a stale If-Match API edit and show an actionable conflict in the UI.
3. Paginate with a tenant plus time and ID sort key. Seed skewed tenants, capture EXPLAIN ANALYZE for a read and create the matching index only after documenting the plan. Verify the query still works after a concurrent insert.

The starter repository is a topology and implementation reference. Reuse concepts selectively and assess the permission model and migration workflow before adopting code. StudioDesk's outbox, RLS policy, replay design and release rubric are part of this capstone.`,
    `\`\`\`ts
type Role = "owner" | "editor" | "viewer";
type Actor = { userId: string; tenantId: string; role: Role };
type Rename = { projectId: string; title: string; expectedVersion: number };

type RenameResult = { kind: "saved"; version: number } | { kind: "conflict" };
type AtomicRename = (tenantId: string, input: Rename) => Promise<RenameResult>;

export async function renameProject(actor: Actor | null, input: Rename, write: AtomicRename) {
  if (!actor) return { kind: "unauthenticated" } as const;
  if (actor.role === "viewer") return { kind: "forbidden" } as const;
  return write(actor.tenantId, input);
}
\`\`\``,
    "Implement AtomicRename using the conditional update and outbox exercise. Build a route returning 401 for no session, 403 for a denied capability and an appropriate hidden-resource response when an ID belongs to another tenant. Use one service for both transport entry points and prove each denies a forged form tenant. Check that the caller cannot mock actor construction through a public API. Acceptance before the next lesson: valid project CRUD, scoped reads, audited invite lifecycle, migration from an empty database, keyboard access, two-tenant API denial and deterministic conflict tests.",
    "Give a five-minute architecture tour. State the database invariant that prevents each cross-tenant write, the boundary that authenticates a request, and where a UI update becomes a committed fact. Contrast the chosen ORM and rendering approach with viable alternatives and include measurements.",
    [
      [
        "Where should a supplied project ID be scoped?",
        "In the service and database using authenticated tenant identity",
        [
          "Only in the route label",
          "In the browser's current list",
          "By a global UUID check alone",
        ],
        "Valid UUID syntax does not prove tenant membership or object ownership.",
      ],
      [
        "What should the browser do on a stale edit?",
        "Show a conflict and fetch or display canonical state",
        [
          "Silently overwrite the newest version",
          "Cache the error publicly",
          "Add a second unchecked write",
        ],
        "Version conflicts require reconciliation with canonical state rather than a lost update.",
      ],
      [
        "What protects private workspace details while pricing is reusable?",
        "A shared public pricing scope and separate request-time private content",
        [
          "A single shared authenticated page cache",
          "A public cache tagged by display name",
          "A browser-only CSS hide",
        ],
        "Public data can be shared while private rendered content remains scoped to the authenticated request.",
      ],
      [
        "Why choose one migration owner?",
        "To keep schema history and releases coherent",
        [
          "To prevent authorized reads from another ORM",
          "To disable rollback",
          "To force a single query shape in all services",
        ],
        "A single migration authority avoids competing histories for the same schema.",
      ],
      [
        "Where should a durable event be created?",
        "In the same transaction as the versioned write",
        [
          "Only after replying",
          "From an optimistic preview",
          "Before authorization",
        ],
        "Persist the outbox only as part of the successful write transaction.",
      ],
    ],
  ),
  lesson(
    "capstone-delivery",
    "Capstone · StudioDesk collaboration, billing and launch",
    480,
    "Finish StudioDesk with durable real-time updates, billing reconciliation, verification and a production release rehearsal.",
    [
      "Deliver reconnectable SSE and idempotent worker effects",
      "Verify billing and permissions under retries and partial failure",
      "Package the deployment and defend the architecture",
    ],
    `### Milestone 4 · Close the async loop

1. Relay committed outbox rows to BullMQ with stable IDs, bounded batching and retries. Validate worker input. Claim a durable receipt in the same transaction as each local effect. Simulate a crash after enqueue and another after effect commit before acknowledgment. Verify neither drops work nor duplicates business effects.
2. Add tenant-scoped SSE and a persisted event cursor with a retention window. Subscribe only after rechecking active membership, stream bounded events with heartbeats, release on abort and replay after disconnect. Handle duplicates and stale cursors by reloading a canonical snapshot. Revoke a user while connected and prove the stream closes or denies further events according to your stated bound. Use WebSocket presence as a stretch feature.
3. Add Redis cache-aside for a safe summary and an atomic mutation limit keyed by tenant and actor. Check two web replicas against one Redis limiter. Test Redis outage and document which reads can degrade and which mutations return a controlled unavailable result.

### Milestone 5 · Reconcile subscriptions

1. Use a test-mode Stripe checkout and server-owned plan identifiers. Store an authoritative mapping from customer to tenant. Signed webhooks use raw request bytes and unique event inbox receipts. Acknowledge only after persistence. Ignore unneeded event types deliberately and make bad signature, duplicate and out-of-order paths observable.
2. Use test-mode provider truth to reconcile current subscription status asynchronously. Enforce feature and quota entitlement inside the tenant service. Make one active-project limit race reproducible by coordinating two writers. Verify an old event cannot re-enable cancelled entitlements.
3. Add a background reconcile command for missed events. Decide what delayed billing means for the customer's current access and how events are audited without storing PII unnecessarily.

### Milestone 6 · Verify, release and recover

Build non-root multi-stage Docker images for web and worker. Add health, readiness and worker drain. Run lint, strict typecheck, Vitest, database integration and Playwright in CI. Run the versioned migration once, deploy by image digest, execute the smoke suite, and rehearse an image rollback with the expanded schema. Propagate OpenTelemetry context through HTTP, PostgreSQL and BullMQ with bounded labels. Define and measure the staging targets: p95 project reads under 300 ms at 20 writes per second, 100 active streams without unbounded per-client memory, and p95 queue wait under 10 seconds. Treat those as student acceptance targets for the test environment and describe its hardware and dataset. Simulate losing Redis, a database restart and a collector outage separately.

### Automated verification rubric · 100 points

- Functionality and accessibility, 20. Playwright covers sign-in, switching tenants, editing, keyboard flow and viewer state with distinct storage contexts and live status announcements.
- Security and isolation, 25. Vitest exercises role, schema, cursor and signature decisions. PostgreSQL integration tests prove RLS for the app role and cross-tenant FK rejection. E2E and API tests verify forged IDs, stale sessions, invite reuse and tenant switching.
- Delivery and concurrency, 25. Show exactly one local effect for duplicate events, successful replay after interruption, a stale edit conflict, a rejected oversubscription race and an entitlement reconciliation with shuffled events.
- Performance and observability, 15. Record a plan comparison, load timings with concurrency and dataset described, one trace from route to worker, no identity-bearing metric labels and explicit behavior on slow or unhealthy dependencies.
- Reproducibility and recovery, 15. Start from an empty database, exercise the CI gates, record image digests and demonstrate deployment, migration and rollback in staging. A cross-tenant disclosure, an unsigned billing write or a duplicated business effect fails the security gate regardless of total score.

### Extensions

Implement WebSocket presence as a bounded ephemeral feature with explicit Origin and membership checks. Try timeboxed per-tenant API keys for a CLI, a searchable audit export, scheduled reconciliation and a synthetic browser SLO. Compare Read Committed plus locks with Serializable retries for quota invariants. Keep a separate load test baseline before each extension.

The video demonstrates a full-stack TypeScript vertical slice. Use app setup, persistence and deployment chapters for comparison, and build StudioDesk's remaining systems from the milestones and earlier labs.`,
    `\`\`\`ts
type WorkspaceEvent = { sequence: number; projectId: string; version: number };
type CursorResult = { kind: "apply"; next: number } | { kind: "ignore" } | { kind: "resync" };

export function advanceCursor(
  last: number, event: WorkspaceEvent,
): CursorResult {
  if (!Number.isSafeInteger(event.sequence) || event.sequence < 1) return { kind: "resync" };
  if (event.sequence <= last) return { kind: "ignore" };
  if (event.sequence !== last + 1) return { kind: "resync" };
  return { kind: "apply", next: event.sequence };
}
\`\`\``,
    "This reducer assumes a contiguous feed scoped to one tenant and started from a verified snapshot cursor. If using globally sparse event IDs, replace adjacency checks with a server-provided prior cursor or explicit gap marker. Validate event shape, scope subscriptions on the server and test out-of-order, duplicate and retention-expired sequences. In Playwright, use two browser contexts to mutate and observe, disconnect the observer between updates, and verify it reaches canonical state after reconnecting. Submit release evidence, a five-minute incident walkthrough and the completed rubric.",
    "Defend three decisions in a 30-minute systems interview: why a durable outbox with idempotent workers, why SSE before WebSockets and why a single database migration owner. Trace one concurrent edit, one cancellation event and a tenant revocation across every boundary. Explain the first change you would make after measuring a throughput bottleneck and what evidence would falsify it.",
    [
      [
        "What preserves billing truth when events arrive out of order?",
        "Reconcile the verified customer against canonical provider state",
        [
          "Apply the latest received body blindly",
          "Trust checkout browser state",
          "Use the longest subscription ID",
        ],
        "A reconciliation read or ordering invariant resolves delivery ordering without trusting arrival order.",
      ],
      [
        "What should happen when SSE replay retention is exceeded?",
        "Reload an authorized snapshot and establish a fresh cursor",
        [
          "Ignore all future changes",
          "Replay another tenant's log",
          "Increase the client's role",
        ],
        "A canonical snapshot provides a consistent restart point when old events are no longer retained.",
      ],
      [
        "Can a repeated job duplicate a correlated local effect?",
        "The durable receipt must prevent it in the same transaction",
        [
          "Queue retries make duplication impossible",
          "A random job ID prevents it",
          "Cache eviction guarantees idempotency",
        ],
        "A unique durable receipt guards effects across retries and crashes.",
      ],
      [
        "Which result is required before a rolling deploy?",
        "New and prior images work with the expanded schema",
        [
          "Production accepts unsigned test events",
          "Only one browser path has been tested",
          "All old schema fields are dropped first",
        ],
        "Backward-compatible migration allows a rolling deploy and subsequent image rollback.",
      ],
      [
        "Which evidence validates tenant isolation?",
        "Real app-role database tests plus unauthorized API and browser cases",
        [
          "A hidden edit button alone",
          "A screenshot of the owner view",
          "A simulated test with no memberships",
        ],
        "Combine storage-level enforcement and adversarial user flows to verify isolation.",
      ],
    ],
  ),
];
