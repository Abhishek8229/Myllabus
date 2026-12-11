import { lesson } from "./material.ts";

export const securityAndScale = [
  lesson(
    "oauth-session",
    "OAuth 2.0, OpenID Connect and session security",
    85,
    "Integrate a TypeScript auth provider adapter and select an appropriate session model.",
    [
      "Trace an authorization-code flow with PKCE",
      "Explain cookie sessions, JWT validation and revocation",
    ],
    "Browser → login redirect → identity provider → callback → code exchange → validated identity → app session. OAuth delegates access. OIDC adds identity through an ID token. Use an established TypeScript auth library with Authorization Code and PKCE, callback state and OIDC nonce handling appropriate to the flow, and an explicitly registered redirect URI. Let the library validate issuer, audience and signature from trusted configuration. Use a Secure, HttpOnly session cookie with an appropriate SameSite policy, CSRF protections and expiry. Rotate the session on login or privilege changes. A signature on a JWT does not imply instant revocation or confidentiality.",
    `\`\`\`ts
type Session = { user: { id: string }; expiresAt: Date };

export async function requireActor(
  loadSession: () => Promise<Session | null>,
  now = new Date(),
): Promise<{ userId: string } | null> {
  const session = await loadSession();
  return session && session.expiresAt > now ? { userId: session.user.id } : null;
}
\`\`\``,
    "Connect loadSession to your auth library's server session lookup. Map the provider adapter's expiry shape and configure one OIDC provider in a local test tenant. Test login, logout, expiry, session rotation, redirect behavior and server-side denial. Use synthetic sessions in automated tests and a provider sandbox for the integration rehearsal. Add explicit CSRF coverage for cookie-authenticated custom mutations.",
    "Compare server-backed sessions with self-contained access tokens. Discuss data ownership, token audience, expiration, refresh rotation and how quickly a revoked user must lose access.",
    [
      [
        "What does OIDC add to OAuth?",
        "An identity layer",
        [
          "Shared cache invalidation",
          "A database lock",
          "A replacement for TLS",
        ],
        "OIDC adds authentication and verified identity claims to OAuth.",
      ],
      [
        "What helps bind an intercepted code to its original transaction?",
        "PKCE verifier",
        [
          "A public theme cookie",
          "A JWT role string alone",
          "A CSS media query",
        ],
        "PKCE requires proof of possession of the corresponding verifier during the code exchange.",
      ],
      [
        "Which cookie attribute prevents JavaScript from reading the cookie?",
        "HttpOnly",
        ["SameSite", "Path", "Max-Age"],
        "HttpOnly prevents access through browser JavaScript cookie APIs.",
      ],
      [
        "Does a signed JWT guarantee immediate revocation?",
        "No, use suitable expiration and revocation design",
        [
          "Yes, every relying party is notified",
          "Yes, if JSON is minified",
          "Only in a browser tab",
        ],
        "A self-contained token can remain usable until expiry unless a revocation mechanism is checked.",
      ],
      [
        "What verifies the callback identity claims?",
        "A trusted OIDC library configured for issuer and audience",
        [
          "A client-supplied email alone",
          "A URL fragment parsed as trusted JSON",
          "An unsigned cookie",
        ],
        "Verify claims and signature through the configured trusted provider integration.",
      ],
    ],
  ),
  lesson(
    "tenant-rls",
    "RBAC, multi-tenant isolation and PostgreSQL RLS",
    100,
    "Enforce membership roles at the service layer and tenant isolation again in PostgreSQL.",
    [
      "Apply least privilege to app roles and database roles",
      "Verify RLS with a pooled non-owner connection",
    ],
    "Resolve tenant membership using the server session. Role gives a capability within that membership, so an editor in A does not become an editor in B. Scope each read and write to the authenticated tenant, including background jobs, cache keys and stream audiences. A PostgreSQL app role should own no tenant tables and lack BYPASSRLS. Enable row security. Use USING for visibility and WITH CHECK for inserted or updated rows. If policy reads a transaction-local tenant setting, fail closed when it is unset, and run all scoped statements on the same transaction connection. FORCE ROW LEVEL SECURITY can subject the owner to RLS but does not remove BYPASSRLS.",
    `\`\`\`ts
import type { PoolClient } from "pg";

export async function setTenantScope(tx: PoolClient, tenantId: string) {
  await tx.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
}

type Role = "owner" | "editor" | "viewer";
export function mayEdit(role: Role): boolean {
  return role === "owner" || role === "editor";
}
\`\`\``,
    "Begin a transaction on the app-role connection. Establish actual membership before setting scope. In the tenant policy compare tenant_id to NULLIF(current_setting('app.tenant_id', true), '') cast to UUID using both USING and WITH CHECK. Then test reads, updates and inserts as viewers and editors from two tenants. Prove a following transaction on the same pooled connection fails closed unless initialized. The video's SaaS routing is illustrative; plain PostgreSQL owns the RLS controls in this course.",
    "Explain how authorization differs between URL routing, service policy and database RLS. Draw the failure path when a handler forgets a tenant predicate or a table owner runs an app query.",
    [
      [
        "Where is an editor role valid?",
        "Within the matching tenant membership",
        [
          "In every tenant for that user",
          "Wherever the cookie was created",
          "On all foreign keys",
        ],
        "Scoped RBAC ties capability to a tenant membership.",
      ],
      [
        "Which role should serve regular tenant queries?",
        "A non-owner without BYPASSRLS",
        [
          "A migration superuser",
          "A role with BYPASSRLS",
          "An unvalidated tenant name as role",
        ],
        "A least-privilege application role should be subject to row policies.",
      ],
      [
        "What does WITH CHECK govern?",
        "Whether newly inserted or updated rows satisfy the policy",
        [
          "Which region resolves DNS",
          "Whether an old row appears in SELECT only",
          "Whether Prisma runs generation",
        ],
        "WITH CHECK constrains the new row state of inserts and updates.",
      ],
      [
        "Why set tenant context inside the transaction?",
        "To prevent pooled sessions from leaking tenant state",
        [
          "To attach it to every process globally",
          "To authorize by URL only",
          "To make RLS optional",
        ],
        "Transaction-local settings are scoped to the transaction using the pooled connection.",
      ],
      [
        "Who can still bypass forced owner RLS?",
        "A role with BYPASSRLS or a superuser",
        [
          "Every editor",
          "Any anonymous user",
          "A role limited to SELECT on a public view only",
        ],
        "FORCE ROW LEVEL SECURITY does not subject superusers or BYPASSRLS roles to policies.",
      ],
    ],
  ),
  lesson(
    "redis",
    "Redis cache-aside and distributed rate limiting",
    70,
    "Introduce Redis without moving durable authorization or billing state out of PostgreSQL.",
    [
      "Design tenant-aware cache keys and TTLs",
      "Implement a rate limit and an explicit outage policy",
    ],
    "Authorize before lookup → tenant-scoped cache read → on miss fetch PostgreSQL → fill with TTL and jitter. Include representation and permission scope when they affect reuse, or cache only safe derived data. Invalidate after commit and consider stale fill races with versioned keys or another bounded consistency policy. Use an atomic limiter across replicas. Fixed windows are simple but permit edge bursts, sliding windows smooth the boundary and token buckets support controlled burst. Return a 429 and Retry-After when denied. Define whether a Redis outage permits degraded reads or denies protected operations.",
    `\`\`\`ts
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

const limiter = new Ratelimit({ redis: Redis.fromEnv(), limiter: Ratelimit.slidingWindow(30, "1 m") });

export async function limitMutation(tenant: string, user: string): Promise<Response | null> {
  const state = await limiter.limit(JSON.stringify(["write", tenant, user]));
  if (state.success) return null;
  const delay = Math.max(1, Math.ceil((state.reset - Date.now()) / 1_000));
  return new Response(null, { status: 429, headers: { "Retry-After": String(delay) } });
}
\`\`\``,
    "Use a local Redis-compatible implementation for development or the reference client's sandbox for the exact adapter example. Run load from two processes and verify both share one limit. Add cache-aside for a tenant-scoped summary after authorization and test revocation, TTL expiration and concurrent fill. Choose and test distinct failure policies for ordinary cache reads and sensitive writes.",
    "Compare a rate limiter and a concurrency limiter. Explain what happens to a hot key during expiry and which feature needs to fail closed when Redis is unavailable.",
    [
      [
        "Where belongs the permission check?",
        "Before returning cached tenant data",
        [
          "Only on a database miss",
          "In the TTL field",
          "Only at browser login",
        ],
        "A cache hit cannot bypass current authorization.",
      ],
      [
        "What does 429 communicate?",
        "The request exceeded a rate limit",
        [
          "The tenant is unknown",
          "A Postgres migration succeeded",
          "A valid token was refreshed",
        ],
        "A 429 indicates rate limiting and can carry Retry-After.",
      ],
      [
        "What must a shared limiter do atomically?",
        "Account for requests from all replicas",
        [
          "Write the browser layout",
          "Change OAuth providers",
          "Run the SQL migration",
        ],
        "Shared atomic accounting prevents replicas from granting independent copies of a quota.",
      ],
      [
        "What's a disadvantage of a fixed window?",
        "Bursts can straddle its boundary",
        [
          "It cannot count requests",
          "It depends on browser paint",
          "It always blocks the first request",
        ],
        "A fixed-window counter can allow near-double bursts around reset.",
      ],
      [
        "Why include scope in cache keys?",
        "It partitions data by the audience allowed to reuse it",
        [
          "It replaces authorization",
          "It proves identity",
          "It allows public caching of secrets",
        ],
        "Cache keys must represent every dimension affecting safe reuse.",
      ],
    ],
  ),
];
