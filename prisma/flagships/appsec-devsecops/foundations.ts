import { lesson } from "./material.ts";

export const foundations = [
  lesson({
    key: "security-principles",
    title:
      "Security architecture principles: defense in depth and least privilege",
    minutes: 48,
    summary:
      "Map defense in depth, least privilege, separation of duties, secure defaults and simplicity to concrete controls in a TypeScript service and its CI, using blast radius as the unit of design.",
    objectives: [
      "Translate each core architecture principle into a specific control in a web service or pipeline",
      "Estimate the blast radius of a compromised identity and redesign to shrink it",
      "Explain why security by obscurity cannot count as a control",
    ],
    notes: `
## Why this matters in production
Breaches rarely come from one missing control. They come from one failure that nothing else contained: a leaked CI token that could also deploy, or an SSRF bug in a service whose database role could read every tenant. These principles shrink what a single failure can reach.

## The principles as engineering rules
- **Defense in depth.** Stack independent controls so one bypass is not a breach. Two checks that read the same header or share a library fail together. For a web service: edge validation, parameterized queries, a database role without DDL rights, row-level security and egress rules.
- **Least privilege.** Every identity (user, service, CI job, database role, cloud role) gets the minimum rights for its task, for the minimum time. Short-lived credentials beat long-lived ones because a stolen copy expires on its own.
- **Separation of duties.** No single identity can both make and approve a high-impact change: authors cannot approve their own pull requests, the build job cannot deploy, and production deploys need someone else's approval.
- **Secure by default.** The zero-configuration state is the safe state. New routes require authentication unless marked public, new buckets are private, risky flags default off.
- **Keep it simple.** Every extra component or code path is attack surface and review load. One authorization module beats per-route checks written five ways.
- **Avoid security by obscurity.** An unlisted admin path may cut scanner noise, but it is not a control, because designs leak through bundles, logs, errors and former staff. Kerckhoffs's principle: assume the attacker knows the system; only keys stay secret.

## Blast radius as the unit of design
For each component, ask: if this identity is fully compromised, what can it read, change and reach? A design improves when that answer shrinks without blocking the feature.

~~~text
 internet --> [ edge: TLS, WAF, rate limit ]
                    |
                    v
        [ api: authn + policy check ] --role app_rw (DML only)--> [ postgres + RLS ]
                    |
                    +--queue (IDs only)--> [ fetch worker ] --egress allowlist--> providers
                                                 |
                                                 x  no DB admin role, no metadata route

 CI:  [ test job: contents read ] --artifact--> [ deploy job: env approval + OIDC role ]
~~~

## Secure defaults in code
A route cannot be registered without declaring its access level, and reports use a read-only role.

~~~typescript
import type { Express, RequestHandler } from "express";
import { Pool } from "pg";
import { config } from "./config.ts";

// Two roles, two pools: an injection bug in a report can read, never write.
export const readPool = new Pool({ connectionString: config.readerDatabaseUrl });
export const writePool = new Pool({ connectionString: config.writerDatabaseUrl });

type Access = { kind: "public" } | { kind: "user"; scope: string };

interface RouteSpec {
  method: "get" | "post" | "delete";
  path: string;
  access: Access; // required: forgetting it is a compile error
  handler: RequestHandler;
}

const requireScope =
  (scope: string): RequestHandler =>
  (_req, res, next) => {
    const session = res.locals.session as { scopes: string[] } | undefined;
    // Fail closed: no session or scope never reaches the handler.
    if (!session) { res.sendStatus(401); return; }
    if (!session.scopes.includes(scope)) { res.sendStatus(403); return; }
    next();
  };

export function mount(app: Express, routes: RouteSpec[]): void {
  for (const r of routes) {
    const chain: RequestHandler[] =
      r.access.kind === "public" ? [r.handler] : [requireScope(r.access.scope), r.handler];
    if (r.method === "get") app.get(r.path, chain);
    else if (r.method === "post") app.post(r.path, chain);
    else app.delete(r.path, chain);
  }
}
~~~

| Principle | Concrete control | Cost | Failure it contains |
| --- | --- | --- | --- |
| Defense in depth | RLS behind application checks | Two places to keep consistent | A forgotten tenant filter |
| Least privilege | Read-only reporting role, job-scoped CI tokens | More roles to provision and rotate | Injection in a report stays read-only |
| Separation of duties | Required reviewer plus environment approval | Slower merges and deploys | One stolen account shipping code |
| Secure by default | Required access field, deny without session | Small friction for public routes | A new endpoint shipped without auth |
| Obscurity (not a control) | Unlisted admin path | Looks free | Nothing, once the path leaks |

## Production failure modes
- **Build job deploys:** a malicious test dependency pushes to production. Root cause: the test job held deploy credentials. Detection: cloud audit logs show deploy calls from the test workflow. Fix: deploy only from an approved environment with short-lived OIDC credentials.
- **Correlated layers:** a WAF rule and the app validator trust the same decoded header, so one encoding trick bypasses both. Detection: a red-team test passes both layers. Fix: make the second layer check a different property, such as parsed type.
- **Default-open route:** a new admin endpoint ships without a guard because guards were opt-in. Detection: a route manifest diff. Fix: make access a required declaration, as in the sample.
- **Shared superuser:** one database role serves API, worker and migrations. Fix: one role per workload.

## Using the resource
The video walks through a short list of architecture principles and one practice to avoid. For each principle it names, write the matching control from the table above and where it sits in the diagram.

## Interview drill
"A URL preview worker had an SSRF bug and an attacker read cloud credentials from the metadata endpoint. How do you stop the next bug from becoming a breach?"

**Strong answer.** Rotate the stolen credentials and fix the bug, then treat blast radius as the real problem. Give the worker its own identity with no database admin rights and a minimal cloud role, require session-token metadata access with a hop limit of 1, block 169.254.169.254 in egress rules, route outbound calls through an allowlisted proxy, and test that the worker cannot reach internal ranges.

**Weak answer.** Add more URL validation and a WAF rule. Validation is one layer, and the incident showed nothing behind it limited the damage.

## Lab
List every identity in a service you know (users, services, CI jobs, database roles) and what each can read, write and reach if compromised. Pass criterion: you find two identities whose rights exceed their task and write the exact grant change that removes the excess.
`,
    quiz: [
      [
        "A CI job that runs unit tests on pull requests also holds the cloud deploy credential, and a malicious test dependency steals it. Which principle was violated, and what is the fix?",
        "Least privilege and separation of duties: move deploy rights to an approved job with short-lived OIDC credentials.",
        [
          "Defense in depth: add a second dependency scanner so malicious packages are caught before any test code ever executes.",
          "Secure by default: rotate the deploy credential every week so that any exfiltrated copy stops working within seven days.",
          "Keep it simple: merge the test and deploy jobs into one job so there is only a single place where secrets are audited.",
        ],
        "A test job that also holds deploy credentials violates least privilege and separation of duties; deploy rights belong to a separate, approved job using short-lived federated credentials.",
      ],
      [
        "Why must layered controls be independent to count as defense in depth?",
        "Controls that share an input or failure cause fail together, so one bypass defeats both.",
        [
          "Independent controls are cheaper to run, because each layer can skip the checks the previous layer performed.",
          "Auditors only accept a layer as a control when a separate team with its own budget owns and operates it.",
          "Dependent controls double request latency, and the added delay becomes an availability risk under load.",
        ],
        "Defense in depth needs independent layers, because two checks that read the same input or share a library fail together and one bypass then defeats both.",
      ],
      [
        "A team proposes moving the admin console to an unlisted path instead of adding SSO and MFA in front of it. What is the accurate assessment?",
        "The path may cut scanner noise but is not a control, since paths leak through bundles, logs and referrers.",
        [
          "It is equivalent to MFA, because an attacker must know a second secret, the hidden path, in addition to a password.",
          "It is stronger than SSO, because an identity provider outage can no longer lock the administrators out of the console.",
          "It is acceptable with a non-standard port as well, since two hidden values multiply the search space an attacker faces.",
        ],
        "Security by obscurity is not a control: hidden paths and ports leak through client bundles, logs, errors and former staff, so the design must stay safe when the attacker knows it.",
      ],
      [
        "An SSRF bug is found in a URL preview worker. Which design choice most limits its blast radius?",
        "An egress allowlist for the worker, no database admin role, and no network route to cloud metadata.",
        [
          "Running the worker inside the API pod so that every outbound call passes through the API's own validation code.",
          "Giving the worker a read-write database role so that it can record each blocked request for later investigation.",
          "Placing the worker behind the WAF so that inbound attack payloads are filtered before any preview is requested.",
        ],
        "Blast radius is what a compromised identity can read, change and reach; a fetch worker with an egress allowlist, minimal database rights and no metadata route turns an SSRF bug into a contained incident.",
      ],
      [
        "In the notes' route registration code, what happens when a developer adds a route but forgets the access field?",
        "TypeScript rejects it at compile time, because access is a required field of RouteSpec.",
        [
          "The route is mounted as public and a runtime warning is logged so that reviewers can notice it later.",
          "The route is mounted with the default user scope, so any signed-in user can call it without errors.",
          "Express refuses to start and throws a configuration error the first time the route receives traffic.",
        ],
        "Making access a required field of the route specification turns a forgotten authorization decision into a compile error instead of a default-open endpoint.",
      ],
    ],
  }),
  lesson({
    key: "secure-by-design",
    title: "Secure by design: security requirements in the SDLC",
    minutes: 48,
    summary:
      "Write security requirements as testable acceptance criteria, gate delivery with fast high-precision checks, and make the threat model a design-review artifact owned by each team.",
    objectives: [
      "Rewrite a vague security wish as abuse cases with automated acceptance tests",
      "Choose an ASVS level and turn its relevant requirements into a definition of done",
      "Design a shift-left gating policy that blocks on precise checks and triages the rest",
    ],
    notes: `
## Why this matters in production
"Make it secure" is not a requirement, so it is never tested and never done. Teams that ship secure software write security requirements the same way they write functional ones: specific, testable, attached to the story and checked in CI. Government guidance such as CISA's Secure by Design initiative frames this as the vendor's job, with safe defaults shipped rather than configured later by customers.

## Requirements you can test
A security requirement has three parts: the asset, the abuse, and the observable expected behavior.

- **Abuse cases** invert user stories: "As a member of tenant B, I try to export tenant A's invoice by changing the ID." The acceptance criterion is the system's response: a 404, an audit event, no file produced.
- **ASVS levels.** The OWASP Application Security Verification Standard groups requirements into three levels. Level 1 is a minimum baseline, Level 2 is the recommended target for most applications holding sensitive or business data, and Level 3 is for the most critical systems. Pick a level per application, then copy only the requirements that apply to the feature into the story.
- **Requirement IDs** (SEC-INV-1) connect the story, the test name and the review comment, so an auditor can trace a control to its proof.

## Where security sits in the lifecycle
~~~text
 idea --> design review --> build --> pull request --> release --> operate
   |          |                |            |              |           |
 abuse     threat model     unit and     blocking:       DAST,       alerts,
 cases     (living doc      abuse-case   secrets, SAST   pen test    incident
 + level    in the repo)    tests        high-precision  for high    review ->
                                         rules; others   risk only   new tests
                                         -> triage SLA
~~~

The threat model is a design-review artifact: reviewers approve the design and its threats together, and the model lives next to the code so later pull requests update it.

## Abuse cases as automated tests
Each test below is an acceptance criterion copied from the story, with the requirement ID in its name.

~~~typescript
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
import { seedTwoTenants, sessionCookie } from "./fixtures.ts";

describe("SEC-INV: invoice export abuse cases", () => {
  it("SEC-INV-1: a member of tenant B cannot export a tenant A invoice", async () => {
    const { app, a, b } = await seedTwoTenants(buildApp);
    const res = await app.inject({
      method: "POST",
      url: "/invoices/" + a.invoiceId + "/export",
      headers: { cookie: sessionCookie(b.member) },
    });
    // 404 rather than 403: the response must not confirm the ID exists.
    expect(res.statusCode).toBe(404);
  });

  it("SEC-INV-2: the 11th export within one minute returns 429", async () => {
    const { app, a } = await seedTwoTenants(buildApp);
    const send = () =>
      app.inject({
        method: "POST",
        url: "/invoices/" + a.invoiceId + "/export",
        headers: { cookie: sessionCookie(a.member) },
      });
    for (let i = 0; i < 10; i++) expect((await send()).statusCode).toBe(200);
    expect((await send()).statusCode).toBe(429); // abuse limit from the story
  });
});
~~~

## Shifting left without blocking delivery
Shifting left means finding issues when they are cheap to fix, not moving every scanner into the merge path. A workable policy:

| Check | Where it runs | Blocks merge? | Why |
| --- | --- | --- | --- |
| Secret scanning, abuse-case tests | Every pull request | Yes | Near-zero false positives, cheap to fix now |
| High-precision SAST rules | Every pull request | Yes, for new findings only | Precise enough to trust, scoped to the diff |
| Broad SAST and SCA | Pull request, advisory | No, triaged with SLAs | Noisier; blocking creates gate fatigue |
| DAST and pen tests | Nightly, pre-release for high-risk features | Release gate only for critical | Slow, needs a running system |

**Security champions** make this scale. One engineer per team, with allocated time, triages findings, keeps the team's threat models current and pulls the AppSec team into design reviews. They are not a replacement for AppSec and do not approve every merge.

A **definition of done** for security might read: abuse-case tests pass, the threat model is updated when trust boundaries change, no new blocking findings, and any accepted risk has an owner and an expiry.

## Production failure modes
- **Requirements without tests:** an audit finds cross-tenant access that the design doc forbade. Detection: no test name references the requirement ID. Fix: one automated abuse case per requirement.
- **Gate fatigue:** developers add blanket suppressions to merge. Root cause: noisy rules were made blocking. Detection: suppression count per week rises. Fix: block only on precise rules and new findings, triage the rest.
- **Champion burnout:** the program exists on paper. Root cause: no allocated time. Detection: stale threat models. Fix: budget champion hours in planning.
- **Late pen test surprises:** design flaws found a week before launch. Root cause: no design review. Fix: review the threat model at design time.

## Using the resource
The video presents a set of secure-by-design principles. For each one, write a testable acceptance criterion for an invoice export feature, in the style of the tests above. Note which principles produce tests and which produce design-review questions instead.

## Interview drill
"Your company wants to shift left. The CISO proposes failing every pull request with any scanner finding. How do you respond?"

**Strong answer.** Agree on the goal, change the mechanism. Block on checks with near-zero false positives (secrets, abuse-case tests, a curated high-precision rule set on new code), route everything else to triage with severity-based SLAs, and measure suppression rates and time-to-fix. Pair this with requirements written as tests at design time, which is where shifting left saves the most.

**Weak answer.** Accept the proposal as stated. Developers will suppress findings in bulk to keep shipping, so the signal is lost and trust in security tooling drops.

## Lab
Pick a feature you know and write three abuse cases with requirement IDs, then implement them as automated tests against a local app or a stub. Pass criterion: each test fails when you remove the control it checks, and passes when you restore it.
`,
    quiz: [
      [
        "A story says 'invoices must be secure'. What turns this into a security requirement the team can verify?",
        "An abuse case with a test, such as a tenant B member receiving 404 for a tenant A invoice ID.",
        [
          "A note in the story pointing to the ASVS so that developers can choose the relevant controls themselves.",
          "A penetration test booked before the next major release that covers the invoice and export features.",
          "A label on the ticket marking it security-sensitive so that the security team reviews it after merge.",
        ],
        "A security requirement names the asset, the abuse and the observable expected behavior, so it can be written as an automated abuse-case test with a requirement ID.",
      ],
      [
        "A B2B project-tracking app stores customer contact details and internal documents. Which ASVS approach fits?",
        "Use Level 2 as the target and copy its applicable requirements into stories as acceptance criteria.",
        [
          "Use Level 1 only, because Level 2 is reserved for applications that process payment card numbers.",
          "Use Level 3 for every feature, because any application with customer data must meet all requirements.",
          "Ignore the levels and copy every requirement into the backlog, since levels exist only for certification.",
        ],
        "ASVS Level 1 is a minimum baseline, Level 2 is the recommended target for most applications holding sensitive or business data, and Level 3 is for the most critical systems.",
      ],
      [
        "Which gating policy shifts security left without blocking delivery?",
        "Block merges on fast, high-precision checks and send slower, noisier scans to triage with SLAs.",
        [
          "Block merges on every scanner finding of any severity, since early blocking is what shifting left means.",
          "Run every scanner only before release, so that developers are never interrupted during feature work.",
          "Run every scanner on pull requests in advisory mode only, and rely on developers to read the results.",
        ],
        "Blocking only on near-zero false positive checks and new high-precision findings keeps trust in the gate, while broader scans go to triage with severity-based SLAs.",
      ],
      [
        "Which description of a security champion program is accurate?",
        "Engineers in each team with allocated time who triage findings and bring AppSec into design reviews.",
        [
          "Security engineers embedded full time in each team who must approve every pull request before it merges.",
          "Volunteers trained once a year who are expected to fix security bugs in their spare time without support.",
          "A rotating on-call role inside the security team that answers developer questions in a shared channel.",
        ],
        "Security champions are engineers inside product teams with budgeted time to triage findings, keep threat models current and involve the AppSec team in design reviews.",
      ],
      [
        "In the notes' abuse-case tests, why does the cross-tenant export test expect 404 instead of 403?",
        "A 404 does not confirm that another tenant's invoice ID exists, which limits enumeration.",
        [
          "A 403 would be cached by browsers and proxies, so later legitimate requests would fail as well.",
          "Fastify reserves 403 for CSRF failures, so route handlers cannot return it from their own code.",
          "A 404 makes the client retry with a fresh session, which the test relies on to detect the leak.",
        ],
        "Answering 404 for another tenant's object avoids confirming that the identifier exists, which limits enumeration while still denying access.",
      ],
    ],
  }),
  lesson({
    key: "stride",
    title: "STRIDE threat modeling step by step",
    minutes: 52,
    summary:
      "Apply STRIDE per element to a data flow diagram, write threats as actor-capability-cause-impact statements, rank them by likelihood and impact, and track mitigations with owners as issues.",
    objectives: [
      "Map each STRIDE category to the security property it violates",
      "Apply STRIDE-per-element to processes, data stores, data flows and external entities",
      "Write, rank and track threats as owned, testable work items",
    ],
    notes: `
## Why this matters in production
A threat model that lists "hackers" and "SQL injection" changes nothing. STRIDE gives a repeatable way to ask "what can go wrong" for each part of a design, and the output is a ranked list of specific threats with owners. Done well, it is the cheapest security activity a team runs, because it finds design flaws before code exists.

## The six categories and the property each violates
| Category | Property violated | Example in a SaaS API |
| --- | --- | --- |
| Spoofing | Authenticity | Forged webhook claiming to be the payment provider |
| Tampering | Integrity | Changing an invoice amount in a request the server trusts |
| Repudiation | Non-repudiation | An admin deletes records and no audit log ties it to them |
| Information disclosure | Confidentiality | Export endpoint returns another tenant's rows |
| Denial of service | Availability | A regex or an unbounded page size pins the CPU |
| Elevation of privilege | Authorization | A member calls an owner-only endpoint successfully |

## STRIDE per element
Each DFD element type is exposed to a subset of the categories. Applying only the relevant ones keeps sessions focused.

~~~text
 element type       S   T   R   I   D   E
 ---------------   --- --- --- --- --- ---
 external entity    x       x
 process            x   x   x   x   x   x
 data store             x   *   x   x
 data flow              x       x   x

 * repudiation applies to data stores that hold audit logs
~~~

Walk the diagram element by element and ask each marked question in plain words: "Can someone pretend to be this entity?" "Can someone change this flow in transit?"

## Writing threats that lead to action
Use one sentence shape: **actor can X because Y, leading to Z.**

- Weak: "Information disclosure on exports."
- Strong: "A tenant member can download other tenants' invoices because the export query filters by invoice ID only, leading to cross-tenant data exposure."

The "because" clause names the missing or weak control, so the mitigation almost writes itself. The "leading to" clause gives the impact you will rank.

## Ranking and tracking
Score likelihood and impact from 1 to 5 and multiply. With these example thresholds: 15 or more is fixed before release, 8 to 14 within 30 days, and below 8 goes to the backlog or is accepted with an owner and an expiry. A threat with likelihood 4 and impact 5 scores 20 and blocks the release. Calibrate the scales once per organization so scores are comparable across teams.

Track threats in the repository and mirror each into an issue, so it has an owner, a due date and a status that audits can follow.

~~~yaml
# threats/invoice-export.yaml, reviewed with the design and updated by later PRs
model: invoice-export
version: 3
threats:
  - id: TM-EXP-001
    element: DS1 # postgres.invoices in the DFD
    category: information_disclosure
    statement: >-
      A tenant member can read other tenants' invoices because the export query
      filters by invoice ID only, leading to cross-tenant data exposure.
    likelihood: 4   # IDs are visible in URLs and shared screenshots
    impact: 5       # regulated financial records of other customers
    score: 20       # 4 x 5, at least 15 means fix before release
    mitigations:
      - Scope every invoice query by tenant_id from the session
      - PostgreSQL row-level security on invoices as a second layer
      - Cross-tenant abuse-case test SEC-INV-1
    owner: team-billing
    issue: SEC-231
    status: open
  - id: TM-EXP-002
    element: P1 # export-api process
    category: repudiation
    statement: >-
      An admin can bulk-export invoices without trace because exports are not
      audited, leading to undetectable data theft by insiders.
    likelihood: 2
    impact: 4
    score: 8        # 8 to 14 means fix within 30 days
    mitigations:
      - Append-only audit event per export with actor, tenant and row count
    owner: team-billing
    issue: SEC-232
    status: open
~~~

| Ranking method | Strength | Weakness | Use when |
| --- | --- | --- | --- |
| Likelihood x impact (1 to 5) | Fast, easy to explain | Coarse, scorer-dependent | Design-time sessions |
| DREAD | More dimensions | Subjective and inconsistent; Microsoft stopped using it | Rarely, legacy programs |
| CVSS | Standard vector, comparable | Built for vulnerabilities, not design threats | Found bugs, advisories (Module 9) |

## Production failure modes
- **Category tourism:** the session produces six generic threats, one per letter. Root cause: STRIDE applied to the whole system instead of per element. Detection: no threat references an element ID. Fix: walk the DFD element by element.
- **Threats without owners:** the model is approved and nothing changes. Detection: open threats with no issue link. Fix: every threat above the backlog threshold gets an owner and an issue before the design is approved.
- **Mitigation without verification:** a threat is marked closed but the control was never tested. Fix: each mitigation names a test, a config check or a monitor.
- **Stale model:** new webhooks are missing from the model. Fix: update it in pull requests that change trust boundaries (lesson 5).

## Using the resource
The video steps through STRIDE for beginners. Add your own example to the property table for each category it introduces, and rewrite two of its threats in the actor-because-leading-to form.

## Interview drill
"You have one hour to threat model a new feature that lets customers upload CSV files for import. How do you run the session?"

**Strong answer.** Draw a small DFD with the browser, upload API, object storage, import worker and database, plus trust boundaries. Walk STRIDE per element: spoofed uploads, tampered files, unaudited imports, formula injection or cross-tenant reads, oversized files and parser bombs, and an import that writes to another tenant. Write each threat in the because form, score it, assign owners and file issues for anything at 15 or more before release.

**Weak answer.** List the OWASP Top 10 and say each will be tested later. It produces no design changes and no owned work.

## Lab
Take the DFD of any small service and run STRIDE per element. Pass criterion: at least eight threats in the actor-because-leading-to form, each with element ID, score, mitigation, owner and an issue reference in a YAML file like the sample.
`,
    quiz: [
      [
        "Which property does the Repudiation category of STRIDE violate?",
        "Non-repudiation: an actor can deny an action because no trustworthy record ties it to them.",
        [
          "Integrity: an actor can change stored records afterward without the change becoming visible.",
          "Authenticity: an actor can present another user's identity to the system while signing in.",
          "Authorization: an actor can perform an action that their assigned role does not permit.",
        ],
        "Repudiation violates non-repudiation: without trustworthy audit records, an actor can credibly deny having performed an action.",
      ],
      [
        "Under STRIDE-per-element, which categories apply to a data flow such as the API-to-database connection?",
        "Tampering, information disclosure and denial of service.",
        [
          "Spoofing, repudiation and elevation of privilege on the flow itself.",
          "All six categories, since every data flow crosses at least one trust boundary.",
          "Only information disclosure, because data flows carry data but never act.",
        ],
        "In STRIDE-per-element, data flows are exposed to tampering, information disclosure and denial of service, while processes are exposed to all six categories.",
      ],
      [
        "Which threat statement uses the actor-can-because-leading-to form the notes recommend?",
        "A tenant member can read other tenants' invoices because exports filter by ID only, leading to data exposure.",
        [
          "SQL injection in invoice exports, rated high, to be fixed by the billing team before the next release.",
          "Information disclosure: invoices could leak if the export endpoint is misconfigured in production.",
          "The export endpoint is insecure, and an attacker could do harmful things with invoices and customer records.",
        ],
        "A useful threat statement names the actor, the capability, the missing control in a because clause and the impact, so the mitigation and the ranking follow directly.",
      ],
      [
        "With likelihood 3 and impact 5 on 1-to-5 scales and the notes' thresholds, how is the threat handled?",
        "Score 15, so it must be mitigated before release.",
        [
          "Score 8, so it is fixed within 30 days as normal backlog work.",
          "Score 15, so it can be accepted with an owner and an expiry date.",
          "Score 35, which exceeds the scale, so the impact is capped at 4.",
        ],
        "Likelihood times impact on 1-to-5 scales gives 1 to 25; with the example thresholds, 15 or more is fixed before release, 8 to 14 within 30 days and below 8 goes to the backlog or is accepted.",
      ],
      [
        "Why track each threat as an issue rather than only in the threat model document?",
        "Issues carry an owner, status and due date, so mitigation is scheduled and closure is auditable.",
        [
          "Issues are encrypted at rest by the tracker, while design documents are usually stored in plain text.",
          "Issues allow anonymous reporting, which makes engineers more willing to describe sensitive threats.",
          "Issue trackers compute CVSS scores automatically, which removes the need for manual ranking sessions.",
        ],
        "Mirroring each threat into an issue gives it an owner, a due date and a status, which turns the threat model into scheduled, auditable work.",
      ],
    ],
  }),
  lesson({
    key: "attack-surface",
    title: "Data flow diagrams, trust boundaries and attack surface mapping",
    minutes: 43,
    summary:
      "Draw a data flow diagram with explicit trust boundaries, enumerate every entry point including queues, webhooks and CI triggers, and keep the attack surface inventory honest with a route manifest test.",
    objectives: [
      "Model a system with the four DFD element types and the trust boundaries between them",
      "Enumerate entry points beyond public HTTP routes",
      "Implement a CI test that fails when an unreviewed entry point appears",
    ],
    notes: `
## Why this matters in production
You cannot defend an entry point you do not know exists. Breaches often start at the forgotten surface: a debug route left mounted, a webhook nobody verified, or a queue consumer that trusts any payload. A data flow diagram with trust boundaries shows where to look, and an inventory checked in CI keeps the picture true after the workshop ends.

## DFD elements
- **External entity:** something outside your control that sends or receives data, such as a browser, a payment provider or a third-party identity provider.
- **Process:** your code that transforms input, such as the API, a worker or a cron job.
- **Data store:** data at rest: PostgreSQL, Redis, object storage, a queue's backlog, logs.
- **Data flow:** data moving between elements: an HTTP request, a SQL query, a job message.

## Trust boundaries
A trust boundary is any place where data or control passes between principals with different privileges or owners. Draw these explicitly in a modern SaaS:

- **Internet to edge:** anything can arrive.
- **Service to database:** the database trusts the role, so a compromised service is the threat.
- **Tenant to tenant:** inside shared tables and caches, not visible as a network line.
- **CI to production:** a pipeline that deploys holds credentials that change production.
- **Model to tool:** an LLM's output becomes a tool call, so untrusted text gains the tool's privileges (Module 5).

~~~text
 [browser]  ===================== TB1 internet/edge =====================
     |  HTTPS request                     [payment provider] -- webhook --+
     v                                                                    v
 ( api process ) -- job IDs --> [ queue ] --> ( worker ) --fetch--> [external sites]
     |      ^                                    |
 ====|======|========= TB2 service/database =====|======================
     v      |                                    v
 [ postgres: tenant A rows | tenant B rows ]  <- TB3 tenant/tenant (RLS)

 ( CI runner ) ============ TB4 CI/production ===========> ( deploy target )

 legend: ( ) process   [ ] external entity or data store   === trust boundary
~~~

## Enumerating entry points
An entry point is any place untrusted input enters a process. List them all, with the authentication each expects:

- HTTP routes and Server Actions, including health, debug and admin routes.
- Webhooks from providers (signature required, Module 4).
- Queue consumers and scheduled jobs, which read payloads that another process wrote.
- Admin tools, scripts and database consoles.
- CI triggers: pull requests from forks, comments, labels and manual dispatch inputs.
- Files and URLs that workers fetch, and model outputs that drive tools.

## Attack surface inventory as code
Diagrams drift. A test can compare the routes the app actually registers against a reviewed manifest. Fastify's \`onRoute\` hook sees every route as it is added, including routes registered by plugins.

~~~typescript
import Fastify from "fastify";
import { expect, it } from "vitest";
import { registerRoutes } from "../src/routes.ts";
import { manifest } from "./attack-surface.ts"; // reviewed by AppSec via CODEOWNERS

type Access = "public" | "user" | "admin" | "webhook-signed";

it("every registered route is in the reviewed manifest with the same access", async () => {
  const app = Fastify();
  const seen = new Map<string, Access | undefined>();
  app.addHook("onRoute", (route) => {
    const methods = Array.isArray(route.method) ? route.method : [route.method];
    for (const m of methods) {
      if (m === "HEAD") continue; // derived from GET by Fastify
      const cfg = route.config as { access?: Access } | undefined;
      seen.set(m + " " + route.url, cfg?.access);
    }
  });
  await registerRoutes(app);
  await app.ready();

  for (const [route, access] of seen) {
    // A new route fails CI until someone adds it to the manifest in review.
    expect(manifest[route], "unreviewed route " + route).toBeDefined();
    expect(access, "access mismatch on " + route).toBe(manifest[route]);
  }
  // A stale entry means the manifest no longer describes the real surface.
  for (const route of Object.keys(manifest)) expect(seen.has(route)).toBe(true);
});
~~~

The manifest is a plain object such as \`{ "POST /webhooks/payments": "webhook-signed" }\`, and CODEOWNERS routes its changes through security review.

| Approach | Strength | Weakness | Use when |
| --- | --- | --- | --- |
| Whiteboard DFD | Fast, good for discussion | Drifts within weeks | Design sessions |
| Tool-based model (for example the Microsoft Threat Modeling Tool) | Generates candidate threats per element | Heavy, box-ticking risk | Regulated programs, onboarding |
| Route manifest test in CI | Cannot drift silently | Covers only what the test can enumerate | Every service with HTTP routes |

## Production failure modes
- **Forgotten debug route:** a profiling endpoint is reachable in production. Detection: the manifest test or an external scan. Fix: register debug routes only behind a build flag and the manifest gate.
- **Trusted queue payloads:** a worker acts on any job because "only our API writes to the queue". Fix: validate payloads with the producer's schema and re-check authorization on IDs.
- **Invisible tenant boundary:** a cache key omits the tenant and serves one customer's rows to another. Fix: include the tenant in every cache key and test it (lesson 14).
- **CI as an entry point:** a fork pull request triggers a privileged workflow. Fix: list CI triggers in the inventory and harden them (Module 6).

## Using the resource
The video builds a STRIDE model in the Microsoft Threat Modeling Tool. Watch how it places elements and trust boundaries and how the tool generates threats, then decide which generated threats you would keep, merge or discard.

## Interview drill
"You join a team with 200 microservice routes and no inventory. How do you map the attack surface in two weeks?"

**Strong answer.** Combine sources: extract registered routes from each framework at startup, pull gateway and load balancer logs for paths actually called, list queues, webhooks, cron jobs and CI triggers from infrastructure code, and tag each with its authentication. Draw trust boundaries on a coarse DFD, prioritize unauthenticated and admin entry points, and land a manifest test so the inventory stays current.

**Weak answer.** Run a vulnerability scanner against the public domain. It sees only reachable HTTP surface and misses queues, webhooks, internal routes and CI.

## Lab
Add an \`onRoute\` collector and a manifest to a small Fastify or Express app (Express can walk its router stack). Pass criterion: adding a new route without updating the manifest fails the test, and changing a route's access level also fails it.
`,
    quiz: [
      [
        "A third-party identity provider that your API redirects users to is drawn as which DFD element?",
        "An external entity, because it is outside your control and you cannot change its code.",
        [
          "A process, because it executes code that issues the tokens that your API later trusts.",
          "A data store, because it keeps the user accounts and credentials that your API relies on.",
          "A data flow, because it only passes identity assertions between the browser and your API.",
        ],
        "External entities are things outside your control that send or receive data, such as browsers, payment providers and third-party identity providers.",
      ],
      [
        "Which of these is a trust boundary the notes say to draw explicitly in a modern SaaS?",
        "CI to production, since a pipeline that deploys holds credentials that change production.",
        [
          "Two functions in one process, since each function has its own call stack and local variables.",
          "Two replicas of one stateless service, since they run on different nodes with different IPs.",
          "The ORM and the query builder inside one service, since each library formats SQL differently.",
        ],
        "Trust boundaries sit where data or control passes between principals with different privileges, including internet to edge, service to database, tenant to tenant, CI to production and model to tool.",
      ],
      [
        "An inventory lists every HTTP route, but a breach comes through a queue consumer that trusted job payloads. What was the gap?",
        "Entry points include queues, webhooks, admin tools and CI triggers, not only HTTP routes.",
        [
          "The route list was stale, because queue consumers are always registered as hidden HTTP routes too.",
          "The DFD lacked a data store for the queue, which would have made its payloads trusted by design.",
          "Queue consumers run after authentication, so the breach must really have come through a public route.",
        ],
        "An entry point is any place untrusted input enters a process, so inventories must include queue consumers, webhooks, admin tools, CI triggers and fetched content alongside HTTP routes.",
      ],
      [
        "What makes the notes' route manifest test fail?",
        "A registered route missing from the manifest, an access mismatch, or a stale manifest entry.",
        [
          "A route whose handler throws during the test run, since unhandled errors reveal stack traces.",
          "A route that responds slower than 200 ms, since slow routes are denial-of-service candidates.",
          "A route whose path contains a parameter, since parameterized paths are where IDOR bugs live.",
        ],
        "The manifest test collects every registered route with an onRoute hook and fails on unreviewed routes, access-level mismatches and manifest entries that no longer exist.",
      ],
      [
        "Why keep the attack surface inventory as a CI test rather than a diagram updated each quarter?",
        "New entry points fail the build until reviewed, so the inventory cannot drift silently.",
        [
          "Code-based inventories replace the DFD entirely, because a route list already shows every trust boundary.",
          "Quarterly diagrams are less accurate only because diagram tools cannot represent webhooks or queues.",
          "CI inventories publish the real surface to attackers, which deters them from probing for hidden routes.",
        ],
        "A manifest checked in CI turns every new entry point into a reviewed change, so the inventory stays true between threat modeling sessions.",
      ],
    ],
  }),
  lesson({
    key: "threat-model-wiki",
    title: "Reference: threat modeling methodologies compared",
    minutes: 45,
    summary:
      "Compare STRIDE, PASTA, attack trees, LINDDUN and kill-chain views, pick the one that fits a question, and run lightweight continuous threat modeling in pull requests instead of one-time documents.",
    objectives: [
      "Choose a threat modeling method based on the question being asked",
      "Build a small attack tree with AND and OR nodes",
      "Set up a pull request gate that keeps threat models current",
    ],
    notes: `
## Why this matters in production
Methods answer different questions. STRIDE asks what can go wrong with each part of a design, attack trees ask how one goal can be reached, LINDDUN asks how the system can harm privacy, and kill-chain views ask where an intrusion can be detected. One method for everything either misses whole classes of risk or drowns teams in ceremony.

## The main families
- **STRIDE** (Microsoft, late 1990s): six threat categories, applied per DFD element. Design-centric and fast to teach (lesson 3).
- **PASTA** (Process for Attack Simulation and Threat Analysis): a seven-stage, risk-centric process that starts from business objectives, decomposes the application, analyzes threats and vulnerabilities, models attacks and ends with risk and impact analysis. Heavier, suited to programs that must tie threats to business impact.
- **Attack trees** (popularized by Bruce Schneier): the attacker's goal is the root, children are sub-goals combined with OR (any one suffices) or AND (all are needed). Leaves can carry cost or difficulty, which shows the cheapest path.
- **LINDDUN**: a privacy framework whose categories are linking, identifying, non-repudiation, detecting, data disclosure, unawareness and non-compliance. Note that non-repudiation is a threat here (a user cannot deny an action they should be able to deny) and a property in STRIDE.
- **Kill chain and MITRE ATT&CK**: attacker-centric sequences (reconnaissance, weaponization, delivery, exploitation, installation, command and control, actions on objectives) and a catalog of observed techniques. Best for planning detection and response.

The Threat Modeling Manifesto reduces all of them to four questions: what are we working on, what can go wrong, what are we going to do about it, and did we do a good enough job?

## An attack tree
~~~text
 GOAL: read another tenant's invoices                       (OR)
 +-- abuse the export API                                   (OR)
 |   +-- change invoice ID in request    [cheap; blocked by tenant-scoped query]
 |   +-- replay a shared export link     [cheap; blocked by 15 min expiry]
 +-- steal a member session of that tenant                   (OR)
 |   +-- XSS in invoice notes field       [medium; CSP + encoding]
 |   +-- phish the member                 [cheap; MFA + phishing-resistant keys]
 +-- read the database directly                             (AND)
     +-- obtain DB credentials            [hard; secrets in KMS]
     +-- reach DB network                 [hard; private subnet]
~~~

The AND node shows why network isolation and secret management together make direct database access expensive: an attacker needs both leaves.

## Choosing a method
| Method | Best question | Strength | Weakness |
| --- | --- | --- | --- |
| STRIDE per element | What can go wrong in this design? | Systematic, quick to teach | Weak on privacy and business impact |
| PASTA | Which threats matter to the business? | Ties risk to impact | Slow, needs facilitation |
| Attack tree | How can this one goal be reached? | Shows cheapest paths, AND/OR logic | One goal at a time |
| LINDDUN | How can this harm users' privacy? | Covers harms STRIDE misses | Less familiar to engineers |
| Kill chain, ATT&CK | Where can we detect and stop it? | Maps to detections | Not a design tool |

## Continuous threat modeling in pull requests
A model written at launch and never updated is the most common anti-pattern. The fix is to make updates small and triggered by the changes that matter: new routes, auth code, migrations and workflow files. The gate below asks for a threat model note in the pull request description when those paths change. It reads untrusted text only through environment variables, which avoids script injection (Module 6).

~~~yaml
name: threat-model-gate
on:
  pull_request:
    types: [opened, edited, synchronize]
permissions: {}
jobs:
  require-threat-notes:
    runs-on: ubuntu-latest
    permissions:
      pull-requests: read # gh pr diff reads the changed file list
    steps:
      - name: Require a threat model note when trust boundaries change
        env:
          GH_TOKEN: \${{ github.token }}
          PR_NUMBER: \${{ github.event.pull_request.number }}
          PR_BODY: \${{ github.event.pull_request.body }} # untrusted: env only
        run: |
          changed="$(gh pr diff "$PR_NUMBER" --repo "$GITHUB_REPOSITORY" --name-only)"
          if ! grep -qE '^(src/routes/|src/auth/|prisma/migrations/|\\.github/workflows/)' <<<"$changed"; then
            echo "No trust-boundary paths changed."
            exit 0
          fi
          if grep -qiE '^## Threat model' <<<"$PR_BODY"; then
            echo "Threat model section present."
            exit 0
          fi
          echo "::error::Trust-boundary paths changed. Add a '## Threat model' section."
          exit 1
~~~

The note can be three lines: which boundary changed, which threats apply, and which test or control covers each. Reviewers judge the content; the gate only guarantees the question was asked.

## Production failure modes
- **One-time document:** the model describes an architecture from two years ago. Fix: path-triggered updates in pull requests, as above.
- **Tool-driven box-ticking:** a tool generates 300 threats and the team marks them all "mitigated". Detection: identical justifications. Fix: treat generated threats as prompts and record only the ones actually analyzed.
- **Privacy blind spot:** STRIDE finds nothing, yet analytics events link users across products. Fix: a LINDDUN pass for features that process personal data.
- **Gate theater:** PR descriptions contain an empty heading. Fix: reviewers reject empty notes and champions sample merged PRs monthly.

## Using the resource
The encyclopedia article surveys threat modeling history and methodologies. Use it as a map: for each method it describes, fill in the "best question" column of the table above in your own words, and note which methods it says are attacker-centric, asset-centric or software-centric.

## Interview drill
"A health-tech startup asks you to pick one threat modeling method for all teams. What do you recommend?"

**Strong answer.** Recommend a default plus triggers instead of one method. STRIDE per element at design reviews for every feature, a LINDDUN pass for anything touching health or personal data, attack trees for the few crown-jewel goals (reading patient records, changing prescriptions), and ATT&CK mapping for the detection team. Keep models in the repository and update them in pull requests that change boundaries.

**Weak answer.** Pick PASTA everywhere because it is the most thorough. Its cost means teams skip it, and it is not the best tool for privacy harms or detection planning.

## Lab
Build an attack tree with at least eight nodes for "take over an admin account" in a system you know, marking AND and OR nodes and the control that blocks each leaf. Pass criterion: you can name the cheapest remaining path and one control that would raise its cost.
`,
    quiz: [
      [
        "A health app team needs to find risks such as linking one user's visits across datasets. Which method fits best?",
        "LINDDUN, because its categories target privacy harms such as linking and identifying.",
        [
          "STRIDE, because information disclosure already covers every privacy harm that a user can suffer.",
          "The kill chain, because linkage is a reconnaissance step that attackers perform before delivery.",
          "PASTA, because its first stage defines business objectives, which already include privacy rules.",
        ],
        "LINDDUN is a privacy threat framework covering linking, identifying, non-repudiation, detecting, data disclosure, unawareness and non-compliance, harms that STRIDE does not model well.",
      ],
      [
        "What does an attack tree represent?",
        "An attacker goal at the root, with AND/OR sub-goals that show the ways to reach it.",
        [
          "A timeline of intrusion phases from reconnaissance to actions on objectives in one incident.",
          "The data flows between processes and stores, annotated with the trust boundaries they cross.",
          "A ranked list of business assets with the amount of money lost if each one is compromised.",
        ],
        "An attack tree puts one attacker goal at the root and decomposes it into OR children, where any one suffices, and AND children, where all are needed.",
      ],
      [
        "Which statement about PASTA is accurate?",
        "It is a seven-stage, risk-centric process linking business objectives to attack simulation.",
        [
          "It is a six-letter mnemonic for threat categories applied to each element of a data flow diagram.",
          "It is a privacy framework whose categories cover linking, identifying and non-compliance threats.",
          "It is a defender's model of intrusion phases used to choose detection points during an incident.",
        ],
        "PASTA, the Process for Attack Simulation and Threat Analysis, is a seven-stage risk-centric method that starts from business objectives and ends with risk and impact analysis.",
      ],
      [
        "A threat model was written at launch two years ago and nobody reads it. Which change best fixes this anti-pattern?",
        "Update the model in pull requests that change trust boundaries, with a light CI check.",
        [
          "Schedule an annual full rewrite of the document by an external consultancy before each audit.",
          "Replace the document with a tool that auto-generates threats from a template for each service.",
          "Archive the document and rely on penetration test reports as the current list of threats instead.",
        ],
        "The one-time document is the most common anti-pattern; small updates triggered by pull requests that touch routes, auth, migrations or workflows keep the model current.",
      ],
      [
        "When is a kill-chain or ATT&CK view more useful than STRIDE?",
        "When planning detection and response, since it orders attacker steps where you can observe them.",
        [
          "When designing a new feature, since it lists threats for each DFD element before code exists.",
          "When reviewing privacy, since its phases map to data subject rights under privacy regulations.",
          "When ranking business risk, since each phase carries a standard likelihood score out of five.",
        ],
        "Kill-chain and ATT&CK views are attacker-centric sequences and technique catalogs, which makes them best for planning detections and response rather than for design review.",
      ],
    ],
  }),
  lesson({
    key: "design-reviews",
    title: "Application security architecture and design reviews",
    minutes: 47,
    summary:
      "Run a security design review with per-layer questions, capture security consequences in architecture decision records, and manage accepted risk with owners, compensating controls and enforced expiry.",
    objectives: [
      "Run a design review using questions for identity, data, dependencies, secrets, logging and abuse",
      "Write an ADR with an explicit security consequences section",
      "Enforce risk acceptance expiry and separation of duties with a CI test",
    ],
    notes: `
## Why this matters in production
Most expensive security flaws are design decisions: a shared database role, a webhook without signatures, an AI tool that can send email without approval. A design review is where these are cheapest to change, but unstructured reviews leave no record and the next team repeats the decision.

## Running a design review
Ask for a one-page design with a DFD before the meeting. Then walk the layers with fixed questions.

- **Identity:** who are the principals (users, services, CI, models)? How is each authenticated? Which credentials are long-lived?
- **Authorization:** where is the decision made, and is it deny by default? Are object-level checks done in the data layer?
- **Sensitive records:** what is the most sensitive field? Where is it stored, cached, indexed, logged and exported? Is tenant isolation enforced below the application?
- **Dependencies:** which new libraries, services or models? Who maintains them, and how are they pinned and updated?
- **Secrets:** where do keys live, who can read them, and how are they rotated?
- **Logging:** can we reconstruct who did what? Do logs avoid secrets and personal data?
- **Abuse:** what happens with 1,000 times the expected volume, hostile input, or a malicious tenant? What does the design fetch, parse or execute on behalf of users?

Focus time on the highest-risk element. A worker that fetches customer-supplied URLs deserves most of the hour on egress and SSRF, not on its logging library.

~~~text
 design doc + DFD --> review meeting --> outcomes
                        |                 +-- approved
                        |                 +-- approved with conditions (issues, owners)
                        |                 +-- risk accepted (owner, approver, expiry)
                        v                 +-- redesign
                 ADR updated with
                 "Security consequences"
                        |
                        v
             risk register in repo --> CI test fails on expiry --> re-review
~~~

## ADRs with security consequences
An architecture decision record captures context, decision and consequences. Add a dedicated security section so later reviewers see the trade-off that was made:

- **Creates:** "Workers fetch customer URLs, adding SSRF exposure."
- **Removes:** "Webhook secrets move to KMS, removing plaintext secrets from environment files."
- **Assumes:** "The proxy enforces the egress allowlist; if it is bypassed, the worker can reach internal ranges."
- **Revisit when:** "We add a second region or allow customer-defined headers."

## Risk acceptance with expiry
Sometimes the right call is to ship with a known risk. Acceptance must be explicit, owned, approved by someone else, mitigated in the meantime and time-limited. Keep the register in the repository and let CI enforce the rules.

~~~typescript
import { describe, expect, it } from "vitest";

interface RiskAcceptance {
  id: string;
  finding: string; // tracker ID plus a short description
  owner: string; // a team that can be paged for it
  approvedBy: string; // must differ from owner: separation of duties
  compensating: string[]; // controls that reduce impact until the fix
  approvedOn: string; // ISO date
  expiresOn: string; // ISO date, at most 180 days after approval
}

export const register: RiskAcceptance[] = [
  {
    id: "RISK-2026-014",
    finding: "SEC-112 legacy CSV export lacks a per-row tenant re-check",
    owner: "team-billing",
    approvedBy: "appsec-lead",
    compensating: ["RLS on invoices", "export rate limit 10 per minute"],
    approvedOn: "2026-09-01",
    expiresOn: "2027-02-28", // exactly 180 days later
  },
];

const DAY_MS = 86_400_000;

describe("risk register", () => {
  it.each(register)("$id is owned, justified and unexpired", (r) => {
    const approved = Date.parse(r.approvedOn);
    const expires = Date.parse(r.expiresOn);
    expect(r.owner).not.toBe(r.approvedBy);
    expect(r.compensating.length).toBeGreaterThan(0);
    expect(expires - approved).toBeLessThanOrEqual(180 * DAY_MS);
    // When the date passes, CI fails and the risk must be fixed or re-approved.
    expect(expires).toBeGreaterThan(Date.now());
  });
});
~~~

From 1 September 2026 to 28 February 2027 is 30 + 31 + 30 + 31 + 31 + 27 = 180 days, so the sample sits exactly at the limit.

## Checklists as code
Mechanical review items belong in CI: a new route appears in the manifest (lesson 4), a new dependency has an allowed license, a migration that enables a table also enables row-level security, a workflow pins its actions. Judgment items stay human: is this the right trust boundary, is the abuse analysis complete.

| Review mode | Strength | Weakness | Use when |
| --- | --- | --- | --- |
| Synchronous review meeting | Deep discussion, fast decisions | Expensive, scheduling delays | New services, new trust boundaries |
| Async written review | Scales, leaves a record | Slower feedback, shallow without prompts | Moderate changes with a design doc |
| Checklist as CI checks | Enforced every time | Only mechanical items | Repeated rules across all repos |

## Production failure modes
- **Permanent "temporary" acceptance:** a two-year-old waiver still covers an exploitable issue. Detection: the register test. Fix: expiry within 180 days and re-approval.
- **Self-approved risk:** the owner approves their own exception under deadline pressure. Fix: the separation-of-duties assertion above.
- **Review without record:** an incident reveals a trade-off nobody wrote down. Fix: ADR security consequences, linked from the design doc.
- **Wrong focus:** reviewers spend the hour on logging formats while the SSRF path goes unexamined. Fix: rank elements by risk before the meeting.

## Using the resource
The video covers application security architecture across the development lifecycle. Map each practice it describes to one layer question above, and note any layer your own checklist lacks.

## Interview drill
"A product team needs to ship a customer URL import feature by Friday, but the fetcher has no egress controls yet. You are the reviewer. What do you do?"

**Strong answer.** Quantify the risk (SSRF to metadata and internal services), then offer options: ship behind a flag for a few named customers with an allowlist of hosts, block metadata and private ranges at the network layer today, and accept the residual risk with a named owner, a different approver, compensating controls and an expiry two sprints out. Record it in the ADR and the risk register so CI forces the follow-up.

**Weak answer.** Approve it with a comment to fix egress later. Nothing owns the follow-up, nothing expires, and the risk becomes permanent.

## Lab
Write an ADR for a design decision you know, including a security consequences section with creates, removes, assumes and revisit-when entries. Add one risk acceptance to a register like the sample. Pass criterion: the register test fails when you set the owner equal to the approver or move the expiry past 180 days.
`,
    quiz: [
      [
        "What makes an entry in the notes' risk register pass its test?",
        "An owner, a different approver, compensating controls and an expiry within 180 days.",
        [
          "A sign-off from any engineer and a ticket that stays open until someone has time to fix it.",
          "An owner who also approves it, so that responsibility is never diluted across several teams.",
          "A CVSS score under 7.0, since lower scores are accepted automatically and never expire.",
        ],
        "A valid risk acceptance has an owner, an approver who is not the owner, compensating controls, and an expiry no more than 180 days after approval, enforced by a CI test.",
      ],
      [
        "Why should an architecture decision record include a security consequences section?",
        "It records which risks the decision creates, removes or assumes, so later reviews have context.",
        [
          "It replaces the threat model for that component, since the ADR already describes the chosen design.",
          "It lets the security team veto the decision after merge without reopening the design discussion.",
          "It is required by ASVS Level 1, which audits ADRs for every component that handles user input.",
        ],
        "A security consequences section in an ADR records what risks a decision creates, removes and assumes, and when to revisit it, so later teams understand the trade-off.",
      ],
      [
        "A design adds a worker that fetches customer-supplied URLs. Which review question deserves most of the time?",
        "Can the fetcher reach internal addresses or cloud metadata, and what egress controls stop it?",
        [
          "Which logging library does the worker use, and does it support structured JSON output to stdout?",
          "Is the worker written in the same language as the API so that the team can review it more easily?",
          "Does the worker load its configuration from YAML files or from environment variables at startup?",
        ],
        "Design reviews should spend their time on the highest-risk element; a fetcher of customer-supplied URLs needs egress and SSRF analysis first.",
      ],
      [
        "What is the main trade-off of encoding the review checklist as CI checks?",
        "Mechanical items are enforced every time, but judgment questions still need a human reviewer.",
        [
          "Every checklist item becomes automatic, so security reviewers are no longer needed for design work.",
          "CI checks run only on the main branch, so feature branches skip the checklist until the release.",
          "Checklists as code need a policy engine such as OPA, which every service must embed at runtime.",
        ],
        "Checklists as code enforce mechanical rules such as route manifests, license policy and RLS on new tables, while trust-boundary and abuse judgments stay with human reviewers.",
      ],
      [
        "A risk acceptance approved on 2026-09-01 has an expiry of 2027-03-15. What does the notes' test do?",
        "It fails, because the window is 195 days, more than 180, even though the expiry is in the future.",
        [
          "It passes, because the test only checks that the expiry date has not been reached yet.",
          "It passes, because the 180 days are counted from the first CI run, not from the approval date.",
          "It fails, because expiry dates must fall on the last day of a calendar month to be accepted.",
        ],
        "The register test limits each acceptance to 180 days after approval; 1 September 2026 to 15 March 2027 is 195 days, so the entry fails even before it expires.",
      ],
    ],
  }),
];
