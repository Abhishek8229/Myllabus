import { lesson } from "./material.ts";

export const operations = [
  lesson({
    key: "cvss-triage",
    title: "CVSS scoring and vulnerability triage",
    minutes: 39,
    summary:
      "Read and write CVSS v4.0 vectors, map scores to severity bands, and turn severity plus exploitation evidence and asset context into a remediation deadline someone owns.",
    objectives: [
      "Name every CVSS v4.0 base metric and its allowed values, including the split between vulnerable and subsequent system impact",
      "Explain why a CVSS score measures severity rather than risk, and combine it with EPSS, KEV and asset context",
      "Implement a triage policy in TypeScript that maps a score and exploitation signals to a remediation SLA",
    ],
    notes: `
## Why this matters in production
Teams receive hundreds of scanner and advisory findings a month. If every Critical in an unused transitive package jumps the queue, the one exploited bug on an internet-facing route waits behind them. CVSS describes technical severity reproducibly; triage turns it, plus evidence and context, into deadlines with owners.

## CVSS v4.0 on one page
FIRST published CVSS v4.0 in November 2023 with four metric groups.

- **Base**, set by the vendor or advisory author. Exploitability: Attack Vector AV (N, A, L, P), Attack Complexity AC (L, H), Attack Requirements AT (N, P), Privileges Required PR (N, L, H) and User Interaction UI (N none, P passive, A active). Impact: VC, VI, VA for the vulnerable system and SC, SI, SA for subsequent systems, each H, L or N.
- **Threat**: Exploit Maturity E is A (attacked), P (public proof of concept), U (unreported) or X (not defined). X is scored like A, so missing intelligence never lowers a score.
- **Environmental**: Confidentiality, Integrity and Availability Requirements (CR, IR, AR) plus modified copies of every base metric (MAV through MSA) for your deployment.
- **Supplemental** metrics such as Safety, Automatable and Recovery add context and never change the score.

Three changes from v3.1 matter. Scope is gone; the vulnerable and subsequent impact metrics say which system loses what. AT carries target conditions the attacker does not control, such as a race or a non-default configuration, while AC covers defeating protections such as address randomization. And v4.0 has no closed-form equation: the calculator maps the vector to a macrovector class, looks up its score and interpolates, so always compute scores in the official calculator.

A vector carries the prefix and eleven base metrics in fixed order, for example CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N. Label scores by the groups used: CVSS-B, CVSS-BT, CVSS-BE or CVSS-BTE. The bands are None 0.0, Low 0.1-3.9, Medium 4.0-6.9, High 7.0-8.9 and Critical 9.0-10.0.

## Severity is not risk
CVSS answers "how bad if exploited in a generic deployment". Risk adds likelihood and context:

- **EPSS**, also from FIRST, estimates the probability that exploitation of a CVE is observed in the next 30 days.
- **The CISA KEV catalog** lists CVEs exploited in the wild; Binding Operational Directive 22-01 sets due dates for US federal civilian agencies.
- **Asset context**: exposure, data classification, compensating controls and reachability.

~~~text
 finding (scanner, advisory, bug report)
   |
   v
 dedupe by CVE / GHSA / internal ID
   |
   v
 vector + score from the calculator ----> threat: E from KEV and exploit intel
   |                                          |
   v                                          v
 environmental: CR/IR/AR, MAV..MSA     exploitation signals: KEV, EPSS
   |                                          |
   +-------------------+----------------------+
                       v
          priority -> SLA (days) -> owner -> ticket
~~~

## A triage policy as code
This example internal SLA takes the score from the calculator or advisory and lets exploitation evidence override the band.

~~~typescript
import { z } from "zod";

// The score is copied from the official calculator or the advisory, never hand-computed.
export const Finding = z.strictObject({
  id: z.string().min(1),
  vector: z.string().startsWith("CVSS:4.0/"),
  score: z.number().min(0).max(10),
  kev: z.boolean(), // listed in the CISA KEV catalog
  epss: z.number().min(0).max(1), // 30-day exploitation probability
  exposure: z.enum(["internet", "internal", "offline"]),
  reachable: z.enum(["yes", "no", "unknown"]), // from reachability analysis
});
export type Finding = z.infer<typeof Finding>;

export type Band = "None" | "Low" | "Medium" | "High" | "Critical";

export function band(score: number): Band {
  if (score === 0) return "None";
  if (score < 4) return "Low"; // 0.1-3.9
  if (score < 7) return "Medium"; // 4.0-6.9
  if (score < 9) return "High"; // 7.0-8.9
  return "Critical"; // 9.0-10.0
}

const BASE_SLA_DAYS: Record<Band, number | null> = {
  Critical: 7,
  High: 30,
  Medium: 90,
  Low: 180,
  None: null,
};

export function slaDays(f: Finding): number | null {
  // Exploitation evidence on an exposed asset outranks any band.
  if (f.kev && f.exposure === "internet") return 2;
  let days = BASE_SLA_DAYS[band(f.score)];
  if (days === null) return null;
  if (f.kev || f.epss >= 0.1) days = Math.min(days, 14);
  // Proven-unreachable code relaxes the deadline but stays tracked.
  if (f.reachable === "no" && !f.kev) days *= 2;
  if (f.exposure === "offline") days *= 2;
  return days;
}
~~~

| Input | Captures | Blind spot |
| --- | --- | --- |
| CVSS-B score | Technical severity, generic deployment | Likelihood and your exposure |
| CVSS-BTE score | Severity adjusted for exploit maturity and environment | Effort per finding and deployment |
| EPSS probability | Population-wide likelihood of near-term exploitation | Your data, exposure and controls |
| KEV listing | Confirmed exploitation in the wild | New or unlisted exploitation |

## Production failure modes
- **Inflated backlog:** hundreds of Criticals nobody fixes. Root cause: scanner base scores used as SLAs for unreachable code. Detection: high SLA breach rate with no incidents. Fix: reachability and environmental metrics before setting the SLA.
- **Stale threat intelligence:** a finding marked E:U is exploited a month later. Root cause: threat metrics set once at intake. Detection: a daily diff against the KEV feed. Fix: refresh E and KEV status on a schedule.
- **Mixed versions:** a dashboard averages v3.1 and v4.0 numbers. Root cause: scores stored without vectors. Fix: store the full vector and compare within one version.

## Using the resource
The video introduces what CVSS is and how metric groups combine into a score. If it uses v3.1 metrics such as Scope, map each to its v4.0 replacement from these notes. Keep the bands and the severity-versus-risk distinction as takeaways.

## Interview drill
"A container scan shows 40 Critical CVEs in OS packages, and a High-rated bug in your internet-facing login library is in KEV. You have one engineer this week. What is the order?"

**Strong answer.** The KEV-listed High on the exposed login path goes first, with a deadline in days, because exploitation is confirmed and the asset is reachable. Then check which Criticals sit in packages the service loads; a rebuild on a patched minimal base often clears most at once. Record environmental metrics for deferrals so they are defensible.

**Weak answer.** Fix the 40 Criticals first because Critical beats High. That treats severity as risk and leaves the only confirmed attack path open.

## Lab
Pick five advisories from a real dependency tree, record vector, calculator score, EPSS, KEV status, exposure and reachability, and run them through slaDays. Add unit tests for the band edges at 3.9, 4.0, 6.9, 7.0, 8.9 and 9.0. Pass criterion: every SLA is justifiable in one sentence and all edge tests pass.
`,
    quiz: [
      [
        "An unreachable internal library has a Critical base score. A High-rated bug on your internet-facing login route is listed in KEV. Which should be fixed first?",
        "The KEV-listed High, since confirmed exploitation on an exposed route outweighs a higher base score.",
        [
          "The Critical, since CVSS bands are designed so that any Critical outranks every High finding.",
          "Whichever has the higher EPSS value, since KEV listings only bind US federal civilian agencies.",
          "Both under the Critical deadline, since a KEV listing raises the band of every open finding too.",
        ],
        "CVSS measures severity, not risk; confirmed exploitation in the KEV catalog on an internet-facing asset should outrank a higher base score on unreachable code.",
      ],
      [
        "In CVSS v4.0, where is confidentiality loss in a downstream storage service, reached through the vulnerable service, recorded?",
        "In SC, the subsequent system confidentiality metric of the base group.",
        [
          "In the Scope metric set to Changed, which v4.0 kept from v3.1.",
          "In VC, since v4.0 folds all downstream impact into the vulnerable system.",
          "In the Safety supplemental metric, which raises the base score directly.",
        ],
        "CVSS v4.0 removed Scope and splits impact into VC, VI and VA for the vulnerable system and SC, SI and SA for subsequent systems.",
      ],
      [
        "Two advisories report CVSS v4.0 scores of 8.9 and 9.0. Which severity bands apply?",
        "8.9 is High and 9.0 is Critical, since Critical covers 9.0 to 10.0.",
        [
          "Both are High, since the Critical band in v4.0 starts at 9.5 and up.",
          "Both are Critical, since the Critical band in v4.0 starts at 8.5.",
          "Both are High, since only an exact 10.0 counts as Critical in v4.0.",
        ],
        "CVSS qualitative bands are None 0.0, Low 0.1-3.9, Medium 4.0-6.9, High 7.0-8.9 and Critical 9.0-10.0.",
      ],
      [
        "A finding's vector leaves Exploit Maturity as X (not defined). How does that affect the score?",
        "X is scored like Attacked, so missing threat data never lowers the score.",
        [
          "X is scored like Unreported, so the score drops until exploitation is proven.",
          "X removes the threat group and reverts the score to the v3.1 temporal equation.",
          "X makes the vector invalid, so the calculator refuses to produce any score.",
        ],
        "Exploit Maturity Not Defined is treated like Attacked, the worst case, so a missing threat assessment cannot reduce a CVSS v4.0 score.",
      ],
      [
        "Why is EPSS alone a poor basis for a remediation deadline on a specific service?",
        "It estimates exploitation likelihood across the internet but knows nothing about your exposure or controls.",
        [
          "It is only published for CVEs already in KEV, so it adds no information beyond the KEV listing itself.",
          "It replaces the CVSS base score in v4.0, so using it alone would double-count the impact metrics.",
          "It is a severity score on the same 0 to 10 scale as CVSS, so it cannot express exploitation likelihood.",
        ],
        "EPSS estimates the probability that a CVE is exploited in the next 30 days across the population; asset exposure, data and compensating controls still come from your own context.",
      ],
    ],
  }),
  lesson({
    key: "cvss-calculator",
    title: "Tool lab: scoring real findings with the CVSS v4.0 calculator",
    minutes: 50,
    summary:
      "Score a BOLA, an SSRF to cloud metadata and a ReDoS with the CVSS v4.0 calculator, justify every metric in writing, and compare base with environmental scores.",
    objectives: [
      "Choose and justify each of the eleven base metrics for findings from earlier modules",
      "Separate vulnerable system impact from subsequent system impact for a chained finding",
      "Record compensating controls as environmental metrics without changing the published base vector",
    ],
    notes: `
## Why this matters in production
When two engineers score the same bug as Medium and Critical, every SLA built on the score becomes negotiable. Customers and scanners re-score your advisory from its vector string, so a wrong metric propagates downstream. The habit that prevents both: one justified sentence per metric, and the score always read from the calculator.

## How to work the calculator
1. Identify the **vulnerable system** (the component with the flaw); anything reached through it is a **subsequent system**.
2. Set exploitability for a reasonable worst-case deployment. PR is the privilege held before the attack, not what is gained.
3. Set vulnerable, then subsequent, impact. Score the flaw, not the most dramatic chain you can imagine.
4. Add threat (E) if you have intelligence, then environmental metrics per deployment.
5. Paste the vector back into the calculator and confirm it round-trips unchanged.

The score is a macrovector lookup plus interpolation, so compute each one yourself in the calculator.

~~~text
 BOLA        attacker --(any account)--> invoice API [vulnerable] --> other tenants' rows
                                          VC:H VI:N VA:N            (same system: VC, not SC)

 SSRF        attacker --(tenant admin)--> webhook fetcher [vulnerable]
                                            | reads 169.254.169.254 role credentials (VC:H)
                                            v
                                          object storage [subsequent]  SC:H SI:H

 ReDoS       attacker --(no account)--> signup validator [vulnerable]  VA:H while sustained
~~~

## Finding 1: BOLA on the invoice API
Any signed-in user of any tenant can read another tenant's invoice by ID; tenants self-register. Vector: CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:H/VI:N/VA:N/SC:N/SI:N/SA:N.

- AV:N, AC:L, AT:N: a plain API request, nothing to defeat, no special condition.
- PR:L: an ordinary account is needed. Easy self-service sign-up does not make it PR:N; write that convention into your scoring guide.
- VC:H: every tenant's restricted data is readable. Other tenants' rows live in the vulnerable system, so this is VC, not SC. VI:N and VA:N because the route only reads.
- With random UUIDs some scorers argue AC:H. Lesson 13 showed IDs leak through URLs, logs and exports, so keep AC:L and note the argument.

## Finding 2: SSRF to cloud metadata
A tenant admin sets a webhook URL; the fetcher runs on a VM with IMDSv1 enabled and echoes response bodies into a delivery log. Vector: CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:H/VI:N/VA:N/SC:H/SI:H/SA:N.

- PR:L: every new tenant gets the tenant admin role.
- VC:H: the instance role credentials are secrets of the vulnerable system.
- SC:H and SI:H: the role can read and write a storage bucket, a subsequent system. A read-only role would make SI:N.
- AT:N if the product ships with IMDSv1 on; AT:P if only customers who re-enabled it are exposed.

## Finding 3: ReDoS in sign-up validation
An unauthenticated sign-up field is matched by a regex with nested quantifiers; one crafted request blocks the Node.js event loop for seconds. Vector: CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:N/VI:N/VA:H/SC:N/SI:N/SA:N. VA:H because the process serves nobody while the attack continues; if a request only adds latency, VA:L.

## Environmental scores
Publish the base vector; keep deployment facts in environmental metrics. For the SSRF in your deployment, IMDSv2 required with hop limit 1 plus an egress NetworkPolicy blocking 169.254.169.254 justify MVC:N, MSC:N and MSI:N, provided the fetcher reaches no other internal service. For the ReDoS, 30 replicas behind a 2-second request timeout justify MVA:L. For the BOLA, classified invoice data justifies CR:H. Compute CVSS-B and CVSS-BE for each and record both.

## Building the vector from justifications
This helper makes a justification mandatory and emits base metrics in specification order.

~~~typescript
const BASE = {
  AV: ["N", "A", "L", "P"],
  AC: ["L", "H"],
  AT: ["N", "P"],
  PR: ["N", "L", "H"],
  UI: ["N", "P", "A"],
  VC: ["H", "L", "N"],
  VI: ["H", "L", "N"],
  VA: ["H", "L", "N"],
  SC: ["H", "L", "N"],
  SI: ["H", "L", "N"],
  SA: ["H", "L", "N"],
} as const;

type Metric = keyof typeof BASE;
type Justified = { [M in Metric]: { value: (typeof BASE)[M][number]; why: string } };

// Object key order follows insertion order, which matches the specification.
const ORDER = Object.keys(BASE) as Metric[];

export function toVector(j: Justified): string {
  const parts = ORDER.map((m) => {
    const { value, why } = j[m];
    // A one-word reason is not a justification a reviewer can challenge.
    if (why.trim().length < 20) throw new Error("metric " + m + " needs a written reason");
    return m + ":" + value;
  });
  return ["CVSS:4.0", ...parts].join("/");
}
~~~

| Scoring choice | Consequence | When it is right |
| --- | --- | --- |
| VA:H instead of VA:L | Higher score for a DoS finding | The attacker can fully deny service while the attack continues |
| SC/SI set instead of N | Captures downstream systems | A distinct system is harmed through the vulnerable one |
| AT:P instead of AT:N | Lower score | Exploitation needs a target condition the attacker cannot create |
| Environmental metrics instead of editing base | Advisory stays comparable | Your controls are specific to your deployment |

## Production failure modes
- **Chain inflation:** every SSRF scored SC:H/SI:H/SA:H. Root cause: scoring an imagined worst chain. Detection: reviewers cannot name the subsequent system. Fix: require it by name in the justification.
- **Base edited for local controls:** base vectors differ between deployments. Root cause: confusing base with environmental. Fix: keep base fixed and move controls to modified metrics.
- **Vector and score drift:** the advisory text says one number and the vector computes another. Root cause: hand-edited numbers. Fix: paste the vector into the calculator during review.

## Using the resource
The calculator lists each metric group with help text per value and builds the vector as you click. Enter the three vectors above, read each score and band, then add environmental values and compare. Use the help text for borderline choices such as UI passive versus active.

## Interview drill
"A customer says your SSRF advisory should be Critical because metadata credentials open their storage. Your vector has SC:H and SI:H. How do you respond?"

**Strong answer.** Subsequent system impact is already in the base vector, and their deployment specifics belong in their environmental score. Share the justifications, ask whether their role grants more than assumed, and change the base only if a product fact was wrong.

**Weak answer.** Raise the score to Critical to keep the customer happy. That breaks comparability with every other advisory and teaches customers that scores are negotiable.

## Lab
Score the three findings with justifications through toVector and record CVSS-B and CVSS-BE for each. Pass criterion: each vector round-trips through the calculator unchanged, every metric has a reason, and a peer scoring independently matches your vectors or documents the disagreement.
`,
    quiz: [
      [
        "A read-only invoice route lets any signed-in user read every tenant's invoices. Which impact values fit the BOLA best?",
        "VC:H with VI:N and VA:N, since the route only exposes data held in the vulnerable system.",
        [
          "VC:H with SC:H, since rows belonging to other tenants count as data in subsequent systems.",
          "VC:L with VI:L, since each individual request returns only a single invoice to the attacker.",
          "VC:H with VI:H, since leaked invoice numbers would let the attacker modify invoices later.",
        ],
        "Other tenants' rows live in the vulnerable system, so a read-only BOLA is VC:H with VI:N and VA:N rather than subsequent system impact.",
      ],
      [
        "An SSRF reads instance role credentials, and that role can read and write a storage bucket. Where does the bucket impact go?",
        "SC and SI, because the bucket is a subsequent system reached with the stolen credentials.",
        [
          "VC and VI, because any system reachable from the fetcher is part of the vulnerable system.",
          "Nowhere in base, because harm through stolen credentials belongs only to environmental metrics.",
          "The Scope metric set to Changed, because credentials cross an authority boundary in that case.",
        ],
        "In the SSRF case the fetcher is the vulnerable system; the storage bucket reached with its role credentials is a subsequent system, so its loss is SC and SI.",
      ],
      [
        "Your ReDoS deployment runs 30 replicas behind a 2-second request timeout. How should that be recorded?",
        "Keep VA:H in the published base vector and set MVA:L in your environmental score.",
        [
          "Lower the base vector to VA:L in the advisory, since your deployment barely degrades.",
          "Set Exploit Maturity to U, since the replicas make exploitation unlikely in practice.",
          "Set AT:P in the base vector, since replicas count as a target condition for attacks.",
        ],
        "Deployment-specific compensating controls such as replicas and request timeouts belong in environmental modified metrics, while the published base vector stays fixed.",
      ],
      [
        "Why must CVSS v4.0 scores be read from the official calculator instead of computed by hand?",
        "v4.0 maps the vector to a macrovector class and interpolates, with no closed-form equation.",
        [
          "v4.0 weights each metric by the current EPSS value, which only the calculator can retrieve.",
          "v4.0 kept the v3.1 equation, but the calculator adds a hidden adjustment for the Scope metric.",
          "v4.0 scores change monthly as FIRST retunes coefficients, so hand results expire quickly.",
        ],
        "CVSS v4.0 scores come from a lookup over macrovector equivalence classes plus interpolation, so the calculator is the reliable way to compute them.",
      ],
      [
        "Only your team holds a proof of concept for an internal finding, and threat intel shows no public exploit. Which Exploit Maturity value fits?",
        "E:U, because no public proof of concept or exploitation attempt is known.",
        [
          "E:P, because a working proof of concept exists inside your own test suite.",
          "E:A, because all internal findings are presumed attacked until proven safe.",
          "E:X, because internal findings are not allowed to set threat metric values.",
        ],
        "Exploit Maturity P requires publicly available proof-of-concept code; with no public exploit or attempts known, E:U is the accurate value.",
      ],
    ],
  }),
  lesson({
    key: "disclosure-guide",
    title:
      "Repository lab: coordinated vulnerability disclosure for open source",
    minutes: 50,
    summary:
      "Set up a disclosure channel for an open-source project and run a report from intake to a published advisory with a CVE, a verified fix, backports and reporter credit.",
    objectives: [
      "Write a SECURITY.md with scope, a private channel, response timelines and safe harbor",
      "Run GitHub private vulnerability reporting, a draft advisory and a temporary private fork end to end",
      "Prove a fix with a regression test that fails on the vulnerable commit and passes on every patched branch",
    ],
    notes: `
## Why this matters in production
An open-source SDK with thousands of dependents turns one unpatched bug into thousands of exposed services. Without a private channel, researchers file public issues or give up, and a careless fix commit can announce the bug before a release exists. Coordinated disclosure is the process that keeps the gap between "someone knows" and "users can patch" as short and as private as possible.

## SECURITY.md: the contract with reporters
Put the file in the repository root or the .github directory so GitHub surfaces it in the Security tab. It should state:

- **Scope**: supported versions and which components count (the library, not a demo app).
- **Channel**: private vulnerability reporting on GitHub first, an email address second, never a public issue.
- **Timelines**: for example acknowledgement within 3 business days, triage within 10, and a target disclosure date of 90 days from the report, which is the default Google Project Zero popularized.
- **Safe harbor**: good-faith research within the policy will not lead to legal action.
- **Credit**: how reporters are credited, and that they may decline.

Keep exploit details out of it; the file is public.

## The disclosure lifecycle on GitHub
~~~text
 day 0     report arrives via private vulnerability reporting -> draft advisory
 day 0-3   acknowledge, assign a maintainer, agree on scope with the reporter
 day 3-10  reproduce, score with CVSS v4.0, set affected version ranges
 day 10+   temporary private fork: fix + regression test + backports
 T-7       request CVE from the draft advisory; notify key downstreams under embargo
 T         merge, release patched versions, publish advisory with credit
 T+        advisory feeds the GitHub Advisory Database and Dependabot alerts
~~~

- **Private vulnerability reporting** is a repository setting; a report creates a draft advisory visible only to the reporter and maintainers.
- **Draft security advisories** hold the description, affected and patched ranges, the CVSS vector, CWE and credits.
- **Temporary private forks** are created from the draft advisory to build the fix privately. Check current GitHub documentation for their limits; Actions workflows have not run in them, so test locally or in private CI.
- **CVE**: GitHub is a CVE Numbering Authority, so maintainers request an ID from the draft advisory.
- **Embargo**: give large downstreams (distributions, cloud vendors) a short heads-up with a fixed date. If details leak, release immediately.

## Automating the routine steps
This script calls the repository advisory REST endpoints through the gh CLI with a repository admin token.

~~~bash
#!/usr/bin/env bash
# Coordinated disclosure helpers for one repository; needs gh auth with repo admin.
set -euo pipefail
REPO="acme/ledger-sdk"
GHSA="$1"           # draft advisory ID, for example GHSA-xxxx-xxxx-xxxx
VULN_SHA="$2"       # last released commit that contains the bug
FIX_BRANCH="$3"     # branch in the temporary private fork with the fix

# Turn on private vulnerability reporting (idempotent).
gh api --method PUT "repos/$REPO/private-vulnerability-reporting"

# Reports waiting for triage: ID, summary and age.
gh api "repos/$REPO/security-advisories?state=triage" --jq '.[] | [.ghsa_id, .summary, .created_at] | @tsv'

# Create the temporary private fork for this advisory.
gh api --method POST "repos/$REPO/security-advisories/$GHSA/forks" --jq '.full_name'

# Prove the regression test detects the bug: it must FAIL on the vulnerable commit.
git worktree add ../vuln "$VULN_SHA"
cp test/security/advisory-regression.test.ts ../vuln/test/security/
if (cd ../vuln && pnpm install --frozen-lockfile && pnpm vitest run test/security/advisory-regression.test.ts); then
  echo "regression test passes on vulnerable code: it does not prove the fix" >&2
  exit 1
fi

# And PASS on the fix and on every supported release line after backporting.
for ref in "$FIX_BRANCH" backport/2.x backport/3.x; do
  git checkout --quiet "$ref"
  pnpm install --frozen-lockfile && pnpm vitest run test/security/advisory-regression.test.ts
done

# Ask GitHub, as CNA, for a CVE ID once ranges and description are final.
gh api --method POST "repos/$REPO/security-advisories/$GHSA/cve"
~~~

The two-sided test matters. A test that passes on vulnerable code proves nothing; a fix that lands only on main leaves every supported release line exposed.

| Disclosure model | Benefit | Cost | Fits |
| --- | --- | --- | --- |
| Coordinated, 90-day default | Users get a patch before details are public | Requires maintainer responsiveness | Most open-source projects |
| Short embargo with downstream notice | Distributions ship patches on release day | Wider circle can leak | Widely packaged libraries |
| Full immediate disclosure | No dependence on the vendor | Users exposed with no patch | Unresponsive vendors, active exploitation |
| Bug bounty platform intake | Triage help and payment handling | Fees and platform rules | Funded projects with high report volume |

## Production failure modes
- **Leaky fix commit:** a public commit named after the bug class appears days before release. Root cause: fix developed in the main repository. Detection: diff-watchers post about it. Fix: develop in the temporary private fork and merge at release.
- **Wrong version ranges:** scanners alert on patched versions or miss vulnerable ones. Root cause: guessed ranges. Fix: run the regression test across tags to bound the range.
- **Missed backport:** a supported 2.x line stays vulnerable. Root cause: no list of supported lines. Fix: loop over supported branches as in the script.
- **Silent reporter:** the researcher hears nothing for a month and publishes. Detection: triage queue age. Fix: alert on reports older than the acknowledgement time.

## Using the resource
The repository collects OpenSSF guidance for maintainers and for vulnerability finders, with reusable templates. Read the maintainer guide next to the lifecycle diagram, adapt its SECURITY.md template, and note how it handles embargo notification and reporter communication.

## Interview drill
"On a Friday a researcher privately reports remote code execution in your SDK, which has 2,000 public dependents. Walk me through the next two weeks."

**Strong answer.** Acknowledge the same day, move into a draft advisory, reproduce, score and agree a date with the reporter. Fix in a temporary private fork with a regression test proven to fail on the vulnerable commit, backport, request the CVE, give major downstreams a short embargo, then release and publish with credit.

**Weak answer.** Push a quick fix to main tonight and write the advisory later. The public commit discloses the bug before users can upgrade.

## Lab
On a test repository, add SECURITY.md, enable private vulnerability reporting and submit a report from a second account. Create a temporary private fork, write a fix and regression test, and run the script. Pass criterion: the test fails on the vulnerable commit and passes on the fix and one backport, and the draft advisory has ranges, a CVSS v4.0 vector and credit.
`,
    quiz: [
      [
        "A maintainer pushes a public commit titled after the bug class three days before the patched release. What went wrong?",
        "The fix disclosed the bug early; it should be built in the temporary private fork and merged at release.",
        [
          "Nothing serious, since the advisory is still a draft and stays private until it is published by maintainers.",
          "The commit should have been signed; unsigned commits are what let researchers link it to the advisory.",
          "The CVE was not requested first; a reserved CVE ID keeps fix commits hidden from public search results.",
        ],
        "Fix commits in the public repository can disclose a vulnerability before users can upgrade, so fixes are developed in the advisory's temporary private fork and merged at release time.",
      ],
      [
        "A new regression test for an advisory passes on both the vulnerable commit and the fix. What does that show?",
        "The test does not exercise the bug, so it proves nothing about the fix.",
        [
          "The fix is complete, since the test also confirms that no behavior changed.",
          "The vulnerable commit was patched already, so no advisory is needed at all.",
          "The bug only affects release branches, so the test belongs on backports only.",
        ],
        "A regression test proves a fix only if it fails on the vulnerable commit and passes on the fixed code and every supported release line.",
      ],
      [
        "Which item belongs in a public SECURITY.md?",
        "Supported versions, a private reporting channel, response timelines and safe harbor terms.",
        [
          "A working proof of concept for each past advisory, so reporters can avoid duplicates.",
          "The current list of open draft advisories with their target disclosure dates.",
          "The private keys reporters should use to encrypt reports sent to the security team.",
        ],
        "SECURITY.md states scope, supported versions, the private reporting channel, response timelines, safe harbor and credit policy, and keeps exploit details out because it is public.",
      ],
      [
        "What is the trade-off of notifying large downstream consumers under a short embargo before release?",
        "They can ship patches on release day, but a wider circle raises the chance of a leak.",
        [
          "They gain early access to the CVE ID, but GitHub then delays the public advisory by 90 days.",
          "They can review the fix privately, but the embargo makes the project ineligible to act as a CNA.",
          "They receive patches sooner, but embargoed advisories never reach the Dependabot alert feed.",
        ],
        "A short embargo lets distributions and major consumers ship patches on release day, at the cost of a wider circle that could leak details; on a leak, release immediately.",
      ],
      [
        "A maintainer wants a CVE ID for a GitHub repository advisory. What is the usual path?",
        "Request it from the draft advisory, since GitHub acts as a CVE Numbering Authority.",
        [
          "File a public issue on the CVE program's tracker with the draft advisory text attached.",
          "Publish the advisory first, since CVE IDs are only assigned after public disclosure.",
          "Ask the reporter to request it, since only finders may request IDs for open source.",
        ],
        "GitHub is a CVE Numbering Authority, so maintainers can request a CVE ID directly from a draft repository security advisory.",
      ],
    ],
  }),
  lesson({
    key: "incident-response",
    title: "Security incident response lifecycle",
    minutes: 41,
    summary:
      "Run a security incident through preparation, detection, containment, eradication, recovery and lessons learned, with clear roles, preserved evidence and the right notification clocks.",
    objectives: [
      "Walk an incident through each lifecycle phase with the decisions each phase requires",
      "Assign incident commander, communications and scribe roles and explain why the commander does not debug",
      "Choose between revoking and observing during containment, and compute notification deadlines from awareness time",
    ],
    notes: `
## Why this matters in production
The first hour of an incident decides whether evidence survives, whether the attacker is tipped off, and whether a legal notification clock started unnoticed. Teams that improvise lose logs to autoscalers and argue in a chat the attacker may be reading. A practiced lifecycle with named roles turns that hour into a checklist.

## The lifecycle
NIST SP 800-61 Revision 2 names four phases: preparation; detection and analysis; containment, eradication and recovery; and post-incident activity. SANS and CompTIA Security+ split the same work into preparation, identification, containment, eradication, recovery and lessons learned. Revision 3 (2025) maps incident response onto the NIST CSF 2.0 functions; the operational steps below still apply.

~~~text
 Preparation ---> Detection & analysis ---> Containment ---> Eradication ---> Recovery
      ^                    ^                     |                               |
      |                    +--- new evidence ----+                               |
      |                                                                          |
      +---------------------------- Lessons learned <----------------------------+
~~~

- **Preparation**: runbooks, log retention, an out-of-band channel, break-glass accounts, legal and provider contacts, tabletop practice.
- **Detection and analysis**: confirm, scope (tenants, credentials, since when), set severity and record when the organization became aware.
- **Containment**: stop the damage growing; short-term steps (revoke a token, isolate a pod) before long-term ones (patched build, tighter policy).
- **Eradication**: remove footholds such as backdoored images, new OAuth grants, deploy keys and malicious workflow changes.
- **Recovery**: restore from known-good artifacts, rotate secrets, watch for re-entry.
- **Lessons learned**: a blameless review within days (last lesson of this module).

## Severity and roles
| Level | Example | Response |
| --- | --- | --- |
| SEV1 | Confirmed cross-tenant exposure or attacker in production | Page now, commander, hourly executive and legal updates |
| SEV2 | Leaked production credential, no evidence of use | Page now, contain within hours |
| SEV3 | Exploitable bug found internally, no exposure evidence | Next business day, fix under SLA |
| SEV4 | Suspicious, unconfirmed signal | Triage in the queue |

The **incident commander** owns decisions and priorities and does not debug, so one person keeps the whole picture while experts dig. The **communications lead** handles customers, executives and status pages. The **scribe** keeps a UTC timeline of observations and decisions. A legal or privacy liaison decides notification duties.

## Evidence preservation
Before containment destroys it: export logs near their retention edge, snapshot volumes, copy suspicious images by digest and hash every file with sha256sum. Quarantine a compromised pod by relabeling it out of its Service and blocking its egress instead of deleting it. Record who collected what and when.

## Containment trade-offs
| Choice | Benefit | Cost | Prefer when |
| --- | --- | --- | --- |
| Revoke immediately | Stops abuse now | Tips off the attacker | Data is leaving or damage grows |
| Observe, then revoke | Maps every foothold first | Damage continues meanwhile | Persistence suspected, impact contained |
| Isolate the workload | Keeps evidence, stops traffic | Capacity loss | One host or pod is compromised |
| Rotate all secrets | Covers unknown exposure | Large outage risk | Scope of access is unknown |

## Notification clocks
Several regimes count from awareness. GDPR asks controllers to notify the supervisory authority within 72 hours of becoming aware of a personal data breach, where feasible. NIS2 requires an early warning within 24 hours and a notification within 72 hours for significant incidents. India's CERT-In directions require reporting covered incidents within 6 hours of noticing them. The US SEC rule differs: a Form 8-K within four business days after an incident is determined to be material. Counsel decides applicability; tooling only starts the clock.

~~~typescript
import { z } from "zod";

const Incident = z.strictObject({
  id: z.string().startsWith("INC-"),
  severity: z.enum(["SEV1", "SEV2", "SEV3", "SEV4"]),
  awareAt: z.iso.datetime(), // UTC with Z: when the organization became aware
  piiAffected: z.boolean(), // personal data affected or likely affected
  euDataSubjects: z.boolean(),
  nis2Entity: z.boolean(), // essential or important entity under NIS2
  certInCovered: z.boolean(), // a reportable incident type on systems in India
});

export interface Clock {
  regime: string;
  dueAt: string;
  what: string;
}

const HOUR_MS = 3_600_000;

export function notificationClocks(raw: unknown): Clock[] {
  const inc = Incident.parse(raw);
  const aware = Date.parse(inc.awareAt);
  const due = (hours: number): string => new Date(aware + hours * HOUR_MS).toISOString();
  const clocks: Clock[] = [];
  if (inc.certInCovered) clocks.push({ regime: "CERT-In", dueAt: due(6), what: "incident report" });
  // Legal decides "significant"; SEV1-SEV3 start the NIS2 clocks provisionally.
  if (inc.nis2Entity && inc.severity !== "SEV4") {
    clocks.push({ regime: "NIS2", dueAt: due(24), what: "early warning" });
    clocks.push({ regime: "NIS2", dueAt: due(72), what: "incident notification" });
  }
  if (inc.piiAffected && inc.euDataSubjects) {
    clocks.push({ regime: "GDPR", dueAt: due(72), what: "supervisory authority notice" });
  }
  // toISOString always emits one format, so string order equals time order.
  return clocks.sort((a, b) => a.dueAt.localeCompare(b.dueAt));
}
~~~

## Production failure modes
- **Evidence lost to automation:** the compromised pod is gone before anyone looks. Root cause: the autoscaler or an engineer deleted it. Detection: no artifacts in the case file. Fix: a quarantine runbook that relabels and snapshots before termination.
- **Attacker tipped off:** one token revoked, the attacker switches to a second deploy key. Root cause: containment before footholds were mapped. Fix: enumerate tokens, keys, OAuth apps and workflow changes, then revoke together when impact allows.
- **Everyone debugging:** five engineers investigate, nobody updates customers. Root cause: no declared commander. Fix: the first responder declares the incident and names roles in the first message.
- **Missed clock or compromised channel:** awareness time reconstructed days later, or coordination in a workspace the attacker controls. Fix: the scribe records awareness at declaration, and a pre-arranged out-of-band channel.

## Using the resource
The video walks through the incident response process as the Security+ exam lists it. Map each phase to the actions and NIST names in these notes, and note where these notes add roles, evidence handling and notification clocks.

## Interview drill
"At 02:10 UTC an alert shows your CI deploy token pushing images from an unfamiliar network. You are on call. What happens in the first hour?"

**Strong answer.** Declare an incident, name a commander and scribe, record awareness time and open the out-of-band channel. Pull registry and CI audit logs for the token, list images pushed since its last legitimate use, and block those digests at admission. Then revoke the token and any keys created with it together, quarantine affected workloads with snapshots, and brief legal on customer data scope.

**Weak answer.** Revoke the token, delete the new images and go back to bed. Evidence is destroyed, persistence is never found, and nobody knows whether malicious images already run in production.

## Lab
Run a 30-minute tabletop of the drill with two colleagues: assign roles, keep a UTC timeline and add one new fact every five minutes. Pass criterion: awareness time is recorded, every containment step lists the evidence preserved first, and notificationClocks gives the right deadlines for a chosen jurisdiction mix.
`,
    quiz: [
      [
        "A stolen deploy token is pushing images. Logs suggest the attacker also added a deploy key. What is the strongest containment approach?",
        "Map every foothold, then revoke the token and the key together while blocking the pushed digests.",
        [
          "Revoke only the token right away, then wait to see whether the attacker comes back through other paths.",
          "Leave all credentials active for a week so the investigation can watch every action the attacker takes.",
          "Rotate every secret in the company at once, since any narrower response could miss an unknown path.",
        ],
        "Revoking one credential before footholds are mapped can tip off an attacker who switches to another; enumerate access paths and revoke them together when impact allows.",
      ],
      [
        "A compromised pod was deleted by the autoscaler before anyone examined it. Which preparation step would have prevented the loss?",
        "A quarantine runbook that relabels the pod out of its Service and snapshots it before termination.",
        [
          "A higher replica count, so the autoscaler would not need to remove pods during an incident window.",
          "A longer liveness probe timeout, so the kubelet would keep restarting the pod instead of deleting it.",
          "A rule that only the incident commander may run kubectl, so no engineer can delete pods by accident.",
        ],
        "Evidence preservation comes before containment destroys it: quarantine a compromised pod by relabeling it out of its Service and blocking egress, and snapshot it, instead of deleting it.",
      ],
      [
        "Why should the incident commander avoid debugging during a SEV1?",
        "Someone must own decisions, priorities and the overall picture while experts investigate.",
        [
          "Commanders usually lack production access, so their commands would fail in any case.",
          "Debugging by the commander would invalidate the chain of custody for collected evidence.",
          "Regulators require that the person who declares an incident never touches the systems.",
        ],
        "The incident commander owns decisions and priorities and does not debug, so that one person keeps the whole picture while subject-matter experts investigate.",
      ],
      [
        "A personal data breach affecting EU residents is confirmed at 09:00 UTC Monday. When is the GDPR supervisory authority notice due, where feasible?",
        "By 09:00 UTC Thursday, 72 hours after the controller became aware of the breach.",
        [
          "By 09:00 UTC Tuesday, a full 24 hours after the controller became aware of the breach.",
          "Within four business days after the company decides the breach is material.",
          "Within 72 hours after the investigation finishes and the root cause is known.",
        ],
        "GDPR asks controllers to notify the supervisory authority within 72 hours of becoming aware of a personal data breach, where feasible, so recording awareness time matters.",
      ],
      [
        "Why is restoring a service from the existing, compromised deployment a recovery mistake?",
        "Recovery should come from known-good artifacts after eradication removes the attacker's footholds.",
        [
          "Recovery must wait until the lessons-learned review has assigned every action item an owner.",
          "Recovery from existing deployments resets the GDPR clock, which restarts the 72-hour window.",
          "Recovery is part of preparation, so restoring before a tabletop exercise skips a lifecycle phase.",
        ],
        "Eradication removes footholds such as backdoored images and new deploy keys; recovery then restores from known-good artifacts and rotates secrets while watching for re-entry.",
      ],
    ],
  }),
  lesson({
    key: "log-forensics",
    title: "Forensic log analysis and timeline reconstruction",
    minutes: 39,
    summary:
      "Reconstruct an incident timeline in UTC from application, identity, cloud and CI logs with jq, pivot on correlation IDs and indicators, and keep the logs trustworthy and free of secrets.",
    objectives: [
      "Identify which log source answers which forensic question and what each one misses",
      "Normalize JSON-lines logs from several sources into one UTC timeline with jq and pivot on IDs and indicators",
      "Explain how log integrity, retention and redaction decide whether a timeline can be trusted",
    ],
    notes: `
## Why this matters in production
Every incident question ends in logs: when it started, which tenants were touched, which credential was used. If logs are in three time zones, lack correlation IDs, rotated away or contain secrets, the answer is a guess, and so is the notification built on it. A reproducible timeline is the evidence that containment was complete and the notification scope right.

## Which source answers which question
| Source | Answers | Misses |
| --- | --- | --- |
| Application audit log | Which user and tenant did what to which object | Direct database access below the app |
| Identity provider log | Sign-ins, MFA, sessions and OAuth grants | What the session did afterward |
| Cloud control plane log | API calls with role, source IP and parameters | Data-plane reads unless enabled |
| CI and code-host audit log | Token use, workflow changes, deploy keys | Runtime behavior of deployed code |
| WAF and edge log | Request patterns, blocked payloads, client IPs | Authenticated business logic abuse |

## Correlation and time
A request ID or W3C Trace Context trace ID, created at the edge and propagated through services and into queue job payloads, joins an edge request to the write it caused. Without it you join on time and actor, which is weaker.

Normalize every timestamp to UTC in RFC 3339 form with a Z suffix before merging; local times with offsets sort wrongly as strings. Clock skew reorders close events, so treat events a second or two apart as concurrent unless a correlation ID orders them. jq's fromdateiso8601 accepts only whole-second timestamps ending in Z, so cut fractional seconds first.

~~~text
 app-audit.jsonl ----+
 idp-signins.jsonl --+--> normalize: {ts UTC, src, actor, action, ip, rid}
 cloudtrail/*.json --+         |
 ci-audit.jsonl -----+         v
                         window filter -> sort by ts -> timeline.jsonl
                                                   |
                       pivots: rid, actor, ip, token fingerprint, tenant
                                                   |
                                    findings + sha256 of every input file
~~~

## Building the timeline with jq
The script assumes the application and CI logs are JSON lines, one object per line. CloudTrail delivers JSON documents with a Records array, so they are flattened first.

~~~bash
#!/usr/bin/env bash
# Build one UTC timeline for an incident window from several JSON log sources.
set -euo pipefail
FROM="2026-03-14T08:00:00Z"
TO="2026-03-14T12:00:00Z"

# Records without a Z suffix are counted, not silently dropped: fix the emitter and re-run.
echo "non-UTC app records: $(jq -c 'select(.time | endswith("Z") | not)' app-audit.jsonl | wc -l)"

# Normalize to one shape. Cutting to 19 characters drops fractional seconds.
jq -c 'select(.time | endswith("Z")) | {ts: (.time[0:19] + "Z"), src: "app", actor: .user_id, action: .event, ip: .client_ip, rid: .request_id}' app-audit.jsonl > norm.jsonl

# CloudTrail: one gunzipped document per file with a Records array.
jq -c '.Records[] | {ts: .eventTime, src: "cloud", actor: .userIdentity.arn, action: .eventName, ip: .sourceIPAddress, rid: null}' cloudtrail/*.json >> norm.jsonl

# The CI audit export in this setup uses epoch milliseconds.
jq -c '{ts: (.["@timestamp"] / 1000 | floor | todateiso8601), src: "ci", actor: .actor, action: .action, ip: .actor_ip, rid: null}' ci-audit.jsonl >> norm.jsonl

# Window and sort. Every ts now has one format, so string order equals time order.
jq -s -c --arg from "$FROM" --arg to "$TO" 'map(select(.ts >= $from and .ts < $to)) | sort_by(.ts) | .[]' norm.jsonl > timeline.jsonl

# Pivot on an indicator: everything one IP touched, as a table.
jq -r --arg ip "203.0.113.7" 'select(.ip == $ip) | [.ts, .src, (.actor // "-"), .action, (.rid // "-")] | @tsv' timeline.jsonl

# Busiest actors in the window; a spike often means automation or a stolen token.
jq -s -c 'group_by(.actor) | map({actor: .[0].actor, events: length}) | sort_by(.events) | reverse | .[0:5]' timeline.jsonl

# Hash inputs and output so the timeline can be reproduced and defended later.
sha256sum app-audit.jsonl ci-audit.jsonl cloudtrail/*.json timeline.jsonl > evidence.sha256
~~~

jq -s loads everything into memory, which suits an incident window; for larger sets, query the log store and export only the window.

## Indicators of compromise
Pivot on source networks, user agents, token or key fingerprints, new OAuth grants, new deploy keys, workflow file changes and unusual sequences such as bulk export after a new sign-in. IP addresses alone are weak indicators because attackers use VPNs and cloud hosts; combine them with credential and behavior pivots.

## Integrity, retention and hygiene
Ship logs quickly to a separate account where application roles cannot delete them, with write-once retention such as object lock. Retention must outlast detection delays, which are often weeks; CERT-In directions, for example, require service providers in India to keep logs for 180 days. Never log secrets: redact authorization headers and cookies, and record tokens only as short hash fingerprints.

## Production failure modes
- **Out-of-order timeline:** a deploy appears after the breach it enabled. Root cause: one source logged local time with an offset and was sorted as a string. Detection: the non-UTC counter above. Fix: emit UTC with Z everywhere.
- **jq aborts mid-run:** fromdateiso8601 errors on milliseconds. Fix: cut to whole seconds or compare normalized strings.
- **Broken chain at the queue:** worker logs cannot be tied to the request that queued the job. Root cause: the trace ID never reached the job payload. Fix: propagate it and assert it in a worker log test.
- **Logs gone or leaking:** the key week rotated out at 14 days, or bearer tokens sit in request logs. Fix: tiered long-term retention, logger redaction rules and a CI check for secret patterns in log fixtures.

## Using the resource
The video shows how a SOC analyst reads logs field by field and separates normal events from suspicious ones. Apply that habit to the normalized shape above: who, what, from where and when in UTC. Then practice the jq pivots on your own JSON logs.

## Interview drill
"A tenant reports that their invoices appeared in another tenant's export. You have application audit, identity provider and CI audit logs. How do you establish what happened and since when?"

**Strong answer.** Normalize all three to UTC, find export events that returned the tenant's object IDs to another tenant, and pivot on their request IDs to the code path that served them. The CI log shows when that code shipped, which bounds the exposure window; list every tenant whose exports ran in it, hash the evidence and hand the list to the notification decision.

**Weak answer.** Search the logs for errors around the report time. The exposure produced successful responses, so the search finds nothing and the window stays unknown.

## Lab
Create three small JSON-lines files with a planted sequence: a sign-in from a new IP, a token creation, then bulk exports. Include one record with a local offset and one with milliseconds. Pass criterion: the script reports the non-UTC record, the timeline shows the sequence in order, and evidence.sha256 lists every input.
`,
    quiz: [
      [
        "A merged timeline shows a deploy after the breach it enabled. One source logs local time with an offset. What is the most likely cause?",
        "Offset timestamps were sorted as strings alongside UTC ones, which reorders events.",
        [
          "jq sort_by is not stable, so events with equal timestamps swap places on each run.",
          "CloudTrail delays delivery by minutes, so its events always appear after app events.",
          "The CI log uses epoch milliseconds, which jq sorts after any ISO 8601 timestamp.",
        ],
        "Timestamps must be normalized to UTC with a Z suffix before merging, because local times with offsets sort wrongly as strings and reorder the timeline.",
      ],
      [
        "A jq timeline script fails when it calls fromdateiso8601 on 2026-03-14T09:12:03.481Z. Why?",
        "fromdateiso8601 accepts only whole-second timestamps with Z, so the fraction must be cut first.",
        [
          "fromdateiso8601 requires an explicit +00:00 offset and rejects the Z suffix used in that value.",
          "fromdateiso8601 only parses dates before 2038 because it returns a signed 32-bit epoch value.",
          "fromdateiso8601 needs the --arg flag to pass the timestamp, so inline field values fail to parse.",
        ],
        "jq's fromdateiso8601 accepts only whole-second timestamps ending in Z, so fractional seconds must be cut before converting.",
      ],
      [
        "Worker logs cannot be tied to the API request that queued the job. What fixes this durably?",
        "Copy the trace or request ID into the job payload and assert it appears in worker logs.",
        [
          "Join worker and API logs on timestamps, since queue latency is bounded to a few seconds.",
          "Log the full job payload and request body in both services, so any field can be joined.",
          "Run the worker inside the API process, so both write to one log file in the same order.",
        ],
        "A request or trace ID generated at the edge must be propagated through services and into queue job payloads, so worker events can be joined to the request that caused them.",
      ],
      [
        "Why are source IP addresses weak indicators of compromise on their own?",
        "Attackers rotate through VPNs and cloud hosts, so IPs need credential and behavior pivots too.",
        [
          "IP addresses are personal data, so incident responders may not search logs for them at all.",
          "Cloud control plane logs never record source IPs, so the indicator only exists in edge logs.",
          "IPv6 addresses change every request by design, so matching them across sources is impossible.",
        ],
        "IP addresses are weak indicators alone because attackers use VPNs and cloud hosts; combine them with token fingerprints, new grants and unusual API sequences.",
      ],
      [
        "What is the trade-off of shipping logs to a separate account with write-once retention?",
        "Attackers in the app account cannot erase evidence, at the cost of storage and access setup.",
        [
          "Queries run faster because data is indexed twice, at the cost of losing correlation IDs.",
          "Secrets in logs become safe to keep, at the cost of slower writes from the application.",
          "Retention can drop to 14 days, at the cost of needing a second identity provider login.",
        ],
        "Logs shipped quickly to a separate account with write-once retention survive an attacker who controls application roles, which keeps the timeline trustworthy.",
      ],
    ],
  }),
  lesson({
    key: "postmortems",
    title: "Blameless post-incident reviews and runbooks",
    minutes: 39,
    summary:
      "Run a blameless post-incident review that finds contributing factors, produces owned action items, and turns findings into detection rules, regression tests, runbooks and honest MTTD and MTTR numbers.",
    objectives: [
      "Write a blameless review that explains decisions in context and lists contributing factors",
      "Produce action items with owners, due dates and types, including at least one detection improvement",
      "Compute MTTD and MTTR with explicit definitions and explain why medians belong next to means",
    ],
    notes: `
## Why this matters in production
An incident costs the same whether or not you learn from it. If reviews hunt for someone to blame, engineers stop reporting near misses and hide details, and the next incident arrives with the same gaps. A blameless review that ends in owned, tracked changes is the part of the incident that pays back.

## Blameless does not mean accountability-free
Blameless reviews assume people acted reasonably given what they knew, their tools and the pressure they were under. The question becomes "why did the system make this mistake easy and its consequences large". Accountability moves to owning the follow-up work.

"Human error" never ends an analysis. If an engineer pasted a production credential into a CI log, ask why it was long-lived, why CI masked nothing, why push protection missed it and why detection took two days.

## Contributing factors over a single root cause
A cross-tenant leak might need a cache key without the tenant ID, a review that missed it, no isolation test for cached queries and no alert on cross-tenant reads. A single "root cause" fixes one and leaves three. List every factor whose absence would have prevented the incident or reduced its impact.

## The review document
1. Summary and impact: what happened, who was affected, for how long.
2. UTC timeline from the forensic work: start, detection, declaration, containment, resolution.
3. Detection: how it was found, and how it should have been found sooner.
4. Contributing factors, grouped by prevent, detect and respond.
5. What went well, and where the team got lucky.
6. Action items, each with an owner, a due date and a tracking issue.
7. External communication: customer notice or published advisory.

Hold the meeting within about five business days and share the document widely inside the company.

~~~text
 incident ---> timeline (UTC) ---> review meeting ---> contributing factors
                                                            |
                    +---------------------+-----------------+----------------+
                    v                     v                                  v
             detection rule        regression test                    runbook update
          (alert on the signal)  (fails on the old bug)          (steps that were missing)
                    |                     |                                  |
                    +------> tracked action items with owner + due date <----+
                                          |
                          MTTD / MTTR trend reviewed each quarter
~~~

## Turning findings into durable changes
- **Detection rules**: a forensic signal, such as a deploy token used from a new network, becomes an alert with its own test fixture.
- **Regression tests**: the bug becomes a test that fails on the old code, like the advisory test in the disclosure lesson.
- **Runbooks**: every step someone improvised is written down for the next responder.

## Validating reviews and measuring response
MTTD is the mean time from incident start (earliest evidence in the timeline) to detection. MTTR is ambiguous in the industry (restore, recover, respond, resolve), so define it in writing; below it means detection to resolution. Means are dominated by outliers, so report medians too. For detection times of 12, 18, 25, 30 and 2,880 minutes, the mean is 2,965 / 5 = 593 minutes while the median is 25: one slow-detected leak drives the mean, and it is the one to study.

~~~typescript
import { z } from "zod";

const ActionItem = z.strictObject({
  title: z.string().min(10),
  kind: z.enum(["prevent", "detect", "mitigate", "process"]),
  owner: z.string().min(1), // a named person; a team alias owns nothing
  dueOn: z.iso.date(),
  issue: z.string().min(1), // tracker ID, so the item outlives the document
});

export const Review = z
  .strictObject({
    incidentId: z.string().min(1),
    startedAt: z.iso.datetime(), // earliest evidence in the UTC timeline
    detectedAt: z.iso.datetime(), // first alert or report
    resolvedAt: z.iso.datetime(), // impact ended and footholds removed
    actions: z.array(ActionItem).min(1),
  })
  .refine((r) => Date.parse(r.startedAt) <= Date.parse(r.detectedAt), {
    message: "detection cannot precede the start",
  })
  .refine((r) => Date.parse(r.detectedAt) <= Date.parse(r.resolvedAt), {
    message: "resolution cannot precede detection",
  })
  .refine((r) => r.actions.some((a) => a.kind === "detect"), {
    message: "every review needs at least one detection action item",
  });
export type Review = z.infer<typeof Review>;

const minutes = (a: string, b: string): number => (Date.parse(b) - Date.parse(a)) / 60_000;
const mean = (xs: readonly number[]): number => xs.reduce((s, x) => s + x, 0) / xs.length;

function median(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  const hi = s[mid] ?? Number.NaN;
  const lo = s[mid - 1] ?? Number.NaN;
  return s.length % 2 === 1 ? hi : (lo + hi) / 2;
}

export function responseStats(reviews: readonly Review[]): Record<string, number> {
  const ttd = reviews.map((r) => minutes(r.startedAt, r.detectedAt));
  const ttr = reviews.map((r) => minutes(r.detectedAt, r.resolvedAt));
  return { mttd: mean(ttd), medianTtd: median(ttd), mttr: mean(ttr), medianTtr: median(ttr) };
}
~~~

| Review style | Strength | Weakness | Use when |
| --- | --- | --- | --- |
| Blameless, contributing factors | Honest detail, fixes several layers | Slower to write | Every SEV1 and SEV2 |
| Single root cause (five whys) | Fast, easy to communicate | Stops at one factor, often a person | Small issues with one clear defect |
| Lightweight async template | Cheap, consistent | Misses cross-team discussion | SEV3 and SEV4 |

## Production failure modes
- **Rotting action items:** the same factor appears in three reviews. Root cause: items without owners, dates or tracking issues. Detection: open-item age by owner. Fix: schema-validated items and a monthly overdue review.
- **"Human error" conclusions:** the fix is "be more careful". Root cause: the review stopped at a person. Fix: require a technical control per factor.
- **Gamed metrics:** MTTR falls while customers complain. Root cause: incidents closed before footholds are removed. Detection: reopened incidents. Fix: define resolution precisely and audit a sample.
- **Unshared lessons:** another team repeats the incident. Fix: an internal review digest, and published advisories where customers are affected.

## Using the resource
The video walks through running a post-mortem meeting step by step. Map its steps onto the document structure above and watch how the facilitator keeps discussion on systems rather than individuals. Use its meeting flow with this lesson's action-item rules as exit criteria.

## Interview drill
"A production database credential leaked through a CI log and was used two days later. Leadership asks who is responsible. How do you run the review?"

**Strong answer.** Keep it blameless, build the UTC timeline and list contributing factors: a long-lived static credential, no log masking, no secret scanning on CI output, no alert on database logins from new networks. Action items: short-lived federated credentials, masking and scanning, a detection rule with a fixture and a credential-leak runbook, each with an owner and date.

**Weak answer.** Identify the engineer, require extra training and close the review. The long-lived credential and missing detection remain, and the next engineer will hide a similar mistake.

## Lab
Write a review for the incident response tabletop or the log forensics lab sequence. Validate it with the Review schema and compute responseStats across at least three reviews. Pass criterion: the schema passes, one detect item has a working rule and fixture, and you can explain any gap between mean and median.
`,
    quiz: [
      [
        "A review concludes that the root cause was human error because an engineer pasted a credential into a CI log. What should the facilitator ask next?",
        "Why the system let a long-lived credential reach a log unmasked and undetected for two days.",
        [
          "Whether the engineer completed the annual security training before the date of the incident.",
          "Who approved the engineer's production access, so that approver can share the responsibility.",
          "Whether the leak would have happened if a more senior engineer had handled the same change.",
        ],
        "Human error is never the end of a blameless analysis; the review asks why the system made the mistake easy and its consequences large.",
      ],
      [
        "Five incidents had detection times of 12, 18, 25, 30 and 2,880 minutes. What are the mean and median?",
        "Mean 593 minutes and median 25 minutes, so one outlier drives the mean.",
        [
          "Mean 25 minutes and median 593 minutes, so typical detection looks slow.",
          "Mean 593 minutes and median 30 minutes, so the two values are close.",
          "Mean 576 minutes and median 25 minutes, so one outlier drives the mean.",
        ],
        "For detection times of 12, 18, 25, 30 and 2,880 minutes the mean is 2,965 / 5 = 593 minutes while the median is 25, which is why medians are reported next to means.",
      ],
      [
        "The same contributing factor appears in three consecutive reviews. What is the most likely process gap?",
        "Action items lacked named owners, due dates or tracking issues, so nothing was finished.",
        [
          "Reviews were held too soon after incidents, before contributing factors were understood.",
          "The reviews were blameless, so nobody felt pressure to complete the follow-up work.",
          "MTTR was reported as a median, which hides repeated factors behind a single number.",
        ],
        "Action items need a named owner, a due date and a tracking issue; items without them rot, and the same factor reappears in later reviews.",
      ],
      [
        "During forensics you found that a deploy token was used from a new network. What is the durable follow-up?",
        "A detection rule for that signal with its own test fixture, tracked as a detect action item.",
        [
          "A note in the review document asking on-call engineers to watch token use more closely.",
          "A one-time search of last quarter's logs for the same network, closed once it finds nothing.",
          "A policy requiring deploy tokens to be rotated by hand after every incident that involves them.",
        ],
        "Signals found during forensics become detection rules with test fixtures, bugs become regression tests, and improvised steps become runbook updates.",
      ],
      [
        "Why prefer listing contributing factors over naming a single root cause for a cross-tenant cache leak?",
        "Several layers failed together, so fixing only one leaves the other gaps open.",
        [
          "A single root cause is required only for SEV1 incidents under most regulations.",
          "Contributing factors are faster to write, so reviews can close on the same day.",
          "Root causes must name a person, which is forbidden in a blameless review format.",
        ],
        "Security incidents usually need several failures at once, such as a missing tenant ID in a cache key, a missed review and no isolation test, so listing contributing factors fixes several layers.",
      ],
    ],
  }),
];
