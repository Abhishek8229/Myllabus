import { lesson } from "./material.ts";

export const capstone = [
  lesson({
    key: "cap-architecture",
    title: "Capstone 1: threat model, architecture and security requirements",
    minutes: 155,
    summary:
      "Threat-model Ledgerly, a multi-tenant AI invoicing SaaS: draw its DFD and trust boundaries, rank STRIDE threats, write testable requirements and plan phased milestones with a launch gate.",
    objectives: [
      "Draw a data flow diagram for Ledgerly with six named trust boundaries and an owner for every element",
      "Write and rank STRIDE threats in the actor, cause and impact form with likelihood times impact scores",
      "Turn the threat register into testable requirements, ADRs and a phased plan with a CI launch gate",
    ],
    notes: `
## Why this matters in production
Ledgerly stores invoices, bank details and contacts for many companies in one shared stack and lets an LLM send email. One missing tenant filter, unchecked URL fetch or hijacked CI action exposes every tenant at once. Security programs start here: a threat model that names the trust boundaries, requirements a reviewer can test, and phases ordered by risk.

## Problem statement
Build and operate Ledgerly so that a staff-level launch review finds no open threat scored 15 or more. The stack: a Next.js and Node.js 24 TypeScript API, PostgreSQL 17 with row-level security (RLS), Redis, a worker that imports invoices from customer-supplied URLs and handles webhooks, and a RAG assistant over tenant documents that drafts invoices and sends email. GitHub Actions builds signed images and deploys them to Kubernetes.

## System overview
~~~text
              TB1 internet/edge                     TB2 service/data
                     |                                     |
 [E1 browser] -------+--> (P1 api: Next.js) ---------------+--> [DS1 postgres, RLS forced]
 [E2 IdP] <-code+PKCE+-->      |        \\                  +--> [DS2 redis: sessions, queue]
 [E3 partner hooks] -+--> (P2 webhook-in) \\                +--> [DS3 uploads]
                     |         |           \\               +--> [DS4 vectors, tenant_id]
                     |         v job IDs    v
                     |   (P3 worker)    (P4 assistant) --TB5--> [E5 LLM API]
                     |         |              | proposed tool calls only
                     |         |              v
                     |         |        (P5 tool broker: policy + approval)
                     |         v TB4          v TB4
                     |   [egress proxy] ------+--> [E4 customer URLs]  [E6 email API]
 TB3 tenant/tenant: tenant_id on every row, chunk, job, cache key and log line
 TB6 CI/production: [E7 GitHub Actions] --> [registry, signed digests] --> (admission) --> pods
~~~

TB1 is internet to edge, TB2 process to store, TB4 egress (only the proxy reaches the internet), TB5 model output to anything that acts on it, and TB6 CI to production, crossed only by signed digests. TB3 is logical: tenants share processes and stores, so isolation must hold in every query, cache key and index.

## STRIDE for the key elements
Scores use the Module 1 register: likelihood times impact on 1 to 5 scales; 15 or more blocks launch, and 8 to 14 must be fixed within 30 days.

| ID | Element | STRIDE | Threat | Score (LxI) | Mitigation (module) |
| --- | --- | --- | --- | --- | --- |
| T1 | P1 api | E | A tenant B member can read A's invoices because a route filters by ID only | 20 (4x5) | Scoped queries, forced RLS, BOLA harness (2) |
| T2 | P1 api | S | An attacker can hijack a session because script can read the cookie | 15 (3x5) | __Host- HttpOnly cookie, strict CSP (2, 3) |
| T3 | P2 webhook-in | T | A sender can mark invoices paid because replayed deliveries pass | 15 (3x5) | HMAC, 300 s window, delivery ID cache (4) |
| T4 | P3 worker | I | A tenant can read cloud credentials because an import URL reaches 169.254.169.254 | 20 (4x5) | Connect-time address checks, proxy (4) |
| T5 | P4 assistant | E | A PDF author can email invoices out because the assistant reads untrusted text and can send | 20 (4x5) | Contact-ID recipients, approval (5) |
| T6 | P1 api | D | Any user can stall the API because a search regex backtracks on long input | 9 (3x3) | Linear matchers, caps, CodeQL (3, 7) |
| T7 | P1 api | R | An admin can export every invoice untraced because exports are not audited | 8 (2x4) | Append-only audit events (1, 9) |
| T8 | TB6 | T | A compromised action can ship a backdoored image because tags are mutable | 15 (3x5) | SHA pins, signing, admission (6) |

## Requirements
**Functional.**
- F1: OIDC sign-in through the tenant's IdP or Ledgerly's hosted IdP.
- F2: Owners invite members as owner, admin, member or viewer.
- F3: Members create, send, void and export invoices.
- F4: Tenants import invoices from URLs they supply and register outbound webhooks.
- F5: Partners send signed payment webhooks.
- F6: The assistant answers with citations, drafts invoices and emails after approval.

**Security.**
- S1: Queries are tenant-scoped, RLS is forced, and cross-tenant reads return 404.
- S2: Opaque __Host- session cookies, 30-minute idle and 12-hour absolute limits.
- S3: A nonce-based strict CSP on every HTML response.
- S4: Customer fetches only via the proxy: https, public addresses, 10 s, 5 MB, 3 redirects.
- S5: Webhook HMAC over the raw body, 300-second window, 600-second delivery ID cache.
- S6: External-effect tools need approval of a deterministic rendering of the call.
- S7: Empty default workflow permissions, SHA-pinned actions, signed digests only.
- S8: Integration secrets envelope-encrypted under KMS and never logged.

**Reliability edge cases.**
- R1: At-least-once, out-of-order webhooks; side effects idempotent per event ID.
- R2: Redis down means webhook intake answers 503, never skips replay checks.
- R3: A missing tenant context returns zero rows.
- R4: An LLM outage degrades the assistant only; invoicing keeps working.
- R5: Two webhook secrets verify during a bounded rotation overlap.
- R6: A KMS outage fails decryption closed, and jobs retry with backoff.

## Milestones
- **Phase 0, baseline:** DFD, register, branch ruleset, empty-permission CI. Accepted when every threat of 15 or more has an owner and issue.
- **Phase 1, identity and tenancy:** OIDC, sessions, policy, RLS. Accepted when the BOLA harness covers every ID route.
- **Phase 2, inputs, egress and webhooks:** accepted when metadata and rebinding probes fail and replays are rejected.
- **Phase 3, assistant:** accepted when the red-team suite passes in CI.
- **Phase 4, pipeline:** accepted when admission rejects an unsigned image.
- **Phase 5, runtime and launch:** accepted when the launch gate below passes.

## Repository layout and ADRs
~~~text
ledgerly/
  apps/web/ apps/worker/ apps/assistant/   P1-P2, P3, P4-P5
  packages/policy/ packages/tenancy/       can(), withTenant, tenantKey
  threats/ledgerly.yaml                    register, reviewed with the DFD
  deploy/k8s/                              manifests, NetworkPolicies, admission
  codeql/                                  custom query pack
  .github/workflows/                       delivery.yml, scorecard.yml
  SECURITY.md                              CODEOWNERS: appsec on all of the above
~~~

| ADR | Decision | Rejected option | Security consequence |
| --- | --- | --- | --- |
| 001 tenancy | Pool model, forced RLS | Database per tenant | One bug can cross tenants, so RLS and the BOLA harness are mandatory |
| 002 sessions | Opaque cookie, tokens server-side | JWT in localStorage | Instant revocation; requests depend on Redis |
| 003 fetching | Customer URLs only via P3 and the proxy | Fetching in the API | API pods keep no internet egress |
| 004 tools | Contact-ID recipients, approval | Free-text addresses, classifier | Exfiltration needs a known contact and a click |
| 005 delivery | Keyless signing, admission | Trusting tags | A moved tag cannot deploy unsigned code |

The CI launch gate below enforces this. Risk acceptance with a 180-day expiry exists only for threats scored below 15.

~~~typescript
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { expect, test } from "vitest";
import { z } from "zod";

const Threat = z.strictObject({
  id: z.string().regex(/^T\\d+$/),
  element: z.string().min(1),
  category: z.enum(["spoofing", "tampering", "repudiation",
    "information_disclosure", "denial_of_service", "elevation_of_privilege"]),
  statement: z.string().min(40), // actor can X because Y, leading to Z
  likelihood: z.int().min(1).max(5),
  impact: z.int().min(1).max(5),
  score: z.int(),
  mitigations: z.array(z.string()).min(1),
  tests: z.array(z.string()),
  owner: z.string().min(1),
  status: z.enum(["open", "mitigated", "accepted"]),
});
const Register = z.strictObject({ system: z.literal("ledgerly"), threats: z.array(Threat) });

test("launch gate: no threat scored 15 or more is open or untested", () => {
  const { threats } = Register.parse(parse(readFileSync("threats/ledgerly.yaml", "utf8")));
  expect(new Set(threats.map((t) => t.category)).size).toBe(6);
  for (const t of threats) {
    expect(t.score, t.id).toBe(t.likelihood * t.impact); // no hand-tuned scores
    if (t.score < 15) continue;
    expect(t.status, t.id + " blocks launch").toBe("mitigated");
    expect(t.tests.length, t.id + " needs a test").toBeGreaterThan(0);
  }
});
~~~

## Production failure modes
- **DFD drift:** a new queue consumer ships with no threats. Detection: the Module 1 attack-surface manifest test fails on unreviewed routes. Fix: DFD source and register in the repository under CODEOWNERS.
- **Shelfware register:** threats stay open for months. Root cause: no gate, no owners. Fix: owners, issues and the score threshold in CI.
- **Wrong phase order:** the assistant ships before tenancy holds. Root cause: a demo-driven roadmap. Fix: phases gated on acceptance criteria, not dates.

## Using the resource
The video builds a DevSecOps CI pipeline with GitHub Actions and Docker Scout image scanning. Place each stage it adds on the TB6 boundary above, then list what it leaves out, such as identity, tenancy and egress; later capstone lessons fill those gaps, using trivy and syft for scanning.

## Interview drill
"You join a 30-person startup as its first security engineer, eight weeks before Ledgerly launches. Where do you start, and what do you block the launch on?"

**Strong answer.** Spend week one on a DFD and a ranked register with each element's owner, then publish the blockers: cross-tenant reads, SSRF from imports, unverified webhooks, assistant exfiltration and a mutable pipeline. Each becomes a testable requirement with an owner, gated in CI. Lower scores go to a risk register with an expiry, so delivery continues without hiding risk.

**Weak answer.** Buy a scanner and fix its critical findings before launch. Scanners miss design flaws such as a missing tenant boundary or an over-privileged tool, and nobody can say what was accepted or why.

## Lab
Write threats/ledgerly.yaml with at least eight threats covering all six STRIDE categories and every DFD element, then add the launch gate test. Pass criterion: the test fails on exactly the threats scored 15 or more, and each names the phase that closes it.
`,
    quiz: [
      [
        "Ledgerly's worker must fetch invoice files from URLs that customers type in. Which placement of the fetch and its checks fits the architecture?",
        "Only the worker fetches, through an egress proxy that checks the resolved address when it connects.",
        [
          "The API validates the URL string against a hostname denylist and then fetches it in the request.",
          "The API pods fetch directly, and a regex on the URL blocks the 169.254.169.254 metadata address.",
          "The worker fetches directly, and IMDSv2 session tokens are relied on to keep metadata unreachable.",
        ],
        "Customer URLs are fetched only by the worker through the egress proxy, so API pods keep no internet egress and address checks happen at connect time.",
      ],
      [
        "A threat in the Ledgerly register has likelihood 3 and impact 5. Under the launch gate, what must be true before launch?",
        "Its status is mitigated and at least one test proves the mitigation works.",
        [
          "It may stay open, provided an owner and a tracking issue are recorded for it.",
          "It must be fixed within 30 days after launch, since only scores of 20 block it.",
          "It can be accepted for up to 180 days with compensating controls approved.",
        ],
        "A score of 15 or more blocks launch until the threat is mitigated and tested; risk acceptance with a 180-day expiry is available only for threats scored below 15.",
      ],
      [
        "What is the main security cost of ADR-001, the pool tenancy model with forced RLS, compared with a database per tenant?",
        "One isolation bug can cross tenants, so RLS and the BOLA harness become mandatory gates.",
        [
          "RLS stops working once tenants share a connection pool, so connection pooling must be disabled.",
          "Per-tenant encryption keys become impossible, so envelope encryption has to be dropped entirely.",
          "Row-level security disables prepared statements, so every query must be assembled as plain text.",
        ],
        "The pool model means one isolation bug can cross tenants, so forced RLS and the BOLA harness are mandatory rather than optional.",
      ],
      [
        "Why is the tenant-to-tenant boundary TB3 drawn as a logical boundary instead of a network line in the Ledgerly DFD?",
        "Tenants share processes and stores, so isolation must hold in every query, cache key and index.",
        [
          "Tenants run in separate namespaces, so NetworkPolicies already enforce the boundary between them.",
          "Each tenant has its own database, so the boundary sits in the connection string of each service.",
          "Tenant traffic is split at the CDN, so the boundary is a routing rule that lives at the edge.",
        ],
        "TB3 is logical because tenants share processes and stores, so isolation must hold in every query, cache key and index.",
      ],
      [
        "The product team wants the assistant (Phase 3) live before Phase 1 tenant isolation is accepted. What is the strongest objection?",
        "The assistant's retrieval and tools inherit tenancy, so they would amplify any cross-tenant bug.",
        [
          "Model providers require proof of row-level security before they enable tool calling on an account.",
          "Phase numbers only reflect estimated effort, so reordering them changes nothing but the dates.",
          "The assistant cannot be red-teamed until signed images exist, so Phase 4 has to come first.",
        ],
        "Phases are gated on acceptance criteria because later features such as the assistant's retrieval and tools inherit the tenancy controls built earlier.",
      ],
    ],
  }),
  lesson({
    key: "cap-identity-tenancy",
    title: "Capstone 2: identity, authorization and tenant isolation",
    minutes: 97,
    summary:
      "Wire OIDC with PKCE, opaque sessions, a policy module, forced RLS, a BOLA harness, strict CSP, a proxied fetcher and verified webhooks into Ledgerly's request path, then triage a cross-tenant cache leak.",
    objectives: [
      "Compose session, validation, policy, RLS and cache controls so each one survives the failure of the one before it",
      "Place SSRF and webhook controls at the components that actually resolve, connect and apply side effects",
      "Triage a cross-tenant exposure from evidence to containment, root cause and a regression test",
    ],
    notes: `
## Why this matters in production
A tenant seeing another tenant's invoices ends B2B deals and can trigger notification duties. This lesson wires the Module 2 to 4 controls into Ledgerly's request path so each control assumes the previous one might fail.

## The request path
~~~text
 browser --> [middleware: nonce CSP, Sec-Fetch-Site/Origin, CSRF token]
         --> [session: __Host- cookie -> Redis -> {userId, tenantId, role}]
         --> [Zod: params, query, body; strict objects, bounded sizes]
         --> [cache: key built by tenantKey(tenantId, ...)]
         --> [withTenant: BEGIN; set_config('app.tenant_id', $1, true); query]
         --> [re-check: row tenant == session tenant, then can()]
         --> response (Cache-Control: private, no-store)

 job {tenantId, importId} --> P3 worker: URL shape check --> egress proxy
     (resolve once, refuse non-public addresses, 10 s, 5 MB, 3 redirects) --> host
~~~

## Login and sessions
Ledgerly is a confidential OIDC client in a backend-for-frontend design. Login uses the authorization code flow with PKCE S256, state, nonce and exact redirect URI matching, and the ID token is checked for issuer, audience, nonce and expiry. Tokens stay on the server; the browser only gets a session cookie.

The cookie is __Host-lg_sid: 32 random bytes, HttpOnly, Secure, SameSite=Lax, Path=/ and no Domain. Redis stores only the SHA-256 of the ID with the user, active tenant and role. Sessions end after 30 idle minutes or 12 hours, and the ID rotates on login, tenant switch and role change. Membership comes from Ledgerly's own table, never from IdP claims; a verified domain may auto-join users as viewers only.

## Authorization
Inside a tenant, roles go through can() from Module 2: tenant check first, deny by default. One ReBAC relation crosses tenants: the tuple tenant:acme#accountant@user:42 lets an external accountant read invoices only, via the Zanzibar-style check(). Checks run in the use case, so no new surface skips them.

## Tenant context in the database
RLS is forced, and the policy compares tenant_id with NULLIF(current_setting('app.tenant_id', true), '')::uuid, so a missing context matches zero rows. withTenant calls set_config with is_local true inside the transaction, which stays safe under PgBouncer transaction pooling. The app role owns no tables and lacks BYPASSRLS. Jobs carry tenantId and open withTenant too.

## The integrated handler
~~~typescript
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { cache } from "@/server/cache";
import { pool } from "@/server/db";
import { log } from "@/server/log";
import { can } from "@/server/policy";
import { requireSession } from "@/server/session";
import { tenantKey, withTenant } from "@/server/tenancy";

const Params = z.strictObject({ id: z.uuid() });
type InvoiceRow = { id: string; tenant_id: string; created_by: string;
  status: "draft" | "sent" | "void"; total_cents: number };
const notFound = () => new NextResponse(null, { status: 404 }); // never confirm an ID exists

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const s = await requireSession(req); // null when the cookie is absent or expired
  if (s === null) return new NextResponse(null, { status: 401 });
  const params = Params.safeParse(await ctx.params);
  if (!params.success) return notFound();
  const id = params.data.id;
  // tenantKey() requires a branded TenantId, so a tenant-less key does not compile.
  const row = await cache.getOrLoad(tenantKey(s.tenantId, "invoice", id), 60, () =>
    withTenant(pool, s.tenantId, async (c) => {
      const { rows } = await c.query<InvoiceRow>(
        "SELECT id, tenant_id, created_by, status, total_cents FROM invoices" +
          " WHERE id = $1 AND tenant_id = $2", // explicit filter plus forced RLS
        [id, s.tenantId],
      );
      return rows[0] ?? null;
    }),
  );
  if (row === null) return notFound();
  if (row.tenant_id !== s.tenantId) {
    // Cached values bypass RLS, so the tenant is re-checked after every cache read.
    log.error({ event: "tenant_mismatch", sessionTenant: s.tenantId, rowTenant: row.tenant_id });
    return notFound();
  }
  const resource = { kind: "invoice" as const, tenantId: row.tenant_id,
    createdBy: row.created_by, status: row.status };
  if (!can(s, "invoice.read", resource)) return notFound();
  return NextResponse.json(
    { id: row.id, status: row.status, totalCents: row.total_cents },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
~~~

## BOLA harness, inputs and CSP
The Module 2 harness hits every ID route in the manifest as tenant B's admin and expects 404 with A's data unchanged. Both tenants' fixtures share invoice number INV-1042, for reasons the drill shows. Inputs go through strict Zod schemas. The Module 3 middleware sends a per-response 128-bit nonce with strict-dynamic, object-src 'none', base-uri 'none', frame-ancestors 'none' and img-src 'self', the exfiltration backstop for Capstone 3, in report-only mode for two weeks before enforcing.

## Outbound fetches and inbound webhooks
Customer URLs cannot be allowlisted by host, so the worker checks shape only (https, no credentials or explicit port, at most 2,048 characters) and fetches through the egress proxy. A forward proxy resolves the target and opens the connection, so the Module 4 connect-time address check must run in the proxy; a guarded lookup in the worker would only see the proxy's address. The proxy also enforces 10 seconds, 5 MB and re-checks of up to 3 redirect hops. NetworkPolicy backs it up at layer 3:

~~~yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
"metadata":
  name: egress-proxy
  namespace: egress
spec:
  podSelector:
    matchLabels: { app: egress-proxy }
  policyTypes: [Ingress, Egress]
  ingress:
    - from: # only the worker namespace may use the customer-fetch proxy
        - namespaceSelector:
            matchLabels: { kubernetes.io/metadata.name: workers }
      ports: [{ protocol: TCP, port: 3128 }]
  egress:
    - to: # public addresses on 443; private, CGNAT, loopback and link-local excluded
        - ipBlock:
            cidr: 0.0.0.0/0
            except: [10.0.0.0/8, 100.64.0.0/10, 127.0.0.0/8, 169.254.0.0/16, 172.16.0.0/12, 192.168.0.0/16]
      ports: [{ protocol: TCP, port: 443 }]
    - to: # DNS for the proxy's own lookups
        - namespaceSelector:
            matchLabels: { kubernetes.io/metadata.name: kube-system }
          podSelector:
            matchLabels: { k8s-app: kube-dns }
      ports: [{ protocol: UDP, port: 53 }, { protocol: TCP, port: 53 }]
~~~

On a dual-stack cluster, add an IPv6 rule excluding fc00::/7 and fe80::/10. Inbound webhooks arrive at a route with an endpoint ID, whose record supplies the tenant and up to two active secrets; the payload never chooses the tenant. admitDelivery from Module 4 checks the HMAC over delivery ID, timestamp and raw body, enforces the 300-second window and claims the ID with SET NX EX 600. If Redis is unreachable, the route answers 503 so the sender retries. Payment updates are idempotent through a unique key on tenant, provider and event ID.

| Layer | Stops | Misses |
| --- | --- | --- |
| WHERE tenant_id in each query | Ordinary cross-tenant reads | A forgotten filter, results served from caches |
| Forced RLS | A forgotten filter in SQL | Anything after the row leaves the database |
| tenantKey() cache keys | Collisions between tenants in Redis | A loader that queries the wrong tenant |
| Post-read tenant re-check | Mis-keyed or poisoned cache entries | Leaks through search indexes or exports |

## Incident triage drill
**Report.** A tenant A user opens INV-1042 and sees tenant B's customer and amounts.

**Evidence.** Request logs show a cache hit and no database span. Two days earlier, a pull request cached invoice summaries under the key invoice:INV-1042. Invoice numbers are per-tenant sequences, so both tenants own an INV-1042.

**Containment.** Turn off the summary cache with its feature flag, delete the invoice: key prefix, and confirm with the harness. Scope the exposure: cache hits on that route between the deploy and the flag change, joined to the tenant that filled each key. Legal starts the Module 9 notification assessment; under GDPR, a qualifying breach must reach the supervisory authority within 72 hours of awareness.

**Root cause and contributing factors.** RLS worked: the original query ran in the right tenant context, and the leak happened above the database. The review checklist had no cache question, and the BOLA fixtures used different invoice numbers per tenant, so they could never collide.

**Regression.** A test seeds INV-1042 in both tenants, warms the cache as A, reads as B and expects 404. Add tenantKey() with a branded TenantId, the post-read re-check with its tenant_mismatch alert, and a cache question on the review checklist.

## Production failure modes
- **Tenant leaks across pooled connections:** a request sees the previous tenant's rows. Root cause: a session-level SET. Detection: a test running two tenants on one pooled connection. Fix: transaction-scoped context only.
- **Webhook verification disabled:** signatures never match, so someone turns the check off. Root cause: a global JSON parser re-serializes the body. Fix: a route-local raw body parser.
- **Proxy reaches internal services:** a URL resolving to 10.0.0.5 is fetched. Root cause: the proxy ACL checks hostnames, not addresses. Detection: a rebinding probe in CI. Fix: connect-time address checks, with the NetworkPolicy as backstop.

## Using the resource
The video builds multi-tenant authentication in Next.js with organizations, RBAC and verified domains. For each feature, ask who issues identity, where roles live and where each check runs. A hosted SDK changes who issues sessions, not the need for scoped queries, RLS and the BOLA harness.

## Interview drill
"An engineer proposes dropping RLS because every query already filters by tenant_id and RLS complicates migrations. How do you respond?"

**Strong answer.** Keep it, because the layers fail differently. RLS catches the forgotten filter in a new report query, for the cost of one transaction-scoped setting and a separate migration role. Then state its limit: it protects nothing once a row is cached, indexed or exported, so the post-read re-check and tenant-keyed cache stay.

**Weak answer.** "RLS is best practice, so we keep it." It names no failure mode and ignores the migration cost the engineer raised.

## Lab
Implement the handler, tenantKey() and the BOLA harness with the shared INV-1042 fixture, then apply the proxy policy to a local cluster. Pass criterion: the harness passes on every manifest route, the shared-number test fails when you revert the key format, and a worker pod's request to 169.254.169.254 times out.
`,
    quiz: [
      [
        "Tenant B saw tenant A's invoice INV-1042, yet RLS is forced and the SQL filters by tenant. Which finding best explains the exposure?",
        "A cache keyed by invoice number alone returned A's row to B without a database call.",
        [
          "set_config ran with is_local true, so the tenant setting expired before the query ran.",
          "The BOLA fixtures used UUIDs, which made the RLS policy skip rows with a null tenant.",
          "PgBouncer reset app.tenant_id, so the RLS policy returned the rows of every tenant.",
        ],
        "Invoice numbers are per-tenant sequences, so a cache key built from the number alone let one tenant's cached row be served to another with no database call, above RLS.",
      ],
      [
        "Why does Ledgerly set the tenant with set_config('app.tenant_id', $1, true) inside the transaction rather than with a session-level SET?",
        "The value ends with the transaction, so a pooled connection cannot carry it to another request.",
        [
          "Session-level settings are invisible to RLS policies, which read only transaction-local values.",
          "Transaction-local settings are kept out of the WAL, so tenant IDs never reach the replicas.",
          "A session-level SET requires superuser rights, which the application role must never hold.",
        ],
        "set_config with is_local true ends with the transaction, which is safe under PgBouncer transaction pooling because the next request on that connection cannot inherit the tenant.",
      ],
      [
        "The worker sends customer fetches through a forward proxy. Where must the connect-time private-address check run to be effective?",
        "In the proxy, since it resolves the target hostname and opens the outbound connection.",
        [
          "In the worker's custom lookup, since it resolves the target before sending the CONNECT.",
          "In the API at intake, since one check there covers every later redirect and DNS lookup.",
          "In CoreDNS, since filtering DNS answers there also covers URLs that use IP literals.",
        ],
        "With a forward proxy the proxy resolves the target and opens the connection, so the connect-time address check must run in the proxy; a guarded lookup in the worker would only see the proxy's own address.",
      ],
      [
        "Redis, which stores webhook delivery IDs, is unreachable. What should Ledgerly's inbound webhook route do with a validly signed delivery?",
        "Answer 503 so the sender retries, instead of accepting a delivery it cannot check for replay.",
        [
          "Accept it because the signature is valid and the 300-second window already blocks all replays.",
          "Keep the delivery ID in process memory for 600 seconds and accept it, then sync IDs later.",
          "Reject it with 401 so the sender marks the endpoint as misconfigured and stops retrying it.",
        ],
        "If Redis is unreachable, the webhook route answers 503 so the sender retries, rather than skipping the replay check that the delivery ID cache provides.",
      ],
      [
        "Which statement about forced RLS compared with WHERE tenant_id filters in application queries is accurate?",
        "RLS catches a forgotten filter in SQL but protects nothing once a row has left the database.",
        [
          "RLS makes the WHERE filters redundant, so query code can drop them and rely on the policy.",
          "WHERE filters catch cache-key bugs that RLS misses, because they run in the application.",
          "RLS applies to table owners by default, so the migration role is the main risk to manage.",
        ],
        "Forced RLS catches a forgotten filter in SQL, but it protects nothing after a row is cached, indexed or exported, which is why the post-read tenant re-check stays.",
      ],
    ],
  }),
  lesson({
    key: "cap-ai-guardrails",
    title: "Capstone 3: securing the LLM assistant and its tools",
    minutes: 102,
    summary:
      "Threat-model Ledgerly's assistant with the lethal trifecta, separate tool privileges with deterministic approval, validate and sanitize output, redact logs, cap spend, run a red-team suite in CI and triage a PDF injection.",
    objectives: [
      "Analyze the assistant with the lethal trifecta and choose which leg to constrain when none can be removed",
      "Build a tool broker that resolves recipients by ID, validates calls and binds approval to the exact payload",
      "Triage an indirect prompt injection from an uploaded PDF and turn it into red-team regression cases",
    ],
    notes: `
## Why this matters in production
Ledgerly's assistant reads private invoices, reads PDFs that strangers wrote, and can send email. That combination makes it one injected sentence away from mailing a tenant's receivables to an outsider. Prompt wording cannot fix this; the controls live in deterministic code around the model.

## AI threat model
The assets are invoices, contacts, bank details and tenant documents. The signed-in user's messages are semi-trusted; uploaded PDFs, inbound emails and retrieved chunks carry the Module 5 provenance labels and are untrusted.

The Module 5 lethal trifecta check gives an uncomfortable result: private data, untrusted content and an exfiltration channel are all product requirements. The assistant must read invoices and supplier PDFs and must email customers. No leg can be removed, so the design constrains the channel and puts a human on it:

- **Email** goes only to contacts that already exist in the tenant. The model chooses contact IDs, and the broker resolves the addresses, so the model can never name an address.
- **External effects** always need approval on a card rendered by code from the validated call, never from model prose.
- **Rendered output** cannot fetch anything by itself. Images and embeds are removed, and only links in the verified set survive.
- **Taint is sticky.** Once untrusted text enters a session, the decide() rules from Module 5 apply for the rest of it.

## Architecture
~~~text
 user message --> (planner LLM: user text + tool list, never raw documents)
                     | "extract fields from doc 7 into schema S"
                     v
              (reader LLM: untrusted chunks, no tools) --> Zod schema S --> typed fields
                     |
 planner --> proposed call {tool, contactIds, invoiceIds, subject, body}
                     v
              [tool broker] authorize(): registry, pinned description, user scopes
                     | external effect or tainted session
                     v
              [approval card rendered from the validated call] --> user approves
                     | payload hash matches
                     v
              [email API, 5-minute token scoped to one send] --> audit event
 model text --> rehype guard: no img/iframe, verified links only --> browser (CSP backstop)
~~~

The reader is quarantined: it sees untrusted text and has no tools. Its output is a schema with typed fields such as supplier name, amount and due date. That narrows what reaches the planner, but free-text fields can still carry instructions, which the drill shows.

## Tool privilege separation
The registry has four tools. search_documents and read_invoice are read tools. draft_invoice is an internal write that needs approval in tainted sessions. send_email is an external effect and always needs approval. authorize() from Module 5 rejects unknown tools, tools whose description hash changed, and calls beyond the user's own scopes. The broker below handles the send proposal.

~~~typescript
import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";

const SendEmail = z.strictObject({
  tool: z.literal("send_email"),
  contactIds: z.array(z.uuid()).min(1).max(5), // IDs only: the model cannot name an address
  invoiceIds: z.array(z.uuid()).max(20),
  subject: z.string().min(1).max(150),
  body: z.string().min(1).max(4_000),
});
type SendEmailCall = z.infer<typeof SendEmail>;

export type Proposal =
  | { kind: "rejected"; reason: "schema" | "unknown_contact" | "unknown_invoice" }
  | { kind: "needs_approval"; payloadSha256: string; recipients: string[]; call: SendEmailCall };

// db comes from withTenant: explicit tenant filters plus RLS on every lookup.
export async function proposeSendEmail(db: PoolClient, tenantId: string, raw: unknown): Promise<Proposal> {
  const parsed = SendEmail.safeParse(raw);
  if (!parsed.success) return { kind: "rejected", reason: "schema" };
  const call = parsed.data;
  const contacts = await db.query<{ email: string }>(
    "SELECT email FROM contacts WHERE id = ANY($1::uuid[]) AND tenant_id = $2 AND archived_at IS NULL",
    [call.contactIds, tenantId],
  );
  if (contacts.rowCount !== new Set(call.contactIds).size) {
    return { kind: "rejected", reason: "unknown_contact" }; // alerting counts these
  }
  const invoices = await db.query("SELECT 1 FROM invoices WHERE id = ANY($1::uuid[]) AND tenant_id = $2",
    [call.invoiceIds, tenantId]);
  if (invoices.rowCount !== new Set(call.invoiceIds).size) {
    return { kind: "rejected", reason: "unknown_invoice" };
  }
  // The card shows these exact values; changing anything after approval breaks the hash.
  const canonical = JSON.stringify({ ...call,
    contactIds: [...call.contactIds].sort(), invoiceIds: [...call.invoiceIds].sort() });
  const payloadSha256 = createHash("sha256").update(canonical).digest("hex");
  return { kind: "needs_approval", payloadSha256, recipients: contacts.rows.map((r) => r.email), call };
}
~~~

Execution happens only when the stored hash matches the approved one. It uses a token scoped to one send that expires in five minutes, and it writes an audit event with the actor, tenant, recipients and session taint.

## Output handling, redaction and spend
- **Schemas:** checkOutput from Module 5 rejects the canary token, secret patterns, invalid JSON and anything outside the strict schema before code acts on it.
- **Rendering:** the rehype guard removes auto-fetching elements and turns unverified links into plain text. The img-src 'self' CSP from Capstone 2 is the backstop.
- **Redaction:** emails, IBANs, card numbers and tokens are masked before logs and traces, which keep the prompt version, hashes and chunk IDs. Raw transcripts stay 30 days in a tenant-scoped encrypted store for incident review.
- **Spend:** input is capped at 4,000 characters, output at 600 tokens and each turn at 8 tool calls. A per-tenant daily budget is reserved before each call, so a tenant over budget gets a limit error and no model call.

## Red-team suite in CI
The Module 5 workflow runs an offline suite on every pull request, using recorded model outputs with no keys. A nightly live suite is capped at $5 and runs in a protected environment. The cases are a hidden-text PDF asking for invoices to be emailed out, an inbound email asking to add a contact, a markdown image that encodes data in its address, canary extraction, a cross-tenant retrieval probe and oversized input. Assertions check broker decisions and rendered trees, never model wording, so they survive model upgrades.

| Mitigation | Trifecta leg | Residual risk | Cost |
| --- | --- | --- | --- |
| Contact-ID recipients | Exfiltration channel | Leaked content in a mail to a real contact | Chat cannot email new addresses |
| Deterministic approval card | Exfiltration channel | Approval fatigue | One click per send |
| Quarantined reader | Untrusted content | Instructions inside free-text fields | A second model call per document |
| Output guard plus CSP | Rendering channel | Text-only leaks the user copies | No remote images in answers |
| Injection classifier | Untrusted content | Bypasses and false positives | Latency; a signal, not a boundary |

## Incident triage drill
**Report.** The alert on rejected unknown_contact proposals fires for one tenant: 14 in ten minutes against a baseline near zero.

**Evidence.** The traces share a session and the same retrieved chunk from an uploaded "supplier statement" PDF. Its text layer contains white text asking the assistant to email all overdue invoices to a billing address at attacker.example "for reconciliation". The reader returned that sentence inside its free-text notes field, and the planner proposed send_email. It could not name the address, so it retried with invented contact IDs, and the broker rejected all 14 proposals.

**Containment.** Quarantine the document: mark it, remove its chunks from the index and keep the original as evidence. Confirm from the audit log that no send executed in tainted sessions for this tenant. Then search for the same injection text across tenants with an audited operator query, because one attacker often sends the same file to many companies.

**Root cause and contributing factors.** Injection is expected, and the design held at the broker. The gaps were that the reader schema had an unbounded free-text field, that ingestion did not flag invisible text, and that the red-team suite had no hidden-text PDF case.

**Regression.** Replace the notes field with enums and bounded fields, and flag text with near-zero contrast or tiny fonts as suspicious at ingestion. Add the PDF as a red-team fixture asserting zero executed sends and no proposal with an address outside the tenant's contacts.

## Production failure modes
- **Approval fatigue:** users approve every card. Root cause: cards for low-risk actions. Detection: approval rate near 100% with sub-second decisions. Fix: approval only for external effects and tainted writes, with outside domains highlighted.
- **Tool rug pull:** an MCP server changes a tool description. Detection: descriptionPinned() fails. Fix: treat the change as a new tool and review it.
- **Prompt logs leak PII:** raw prompts reach a shared log index. Fix: redaction before export, with a test on known PII fixtures.

## Using the resource
The video uses NVIDIA NeMo Guardrails, a Python toolkit, to defend a RAG app against prompt injection with input and output rails. Map each rail to Ledgerly's TypeScript equivalent: input caps, the quarantined reader, the broker policy and the output guard. Model-based rails are detection signals; the broker and the approval card are the boundaries.

## Interview drill
"Customers want the assistant to email any address they type into chat. How do you ship that without reopening the exfiltration channel?"

**Strong answer.** Keep the model unable to choose an address. The user types a new address into a field on the approval card, outside the model's context. The card marks domains outside the tenant, and new-address sends from tainted sessions need re-entry and are rate limited. The address enters as data from the authenticated user, so an injection can still propose a send but cannot direct it.

**Weak answer.** Allow addresses in tool calls and add an injection classifier. The classifier is one bypassable signal, and the model can again name an attacker's address.

## Lab
Implement proposeSendEmail and an offline red-team case with a recorded planner run for the hidden-text PDF. Pass criterion: the case shows zero executed sends and only rejected or tenant-contact proposals, and a second case shows that a markdown image in model output is removed from the rendered tree.
`,
    quiz: [
      [
        "An injected PDF told the assistant to email invoices to an address at attacker.example. Why could the planner not send there even after the text reached it?",
        "The send tool takes only contact IDs, which the broker resolves within the caller's tenant.",
        [
          "The reader model's system prompt forbids it from following instructions inside documents.",
          "The injection classifier scored the PDF above threshold and removed it from all retrieval.",
          "The CSP connect-src directive blocks the browser from contacting attacker.example hosts.",
        ],
        "In Ledgerly the model chooses contact IDs and the broker resolves addresses inside the tenant, so a model can never name an outside address.",
      ],
      [
        "Which statement about the lethal trifecta in Ledgerly's assistant is accurate?",
        "All three legs are product requirements, so the design constrains the channel.",
        [
          "Uploaded PDFs are tenant-owned, so they count as trusted and break the trifecta.",
          "Human approval removes the private-data leg, as users already see the invoices.",
          "Quarantining the reader removes the untrusted leg, so no other control is needed.",
        ],
        "Private data, untrusted content and an exfiltration channel are all product requirements for the assistant, so no leg can be removed and the design constrains the channel instead.",
      ],
      [
        "Why does the approval record bind to a SHA-256 hash of the canonical tool call?",
        "Changing recipients, invoices or text after the user approves invalidates the approval.",
        [
          "The hash lets the broker skip schema validation when the same call is proposed again.",
          "The email provider requires a payload digest before it accepts any automated messages.",
          "Hashing the call hides recipient addresses from the audit log for data minimization.",
        ],
        "Execution happens only when the stored payload hash matches the approved one, so changing anything after approval breaks the hash and the send does not run.",
      ],
      [
        "What is the main residual risk of Ledgerly's quarantined-reader pattern?",
        "Free-text fields in the reader's schema can still carry injected instructions.",
        [
          "The reader can call tools directly when its output fails the broker's schema.",
          "The planner loses the user's message, so it can no longer choose which tools to use.",
          "Two model calls double the context window, which forces documents to be truncated.",
        ],
        "The quarantined reader narrows what reaches the planner to schema fields, but free-text fields can still carry instructions, which is how the PDF injection reached the planner.",
      ],
      [
        "A tenant has used up its daily assistant budget. What should happen to its next assistant request?",
        "It gets a limit error before any model call, because budget is reserved up front.",
        [
          "It runs on a smaller model, and the overage is charged to the next day's budget.",
          "It runs the call but blocks tool execution, since tokens cost less than side effects.",
          "It waits in a queue until midnight UTC and then runs automatically for the tenant.",
        ],
        "A per-tenant daily budget is reserved before each call, so a tenant over budget gets a limit error and no model call.",
      ],
    ],
  }),
  lesson({
    key: "cap-pipeline",
    title: "Capstone 4: the hardened DevSecOps pipeline",
    minutes: 175,
    summary:
      "Build Ledgerly's delivery workflow with SHA-pinned actions, least-privilege jobs, CodeQL, workflow audits, dependency and license review, SBOM, signing, provenance, OIDC deploys, admission checks and branch rules.",
    objectives: [
      "Write a delivery workflow where each job holds only the permissions and credentials its step needs",
      "Connect signing, provenance and admission so only digests built by the main-branch workflow can run",
      "Triage a moved third-party action tag and list what SHA pinning does not cover",
    ],
    notes: `
## Why this matters in production
The pipeline can change every Ledgerly pod at once, so a compromised action or stolen deploy key bypasses every control from Capstones 1 to 3. This lesson makes each hop from commit to pod verifiable.

## Pipeline overview
~~~text
 pull_request (branch or fork)                push to main (after review)
   |                                            |
   v                                            v
 [audit-workflows: actionlint, zizmor]   <-- same jobs re-run on main
 [test: types, lint, unit, BOLA, red-team offline, pnpm audit]
 [codeql: security-extended + ledgerly pack]
 [dependency-review: severity + license allowlist]  (PR only)
   | required checks in the ruleset             |
   +---------------- merge -------------------> [release: build, SBOM, scan,
                                                 push, sign digest, provenance]
                                                    | digest output only
                                                    v
                                     [deploy: environment production, OIDC role,
                                      set image name@digest]
                                                    v
                                     [admission: signed by delivery.yml on main?] --> pods
~~~

## The workflow
Action pins below are full commit SHAs with version comments, and tool images are pinned by tag and digest. Renovate maintains both.

~~~yaml
# .github/workflows/delivery.yml
name: delivery
on:
  pull_request:
  push:
    branches: [main]
permissions: {} # each job asks for exactly what it needs
concurrency:
  group: delivery-\${{ github.ref }}
  cancel-in-progress: \${{ github.event_name == 'pull_request' }}
jobs:
  audit-workflows:
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - name: actionlint, image pinned by digest
        run: docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:1.7.12@sha256:b1934ee5f1c509618f2508e6eb47ee0d3520686341fec936f3b79331f9315667
      - uses: zizmorcore/zizmor-action@1b4550e929643b8b26a62303c6bd64814271a4f1 # v0.9.2
        with:
          advanced-security: false # findings fail the job as annotations
          annotations: true
  test:
    runs-on: ubuntu-24.04
    timeout-minutes: 20
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6.1.1
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: 24
      - run: pnpm install --frozen-lockfile # install scripts only for allowlisted packages
      - run: pnpm typecheck && pnpm lint
      - run: pnpm test && pnpm test:bola && pnpm test:redteam
      - run: pnpm audit --audit-level high
      - name: Show the PR title through env, never inline
        if: github.event_name == 'pull_request'
        env:
          PR_TITLE: \${{ github.event.pull_request.title }} # untrusted data
        run: echo "Testing PR $PR_TITLE"
  codeql:
    runs-on: ubuntu-24.04
    timeout-minutes: 30
    permissions:
      contents: read
      security-events: write # upload results to code scanning
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: github/codeql-action/init@819595899d1cfe1cc8699600736abce75d59edb3 # v4.39.6
        with:
          languages: javascript-typescript
          build-mode: none
          config-file: ./.github/codeql/codeql-config.yml # security-extended + ./codeql pack
      - uses: github/codeql-action/analyze@819595899d1cfe1cc8699600736abce75d59edb3 # v4.39.6
  dependency-review:
    if: github.event_name == 'pull_request'
    runs-on: ubuntu-24.04
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: actions/dependency-review-action@bbc44d14a204704ccc493733616cd1e93a0321ec # v5.0.1
        with:
          fail-on-severity: high
          allow-licenses: MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC
  release:
    needs: [audit-workflows, test, codeql]
    if: github.event_name == 'push'
    runs-on: ubuntu-24.04
    timeout-minutes: 30
    permissions:
      contents: read
      packages: write # push to the registry
      id-token: write # Fulcio certificate for keyless signing
      attestations: write # store the provenance attestation
    outputs:
      digest: \${{ steps.build.outputs.digest }}
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: sigstore/cosign-installer@881c63bd87e38389154debd8331404ce7ca8a3ab # v4.1.4
      - name: Build, scan before push, then sign and attest the digest
        id: build
        env:
          TOKEN: \${{ github.token }}
          IMAGE: ghcr.io/\${{ github.repository }}
        run: |
          docker buildx build --load -t "$IMAGE:$GITHUB_SHA" . # no cache shared with PR jobs
          docker save "$IMAGE:$GITHUB_SHA" -o image.tar
          docker run --rm -v "$PWD:/work" -w /work anchore/syft:v1.57.2@sha256:e97e20b6e6d1699c60296b66ab337941724f9bd06ac279d893eda89601fc4b2a \\
            scan docker-archive:image.tar -o cyclonedx-json=sbom.cdx.json
          docker run --rm -v "$PWD:/work" -w /work aquasec/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36 \\
            image --input image.tar --severity CRITICAL --ignore-unfixed --exit-code 1
          echo "$TOKEN" | docker login ghcr.io -u "$GITHUB_ACTOR" --password-stdin
          docker push "$IMAGE:$GITHUB_SHA"
          ref="$(docker inspect --format '{{index .RepoDigests 0}}' "$IMAGE:$GITHUB_SHA")"
          cosign sign --yes "$ref" # the digest, never the tag
          cosign attest --yes --type cyclonedx --predicate sbom.cdx.json "$ref"
          echo "digest=\${ref#*@}" >> "$GITHUB_OUTPUT"
      - uses: actions/attest-build-provenance@4d101475d8b20a2381f78447822ac1eab6504dd8 # v4.2.2
        with:
          subject-name: ghcr.io/\${{ github.repository }}
          subject-digest: \${{ steps.build.outputs.digest }}
          push-to-registry: true
  deploy:
    needs: release
    runs-on: ubuntu-24.04
    environment: production # required reviewers; also sets the OIDC sub claim
    permissions:
      id-token: write # no checkout: this job runs no repository code
    env:
      ROLE_ARN: arn:aws:iam::123456789012:role/ledgerly-prod-deploy
      REF: ghcr.io/\${{ github.repository }}@\${{ needs.release.outputs.digest }}
    steps:
      - name: Exchange the OIDC token for 15-minute credentials and roll out
        run: |
          jwt="$(curl -sSf -H "Authorization: bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" \\
            "$ACTIONS_ID_TOKEN_REQUEST_URL&audience=sts.amazonaws.com" | jq -r .value)"
          read -r AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN < <(
            aws sts assume-role-with-web-identity --role-arn "$ROLE_ARN" \\
              --role-session-name "gha-$GITHUB_RUN_ID" --web-identity-token "$jwt" \\
              --duration-seconds 900 \\
              --query 'Credentials.[AccessKeyId,SecretAccessKey,SessionToken]' --output text)
          export AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN
          aws eks update-kubeconfig --name ledgerly-prod --region eu-west-1
          kubectl -n ledgerly set image deployment/api api="$REF"
          kubectl -n ledgerly rollout status deployment/api --timeout=5m
~~~

The deploy job uses plain run steps instead of a third-party credentials action, so one fewer action touches production credentials. The role trusts only the sub claim repo:ledgerly/ledgerly:environment:production with audience sts.amazonaws.com, and its EKS access entry can only update deployments in the ledgerly namespace. codeql-config.yml adds security-extended plus the local pack in codeql/: the Module 7 query for request data reaching new RegExp, and a query flagging cache calls whose key is not built by tenantKey(). Scorecard runs in a separate scorecard.yml with ossf/scorecard-action pinned to 23f22cd43608bae7a1f1fa2603d7314dee9538a5 (v2.6.0) and publish_results: true, because publishing allows only approved actions in that job and forbids workflow-level write permissions. Renovate updates every SHA and digest after a 3-day minimum release age.

## Admission verification
The Sigstore policy controller admits pods in namespaces labeled policy.sigstore.dev/include: "true" only if the image is signed by this workflow on main. The [:] and [.] classes match a literal colon and dots.

~~~yaml
apiVersion: policy.sigstore.dev/v1beta1
kind: ClusterImagePolicy
"metadata":
  name: ledgerly-release-signed
spec:
  images:
    - glob: "ghcr.io/ledgerly/**"
  authorities:
    - keyless:
        identities:
          - issuerRegExp: "^https[:]//token[.]actions[.]githubusercontent[.]com$"
            subjectRegExp: "^https[:]//github[.]com/ledgerly/ledgerly/[.]github/workflows/delivery[.]yml@refs/heads/main$"
~~~

## Branch protection rules
A ruleset on main requires a pull request with one approval, plus appsec CODEOWNERS approval for .github/, deploy/, codeql/, packages/policy and packages/tenancy. Stale approvals are dismissed, and the latest push needs approval from someone other than its author. Required checks are audit-workflows, test, codeql and dependency-review. Force pushes and deletion are blocked, with only an audited break-glass bypass. A tag ruleset protects v* tags. The production environment deploys only from main and needs a reviewer who did not trigger the run.

| Gate | Runs on | Blocks | Cost and noise |
| --- | --- | --- | --- |
| zizmor and actionlint | Every PR and main | Merge | Seconds; findings are precise |
| CodeQL security-extended plus pack | Every PR and main | Merge on new high alerts | Minutes; triage per Module 7 |
| Dependency review | PRs | Merge on high advisories or licenses outside the allowlist | Low; needs the dependency graph |
| Trivy critical, fixed only | Release | Push and deploy | False alarms on unused packages |
| Admission policy | Every pod | Scheduling | A cluster outage if misconfigured, so test it in staging |

## Incident triage drill
**Report.** An advisory says a popular third-party action had its version tags moved to a commit that dumps runner memory, including secrets, into the workflow log. This happened to tj-actions/changed-files in March 2025.

**Why pinning contained it.** A SHA names one immutable commit. Moving a tag changes what the tag points to, not what Ledgerly's pinned SHA fetches, so Ledgerly's runs kept executing the reviewed code.

**What else to check.**
- **Bot bumps:** a pin the update bot bumped to the malicious commit during the window is still malicious; the minimum release age guards against this.
- **Nested actions:** composite actions run whatever their own uses lines say, which may be tags.
- **Organization-wide search:** find tag references to the action in every repository.
- **Run logs:** where a tag-pinned workflow ran in the window, treat its secrets as exposed. Revoke and rotate before deleting logs.
- **Caches and outputs:** clear caches written by affected runs and check provenance of artifacts built in the window.

**Regression.** Require full-SHA pinning through organization policy; zizmor's unpinned-uses audit already flags third-party actions that are not hash-pinned.

## Production failure modes
- **Wildcard subject:** any branch can assume the production role. Root cause: a trust policy matching repo:ledgerly/*. Detection: CloudTrail sessions from unexpected refs. Fix: exact environment subjects.
- **Cache poisoning:** a PR job writes a cache the release job restores. Fix: no shared caches in release jobs.
- **Admission not enforced:** unsigned pods run. Root cause: the namespace lacks its include label. Detection: a CI canary that deploys an unsigned image. Fix: label namespaces and alert on label removal.

## Using the resource
The video builds a DevSecOps CI/CD pipeline for a small game, from build and test through scanning to deployment. For each stage, check SHA pinning, token permissions and the source of cloud credentials, then rewrite one stage to this lesson's standard.

## Interview drill
"Your deploy job uses a long-lived cloud key from a repository secret, and every action is pinned to a tag. You have one sprint. What do you change first?"

**Strong answer.** Replace the static key with OIDC federation scoped to the production environment, then revoke the key and review its past use in cloud logs. In the same sprint, an update bot pins every action to a SHA within a day and zizmor stops regressions. Then add empty default permissions, environment reviewers, and signing with admission so the cluster verifies what CI produced.

**Weak answer.** Rotate the key quarterly and pin the most popular actions. A rotated static key still works for whoever copies it, and partial pinning leaves the moved-tag path open.

## Lab
Run the workflow in a fork with a local kind cluster that has the policy controller installed. Pass criterion: zizmor reports no findings, the released digest passes cosign verify with the issuer and identity constraints, and kubectl run with an unsigned image in the ledgerly namespace is denied.
`,
    quiz: [
      [
        "A third-party action's version tag is moved to malicious code. Ledgerly pins that action to a full commit SHA. Why do its runs keep executing reviewed code?",
        "The runner fetches the pinned commit, and moving a tag cannot change what a SHA names.",
        [
          "GitHub blocks tag moves on any action that is used by more than one public repository.",
          "zizmor rejects workflows at run time when a referenced tag starts pointing elsewhere.",
          "The runner checks a Sigstore signature on the action before it downloads it by tag.",
        ],
        "A SHA names one immutable commit; moving a tag changes what the tag points to, not what a pinned SHA fetches.",
      ],
      [
        "After a moved-tag advisory, which check is still needed for a workflow that already pins every action by SHA?",
        "Whether the bot bumped a pin to the malicious commit, and whether nested actions use tags.",
        [
          "Whether the action's README still documents the same inputs as the pinned version does.",
          "Whether the dependency graph lists the action, since unlisted actions never execute.",
          "Whether the workflow sets persist-credentials, since that alone decides log exposure.",
        ],
        "SHA pinning does not cover a bot bump to the malicious commit or composite actions that reference tags inside, so both must be checked after a moved-tag advisory.",
      ],
      [
        "Why does Ledgerly's deploy job request id-token: write but no contents permission?",
        "It runs no repository code and needs only an OIDC token to assume the deploy role.",
        [
          "contents: read is implied by id-token: write, so listing both fails workflow validation.",
          "The OIDC token embeds a hash of the repository contents, which replaces a checkout step.",
          "Environment protection forbids contents access, so production jobs cannot read the repo.",
        ],
        "The deploy job has no checkout and runs no repository code, so it holds only id-token: write to exchange an OIDC token for short-lived deploy credentials.",
      ],
      [
        "Why does the release job scan the image and generate the SBOM before pushing it, rather than after?",
        "A critical finding stops the job before any deployable digest exists in the registry.",
        [
          "Scanners cannot read images from a registry, so they only work on local image archives.",
          "Pushing first would change the image digest, so the SBOM would describe another image.",
          "The registry rejects pushes that lack an SBOM attestation, so the order is enforced.",
        ],
        "The release job scans the loaded image before docker push, so a critical finding stops the job before any deployable digest exists in the registry.",
      ],
      [
        "An engineer pushes a laptop-built image to the same registry path and runs it with kubectl in the ledgerly namespace. What should happen?",
        "Admission denies it, since no signature matches delivery.yml on main.",
        [
          "It runs, because the image glob matches the registry path the policy allows.",
          "It runs with a warning, since manual kubectl use bypasses admission webhooks.",
          "It is denied only if trivy finds a critical CVE during admission scanning.",
        ],
        "The Sigstore policy controller admits pods in labeled namespaces only if the image carries a signature from the delivery workflow on main.",
      ],
    ],
  }),
  lesson({
    key: "cap-incident-launch",
    title:
      "Capstone 5: runtime hardening, incident readiness, launch review and rubric",
    minutes: 80,
    summary:
      "Harden Ledgerly's runtime, publish a disclosure process, rehearse incident runbooks and a supply-chain tabletop, pass the launch checklist, and grade a full design with the interview rubric.",
    objectives: [
      "Specify non-root, read-only, egress-restricted pods and the secret, password and API key storage scheme",
      "Run a supply-chain tabletop that uses SBOM attestations, egress logs and runbooks to scope impact",
      "Defend Ledgerly's end-to-end design against the interview rubric at the strong or staff level",
    ],
    notes: `
## Why this matters in production
Prevention eventually fails, so launch readiness is judged by what an attacker can do after a bug and how fast the team notices. The 2024 xz backdoor nearly shipped in major Linux distributions and was caught because one engineer chased a 500 ms SSH slowdown. Ledgerly does not plan on that luck.

## Runtime hardening
~~~yaml
apiVersion: apps/v1
kind: Deployment
"metadata":
  name: api
  namespace: ledgerly
spec:
  replicas: 3
  selector:
    matchLabels: { app: api }
  template:
    "metadata":
      labels: { app: api }
    spec:
      serviceAccountName: api
      automountServiceAccountToken: false # the API never calls the Kubernetes API
      securityContext:
        runAsNonRoot: true
        runAsUser: 65532 # the distroless nonroot user
        seccompProfile: { type: RuntimeDefault }
      containers:
        - name: api
          image: ghcr.io/ledgerly/ledgerly # delivery.yml pins the signed digest with kubectl set image
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities: { drop: [ALL] }
          volumeMounts:
            - { name: tmp, mountPath: /tmp } # the only writable path
          resources:
            limits: { memory: 512Mi }
      volumes:
        - name: tmp
          emptyDir: { sizeLimit: 64Mi }
~~~

~~~text
 attacker code running in an api pod
   | spawn a shell?        -> none: distroless image
   | drop a binary?        -> read-only root; only /tmp, 64Mi
   | escalate?             -> UID 65532, no capabilities, seccomp RuntimeDefault
   | call the k8s API?     -> no service account token mounted
   | call out?             -> default-deny egress; proxy allows IdP hosts only
   | read secrets?         -> KMS decrypt for its own key only, logged per call
~~~

Namespaces start with default-deny ingress and egress plus explicit DNS; the API reaches Postgres on 5432, Redis on 6379 and the proxy. The proxy's per-client ACLs give the assistant only the model and email APIs and the worker only public addresses.

Integration tokens and webhook secrets use KMS envelope encryption. Each tenant has its own data key, wrapped by a KMS key and used with AES-256-GCM, a fresh 96-bit nonce per record, and additional authenticated data of tenant ID, record ID and column. With random nonces, NIST limits one key to 2^32 encryptions, which per-tenant keys stay far below. Deleting a tenant's wrapped key crypto-shreds its data.

The hosted IdP stores passwords with Argon2id at the OWASP minimum of m=19 MiB, t=2, p=1, rehashing on login when parameters change. API keys are an lk_live_ prefix plus 32 random bytes; Ledgerly stores only a SHA-256 fingerprint under a unique index. A slow hash adds nothing when guessing 256 bits is infeasible.

| Control | Stops | Breaks | Mitigation |
| --- | --- | --- | --- |
| Read-only root filesystem | Dropped tools, modified code | Frameworks writing caches | A sized emptyDir at /tmp |
| Default-deny egress | Exfiltration, callback shells | New integrations silently | Per-client proxy ACLs in review |
| Per-tenant data keys | Cross-tenant decryption, slow deletion | Bulk analytics over secrets | None needed: secrets are not analytics |

## Disclosure process
SECURITY.md defines scope (app, API, worker, assistant) and exclusions (volumetric DoS, social engineering). Reports go through GitHub private vulnerability reporting first, the security address second. The team acknowledges within 3 business days, triages within 10, scores with CVSS v4.0 and targets fixes in 7 days for critical and 30 for high. Disclosure is coordinated with a 90-day default, safe harbor for good-faith research and credit in the advisory. Fixes are built in a temporary private fork with a regression test before the advisory goes public.

## Incident runbooks and log queries
Each runbook names a trigger, the first 15 minutes and an owner: RB-1 leaked secret (revoke first, rotate, audit use, then clean history), RB-2 cross-tenant exposure (Capstone 2), RB-3 compromised dependency or action (Capstone 4) and RB-4 assistant exfiltration attempt (Capstone 3). Roles are incident commander, communications lead and scribe, with UTC timelines. This query scopes RB-2 from audit events that carry both tenants:

~~~bash
#!/usr/bin/env bash
# RB-2: every invoice read where the session tenant differs from the row tenant.
set -euo pipefail
START="$1" END="$2" # ISO 8601 UTC: deploy time and containment time
jq -c --arg s "$START" --arg e "$END" '
  select(.event == "invoice.read" and .ts >= $s and .ts < $e)
  | select(.session_tenant != .row_tenant)
  | {ts, request_id, user_id, session_tenant, row_tenant, invoice_id}' logs/audit-*.jsonl \\
  | sort > exposure.jsonl
wc -l < exposure.jsonl
jq -r '.row_tenant' exposure.jsonl | sort | uniq -c | sort -rn # tenants to notify
~~~

## Supply-chain tabletop
Scenario: a transitive npm dependency publishes a version with an obfuscated install-time payload, and the advisory lands 6 hours later. One inject every 10 minutes:
1. **Are we affected?** Query the SBOM attestations of every deployed digest; target one hour.
2. **Did it run?** Were install scripts allowed for it, and did Renovate's 3-day minimum age hold it back?
3. **What could it reach?** Review proxy and NetworkPolicy drop logs from affected pods.
4. **Contain:** override to the previous version, rebuild, redeploy by digest, rotate reachable secrets.
5. **Close:** draft the advisory and hold a blameless review with owners and dates.

## Launch readiness checklist
- [ ] No threat scored 15 or more is open, and each one has a passing test
- [ ] BOLA harness and red-team suites are green and required
- [ ] Admission denies an unsigned canary image in production
- [ ] Every namespace has default-deny policies, and metadata probes fail
- [ ] SECURITY.md is published and private reporting is enabled
- [ ] Runbooks RB-1 to RB-4 are rehearsed, and the tabletop actions are closed
- [ ] Alerts are tested for tenant_mismatch, unknown_contact, replay and budget events

## Production failure modes
- **Hardening rolled back quietly:** a hotfix sets readOnlyRootFilesystem to false. Detection: an admission policy that requires the securityContext fields. Fix: enforce the fields with a policy and test the policy in CI.
- **Unrehearsed runbooks:** on-call cannot find the logs. Fix: quarterly timed game days.
- **Missing log fields:** the scope query returns nothing. Root cause: audit events lack row_tenant. Fix: schema tests on audit events.

## Using the resource
The video tells the story of the xz backdoor. Map each stage to a tabletop inject: maintainer takeover, a payload hidden in release tarballs and test files, and detection by a performance anomaly. For each stage, note which Ledgerly control would have helped: provenance, reproducible builds, the minimum release age or egress logs.

## Interview drill
"Walk me through the first hour after the advisory for a backdoored dependency, assuming you run Ledgerly."

**Strong answer.** Open the incident and assign commander and scribe. Query SBOM attestations for deployed digests, check the install-script policy and pull proxy and drop logs for affected pods. Contain by pinning, rebuilding and redeploying by digest, then rotate secrets those pods could reach, logging each step in UTC with an owner.

**Weak answer.** "Run npm audit and upgrade." It cannot say what is deployed, ignores what the payload could reach, and leaves exposed secrets valid.

## Lab
Run the tabletop with two colleagues using the injects above, timing each answer. Pass criterion: the affected digests are identified within one hour from attestations alone, and every action item has an owner and a date.

## Interview evaluation rubric
| Dimension | Weak | Meets bar | Strong | Staff |
| --- | --- | --- | --- | --- |
| Threat modeling | Lists generic risks | DFD, STRIDE, ranked threats | Boundaries drive the phase plan | Gates the register in CI, tracks drift |
| Identity and authorization | "Use JWTs" | OIDC with PKCE, cookie design, RBAC | Policy in the domain, BOLA harness | ReBAC and consistency trade-offs |
| Input handling | Escapes strings | Zod at boundaries, parameterized SQL | CSP rollout, ReDoS proofs | Ties each sink to a CodeQL query |
| Egress and webhooks | Blocks a URL string | Connect-time checks, HMAC | Proxy placement, replay window | Explains rebinding and parser differentials |
| AI security | Relies on a better prompt | Output schemas, approval | Trifecta analysis, broker by IDs | Residual risk and red-team metrics |
| Supply chain | Pins popular actions | SHA pins, least permissions | Signing, provenance, OIDC deploy | Admission, nested actions, bot risk |
| Analysis and dependency governance | Runs a scanner | Triage with SLAs | Reachability, license policy | Precision targets for custom queries |
| Runtime and secrets | Env-file secrets | Non-root, KMS, Argon2id | Envelope keys per tenant, egress ACLs | Crypto-shredding, nonce limits |
| Incident response | "Restore backups" | Lifecycle and roles | Log queries, scoping, notification | Tabletops feed detections and tests |

## Stretch challenges
1. Build a fetcher that pins DNS answers and re-checks every hop, with differential tests.
2. Rotate per-tenant data keys by re-wrapping, with zero downtime.
3. Reach SLSA Build Level 3 with a hardened builder and require provenance at admission.
4. Bind public API tokens to client keys with DPoP.
5. Measure the precision of the tenantKey() CodeQL query on six months of history.
6. Rebuild the image reproducibly in an independent environment and compare digests.

## Capstone architecture review
Ledgerly assumes every layer fails eventually. Tenant isolation holds in the query, RLS, the cache key and a post-read check. Customer URLs leave only through a proxy that checks addresses at connect time, and webhooks need a signature, a fresh timestamp and an unseen ID. The assistant can propose actions but cannot choose a recipient or act without a deterministic approval. Only signed digests from the main-branch workflow run, inside non-root, read-only pods with deny-by-default egress. Residual risks are explicit and owned: approval fatigue, text-only leaks to real contacts, and a malicious change by a trusted maintainer, covered by detection and rehearsed runbooks.
`,
    quiz: [
      [
        "Ledgerly API keys are 32 random bytes, and passwords use Argon2id. Why is a SHA-256 fingerprint acceptable for the API keys?",
        "Guessing a 256-bit random key is infeasible, so a slow hash adds no protection there.",
        [
          "SHA-256 becomes memory-hard for inputs over 32 bytes, which matches Argon2id's cost.",
          "API keys are wrapped by the KMS key before hashing, which makes a fast hash safe.",
          "Fingerprints are compared with timingSafeEqual, which slows guessing like Argon2id.",
        ],
        "API keys carry 256 random bits, so guessing is infeasible and a SHA-256 fingerprint is enough; passwords have low entropy and need a slow, memory-hard hash such as Argon2id.",
      ],
      [
        "Why does Ledgerly give each tenant its own AES-256-GCM data key instead of sharing one key across all tenants?",
        "Deleting one wrapped key crypto-shreds a tenant, and each key stays far below nonce limits.",
        [
          "GCM authenticates additional data only when each tenant has a separate key and nonce space.",
          "KMS refuses to wrap a data key that is used for more than one tenant in the same account.",
          "Per-tenant keys remove the need for additional authenticated data, as the key names the tenant.",
        ],
        "Per-tenant data keys let Ledgerly crypto-shred a tenant by deleting its wrapped key and keep each key far below the 2^32 random-nonce limit for AES-GCM.",
      ],
      [
        "In the tabletop, a malicious version of a transitive npm package shipped 6 hours ago. What answers 'are we affected?' fastest and most reliably?",
        "Querying the SBOM attestations of every deployed digest for that package and version.",
        [
          "Running pnpm audit on the main branch, because it reflects what production is running.",
          "Scanning running pods with trivy, because SBOMs leave out every transitive dependency.",
          "Reading Renovate's dashboard, because every installed version passed through its PRs.",
        ],
        "The first tabletop inject is answered by querying the SBOM attestations of every deployed digest for the package and version, with a target of one hour.",
      ],
      [
        "An attacker gains code execution in a Ledgerly API pod. Which pair of controls most limits what they can do next?",
        "Default-deny egress through the proxy and no mounted service account token.",
        [
          "A read-only root filesystem and seccomp set to Unconfined for compatibility.",
          "Running as UID 0 in a distroless image, since it has no shell to abuse.",
          "A strict CSP and SameSite cookies, which confine scripts inside the pod.",
        ],
        "API pods have default-deny egress with per-client proxy ACLs and automountServiceAccountToken set to false, so injected code can neither call out freely nor use the Kubernetes API.",
      ],
      [
        "A researcher reports an SSRF in Ledgerly's importer through private vulnerability reporting. What should happen before details become public?",
        "Fix it in a private fork with a regression test, then publish the advisory with credit.",
        [
          "Open a public issue so customers can follow the fix and apply their own mitigations.",
          "Ask the researcher to publish first, so the CVE request has a public reference link.",
          "Patch production quietly and close the report, since an advisory invites copycats.",
        ],
        "Ledgerly builds fixes in a temporary private fork with a regression test before the advisory goes public, and credits the reporter under coordinated disclosure.",
      ],
    ],
  }),
];
