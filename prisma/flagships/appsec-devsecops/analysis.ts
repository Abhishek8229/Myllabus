import { lesson } from "./material.ts";

export const analysis = [
  lesson({
    key: "sast-dast-sca",
    title: "SAST, DAST and SCA in a delivery pipeline",
    minutes: 40,
    summary:
      "Place SAST, DAST and SCA at the right pipeline stages, route their findings through SARIF with severity-based owners and SLAs, and keep blocking gates small enough that developers trust them.",
    objectives: [
      "Contrast what SAST, DAST and SCA detect and miss in a TypeScript web service",
      "Assign each scanner a pipeline stage, a blocking policy and an owner",
      "Build a SARIF-based gate that blocks only new high-severity findings",
    ],
    notes: `
## Why this matters in production
Teams that add three scanners in one sprint often end the quarter with thousands of open alerts, an overridden gate and no fewer vulnerabilities. Each scanner sees a different slice of the system, so the work is deciding where each runs, what it may block and who owns its findings.

## What each technique sees
- **SAST** (static application security testing) reads source code without running it. It models data flow from sources such as request parameters to sinks such as SQL text or \`child_process.exec\`, and points at a line. It misses runtime configuration and authorization logic that is wrong but well-typed: a BOLA that forgets one tenant filter looks like ordinary code.
- **DAST** (dynamic testing) sends requests to a running deployment. It finds missing headers, permissive CORS, reflected injection and cookie or TLS misconfiguration. It sees only what it reaches: an unauthenticated crawl covers a fraction of the routes, it cannot name the faulty line, and a full scan takes hours.
- **SCA** (software composition analysis) matches the dependency graph in the lockfile against advisory databases and license metadata, including transitive packages. It says nothing about your own code and, without reachability (lesson 51), cannot tell whether a vulnerable function is ever called.

~~~text
 commit -> PR checks ---------------> merge -> nightly -----------> release candidate
           | SAST on the change     |          | full SAST         | authenticated DAST
           | dependency review      |          | full SCA graph    | against staging
           v                        v          v                   v
     block: NEW high/critical  ------------ SARIF results ------------> code scanning
~~~

## SARIF as the common format
SARIF 2.1.0 is the OASIS standard JSON format for static analysis results. Each run names its \`tool.driver\` and \`rules\`, and each result carries a \`ruleId\`, locations and \`partialFingerprints\`, which code scanning uses to follow one alert across commits. Code scanning maps a rule's numeric \`security-severity\` with CVSS-style bands: 9.0 and above critical, 7.0 to 8.9 high, 4.0 to 6.9 medium, 0.1 to 3.9 low.

The gate below fails only on high or critical results absent from the target-branch baseline.

~~~typescript
import { readFileSync } from "node:fs";
import { z } from "zod";

const Rule = z.object({ id: z.string(), properties: z.record(z.string(), z.unknown()).optional() });
const Result = z.object({ ruleId: z.string(), partialFingerprints: z.record(z.string(), z.string()).optional() });
const Driver = z.object({ name: z.string(), rules: z.array(Rule).default([]) });
const Sarif = z.object({
  runs: z.array(z.object({ tool: z.object({ driver: Driver }), results: z.array(Result).default([]) })),
});

// Rule plus fingerprint identifies a finding, so a moved line is not "new".
// Tools that omit fingerprints need one computed (rule, file, snippet hash) first.
const key = (r: z.infer<typeof Result>) => r.ruleId + "|" + JSON.stringify(r.partialFingerprints ?? {});
const load = (path: string) => Sarif.parse(JSON.parse(readFileSync(path, "utf8")));

const head = load(process.argv[2] ?? "head.sarif");
const base = new Set(load(process.argv[3] ?? "base.sarif").runs.flatMap((run) => run.results.map(key)));

let blocking = 0;
for (const run of head.runs) {
  const score = new Map(
    run.tool.driver.rules.map((rule) => [rule.id, Number(rule.properties?.["security-severity"] ?? 0)] as const),
  );
  for (const result of run.results) {
    const severity = score.get(result.ruleId) ?? 0;
    if (severity >= 7.0 && !base.has(key(result))) {
      blocking += 1; // old findings stay in the backlog with their SLA; only new ones block
      console.error(run.tool.driver.name + ": new " + result.ruleId + " at " + String(severity));
    }
  }
}
process.exit(blocking > 0 ? 1 : 0);
~~~

## Ownership, SLAs and noise budgets
Route each finding to an owner automatically: CODEOWNERS of the flagged file for SAST, the service owner for DAST and SCA. Start an SLA clock per severity, for example 7 days for critical, 30 for high and 90 for medium. Give the gate a noise budget: a rule blocks only while its false-positive rate, measured from dismissals, stays under about 10%.

| Technique | Best stage | Blocks? | Strength | Blind spot |
| --- | --- | --- | --- | --- |
| SAST | PR (changed code), nightly (full) | New high/critical only | Exact line, runs before deploy | Logic and config flaws, unmodeled libraries |
| DAST | Staging before release | Rarely; files tickets | Real headers, cookies, responses | Unreached routes, no line numbers |
| SCA | PR (dependency review), nightly | New high/critical advisories, licenses | Covers third-party and transitive code | Reachability, your own code |

## Production failure modes
- **Gate fatigue:** developers add skip labels weekly. Root cause: the gate blocks on medium and pre-existing findings. Detection: bypasses per week. Fix: block only new high or critical results from precise rules.
- **Green DAST, untested app:** the nightly scan never logs in, so it covers only the login page. Detection: compare requested paths with the route manifest from lesson 4. Fix: authenticated scans with a dedicated test tenant.
- **Vanishing alerts:** half the SAST alerts disappear after a second workflow is added. Root cause: both upload with the same tool and category, and each upload replaces the other for that commit. Fix: a unique \`category\` per analysis.

## Using the resource
The video compares SAST and DAST at an introductory level. Place each technique it describes on the pipeline diagram and write one finding in this course's TypeScript service that each would catch and the other would miss, then add SCA yourself.

## Interview drill
"Your organization runs SAST, DAST and SCA, has 6,000 open findings, and developers bypass the security gate every week. You have one quarter. What do you change?"

**Strong answer.** Measure first: false-positive rate per rule, time to fix per severity, bypass counts. Block only new high or critical findings from precise rules, move the rest into an owned backlog with SLA clocks, dedupe across tools through SARIF fingerprints, and report new criticals and time to fix rather than the total.

**Weak answer.** "Make every scanner block at medium so nothing slips through." Blocking on noise raises bypasses and leaves the 6,000 findings without owners.

## Lab
Introduce a string-concatenated SQL query on a branch, produce SARIF from any SAST tool for the base and head commits, and run the gate. Pass criterion: the gate fails on the new finding only, and passes when the same finding already exists in the base SARIF.
`,
    quiz: [
      [
        "A route that forgets its tenant filter shipped a BOLA even though SAST ran on the pull request. What is the most likely reason SAST missed it?",
        "The query is ordinary, well-typed code, so no value flows from a source to any modeled sink.",
        [
          "SAST tools skip TypeScript files that use generics, so typed query builders are never analyzed.",
          "SAST analyzes only the default branch, so code in a pull request is not scanned before it merges.",
          "SAST deduplicates findings by rule ID, so the BOLA was folded into an older SQL injection alert.",
        ],
        "SAST models flows from sources to dangerous sinks, so missing authorization logic such as a forgotten tenant filter looks like ordinary code and usually goes unreported.",
      ],
      [
        "A SARIF rule carries a security-severity of 7.4. Which severity does GitHub code scanning show for its alerts?",
        "High",
        ["Critical", "Medium", "Low"],
        "Code scanning maps security-severity with CVSS-style bands: 9.0 and above critical, 7.0 to 8.9 high, 4.0 to 6.9 medium and 0.1 to 3.9 low.",
      ],
      [
        "Where does a full authenticated DAST scan fit best in the delivery pipeline?",
        "Against a staging deployment before release, since it needs a running app and takes long.",
        [
          "In every pull request job before tests, since it reads the changed source files directly.",
          "In a pre-commit hook on each laptop, since it needs only the lockfile and no deployment.",
          "Only in production after release, since staging never has the same routes or headers.",
        ],
        "DAST needs a running deployment and a full authenticated scan can take hours, so it belongs against staging before release rather than in every pull request.",
      ],
      [
        "Two CodeQL workflows upload SARIF for the same commit with the same category, and half the alerts vanish. What happened?",
        "Uploads from the same tool and category replace each other's results for that commit.",
        [
          "Code scanning keeps only the first upload per commit and silently drops every later one.",
          "Alerts from different workflows are merged by ruleId, so duplicate rules cancel each other.",
          "Code scanning rejects SARIF files unless every single result includes partialFingerprints.",
        ],
        "A SARIF upload replaces earlier results from the same tool and category for that commit, so each analysis needs its own category.",
      ],
      [
        "Why does the SARIF gate compare head results against a baseline from the target branch?",
        "So only findings introduced by the change block the merge, while older ones stay tracked.",
        [
          "So the gate can rerun the scanner on the base commit and skip analyzing the head commit.",
          "So findings on the base branch are auto-dismissed as false positives after one week.",
          "So the scanner can raise the severity of any finding that appears on both branches.",
        ],
        "Comparing against the target-branch baseline lets the gate block only findings the change introduces, while existing findings stay in an owned backlog with SLA clocks.",
      ],
    ],
  }),
  lesson({
    key: "codeql-basics",
    title: "CodeQL foundations: databases, queries and code scanning",
    minutes: 38,
    summary:
      "Explain how CodeQL extracts a JavaScript and TypeScript codebase into a queryable database, read and write a basic QL query, and run code scanning with pinned actions and a deliberate query suite.",
    objectives: [
      "Describe extraction, the CodeQL database and how queries produce SARIF",
      "Read and write a QL query using classes, predicates and from-where-select",
      "Configure a least-privilege code scanning workflow and manage the alert lifecycle",
    ],
    notes: `
## Why this matters in production
CodeQL is the SAST engine behind GitHub code scanning, and many teams run its defaults unexamined. Knowing how the database is built and queries are evaluated explains why an alert appears or does not, and how to extend the analysis.

## From code to database
The CodeQL CLI runs a language extractor over the source tree. For compiled languages the extractor observes the build. For JavaScript and TypeScript it parses the source files directly, so no build is required (\`build-mode: none\`). The extractor writes a relational representation: tables for AST nodes, types, control flow, files and locations. \`codeql database create\` builds this database once per commit, and \`codeql database analyze\` evaluates query packs against it and writes SARIF.

~~~text
 source tree --extract--> CodeQL database --evaluate--> SARIF ------> code scanning
 (.ts, .js)   parse, AST,  relations: exprs,  query packs,   rules,       alerts per branch,
              types, CFG   calls, locations   suites, models results,     PR annotations,
                                                             fingerprints dismissals
~~~

## QL in one page
QL is a declarative logic language descended from Datalog, with object-oriented syntax. A **predicate** describes a relation and holds for exactly the tuples that satisfy it. A **class** is a set of values defined by its characteristic predicate. A query reads as from (declare typed variables), where (constrain them), select (report them). There are no loops and no mutation: the evaluator computes every satisfying tuple, including recursive predicates, until it reaches a fixed point.

~~~ql
/**
 * @name Direct call to eval
 * @description Finds direct calls to eval, which runs a string as code.
 * @kind problem
 * @problem.severity warning
 * @precision high
 * @id acme/js/direct-eval
 * @tags security
 *       external/cwe/cwe-95
 */

import javascript

// A class is a set: every call expression whose callee is named eval.
class EvalCall extends CallExpr {
  EvalCall() { this.getCalleeName() = "eval" }
}

from EvalCall call
where not call.getFile().getRelativePath().matches("%test%")
select call, "Direct call to eval runs a string as code."
~~~

This query is syntactic: it reports every \`eval\` call whatever its argument. Lesson 47 adds data flow so only attacker-influenced values are reported.

## Query suites
Query packs ship suites. The default suite (\`code-scanning\`) keeps high-precision queries tuned for few false positives. \`security-extended\` adds security queries with lower precision or severity, and \`security-and-quality\` adds maintainability queries on top. Block pull requests on the default suite, run security-extended on a schedule, and promote individual rules into the gate after triage shows they are precise in your code.

## A code scanning workflow you own
Default setup is a toggle GitHub manages. Advanced setup is a workflow you own, needed for custom packs, pinned versions and path filters.

~~~yaml
name: codeql
on:
  pull_request:
    branches: [main]
  push:
    branches: [main]
  schedule:
    - cron: "27 3 * * 1" # weekly: rescans unchanged code with updated queries
permissions: {}
jobs:
  analyze:
    runs-on: ubuntu-24.04
    timeout-minutes: 30
    permissions:
      contents: read
      security-events: write # upload SARIF to code scanning
      actions: read # workflow run details, needed in private repositories
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: github/codeql-action/init@819595899d1cfe1cc8699600736abce75d59edb3 # v4.39.6
        with:
          languages: javascript-typescript
          build-mode: none # extracted from source, no build step
          config-file: ./.github/codeql/codeql-config.yml
      - uses: github/codeql-action/analyze@819595899d1cfe1cc8699600736abce75d59edb3 # v4.39.6
        with:
          category: "/language:javascript-typescript"
~~~

The config file holds \`queries\` and \`paths-ignore\` entries for generated code. Keep init and analyze on the same action commit.

## The alert lifecycle
An alert opens when an analysis of a branch reports a result with a new fingerprint; pull request results appear as diff annotations. An alert closes as fixed when a later analysis of the same branch and category no longer reports it. A human can dismiss it as false positive, won't fix or used in tests, with a comment, and it stays dismissed while its fingerprint matches.

| Setup | Control | Effort | Use when |
| --- | --- | --- | --- |
| Default setup | Low: GitHub picks suite and triggers | Minutes | Many repositories, standard frameworks |
| Advanced setup, built-in suites | Medium: triggers, paths, suite | One workflow per repository | Monorepos, path filters, pinned actions |
| Advanced setup with custom packs | High: own queries and models | Pack maintenance and tests | Internal frameworks, incident-driven rules |

## Production failure modes
- **Silent zero alerts:** months without findings. Root cause: \`paths-ignore\` excluded the source folder, or the language was never configured. Detection: the analyze log and the tool status page report how many files were extracted. Fix: correct paths plus a seeded canary fixture that must always alert.
- **Upload denied:** analyze fails with "Resource not accessible by integration". Root cause: the job lacks \`security-events: write\`. Fix: grant it on that job only.
- **Version skew:** init and analyze on different action releases after a partial bump. Fix: group the codeql-action updates in the update bot.

## Using the resource
The video walks through enabling a CodeQL workflow in GitHub Actions. Compare its workflow with the one above: how actions are referenced, which permissions are granted and which suite runs, and decide whether each difference matters for security.

## Interview drill
"A team says CodeQL does not work for them because it found nothing in six months on a 400,000-line TypeScript monorepo. How do you investigate?"

**Strong answer.** Verify extraction first: files extracted per run, excluded paths and generated code. Then check the suite, whether pull requests and the default branch are both analyzed, and whether categories collide. Seed a canary fixture with a known injection and confirm it alerts before considering custom models.

**Weak answer.** "Replace CodeQL with a different scanner." Without diagnosing extraction and configuration, the new tool inherits the same blind spots.

## Lab
Build a database locally and run both the eval query and the security-extended suite:

~~~bash
codeql database create db --language=javascript-typescript --source-root .
codeql database analyze db direct-eval.ql --format=sarif-latest --output=eval.sarif
codeql database analyze db --download codeql/javascript-queries:codeql-suites/javascript-security-extended.qls --format=sarif-latest --output=ext.sarif
jq '.runs[0].results | length' eval.sarif ext.sarif
~~~

Pass criterion: a seeded \`eval\` call in a non-test file is reported, the same call under a test folder is not, and you can explain the result count difference between the two files.
`,
    quiz: [
      [
        "Why can a CodeQL workflow for a TypeScript service use build-mode none?",
        "The extractor parses JavaScript and TypeScript source directly, so no build is observed.",
        [
          "The action compiles TypeScript to JavaScript first and then extracts only the emitted output.",
          "The analyze step downloads a prebuilt database for each commit from the code scanning service.",
          "Build mode none skips data flow analysis, which is the trade-off accepted for faster TS scans.",
        ],
        "For JavaScript and TypeScript the CodeQL extractor parses source files directly, so no build step has to be observed and build-mode none is supported.",
      ],
      [
        "In QL, what does a class such as EvalCall with a characteristic predicate represent?",
        "The set of values that satisfy its characteristic predicate.",
        [
          "A mutable object created once per AST node during a tree walk.",
          "A table that the extractor writes for every eval in the source.",
          "A function that the evaluator calls in a loop until it returns true.",
        ],
        "A QL class is a set of values defined by its characteristic predicate, and the evaluator computes all satisfying tuples declaratively rather than by looping or mutating objects.",
      ],
      [
        "A team wants a blocking pull request check plus broader coverage. Which suite arrangement fits best?",
        "Block on the default suite and run security-extended on a schedule for triage.",
        [
          "Block on security-and-quality, since more queries in the gate means fewer escapes.",
          "Block on security-extended alone, since its queries have the fewest false positives.",
          "Run the default suite weekly only, since PR analysis cannot select a query suite.",
        ],
        "The default code-scanning suite keeps high-precision queries suitable for blocking, while security-extended adds lower-precision queries that are better triaged on a schedule before promotion.",
      ],
      [
        "A code scanning job fails to upload results with 'Resource not accessible by integration'. Which change fixes it?",
        "Grant security-events: write on the analyze job.",
        [
          "Set persist-credentials: true on the checkout step.",
          "Grant contents: write on the analyze job instead.",
          "Add id-token: write at the top of the workflow file.",
        ],
        "Uploading SARIF to code scanning needs the security-events write permission on the analyzing job; contents write or credential persistence do not grant it.",
      ],
      [
        "A developer removes a flagged eval call and the pull request merges to main. What happens to the alert?",
        "It closes as fixed when a later analysis of that branch and category stops reporting it.",
        [
          "It stays open until someone dismisses it manually with the reason won't fix and a comment.",
          "It closes only after the weekly scheduled run, since merges to main are never analyzed.",
          "It is deleted from history so that its fingerprint can be reused by an unrelated alert.",
        ],
        "A code scanning alert closes as fixed when a later analysis of the same branch and category no longer reports its result.",
      ],
    ],
  }),
  lesson({
    key: "codeql-custom",
    title: "Custom CodeQL taint-tracking queries",
    minutes: 90,
    summary:
      "Write, test and ship a custom CodeQL path query that tracks remote input into RegExp construction, using the DataFlow::ConfigSig and TaintTracking::Global module API with complete metadata.",
    objectives: [
      "Define sources, sinks and barriers in a DataFlow::ConfigSig module",
      "Write complete path-problem query metadata that code scanning can rank",
      "Test a custom query with qltest fixtures and ship it in a versioned query pack",
    ],
    notes: `
## Why this matters in production
Standard queries do not know your internal fetch wrapper, query builder or escaping helper. A custom query turns a lesson learned the hard way, such as the ReDoS incident from Module 3, into a check that stops the same bug from merging anywhere.

## The module-based data flow API
Current CodeQL libraries express a flow analysis as a parameterized module that implements \`DataFlow::ConfigSig\`:

- \`isSource(DataFlow::Node n)\`: where attacker data enters. \`RemoteFlowSource\` already models Express, Fastify and many other framework inputs.
- \`isSink(DataFlow::Node n)\`: the dangerous argument.
- \`isBarrier(DataFlow::Node n)\`: nodes where flow stops, such as a vetted escaping function's result.
- Optional \`isAdditionalFlowStep(DataFlow::Node a, DataFlow::Node b)\`: edges the library cannot see.

\`DataFlow::Global<Config>\` follows values passed unchanged. \`TaintTracking::Global<Config>\` also follows derived values through concatenation, template literals and similar steps, which injection queries almost always need. The older class-based \`TaintTracking::Configuration\` style is deprecated.

~~~text
 req.query.q              source (RemoteFlowSource)
     |  typeof and length checks do not sanitize pattern syntax
     v
 anchored(q) --> "^" + pattern + "$"     taint step: concatenation
     |
     v
 new RegExp(<arg 0>)      sink: reported with the whole path
 escapeRegExp(q) --X      barrier: flow stops at the escaped result
~~~

## The query
~~~ql
/**
 * @name Regular expression built from remote input
 * @description Passing remote input to the RegExp constructor lets an attacker
 *              supply a pattern with catastrophic backtracking or change what it matches.
 * @kind path-problem
 * @problem.severity error
 * @security-severity 7.5
 * @precision high
 * @id acme/js/remote-input-regexp
 * @tags security
 *       external/cwe/cwe-730
 *       external/cwe/cwe-400
 */

import javascript

module RemoteRegExpConfig implements DataFlow::ConfigSig {
  // Request parameters, bodies, headers and other modeled framework inputs.
  predicate isSource(DataFlow::Node n) { n instanceof RemoteFlowSource }

  // The pattern argument of both RegExp(...) and new RegExp(...).
  predicate isSink(DataFlow::Node n) {
    n = DataFlow::globalVarRef("RegExp").getAnInvocation().getArgument(0)
  }

  // lodash's escapeRegExp turns any input into a literal pattern, so flow stops.
  predicate isBarrier(DataFlow::Node n) {
    n = API::moduleImport("lodash").getMember("escapeRegExp").getACall()
  }
}

module RemoteRegExpFlow = TaintTracking::Global<RemoteRegExpConfig>;

import RemoteRegExpFlow::PathGraph

from RemoteRegExpFlow::PathNode source, RemoteRegExpFlow::PathNode sink
where RemoteRegExpFlow::flowPath(source, sink)
select sink.getNode(), source, sink, "This regular expression is built from $@.",
  source.getNode(), "remote input"
~~~

The metadata is part of the contract with code scanning:

- \`@kind path-problem\` requires importing the flow module's \`PathGraph\` and selecting the alert element, the source and sink path nodes and a message.
- \`@problem.severity\` (error, warning, recommendation) is the alert level; \`@security-severity\` (0.0 to 10.0) maps to the severity bands, so 7.5 shows as high.
- \`@precision\` (low, medium, high, very-high) states the expected false-positive rate; claim only what triage measured.
- \`@id\` must be unique and stable, because alert history and dismissals are keyed to it.
- \`@tags\` carry \`security\` and CWE tags.

The standard pack already ships \`js/regex-injection\`. Writing this version teaches the API and lets you add organization-specific sinks and barriers.

## Testing with qltest
Each test directory holds a fixture, a \`.qlref\` file naming the query and an \`.expected\` file with the accepted output.

~~~yaml
# queries/qlpack.yml
name: acme/js-security-queries
version: 1.4.2
dependencies:
  codeql/javascript-all: "*" # resolved version is pinned in codeql-pack.lock.yml
---
# test/qlpack.yml
name: acme/js-security-queries-tests
version: 0.0.0
dependencies:
  acme/js-security-queries: "*"
extractor: javascript
tests: .
~~~

~~~typescript
// test/RemoteRegExp/app.ts: positive and negative cases side by side
import express from "express";
import { escapeRegExp } from "lodash";

const app = express();

function anchored(pattern: string): RegExp {
  return new RegExp("^" + pattern + "$"); // positive: through a helper and concatenation
}

app.get("/search", (req, res) => {
  const q = req.query.q;
  if (typeof q !== "string" || q.length > 100) {
    res.status(400).end(); // type and length checks do not neutralize pattern syntax
    return;
  }
  const direct = new RegExp(q, "i"); // positive: direct
  const helper = anchored(q); // positive: reported at the sink inside anchored()
  const escaped = new RegExp(escapeRegExp(q), "i"); // negative: barrier
  const fixed = /^[a-z0-9-]+$/; // negative: constant pattern
  res.json({ direct: direct.test("x"), helper: helper.test("x"), escaped: escaped.test("x"), fixed: fixed.test(q) });
});
~~~

~~~bash
codeql pack install queries && codeql pack install test   # writes the lock files
codeql test run test/RemoteRegExp     # extracts app.ts, runs the query, diffs with .expected
codeql test accept test/RemoteRegExp  # only after reviewing the actual output by hand
~~~

A path query's expected output lists \`edges\`, \`nodes\` and a \`#select\` section; both positives must appear in \`#select\` and the escaped and constant lines must not.

| Barrier option | Precision | Maintenance | Risk |
| --- | --- | --- | --- |
| API graph match on one package export | High | Update when the import path changes | Misses re-exports through wrappers |
| Callee name match anywhere | Low | None | Any broken function with that name silences alerts |
| Model pack sanitizer or summary data | High | YAML per package, versioned | Needs tests to prove it applies |
| Dismiss each alert in the UI | None | Per alert, forever | Hides the next real bug of the same shape |

## Production failure modes
- **Zero results:** the query finds nothing in a service built on an in-house RPC framework. Root cause: its inputs are not modeled as \`RemoteFlowSource\`. Detection: selecting every \`RemoteFlowSource\` returns no rows there. Fix: model the framework (lesson 49).
- **Name-based barrier silences real bugs:** a homegrown \`escapeRegExp\` that forgets the backslash character passes. Fix: match the vetted export through API graphs and test the helper itself.
- **Reset history:** renaming \`@id\` closes every old alert and opens new ones without their dismissals. Fix: treat IDs as a public API.

## Using the resource
The talk introduces CodeQL with examples and CI integration. Translate any class-based configuration you see into the module API above and confirm it compiles with \`codeql query compile\`.

## Interview drill
"After a ReDoS outage caused by a search filter, leadership wants a check that prevents it across 80 TypeScript repositories. Walk through what you build."

**Strong answer.** A path query from \`RemoteFlowSource\` to RegExp construction, a barrier for the vetted escaping helper, and qltest fixtures that include the incident's exact code. Run it across all repositories with multi-repository variant analysis first, set \`@precision\` from the measured results, ship it in a versioned pack and block only new results.

**Weak answer.** "Fail CI whenever the text new RegExp appears." A grep cannot tell constant patterns from tainted ones, floods teams with noise and misses \`RegExp(...)\` called without \`new\`.

## Lab
Write the query and fixture above, then add a third positive that builds the pattern with an array join. Pass criterion: \`codeql test run\` passes with exactly three \`#select\` rows, and changing the escaped line to pass \`q\` straight to the constructor makes the test fail with a fourth row.
`,
    quiz: [
      [
        "A custom query using DataFlow::Global reports new RegExp(q) but misses a pattern built by concatenating q with anchors. Why?",
        "DataFlow::Global follows only unchanged values; TaintTracking::Global also follows derived strings.",
        [
          "Concatenation creates a new RemoteFlowSource node, which hides the original request parameter.",
          "The sink matches only calls written without new, so concatenated patterns are not covered.",
          "Global flow stops at string literals, so any anchor character ends the path in both APIs.",
        ],
        "DataFlow::Global tracks values passed unchanged, while TaintTracking::Global also follows derived values through concatenation and similar string steps.",
      ],
      [
        "A team renames a query's @id from acme/js/regexp to acme/js/remote-input-regexp. What happens to existing alerts?",
        "Old alerts close and new ones open, so dismissals and history do not carry over.",
        [
          "Alerts keep their full history, since code scanning matches alerts by the @name field.",
          "Nothing changes, because code scanning tracks alerts only by their file and line number.",
          "All alerts become dismissed, since a renamed query inherits the previous dismissal state.",
        ],
        "Alert history and dismissals are keyed to the query @id, so renaming it closes old alerts and opens new ones without their triage decisions.",
      ],
      [
        "Which barrier definition is the most precise for a vetted lodash escaping helper?",
        "Match calls to escapeRegExp imported from lodash through API graphs.",
        [
          "Match any call whose callee is named escapeRegExp, wherever it is defined.",
          "Treat every string that passed a length check of 100 characters as safe.",
          "Mark every module that imports lodash as a barrier for all request input.",
        ],
        "Matching the vetted export through API graphs avoids trusting any function that merely shares the escapeRegExp name.",
      ],
      [
        "What does @kind path-problem require of the query's select clause?",
        "The alert element, the source path node, the sink path node and a message.",
        [
          "Only the sink node and a message, while the PathGraph is inferred from metadata.",
          "A numeric security-severity value, the sink location and the source file name.",
          "The source node, a list of all intermediate nodes and the CWE tag of the query.",
        ],
        "A path-problem query imports the flow module's PathGraph and selects the alert element, the source and sink path nodes and a message so code scanning can show each step.",
      ],
      [
        "A custom query finds nothing in a service whose handlers read input through an in-house RPC framework. What is the most likely cause?",
        "The RPC inputs are not modeled as RemoteFlowSource, so no source ever matches.",
        [
          "TaintTracking::Global ignores flows that cross more than three function boundaries.",
          "Path queries report only flows inside one file, and the RPC layer lives in a package.",
          "The barrier on escapeRegExp matches all calls, so every path in the service is cut.",
        ],
        "If an in-house framework's inputs are not modeled as RemoteFlowSource, a query that starts from remote sources has no sources to track in that service.",
      ],
    ],
  }),
  lesson({
    key: "sources-sinks",
    title: "Sources, sinks and responsible false-positive triage",
    minutes: 38,
    summary:
      "Triage taint findings by reasoning about reachability, attacker control, sanitization and impact, record dismissals with evidence, and fix false-positive classes by modeling sanitizers instead of suppressing.",
    objectives: [
      "Trace a value from source to sink by hand and decide whether a finding is exploitable",
      "Choose between true positive, false positive, won't fix and used in tests with written evidence",
      "Measure and improve the precision of a custom query",
    ],
    notes: `
## Why this matters in production
Every scanner result costs engineering time, and every dismissal is a security decision. A wrong dismissal is worse than a missing rule: it records that the bug was judged safe, and the alert stays dismissed while its fingerprint matches.

## Manual taint reasoning
Manual review uses the same vocabulary as CodeQL. A **source** is where untrusted data enters, a **step** propagates it, a **sanitizer** makes it safe for one specific sink, and a **sink** is where it causes harm. Read backwards from the sink: what is the argument, where does each part come from, and is any transformation on the way a real sanitizer for this sink? Sanitizers are sink-specific. HTML escaping protects an HTML body, not SQL text. \`Number.parseInt\` makes a value safe for a numeric SQL position. An allowlist lookup that maps input to constants works for every sink because only constants come out.

~~~typescript
import type { Request, Response } from "express";
import type { Pool } from "pg";

// Allowlist: maps request text to a fixed SQL identifier.
const SORT_COLUMNS = { created: "created_at", total: "total_cents" } as const;
type SortKey = keyof typeof SORT_COLUMNS;
const isSortKey = (v: unknown): v is SortKey =>
  typeof v === "string" && Object.hasOwn(SORT_COLUMNS, v);

export async function listInvoices(req: Request, res: Response, db: Pool, tenantId: string) {
  const sort = req.query.sort; // SOURCE: attacker-controlled query string
  const column = isSortKey(sort) ? SORT_COLUMNS[sort] : "created_at"; // SANITIZER: only constants leave
  const status = String(req.query.status ?? "open"); // SOURCE: still tainted

  // SINK (SQL text): only constants reach it. An alert here is a false positive.
  const sql =
    "SELECT id, total_cents FROM invoices WHERE tenant_id = $1 AND status = $2 ORDER BY " + column;

  // status is tainted but travels as bound parameter $2, never as SQL text.
  const result = await db.query(sql, [tenantId, status]);

  // SINK (HTML response): status is reflected unescaped. This is a true positive (XSS).
  res.type("html").send("<p>" + String(result.rowCount) + " invoices with status " + status + "</p>");
}
~~~

## The triage workflow
Answer four questions in order and write the answers into the alert comment:

1. **Reachable?** Is the code deployed and the route exposed?
2. **Attacker-controlled?** Which principal controls the source: anonymous user, tenant member, admin or an internal service?
3. **Sanitized for this sink on every path?** A sanitizer on one branch of an \`if\` leaves the other open.
4. **Impact?** What the sink does, which data it touches and the blast radius from Module 1.

~~~text
 alert --> reachable? --no--> delete dead code or "won't fix" with evidence
             | yes
             v
         attacker-controlled? --no--> false positive: name the trusted source
             | yes
             v
         sanitized for THIS sink on every path? --yes--> false positive: model the sanitizer
             | no
             v
         true positive --> fix + regression test --> variant search for the same pattern
~~~

| Outcome | Meaning | Required evidence | Follow-up |
| --- | --- | --- | --- |
| True positive | Exploitable or would be with small changes | Path, principal, impact | Fix, regression test, variant analysis |
| False positive | The tool is wrong about this flow | The sanitizer or constraint, with file and line | Model it so the class disappears |
| Won't fix | Real, but the risk is accepted | Risk acceptance with owner, reason and expiry | Re-review at expiry |
| Used in tests | Only test code is affected | Path is under test fixtures | Exclude test paths or classify them |

## Model, do not suppress
When many false positives share one cause, fix the cause. Standard queries are built on Customizations libraries that declare abstract \`Source\`, \`Sink\` and \`Sanitizer\` classes. A query in your own pack can import the standard library for SQL injection and add a subclass of its \`Sanitizer\` for the vetted helper; the standard configuration picks up every subclass in the evaluation. For your own queries, add the helper to \`isBarrier\`. A fixture test proves the false-positive class is gone and a nearby true positive remains.

## Measuring precision
Sample results, label each and compute precision as true positives divided by all labeled results. Example: 50 sampled results with 41 true positives and 9 false positives give 41 / 50 = 82%. Set \`@precision\` from that number with a team rule, for example high only above 90%. Measure recall separately with seeded fixtures.

## Production failure modes
- **Stale dismissal:** a refactor removes the sanitizer behind an old false-positive dismissal, and the matching fingerprint keeps the alert dismissed. Fix: re-review dismissals in files changed since the decision.
- **Wrong sanitizer for the sink:** HTML escaping before SQL concatenation is marked safe. Fix: require the evidence to name the sink type.
- **Bulk dismissal under deadline:** 200 alerts closed in an hour with one comment. Detection: dismissal rate per user per day. Fix: per-alert evidence and a second reviewer, who is not the code's author, for high severities.

## Using the resource
The video teaches code review by following data from sources to sinks. Apply its method to the handler above before rereading the annotations, and check that you reach the same two conclusions.

## Interview drill
"A developer dismissed 30 SQL injection alerts as false positive with the comment 'we use an ORM'. You find two of them are raw query calls. How do you handle it and prevent recurrence?"

**Strong answer.** Reopen all 30, fix and test the two raw calls and search for variants. For the other 28, record per-alert evidence of parameterization or model the ORM's safe API. Then require sink-specific evidence for dismissals and a second reviewer for high severities.

**Weak answer.** "Fix the two and leave the rest dismissed." The comment was never evidence, so the other 28 decisions are unverified, and the process that produced them is unchanged.

## Lab
Run security-extended on a sample repository and triage ten alerts with the four questions. Pass criterion: each alert has a written decision with evidence, at least one false-positive class is removed by a sanitizer model with a fixture test, and you report precision before and after the change.
`,
    quiz: [
      [
        "A request value passes through an HTML escaping helper and is then concatenated into SQL text. How should the alert be triaged?",
        "True positive, since HTML escaping does not neutralize SQL syntax in that sink.",
        [
          "False positive, since any escaping function on the path counts as a sanitizer.",
          "Used in tests, since escaping helpers are only called from fixture code paths.",
          "False positive, since concatenation after escaping turns the value into a constant.",
        ],
        "Sanitizers are sink-specific: HTML escaping protects an HTML context and does not make a value safe to concatenate into SQL text.",
      ],
      [
        "A custom query's 50 sampled results contain 41 true positives and 9 false positives. What is its measured precision?",
        "82%",
        ["91%", "18%", "41%"],
        "Precision is true positives divided by all labeled results, so 41 true positives out of 50 sampled results is 82%.",
      ],
      [
        "Forty alerts are false positives caused by the same vetted allowlist helper. What is the best response?",
        "Model the helper as a sanitizer so that whole class of result stops appearing.",
        [
          "Dismiss all forty as false positive in bulk with one shared explanatory comment.",
          "Lower the query's precision to medium so that it drops out of the default suite.",
          "Add every affected directory to paths-ignore in the CodeQL configuration file.",
        ],
        "When many false positives share one cause, modeling the vetted sanitizer removes the whole class while a fixture test proves nearby true positives still alert.",
      ],
      [
        "What must accompany a won't fix dismissal of a real but accepted finding?",
        "A risk acceptance with an owner, the reason and an expiry date.",
        [
          "A second scanner run that confirms the finding is unreachable.",
          "A security-severity override that lowers the rule below 4.0.",
          "Approval from the developer who wrote the flagged code path.",
        ],
        "A won't fix decision is a risk acceptance, so it needs an owner, a reason and an expiry date at which it is reviewed again.",
      ],
      [
        "In the listing handler, the tainted status value reaches db.query only as the second bound parameter. Is that SQL injection?",
        "No, bound parameters are sent separately and never become SQL text.",
        [
          "Yes, any tainted value that reaches db.query is injectable in any position.",
          "Yes, unless status is also escaped with an HTML encoder before the query.",
          "No, but only because the column allowlist also validates the status value.",
        ],
        "A value passed as a bound parameter such as $2 is sent separately from the SQL text, so it cannot change the query structure even when it is tainted.",
      ],
    ],
  }),
  lesson({
    key: "codeql-repo",
    title: "Repository lab: reading the CodeQL standard library",
    minutes: 55,
    summary:
      "Navigate the github/codeql repository, learn idioms from standard JavaScript queries and their Customizations libraries, and extend analysis with versioned model packs written as YAML data extensions.",
    objectives: [
      "Locate a language's library pack, query pack, tests and model files in the repository",
      "Read a standard query and its Customizations library to reuse its idioms",
      "Write and pin a model pack that adds sources, sinks and summaries for internal packages",
    ],
    notes: `
## Why this matters in production
The repository is documentation that is always current, and copying idioms from a production query beats copying an old blog post that uses deprecated APIs. Model packs teach the standard queries about internal libraries without forking QL, and pinned versions keep results reproducible.

## Repository layout
~~~text
codeql/
  javascript/ql/
    lib/                          library pack codeql/javascript-all
      semmle/javascript/          AST, DataFlow, frameworks (Express, Fastify, ...)
      semmle/javascript/security/dataflow/
        RequestForgeryCustomizations.qll   Source, Sink, Sanitizer extension points
        RequestForgeryQuery.qll            the ConfigSig module and the flow
    src/                          query pack codeql/javascript-queries
      Security/CWE-918/RequestForgery.ql   js/request-forgery
      Performance/PolynomialReDoS.ql       js/polynomial-redos
      codeql-suites/              suite definitions (.qls)
    test/                         qltest fixtures with .expected files
  shared/                         language-independent libraries (data flow, regex)
~~~

Queries are grouped by CWE under \`Security/\`, each with a \`.qhelp\` file of rationale and examples. Model files are YAML; search the javascript tree for files ending in \`.model.yml\` to see the format the library itself uses.

## Reading a query: the Customizations pattern
Open \`RequestForgery.ql\`. It is short: metadata, two imports and a select. The logic sits in two library files:

- **Customizations** declares a module with abstract classes \`Source\`, \`Sink\` and \`Sanitizer\`, plus concrete subclasses per framework. Abstract classes are the extension points: any subclass present in the evaluation joins the set.
- **Query** implements \`DataFlow::ConfigSig\` by delegating to those classes, adds flow steps for URL-building APIs and instantiates \`TaintTracking::Global\`.

Idioms worth copying: sinks that carry context (the request they belong to), additional steps that are narrow and named, and barrier guards for allowlist checks. \`PolynomialReDoS.ql\` shows a second idiom: the sink is a regex match whose pattern the shared regex library flags as having polynomial backtracking, and the query reports the input that reaches it; look at how it treats length checks on that input. Exact class names change between releases, so read the version you run.

## Model packs: YAML data extensions
For JavaScript, models-as-data uses API-graph access paths. A \`sourceModel\` row is (type, path, kind), a \`sinkModel\` row is (type, path, kind) and a \`summaryModel\` row is (type, path, input, output, kind). The type is an npm package name, and the path walks from it, for example \`Member[rawQuery].Argument[0]\`. Sink kinds such as \`sql-injection\` and \`request-forgery\` must match what the standard query's Customizations file reads.

~~~yaml
# models/acme-internal.model.yml
extensions:
  - addsTo:
      pack: codeql/javascript-all
      extensible: sourceModel
    "data":
      # readBody returns the raw, unvalidated request body.
      - ["@acme/http-kit", "Member[readBody].ReturnValue", "remote"]
  - addsTo:
      pack: codeql/javascript-all
      extensible: sinkModel
    "data":
      # rawQuery sends its first argument to PostgreSQL as SQL text.
      - ["@acme/db", "Member[rawQuery].Argument[0]", "sql-injection"]
      # fetchUrl issues a server-side request to its first argument.
      - ["@acme/http-kit", "Member[fetchUrl].Argument[0]", "request-forgery"]
  - addsTo:
      pack: codeql/javascript-all
      extensible: summaryModel
    "data":
      # normalize returns a transformed copy, so taint must pass through it.
      - ["@acme/strings", "Member[normalize]", "Argument[0]", "ReturnValue", "taint"]
~~~

The model pack declares which library it extends and where its YAML lives, and the code scanning config references exact versions:

~~~yaml
# models/qlpack.yml
name: acme/js-models
version: 0.3.0
library: true
extensionTargets:
  codeql/javascript-all: "*"
dataExtensions:
  - models/**/*.yml
---
# .github/codeql/codeql-config.yml
packs:
  - acme/js-models@0.3.0 # exact versions: results change only through reviewed bumps
  - acme/js-security-queries@1.4.2
~~~

Publish packs with \`codeql pack publish\` to the GitHub container registry; analyzing a private pack needs \`packages: read\` on the job. Pin the codeql-action by SHA too, since its release selects the CodeQL bundle and with it the standard query versions.

| Extension method | Needs QL | Reach | Cost |
| --- | --- | --- | --- |
| Model pack rows | No | Every standard query that reads the kind | YAML plus a fixture per row |
| Subclass a Customizations class | Yes | Queries in your pack that import it | QL review and tests |
| Copy and edit a standard query | Yes | One forked query | Drifts from upstream fixes |
| Ask upstream to model a public library | No | Every CodeQL user | Slow, but the best outcome |

## Production failure modes
- **Model silently ignored:** no new alerts after adding a sink. Root causes: a typo in the access path (\`Member[rawquery]\` matches nothing and raises no error), a sink kind the query does not read, or the pack missing from the config. Detection: a fixture that calls the modeled API must alert. Fix: one test per model row.
- **Floating versions:** results change on a day with no code change. Root cause: unpinned packs or action. Fix: exact versions, committed lock files and update-bot bumps.
- **Deprecated idioms:** a copied example uses the class-based configuration and fails on upgrade. Fix: copy from the release you run.

## Using the resource
The repository README explains the layout and contribution process. Clone only what you need and read one query with its library files end to end:

~~~bash
gh repo clone github/codeql -- --depth 1 --filter=blob:none --sparse
cd codeql && git sparse-checkout set javascript/ql shared
ls javascript/ql/src/Security/CWE-918 javascript/ql/src/Performance
grep -n "abstract class" javascript/ql/lib/semmle/javascript/security/dataflow/RequestForgeryCustomizations.qll
find javascript -name "*.model.yml" | head
~~~

## Interview drill
"Your platform team ships an internal HTTP client that the standard SSRF query does not know, and services pass user-supplied URLs to it. How do you get coverage across 200 repositories without writing 200 queries?"

**Strong answer.** Add a \`sinkModel\` row with the request-forgery kind for the client's URL argument in a versioned model pack, prove it with a fixture, publish it and reference the exact version from the shared code scanning config. The standard query, its sanitizers and its upstream fixes then apply everywhere.

**Weak answer.** "Copy RequestForgery.ql, add the client as a sink and paste it into each repository." The forks drift from upstream fixes, multiply maintenance and produce duplicate alerts next to the standard query.

## Lab
Using the sparse clone, list the abstract classes in one Customizations file. Then write the model pack above for a fake \`@acme/db\` package with a fixture that passes a request parameter to \`rawQuery\`. Pass criterion: the standard \`js/sql-injection\` query reports the fixture call with the model pack and does not report it without the pack.
`,
    quiz: [
      [
        "Where in the github/codeql repository is the library that models Express request sources for JavaScript?",
        "In the library pack under javascript/ql/lib.",
        [
          "In the query pack under javascript/ql/src.",
          "In the test fixtures under javascript/ql/test.",
          "In the suite definitions under codeql-suites.",
        ],
        "The library pack codeql/javascript-all lives under javascript/ql/lib and holds framework models, while javascript/ql/src holds the user-facing queries.",
      ],
      [
        "Why do standard queries put their logic in a Customizations library with abstract Source, Sink and Sanitizer classes?",
        "Subclasses present in the evaluation extend the query without editing it.",
        [
          "Abstract classes compile faster, so the split keeps query evaluation quick.",
          "The split lets the query skip data flow entirely when no subclass is defined.",
          "Code scanning requires each published query to declare exactly three classes.",
        ],
        "Abstract Source, Sink and Sanitizer classes in a Customizations library are extension points: any subclass in the evaluation joins the set without editing the query.",
      ],
      [
        "A sinkModel row lists Member[rawquery].Argument[0], but the API is named rawQuery. What happens?",
        "Nothing matches, so the model adds no sink and no error is raised.",
        [
          "CodeQL matches member names case-insensitively, so the sink still applies.",
          "The pack fails to install, since access paths are checked against npm types.",
          "The analysis stops with a compile error that names the unresolved member.",
        ],
        "A mistyped access path simply matches nothing, so the model is silently ignored; a fixture that must alert is the only reliable detection.",
      ],
      [
        "Why pin model pack and query pack versions in the code scanning configuration?",
        "Results then change only when a reviewed version bump changes them.",
        [
          "Unpinned packs cannot be downloaded by the analyze step on hosted runners.",
          "Pinned packs skip extraction, so analysis finishes faster on every single run.",
          "Code scanning rejects SARIF produced by any pack without an exact version.",
        ],
        "Exact pack versions, committed lock files and a SHA-pinned codeql-action make results change only through reviewed bumps instead of on days with no code change.",
      ],
      [
        "A summaryModel row maps Argument[0] to ReturnValue with kind taint for an internal normalize function. What problem does it fix?",
        "Taint was lost at normalize calls, hiding flows from sources to later sinks.",
        [
          "normalize was reported as a sink, causing false positives on every call site.",
          "Values returned by normalize were wrongly treated as sources of remote input.",
          "normalize was treated as a barrier, so none of its callers were ever analyzed.",
        ],
        "A summary model tells the analysis that taint passes from an argument to the return value of a library function whose code it cannot see, restoring flows that would otherwise be lost.",
      ],
    ],
  }),
  lesson({
    key: "dependency-bots",
    title: "Automated dependency updates with Renovate and Dependabot",
    minutes: 41,
    summary:
      "Configure Dependabot or Renovate to keep lockfiles, actions and images current with grouping, schedules, a minimum release age and test-gated automerge, and enforce an SPDX license allowlist in CI.",
    objectives: [
      "Choose a pinning and lockfile strategy for applications, libraries, actions and images",
      "Configure grouped, scheduled updates with a release-age delay and safe automerge",
      "Enforce an SPDX license allowlist on dependency changes in pull requests",
    ],
    notes: `
## Why this matters in production
Outdated dependencies are the most common SCA finding, and update bots are the cheapest fix until a bot merges a malicious version published an hour earlier. In 2025 several widely used npm packages received malicious releases from phished or compromised maintainer accounts, and most were pulled within hours. A pipeline that updates and automerges within minutes of publication is exposed to exactly that window.

## Pinning strategy
- **Applications:** ranges in \`package.json\`, exact versions and integrity hashes in the committed lockfile, and installs with \`pnpm install --frozen-lockfile\` or \`npm ci\` so CI fails when the two disagree.
- **Libraries:** ranges for consumers, a lockfile only for your own CI.
- **Actions:** full 40-character SHAs with a version comment (lesson 38). Dependabot and Renovate update both the SHA and the comment.
- **Container images:** digests (\`@sha256:...\`), updated by the bot. Renovate can pin and update image digests inside Kubernetes manifests.
- **Tools in scripts:** exact versions, never "latest".

## Update policy
- **Grouping:** one pull request for dev-tooling minor and patch updates, separate ones for runtime patches and for each major. Fewer, coherent PRs get reviewed; fifty single-package PRs get ignored.
- **Schedule and limits:** weekly runs and a cap on open PRs keep the queue reviewable.
- **Minimum release age:** wait several days before proposing a new version. Renovate calls it \`minimumReleaseAge\`, Dependabot calls it \`cooldown\`, and pnpm offers a \`minimumReleaseAge\` setting (in minutes) that applies at install time. In Dependabot, cooldown applies to version updates; security updates are still raised, since the fix is the point.
- **Automerge:** only patch and minor updates of dev dependencies, only after required checks pass, never majors. Renovate can use the platform's auto-merge; with Dependabot, a workflow enables GitHub auto-merge, which still respects branch protection.

~~~text
 hour 0    attacker publishes 4.2.1 from a phished maintainer account
 hour 0.5  bot without delay opens a PR; automerge after green checks at hour 1
 hour 3    registry removes 4.2.1, maintainer publishes clean 4.2.2
 day 7     a bot with a 7-day cooldown would only now consider 4.2.1; it is gone,
           and 4.2.2 becomes eligible once it is 7 days old
~~~

~~~yaml
# .github/dependabot.yml
version: 2
updates:
  - package-ecosystem: npm # also reads pnpm lockfiles for supported pnpm versions
    directory: /
    schedule:
      interval: weekly
      day: monday
      time: "06:00"
      timezone: Etc/UTC
    open-pull-requests-limit: 10
    cooldown:
      default-days: 7 # skip versions younger than a week
      semver-major-days: 30
    groups:
      dev-tooling:
        dependency-type: development
        update-types: [minor, patch]
      runtime-patches:
        dependency-type: production
        update-types: [patch]
  - package-ecosystem: github-actions # bumps SHA pins and their version comments
    directory: /
    schedule:
      interval: weekly
    cooldown:
      default-days: 7
    groups:
      actions:
        patterns: ["*"]
~~~

## License policy in CI
Dependency review compares the dependency graph of the base and head commits and fails on new vulnerable versions or licenses outside an allowlist of SPDX identifiers. It needs no checkout because it reads the graph from the API.

~~~yaml
name: dependency-review
on: pull_request
permissions: {}
jobs:
  review:
    runs-on: ubuntu-24.04
    permissions:
      contents: read
      pull-requests: write # only for the summary comment
    steps:
      - uses: actions/dependency-review-action@bbc44d14a204704ccc493733616cd1e93a0321ec # v5.0.1
        with:
          fail-on-severity: high
          allow-licenses: MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC, 0BSD
          comment-summary-in-pr: on-failure
~~~

| Policy | Exposure to malicious releases | Patch latency | Review load |
| --- | --- | --- | --- |
| Immediate updates with automerge | Highest: merges inside the attack window | Minutes | Low |
| 3-day release age, grouped | Low for incidents caught within days | Days | Medium |
| 7-day release age, grouped, dev-only automerge | Lower | About a week; security updates still immediate | Medium |
| Manual quarterly updates | Low, but large risky jumps | Months; advisories pile up | Very high per batch |

## Production failure modes
- **PR flood:** 80 open bot PRs nobody reviews. Root cause: no grouping or limits. Detection: age of the oldest open bot PR. Fix: groups, weekly schedule and an open-PR cap.
- **Automerge broke production:** a minor release changed behavior and merged. Root cause: required checks did not exercise that path. Fix: restrict automerge to dev dependencies and raise test coverage on the affected path.
- **Lockfile drift:** a manual \`package.json\` edit without a lockfile update. Detection: frozen-lockfile install fails in CI. Fix: keep that failure blocking.
- **Secrets missing on bot PRs:** Dependabot PRs run with a read-only token and no Actions secrets, so a team "fixes" CI with \`pull_request_target\`. Fix: keep the unprivileged split from lesson 39 and use Dependabot secrets only where needed.
- **Unknown licenses pass:** packages with no detectable license slip through. Fix: treat them as a review decision, not a pass.

## Using the resource
The video introduces Renovate for Kubernetes and other ecosystems. Map each feature it shows to the policy above: which setting groups updates, which delays them, which pins image digests and which automerges. Then decide which of those you would enable for a payment service and which only for dev tooling.

## Interview drill
"After a malicious patch release of a popular package hit the news, your CTO asks whether your bots would have merged it. How do you answer, and what do you change?"

**Strong answer.** Check the facts: publication and removal times, whether a bot PR was opened, whether automerge applied and whether any CI or developer install pulled it. Then add a release-age delay longer than the typical detection window, restrict automerge to dev dependencies behind required checks, keep frozen-lockfile installs and confirm that security updates still bypass the delay.

**Weak answer.** "We pin exact versions in the lockfile, so we are safe." A lockfile pins what is installed today; the bot's next PR changes it, and automerge would have accepted the malicious version.

## Lab
Add the Dependabot config and the dependency-review workflow to a scratch repository, then open a PR that adds a GPL-3.0 package. Pass criterion: dependency review fails and names the disallowed license, and the repository's Dependabot settings page shows no configuration errors.
`,
    quiz: [
      [
        "A malicious patch version of a popular package is published and removed about three hours later. Which setting would have kept it out of your repository?",
        "A minimum release age of several days on version updates.",
        [
          "Automerge limited to patch updates of dev dependencies only.",
          "A committed lockfile with integrity hashes for every package.",
          "An open-pull-requests-limit of five for each package ecosystem.",
        ],
        "A minimum release age or cooldown longer than the detection window means the bot never proposes a malicious version that is removed within hours of publication.",
      ],
      [
        "Which automerge policy for dependency updates is the safest default?",
        "Patch and minor dev-dependency updates only, after required checks pass.",
        [
          "All updates including majors, since the lockfile can always be reverted.",
          "Runtime patches only, without checks, since patch releases cannot break APIs.",
          "Any update older than one day, since the release-age delay replaces testing.",
        ],
        "Automerge should cover only patch and minor dev-dependency updates and only after required checks pass, because automerge is exactly as strong as the tests that gate it.",
      ],
      [
        "Dependabot opens a pull request that updates a SHA-pinned action. What should the diff contain?",
        "A new 40-character SHA and the updated version in the trailing comment.",
        [
          "A switch from the SHA to the new version tag, since tags are easier to read.",
          "Only the version comment, since SHAs are immutable and never need updating.",
          "A new SHA and removal of the comment, since comments break the uses syntax.",
        ],
        "Update bots keep SHA-pinned actions current by replacing the full commit SHA and updating the version comment that follows it.",
      ],
      [
        "A pull request adds a GPL-3.0 dependency to a service whose license allowlist is MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause and ISC. What should happen?",
        "Dependency review fails the check and names the disallowed license.",
        [
          "The update bot closes the PR, since bots enforce the license policy.",
          "CodeQL raises a code scanning alert for the new license at merge time.",
          "Nothing, since license checks apply only to transitive dependencies.",
        ],
        "Dependency review compares the base and head dependency graphs and fails a pull request that adds a license outside the SPDX allowlist.",
      ],
      [
        "Why is a frozen-lockfile install the right default in CI for an application?",
        "It installs the reviewed versions and fails if package.json and the lockfile disagree.",
        [
          "It refreshes every dependency to the newest version allowed by the package.json ranges.",
          "It skips integrity checks so that installs stay fast when the registry is under load.",
          "It removes devDependencies so the build matches the production image byte for byte.",
        ],
        "A frozen-lockfile install uses exactly the versions and integrity hashes in the committed lockfile and fails when package.json and the lockfile disagree.",
      ],
    ],
  }),
  lesson({
    key: "reachability",
    title: "Vulnerability reachability and dependency triage",
    minutes: 34,
    summary:
      "Triage dependency advisories by dependency path, reachability and exploitation evidence, record not-affected decisions as VEX, and apply targeted transitive overrides with an owner and a removal date.",
    objectives: [
      "Distinguish direct and transitive advisories and trace the dependency path",
      "Prioritize with reachability, EPSS and KEV instead of CVSS alone",
      "Write a VEX decision or a targeted override with an owner and a removal date",
    ],
    notes: `
## Why this matters in production
\`pnpm audit\` on a typical Next.js service lists dozens of advisories, most in transitive build tooling. Teams either ignore the list or stop the line for a 9.8 in a test helper. Triage picks the few that matter this week and records why the rest do not.

## Direct, transitive and where it runs
A direct advisory sits in a package you declared; you fix it by upgrading. A transitive advisory sits deeper, and the fix depends on the parent accepting a patched range. \`pnpm why <package>\` shows every chain that pulls it in, which tells you whether it ships in the runtime image, runs only in CI or is bundled into client JavaScript. Dev-only does not mean harmless: build tools run in CI next to deploy credentials.

## Reachability levels
~~~text
 level 0  present in the lockfile               SCA default: version-range match
 level 1  installed in the runtime image        not dev-only, not tree-shaken away
 level 2  imported by application code
 level 3  vulnerable function on a call path    call graph from entry points
 level 4  reachable with attacker input         taint analysis, as in Module 7
~~~

Static call graphs in JavaScript are incomplete (dynamic \`import()\`, computed property calls, framework magic), so "unreachable" is evidence that needs review, not proof.

## Exploitation context
CVSS measures severity, not likelihood. Two public signals add likelihood:

- **EPSS** (Exploit Prediction Scoring System, maintained by FIRST) estimates the probability that exploitation activity for a CVE is observed in the next 30 days, from 0 to 1, updated daily with a percentile.
- **KEV** is CISA's Known Exploited Vulnerabilities catalog: CVEs with evidence of active exploitation.

KEV plus a runtime path is an emergency even at CVSS 6.5. A 9.8 with an EPSS near zero in a dev-only plugin can wait for the normal SLA.

~~~typescript
import { z } from "zod";

export const Advisory = z.object({
  id: z.string(),
  cvss: z.number().min(0).max(10),
  epss: z.number().min(0).max(1), // probability of exploitation in the next 30 days
  inKev: z.boolean(),
  scope: z.enum(["dev-only", "runtime"]),
  reachability: z.enum(["unknown", "not-imported", "imported", "function-reachable"]),
});
type Advisory = z.infer<typeof Advisory>;
type Decision = { priority: "P0" | "P1" | "P2" | "P3"; slaDays: number };

// CVSS and EPSS thresholds are team policy, not a standard.
export function prioritize(a: Advisory): Decision {
  if (a.inKev) return a.scope === "runtime" ? { priority: "P0", slaDays: 2 } : { priority: "P1", slaDays: 7 };
  if (a.scope === "dev-only") return { priority: "P3", slaDays: 90 }; // CI still holds secrets
  switch (a.reachability) {
    case "function-reachable":
      return a.cvss >= 7 || a.epss >= 0.1 ? { priority: "P1", slaDays: 7 } : { priority: "P2", slaDays: 30 };
    case "imported":
    case "unknown": // unknown is not safe; treat it like imported
      return a.cvss >= 9 || a.epss >= 0.1 ? { priority: "P1", slaDays: 14 } : { priority: "P2", slaDays: 30 };
    case "not-imported":
      return { priority: "P3", slaDays: 90 }; // and record a VEX not_affected statement
    default: {
      const unhandled: never = a.reachability;
      throw new Error("unhandled reachability " + String(unhandled));
    }
  }
}
~~~

## VEX: recording "not affected"
A VEX (Vulnerability Exploitability eXchange) statement says whether a product is affected by a vulnerability: \`not_affected\`, \`affected\`, \`fixed\` or \`under_investigation\`. \`not_affected\` requires a justification such as component not present, vulnerable code not in execute path, or vulnerable code cannot be controlled by adversary. OpenVEX, CSAF and CycloneDX all carry VEX, and some scanners, such as Trivy, can read it to suppress matching findings. Unlike a silent ignore, a VEX statement is reviewable and ships with the SBOM.

## Targeted overrides
When the parent has not released a fix, force only the vulnerable range of the transitive package, inside a compatible major, and document it:

~~~yaml
# pnpm-workspace.yaml
overrides:
  # GHSA-xxxx-xxxx-xxxx: ReDoS in path-matcher below 2.0.3.
  # Path: @acme/web > build-kit@4.1.0 > path-matcher@2.0.1. Owner: platform-security.
  # Remove once build-kit depends on path-matcher 2.0.3 or later (review by 2027-03-31).
  "path-matcher@<2.0.3": "^2.0.3"
~~~

Confirm with \`pnpm why path-matcher\` that every path now resolves to 2.0.3 or later. \`pnpm audit\` matches registry advisories to installed version ranges. It does no reachability analysis and misses vendored, copied or bundled code, and \`pnpm audit --fix\` writes overrides that force versions the parent never tested, so review each one.

| Option | When | Risk |
| --- | --- | --- |
| Upgrade the direct dependency | Fix in a compatible release | Low; normal testing |
| Targeted override | Parent lags, fix in same major | Parent untested with the new version |
| VEX not_affected | Evidence the vulnerable code cannot run | Evidence goes stale after refactors |
| Accept with expiry | No fix exists, exposure is limited | Real exposure remains until expiry |

## Production failure modes
- **Immortal override:** a two-year-old override pins a version that now has its own advisory. Fix: a removal date in the comment and a CI check that fails after it.
- **Override across a major:** the parent breaks at runtime on an untested code path. Fix: stay within the compatible major and test the parent's feature.
- **Wrong "unreachable":** a dynamic import loads the vulnerable module. Fix: re-review VEX statements when the importing code changes, and track audit ignores as risk acceptances with an expiry.

## Using the resource
The video argues that reachability and transitive dependencies dominate SCA risk. Place each of its examples on the levels above and note where a claim relies on a call graph that dynamic JavaScript could defeat.

## Interview drill
"A CVSS 9.8 CVE is announced in a transitive dependency of your Next.js toolchain, the parent has no fix yet, and your CEO saw it on social media. What do you do in the next 24 hours?"

**Strong answer.** Trace the path and scope, check KEV and EPSS, and determine reachability. If it ships at runtime and is reachable, apply a targeted override within the compatible major, test the affected feature and deploy. If it is build-only, assess what CI exposes and patch on a short SLA. Record a VEX statement and give the CEO a plain status with evidence.

**Weak answer.** "A 9.8 means we stop the line and run audit fix with force." It ignores scope and reachability and may jump majors that break production.

## Lab
Classify five advisories from \`pnpm audit\` with \`prioritize\`, then write one VEX statement (product, vulnerability, status, justification, impact) and one documented override. Pass criterion: the overridden advisory disappears from the audit, tests pass, and the VEX statement cites concrete code evidence.
`,
    quiz: [
      [
        "An advisory with CVSS 9.8 is in a dev-only build plugin, and one with CVSS 6.5 is in CISA KEV and imported by a runtime route. Which comes first?",
        "The KEV-listed runtime advisory, since exploitation is confirmed on a live path.",
        [
          "The 9.8 advisory, since the CVSS base score is the best measure of urgency.",
          "Both equally, since SLAs must follow the CVSS severity band and nothing else.",
          "Neither until EPSS rises above 0.5, the standard threshold for any patching.",
        ],
        "KEV listing means exploitation is confirmed, so a KEV advisory on a runtime path outranks a higher CVSS score in a dev-only package; CVSS measures severity, not likelihood.",
      ],
      [
        "What does an EPSS score of 0.12 express for a CVE?",
        "An estimated 12% chance of exploitation activity in the next 30 days.",
        [
          "A 12% share of scanners that reported the vulnerability in the last year.",
          "A CVSS base score of 1.2 rescaled to a probability between zero and one.",
          "The CVE has been listed in the KEV catalog for 12% of its total lifetime.",
        ],
        "EPSS, maintained by FIRST, estimates the probability from 0 to 1 that exploitation activity for a CVE is observed in the next 30 days.",
      ],
      [
        "You show that a library's vulnerable function is never called by your code. How should that decision be recorded?",
        "As a VEX not_affected statement with a justification and evidence.",
        [
          "As an audit ignore entry with no expiry, since unreachable code never changes.",
          "As a fixed status in the public advisory database so other users skip it.",
          "As a CVSS environmental override that sets the base score to exactly zero.",
        ],
        "A VEX not_affected statement records the decision with a justification such as vulnerable code not in execute path, so it can be reviewed and shipped with the SBOM.",
      ],
      [
        "A transitive package has a fix only in a new patch release, and the parent has not updated. What is the preferred change?",
        "A targeted override to the patched range with a comment, owner and removal date.",
        [
          "Running audit fix with force and accepting whatever major versions it selects.",
          "Forking the parent package and vendoring it into the repository indefinitely.",
          "Deleting the lockfile so the next install resolves the newest available versions.",
        ],
        "When the parent lags, a targeted override of only the vulnerable range within a compatible major, documented with the advisory, path, owner and removal date, is the preferred fix.",
      ],
      [
        "Why does a clean pnpm audit not prove that an application is free of known vulnerable code?",
        "It matches advisories to installed versions and misses vendored or copied code.",
        [
          "It reports only direct dependencies and ignores every transitive package.",
          "It checks only devDependencies, since production installs are scanned later.",
          "It runs reachability analysis and hides advisories it judges unreachable.",
        ],
        "pnpm audit matches registry advisories to installed version ranges, does no reachability analysis and misses vendored, copied or bundled code.",
      ],
    ],
  }),
  lesson({
    key: "scorecard-repo",
    title: "Repository lab: hardening a project with OpenSSF Scorecard",
    minutes: 50,
    summary:
      "Run OpenSSF Scorecard from the CLI and as a pinned, least-privilege GitHub Action, interpret per-check scores, and turn the weakest high-risk checks into a prioritized hardening plan.",
    objectives: [
      "Explain what the main Scorecard checks measure and how the aggregate is computed",
      "Run the CLI and a least-privilege Scorecard workflow with published results",
      "Prioritize remediation by check risk and effort rather than by the aggregate score",
    ],
    notes: `
## Why this matters in production
Scorecard automates many of the hygiene checks this course has taught: pinning, token permissions, dangerous triggers, code review and SAST. It gives consumers a public signal about your project, and you can point it at your dependencies to judge how they are maintained before you adopt them.

## What the checks measure
Each check scores 0 to 10, or -1 when it is inconclusive, and reports a reason and details:

- **Workflow security.** Dangerous-Workflow flags privileged triggers that check out untrusted code and script injection from event fields (critical risk). Token-Permissions wants read-only or empty top-level permissions with writes granted per job. Pinned-Dependencies checks actions by full SHA, images by digest and unpinned installs in scripts, such as piping a downloaded script into a shell.
- **Code integrity.** Branch-Protection reads protection settings on the default and release branches; full details need an admin-scoped token. Code-Review measures how many recent changesets were reviewed before merge. Signed-Releases looks for signatures or provenance files on recent releases.
- **Detection and response.** SAST looks for analysis results on recent merged pull requests, so a tool that runs only after merge scores lower. Vulnerabilities queries OSV for known vulnerabilities in the dependencies, and the score drops as the count rises. Security-Policy looks for SECURITY.md.
- **Other signals.** Dependency-Update-Tool, Maintained, Fuzzing, Binary-Artifacts, CI-Tests, License and CII-Best-Practices.

The aggregate is a weighted average of the check scores, with higher-risk checks weighted more and inconclusive checks left out. A 7.4 aggregate can hide a 0 on Dangerous-Workflow, so always read the individual checks.

~~~text
 repository files + GitHub API + OSV
              |
              v
      scorecard checks ---------> per check: score 0..10 (or -1), reason, details
         |            |
         v            v
   SARIF upload    JSON --> jq triage, dashboards, dependency evaluation
   (code scanning)
         |
   publish_results: OIDC-proven upload --> public results and badge
~~~

## Running the CLI
~~~bash
export GITHUB_AUTH_TOKEN="$(gh auth token)"  # read access covers most checks
# TARGET holds the host-qualified repository name: the GitHub host, owner and repo.
scorecard --repo="$TARGET" --format=json --show-details > scorecard.json
jq '.score' scorecard.json                    # aggregate, for the trend line only
jq -r '.checks[] | select(.score >= 0 and .score < 7) | [.score, .name, .reason] | @tsv' scorecard.json | sort -n
scorecard --repo="$TARGET" --checks=Token-Permissions,Pinned-Dependencies,Dangerous-Workflow --show-details
scorecard --npm=left-pad --format=json | jq '.checks[] | {name, score}'  # judge a dependency
~~~

## The Scorecard action
~~~yaml
name: scorecard
on:
  branch_protection_rule: # rescore when protection settings change
  schedule:
    - cron: "17 4 * * 2"
  push:
    branches: [main]
permissions: {}
jobs:
  analysis:
    runs-on: ubuntu-latest # publishing verifies a minimal workflow shape; keep this job small
    permissions:
      contents: read
      actions: read
      security-events: write # upload SARIF to code scanning
      id-token: write # proves the published result came from this repository's workflow
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: ossf/scorecard-action@23f22cd43608bae7a1f1fa2603d7314dee9538a5 # v2.6.0
        with:
          results_file: results.sarif
          results_format: sarif
          publish_results: true # public repositories only
      - uses: github/codeql-action/upload-sarif@819595899d1cfe1cc8699600736abce75d59edb3 # v4.39.6
        with:
          sarif_file: results.sarif
          category: scorecard
~~~

With \`publish_results: true\`, the action checks that the workflow stays restricted, for example no top-level \`env\` or \`defaults\` and only a small set of allowed actions, and uses the OIDC token to prove the results came from the repository's own workflow. For complete Branch-Protection results, pass a fine-grained token with administration read access through the \`repo_token\` input from a secret.

## Prioritizing fixes
Order the work by risk first and effort second. Most high-risk fixes in this table are cheap and reuse earlier lessons.

| Check | Risk | Typical fix | Effort |
| --- | --- | --- | --- |
| Dangerous-Workflow | Critical | Split privileged and unprivileged workflows (lesson 39) | Medium |
| Token-Permissions | High | Empty top-level permissions, per-job grants | Low |
| Branch-Protection and Code-Review | High | Rulesets requiring review and status checks | Low |
| Signed-Releases | High | Provenance attestations and signatures (lesson 43) | Medium |
| Pinned-Dependencies | Medium | SHA and digest pins kept current by a bot (lesson 50) | Low |

## Production failure modes
- **Branch-Protection stuck low or inconclusive:** rules exist, but the default job token cannot read admin-scoped settings. Fix: a fine-grained read token in \`repo_token\`.
- **SAST low although CodeQL runs:** CodeQL runs only on pushes to main, so merged pull requests show no analysis. Fix: run it on \`pull_request\` too.
- **Pinned-Dependencies never reaches 10:** scripts still install tools without versions or pipe downloads into a shell. Fix: pinned versions and checksums, or a pinned container image.
- **Publish fails:** a teammate adds a top-level \`env\` or an extra action to the workflow. Fix: keep the Scorecard workflow single-purpose.
- **Score gaming:** a SECURITY.md without a working reporting channel. Fix: review substance, not the badge.

## Using the resource
The repository README documents every check, its risk level and how it scores. Read the entries for the checks in the table above, then run the CLI on your own project and compare each reason with the README's description of a passing result.

## Interview drill
"You inherit an open-source TypeScript project with a Scorecard of 4.1 and two weeks. What do you fix first, and how do you show progress?"

**Strong answer.** Read per-check results, not the aggregate. Fix Dangerous-Workflow first, then Token-Permissions and branch rulesets with required review, then pin actions with an update bot, run CodeQL on pull requests and add provenance to releases. Report per-check deltas and the remaining risk, and add the Scorecard action so regressions show up as alerts.

**Weak answer.** "Add SECURITY.md, a license file and a badge request to raise the score fast." That optimizes the number while a dangerous workflow can still leak release credentials.

## Lab
Run the CLI on a project you maintain, fix the two lowest-scoring high-risk checks and add the Scorecard workflow. Pass criterion: Token-Permissions scores 10, Pinned-Dependencies scores at least 9 with every remaining detail explained, and Scorecard alerts appear in code scanning under the scorecard category.
`,
    quiz: [
      [
        "A project's aggregate Scorecard score is 7.4, but Dangerous-Workflow scores 0. What should you conclude?",
        "A critical-risk weakness exists despite the good aggregate; fix it first.",
        [
          "The aggregate is above 7, so the project meets the bar and the fix can wait.",
          "Dangerous-Workflow is excluded from the aggregate whenever it scores zero.",
          "A score of 0 means the check was inconclusive and can be safely ignored.",
        ],
        "The aggregate is a weighted average that can hide a 0 on a critical-risk check such as Dangerous-Workflow, so individual checks must always be read.",
      ],
      [
        "Branch-Protection returns limited results in the Scorecard action even though rules exist. What is the usual cause?",
        "The default job token cannot read admin-scoped protection settings.",
        [
          "Branch protection is checked only on repositories with signed releases.",
          "The action reads protection settings only on push events, not on schedules.",
          "Rulesets are ignored unless the repository also contains a SECURITY.md file.",
        ],
        "Complete Branch-Protection results need a token with administration read access passed as repo_token, because the default job token cannot read those settings.",
      ],
      [
        "Why does the Scorecard job grant id-token: write when publish_results is true?",
        "It proves the published result came from the repository's own workflow.",
        [
          "It lets the action push the Scorecard badge commit to the default branch.",
          "It signs the SARIF file so that code scanning accepts it from a third party.",
          "It lets the action read branch protection rules with admin-level permissions.",
        ],
        "With publish_results enabled, the action uses the workflow's OIDC token to prove that the published results came from the repository's own restricted workflow.",
      ],
      [
        "CodeQL runs only on pushes to main, and Scorecard's SAST check scores low. What is the most likely reason?",
        "The check looks for analysis on merged pull requests, and those had none.",
        [
          "The check recognizes only commercial SAST tools and never counts CodeQL.",
          "The check requires every SARIF upload to be signed through Sigstore first.",
          "The check gives points only to repositories that also run a fuzzing service.",
        ],
        "Scorecard's SAST check looks for analysis results on recent merged pull requests, so a tool that runs only after merge to main scores lower.",
      ],
      [
        "With two weeks to harden a project scoring 4.1, which first step gives the most risk reduction per hour?",
        "Fix Dangerous-Workflow and Token-Permissions before cosmetic checks.",
        [
          "Add a SECURITY.md and a license file, since they raise the aggregate fastest.",
          "Enable fuzzing first, since it is the most heavily weighted check in Scorecard.",
          "Request a CII Best Practices badge, since it overrides the other check scores.",
        ],
        "Remediation should follow check risk and effort: Dangerous-Workflow is critical risk and Token-Permissions is high risk and cheap to fix, so both come before cosmetic checks.",
      ],
    ],
  }),
];
