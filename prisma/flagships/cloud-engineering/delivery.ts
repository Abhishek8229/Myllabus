import { lesson } from "./material.ts";

export const delivery = [
  lesson({
    key: "delivery-model",
    title: "Continuous integration, delivery and deployment",
    minutes: 35,
    summary:
      "Map three delivery models to testing, promotion and change control.",
    objectives: [
      "Separate merge feedback from artifact promotion",
      "Design a deployment gate with an observable effect",
    ],
    notes: `
## Model
CI integrates small changes with reproducible tests. Continuous delivery keeps a tested change releasable on demand. Continuous deployment automatically releases qualifying changes. Deployment changes running software. A feature flag can decouple customer exposure. Build once and promote identical digests across environments.

~~~text
pull request -> tests -> merge -> artifact -> evidence -> environment gate -> exposure
~~~

Write down who can advance each gate, evidence needed and the safe response to failure. A gate that only checks process exit can miss an availability regression. Track change lead time, failure and recovery from real release events. Progress can stop safely at gate boundaries without discarding all artifacts.

**Interview.** A manager calls any automated build continuous deployment. **Strong answer.** Trace the path to customer traffic and identify which gates are human, automatic or flag-driven. **Weak answer.** Treat the three terms as tool names.
`,
    quiz: [
      [
        "What is the primary purpose of CI?",
        "Frequent integration with fast verification.",
        [
          "Automatic customer exposure for all branches.",
          "Manual release scheduling.",
          "Scaling instances based on latency.",
        ],
        "CI integrates small changes with repeatable feedback.",
      ],
      [
        "What distinguishes continuous deployment from delivery?",
        "Passing changes reach production automatically.",
        [
          "Tests run only once per quarter.",
          "All access is manual.",
          "Every release rebuilds its image.",
        ],
        "Continuous deployment automates eligible production releases.",
      ],
      [
        "What can decouple deployment from feature exposure?",
        "A feature flag.",
        [
          "A digest change after approval.",
          "A DNS cache alone.",
          "An audit log without a decision.",
        ],
        "A feature flag lets code be deployed before exposing a feature.",
      ],
      [
        "What should staging and production promote?",
        "The same verified artifact digest.",
        [
          "Independent rebuilt images.",
          "The same mutable tag regardless of bytes.",
          "The entire build worker.",
        ],
        "Build once and promote the identical tested digest.",
      ],
      [
        "Which gate detects customer impact more directly?",
        "Candidate and baseline success and latency with traffic evidence.",
        [
          "A successful YAML parse alone.",
          "The number of action steps.",
          "The size of the repository.",
        ],
        "A release gate should observe the user-facing effect.",
      ],
    ],
  }),
  lesson({
    key: "delivery-wiki",
    title: "Reading workshop — continuous delivery and release boundaries",
    minutes: 25,
    summary:
      "Use the delivery reference to model realistic production approval boundaries.",
    objectives: [
      "Classify a pipeline and justify ambiguous boundaries",
      "Record a deploy-versus-release decision table",
    ],
    notes: `
## Reading exercise
Read the reference summary for the vocabulary, then annotate a pipeline with four events: merge, immutable artifact creation, rollout, and feature exposure. A team performs tests on every merge, deploys nightly with an approval, then exposes changes by cohort. Explain where that fits and which stopwatch starts at each event.

| Question | Evidence to collect |
| --- | --- |
| Is software deployable on demand? | A validated artifact and a documented promotion path |
| Who authorizes production? | Environment approval record or recorded automatic policy |
| Did the feature reach users? | Cohort allocation and telemetry for actual exposure |

**Interview.** An organization requires one human production approval. **Strong answer.** Keep continuous delivery and automate evidence collection and rollback, then distinguish release from deployment. **Weak answer.** Claim approval requires manual builds and commands.
`,
    quiz: [
      [
        "What best supports a delivery readiness claim?",
        "A tested immutable artifact that can be promoted on demand.",
        [
          "Any successful push to a branch.",
          "The existence of a long release checklist alone.",
          "A feature flag with no deployed code.",
        ],
        "Continuous delivery keeps changes releasable on demand.",
      ],
      [
        "How should a required approval be audited?",
        "Record artifact digest, reviewer and decision.",
        [
          "Track only the message reaction.",
          "Copy CI credentials into the ticket.",
          "Ask each operator to remember the tag.",
        ],
        "Tie approvals to the exact artifact and accountable decision.",
      ],
      [
        "Which event demonstrates actual customer exposure?",
        "A cohort showing the feature plus traffic evidence.",
        [
          "Successful package download.",
          "Approval before rollout.",
          "A workflow cache hit.",
        ],
        "Exposure requires evidence that traffic actually receives the feature.",
      ],
      [
        "Which stage should stay automated even if promotion needs approval?",
        "Testing and production of release evidence.",
        [
          "The approval identity itself.",
          "All branch access decisions.",
          "The service availability target itself.",
        ],
        "Automate repeatable evidence collection ahead of a manual promotion decision.",
      ],
      [
        "What outcome is compatible with a failed gate?",
        "Leave the previous release serving while retaining bounded evidence.",
        [
          "Delete all previously successful artifact versions.",
          "Silently mark the change healthy.",
          "Promote anyway to generate traffic.",
        ],
        "A gate safely holds promotion while operators inspect evidence.",
      ],
    ],
  }),
  lesson({
    key: "github-actions",
    title: "GitHub Actions jobs, caching and immutable promotion",
    minutes: 45,
    summary:
      "Design separated workflows for pull request validation and trusted publishing.",
    objectives: [
      "Partition steps, jobs and environment boundaries",
      "Model cache trust and commit-SHA-to-digest handoff",
    ],
    notes: `
## Pipeline shape
Jobs have separate workers unless configured otherwise. Steps in a job can share a workspace. Use explicit needs edges and pass image identity through a job output or a signed artifact. Untrusted pull requests get a minimal token and no cloud identity. Separate trusted release workflows, scope permissions per job, pin third-party actions to reviewed full commit SHAs and use isolated runner trust domains.

~~~yaml
name: Validate
on: [pull_request]
permissions:
  contents: read
jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
      - name: Validate checked-out source
        run: bash ci/verify.sh
~~~

The checkout action is pinned to the reviewed v7.0.1 commit. Key caches by toolchain, platform and lockfile. Keep secrets out of caches and prevent untrusted writes to privileged caches. The release should output the registry digest after push and bind evidence to that digest.

**Interview.** CI takes 20 minutes and PRs come from forks. **Strong answer.** Isolate runners, optimize deterministic caches and protect publisher access. **Weak answer.** Give all PRs production credentials to speed builds.
`,
    quiz: [
      [
        "What does needs express?",
        "Job-level dependency ordering.",
        [
          "A Docker health port.",
          "A production IAM condition.",
          "A git tag format.",
        ],
        "needs declares dependencies between workflow jobs.",
      ],
      [
        "What is a sound cache key input?",
        "Toolchain, platform and dependency lockfile hash.",
        [
          "The cloud access key.",
          "Only the current minute.",
          "Only the runner's username.",
        ],
        "Cache keys should reflect deterministic build inputs.",
      ],
      [
        "What should an untrusted pull request receive?",
        "A minimal token and no publisher identity.",
        [
          "The production promotion role.",
          "Secrets shared through cache entries.",
          "Write access to the protected environment.",
        ],
        "Keep untrusted verification isolated from publishing privileges.",
      ],
      [
        "What should the downstream deployment consume?",
        "The verified registry digest.",
        [
          "The latest mutable tag.",
          "An arbitrary local tag.",
          "The runner host's address.",
        ],
        "Use the digest emitted by the trusted publish job.",
      ],
      [
        "How should third-party actions be pinned?",
        "Reviewed full commit SHAs.",
        [
          "An unreviewed mutable branch.",
          "The most recently created release at runtime.",
          "An image description.",
        ],
        "Full commit-SHA pinning limits unexpected action changes.",
      ],
    ],
  }),
  lesson({
    key: "oidc",
    title: "GitHub Actions OIDC and short-lived AWS credentials",
    minutes: 51,
    summary:
      "Bind production CI trust to a protected environment with narrowly scoped STS permissions.",
    objectives: [
      "Differentiate issuer, audience, subject and permissions",
      "Verify a protected job can assume only its designated role",
    ],
    notes: `
## Trust flow
GitHub protected job -> OIDC ID token -> AWS STS -> temporary credentials -> allowed ECR operations. The trust policy controls who can assume. The role permission policy controls what they can do. A production environment subject uses the exact repository and environment, with branch protection enforced by the environment settings. The audience for the standard AWS integration is sts.amazonaws.com.

~~~hcl
data "aws_iam_policy_document" "release_trust" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = [var.github_oidc_provider_arn]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["repo:example-org/checkout:environment:production"]
    }
  }
}
~~~

Grant id-token: write only to the approved job and use protected reviewers and deployment branches. Give the build role ECR upload on one repo and no Kubernetes API mutation. Keep Terraform apply and GitOps update in separate identities. Use CloudTrail to verify actual assumptions without logging token material.

**Interview.** Someone proposes a subject wildcard for every repo. **Strong answer.** Name the exact allowed environment and a negative assumption test for other repos and refs. **Weak answer.** Treat short-lived as automatically least privilege.
`,
    quiz: [
      [
        "What does id-token: write enable?",
        "Requesting an OIDC token from the workflow.",
        [
          "Unrestricted AWS actions.",
          "Kubernetes admin access.",
          "Pushing AWS source code automatically.",
        ],
        "The permission allows the job to request an identity token.",
      ],
      [
        "Where do allowed ECR operations belong?",
        "The role's permissions policy.",
        [
          "The token issuer URL.",
          "The environment's display name.",
          "The Git commit signature.",
        ],
        "Trust controls assumption; permissions control AWS operations.",
      ],
      [
        "What limits a production environment subject to approved branches?",
        "GitHub environment deployment protections.",
        [
          "The audience claim by itself.",
          "A shorter registry repository name.",
          "A larger token duration.",
        ],
        "Environment protection rules constrain which branches can reach the protected job.",
      ],
      [
        "Which CloudTrail event proves the federation path?",
        "AssumeRoleWithWebIdentity.",
        [
          "Every GetObject request.",
          "RunInstances only.",
          "A Route 53 alias change.",
        ],
        "CloudTrail can record STS role assumption events.",
      ],
      [
        "What is a sound negative test?",
        "A job outside the authorized environment cannot assume the production role.",
        [
          "Every repository can assume for five minutes.",
          "All environments share the same administrator role.",
          "A developer can retrieve a static key just in case.",
        ],
        "Test that an otherwise valid token fails the intended trust boundary.",
      ],
    ],
  }),
  lesson({
    key: "release-gates",
    title: "Release gates, rollback and secrets",
    minutes: 62,
    summary:
      "Protect promotion with fresh telemetry and design a safe rollback for schema changes.",
    objectives: [
      "Define fail-closed gates and candidate baselines",
      "Coordinate rollback across config, data and traffic",
    ],
    notes: `
## Gate sequence
1. Verify identity, digest and signed evidence from the publisher.
2. Validate rendered manifests and compatibility before deploy.
3. Compare candidate success, latency and traffic against an explicit threshold and minimum sample. Stale or absent data holds promotion.
4. On breach, stop exposure and restore the previous desired revision. Verify recovery and retain a timeline.

Use repository variables for identifiers and managed secret stores for secrets. Do not print token material or save plans and runtime credentials in public build artifacts. A destructive migration can make rollback impossible. Expand the schema, support both readers, backfill and contract only after the rollback window.

| Decision | Good trigger | Trap |
| --- | --- | --- |
| Promote | Enough good requests and fresh data | Zero traffic interpreted as success |
| Hold | Insufficient or stale telemetry | Worker green assumed user healthy |
| Revert | Credible candidate-specific regression | Undoing all schema changes blindly |

**Interview.** Health checks pass while checkout errors rise. **Strong answer.** Compare cohorts, stop promotion and verify recovered SLO. **Weak answer.** Declare the rollout done when Pods are Ready.
`,
    quiz: [
      [
        "What should a gate do with stale or absent telemetry?",
        "Hold promotion.",
        [
          "Treat it as zero errors.",
          "Commit a new digest automatically.",
          "Scale once and always proceed.",
        ],
        "Missing or stale telemetry cannot establish promotion safety.",
      ],
      [
        "What makes a DB change rollback-compatible?",
        "Expand, support mixed versions, backfill and delay contract.",
        [
          "Drop previous columns first.",
          "Run both packaged apps as root.",
          "Deploy using a common mutable tag.",
        ],
        "Expand-contract lets old and new releases coexist during rollback.",
      ],
      [
        "Where should runtime secrets reside?",
        "A managed secret store with scoped access.",
        ["A public build log.", "An image layer.", "A GitHub cache."],
        "Secret material belongs in controlled runtime storage and references.",
      ],
      [
        "What proves successful recovery?",
        "Cohort and aggregate service indicators return to acceptable values.",
        [
          "The revert merge succeeds.",
          "A dashboard screenshot with no traffic.",
          "One pod restarts successfully.",
        ],
        "Verify recovery from user-facing telemetry under actual traffic.",
      ],
      [
        "How should a gate treat insufficient canary requests?",
        "Wait or abort with an explicit inconclusive outcome.",
        [
          "Promote as soon as the timer ends.",
          "Assume zero future errors.",
          "Delete the baseline.",
        ],
        "A minimum sample prevents low traffic masquerading as healthy.",
      ],
    ],
  }),
];
