import { lesson } from "./material.ts";

export const terraform = [
  lesson({
    key: "iac-wiki",
    title: "Reading workshop — infrastructure as code and ownership",
    minutes: 25,
    summary:
      "Draw the boundary between configuration, state and the live cloud API.",
    objectives: [
      "Compare declarative and imperative infrastructure changes",
      "Assign ownership to one reconciler for each resource",
    ],
    notes: `
## Reading exercise
Use the infrastructure-as-code reference as vocabulary, then draw where an approved Terraform change becomes the desired spec, where state maps its addresses to real resource identities, and where provider APIs return live attributes. State belongs to an operating boundary such as account, environment and service. It can contain sensitive values.

~~~text
Git desired configuration -> Terraform plan <- state bindings + observed cloud
approved apply -> provider changes -> updated state
~~~

Choose one authorized writer for each resource. Define what happens after an emergency console change and who reconciles it. Track provider upgrades separately from infrastructure changes to simplify review.

**Interview.** Two teams both manage an IAM role. **Strong answer.** Identify resource ownership, select authoritative state and reconcile the other ownership path. **Weak answer.** Run both applies repeatedly until they stop changing.
`,
    quiz: [
      [
        "What does Terraform state bind?",
        "Resource addresses to remote objects.",
        [
          "Git branches to DNS records universally.",
          "User passwords to source modules.",
          "Registry tags to BuildKit processes.",
        ],
        "State records bindings between configuration addresses and real objects.",
      ],
      [
        "What is a defensible boundary for state?",
        "One account, environment and clearly owned unit.",
        [
          "Everything in a single file for all teams.",
          "One file per Git author.",
          "One file per CI minute.",
        ],
        "Contain state access and destructive blast radius at operational ownership boundaries.",
      ],
      [
        "What must happen after accepted emergency console change?",
        "Reconcile it with reviewed desired configuration and state.",
        [
          "Always hide it from the next plan.",
          "Delete state and recommence.",
          "Promote the app image again.",
        ],
        "Emergency changes should be reconciled into an authoritative reviewed design.",
      ],
      [
        "What prevents competing infrastructure feedback loops?",
        "One clear writer per resource or field boundary.",
        [
          "More frequent applies from both teams.",
          "Publishing every resource ID in chat.",
          "Shorter state bucket names.",
        ],
        "Assign ownership before letting reconcilers manage the same system.",
      ],
      [
        "Can Terraform state contain secret material?",
        "Yes, protect its storage and access.",
        [
          "No, sensitive variables always encrypt every field.",
          "Only if Git is unavailable.",
          "Only in local development.",
        ],
        "State can store sensitive attributes despite output redaction.",
      ],
    ],
  }),
  lesson({
    key: "hcl",
    title: "HCL, provider constraints and versioned modules",
    minutes: 51,
    summary:
      "Build a small typed module with stable inputs, outputs and provider intent.",
    objectives: [
      "Write typed inputs and useful outputs",
      "Review module interfaces, locks and replacement behavior",
    ],
    notes: `
~~~hcl
terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

variable "vpc_cidr" {
  type = string
  validation {
    condition     = can(cidrhost(var.vpc_cidr, 0))
    error_message = "Provide a valid CIDR."
  }
}

resource "aws_vpc" "platform" {
  cidr_block           = var.vpc_cidr
  enable_dns_hostnames = true
}

output "vpc_id" {
  value = aws_vpc.platform.id
}
~~~

References build ordering edges. Use explicit depends_on only where an important dependency has no data reference. A published reusable module declares supported provider constraints. Roots pin module releases and commit provider lockfiles. State-aware address moves avoid accidental replacement when renaming. Use stable for_each keys for named resources and review deletions before apply.

**Interview.** Renaming a module caused destruction in a plan. **Strong answer.** Compare addresses, propose a reviewed moved block and prove the next plan. **Weak answer.** Apply because the code change has no new resources.
`,
    quiz: [
      [
        "What usually establishes dependency order in HCL?",
        "An expression referencing another resource attribute.",
        [
          "File alphabetical order.",
          "The output names' character lengths.",
          "The order of comments.",
        ],
        "A data reference creates a graph dependency.",
      ],
      [
        "What does the Terraform lockfile capture?",
        "Selected provider versions and checksums.",
        [
          "All remote module versions automatically.",
          "AWS root credentials.",
          "The live current state payload.",
        ],
        "The dependency lockfile records provider selections.",
      ],
      [
        "Which construct preserves a binding through a refactor?",
        "A reviewed moved block.",
        [
          "A cache key rename.",
          "Duplicating the same remote VPC.",
          "Removing the AWS provider.",
        ],
        "A moved block maps old and new addresses in state.",
      ],
      [
        "What makes for_each keys safer for named resources?",
        "Stable identities across inserted items.",
        [
          "Every item gets its index shifted.",
          "Terraform always ignores removed keys.",
          "Keys never affect state.",
        ],
        "Stable keys avoid unintentional positional address changes.",
      ],
      [
        "What should a module output expose?",
        "The necessary contract, such as vpc_id.",
        [
          "Every state value and credential.",
          "The provider's local binary.",
          "The operator's OAuth token.",
        ],
        "Module outputs communicate deliberately chosen values to callers.",
      ],
    ],
  }),
  lesson({
    key: "terraform-state",
    title: "Terraform S3 remote state and native locking",
    minutes: 50,
    summary:
      "Design isolated state with encryption, versioning and a verified lock policy.",
    objectives: [
      "Separate state storage and its bootstrap lifecycle",
      "Diagnose confirmed lock contention safely",
    ],
    notes: `
~~~hcl
terraform {
  required_version = ">= 1.10.0, < 2.0.0"
  backend "s3" {
    bucket       = "checkout-platform-state-example"
    key          = "production/network/terraform.tfstate"
    region       = "us-east-1"
    encrypt      = true
    use_lockfile = true
  }
}
~~~

Replace the example bucket with an existing private, encrypted and versioned state bucket. Bootstrap it separately. Grant only state-path read/write, the required bucket listing, and lock object read/write/delete. Scope plans and applies to the matching account and key. Avoid putting credentials in backend config. State and plan artifacts require restricted access. DynamoDB locking is deprecated. When following an older explanation, retain its locking model and implement the S3-native setup above.

**Lab.** In a sandbox, observe two competing operations and validate that one waits for the lock. Capture owner and lock ID and prove the holder has exited before considering an authorized force-unlock. **Interview.** Explain how you would recover a verified stale lock without allowing simultaneous writers.
`,
    quiz: [
      [
        "What enables native S3 state locking?",
        "use_lockfile = true",
        [
          "encrypt = true alone",
          "A public state bucket",
          "A larger provider cache",
        ],
        "The S3 backend can use a native lockfile.",
      ],
      [
        "Where should production and staging state live?",
        "Distinct keys and appropriately isolated identities or accounts.",
        [
          "One shared writable key.",
          "In browser session storage.",
          "In the application image.",
        ],
        "Isolate state by environment and authority to contain impact.",
      ],
      [
        "What should precede a force-unlock decision?",
        "Prove no live holder can still write and verify the state scope.",
        [
          "Delete every bucket version.",
          "Allow both CI jobs to apply together.",
          "Disable locking and proceed.",
        ],
        "Verify the holder is inactive before an authorized force-unlock.",
      ],
      [
        "Why enable state bucket versioning?",
        "It gives recovery history after a bad state write.",
        [
          "It prevents all credential leaks.",
          "It automatically applies infrastructure.",
          "It upgrades all providers.",
        ],
        "Version history supports recovery when a state write must be restored.",
      ],
      [
        "Which extra S3 permission applies specifically to lock lifecycle?",
        "Delete on the lock object.",
        [
          "Delete every state object.",
          "Publish state as a website.",
          "List every bucket in the account.",
        ],
        "The runner must be able to remove the lock object when it releases the lock.",
      ],
    ],
  }),
  lesson({
    key: "terraform-drift",
    title: "Drift, import and safe state reconciliation",
    minutes: 54,
    summary:
      "Decide whether to roll back an out-of-band change, accept it or import a new object.",
    objectives: [
      "Read refresh-only and normal plans for different questions",
      "Import a known object once and reconcile configuration",
    ],
    notes: `
~~~bash
terraform workspace show
terraform plan -refresh-only -lock-timeout=60s
terraform plan -lock-timeout=60s
~~~

Refresh-only planning shows proposed state updates to match observed remote objects. A normal plan compares desired configuration with current reality. An import block binds an existing object at a configured address. In a disposable account, define the matching resource, add an import block, review the plan, apply under the correct lock, then check for unintended follow-up changes.

~~~hcl
import {
  to = aws_vpc.platform
  id = "vpc-0123456789abcdef0"
}
~~~

For a console route change, determine whether authorized responders intended to retain it. Either restore reviewed configuration or codify the intended change before applying. A provider outage can masquerade as missing data. Do not accept destructive plans without investigating authentication and provider health.

**Interview.** An unexpected replacement appears after import. **Strong answer.** Verify account, address and replacement-causing attributes and make configuration match intent. **Weak answer.** Mask every difference with ignore_changes.
`,
    quiz: [
      [
        "What does a refresh-only plan propose?",
        "Updating state to reflect observed remote objects.",
        [
          "Recreating every object to match Git.",
          "Importing all resources automatically.",
          "Replacing the lockfile.",
        ],
        "Refresh-only mode reconciles observed information into state.",
      ],
      [
        "What does an import block require?",
        "A known remote identity and intended resource address.",
        [
          "A fresh account with no resources.",
          "Disabled state locking.",
          "A public S3 bucket.",
        ],
        "Import associates a known object with one Terraform address.",
      ],
      [
        "What must follow import?",
        "Review and reconcile the resulting plan against approved configuration.",
        [
          "Apply every drift blindly.",
          "Delete the remote object.",
          "Rename the state bucket immediately.",
        ],
        "Import does not make configuration automatically match desired attributes.",
      ],
      [
        "How should an intended emergency change be retained?",
        "Codify and review it in the authoritative configuration.",
        [
          "Prevent anyone from seeing the plan.",
          "Revert it without coordinating.",
          "Copy state to a public artifact.",
        ],
        "Retained emergency changes become reviewed desired configuration.",
      ],
      [
        "What should happen on surprising broad deletion after a credential change?",
        "Check account, permissions and provider evidence before applying.",
        [
          "Apply quickly to fix drift.",
          "Use force-unlock.",
          "Ignore the replacement display.",
        ],
        "Investigate unexpected destructive actions before any apply.",
      ],
    ],
  }),
  lesson({
    key: "terraform-ci",
    title: "Terraform CI plans, approval and serialized apply",
    minutes: 49,
    summary:
      "Bind infrastructure approvals to an exact plan and isolated identity.",
    objectives: [
      "Use detailed exit status without losing failure information",
      "Verify exact-plan promotion and guard against stale plans",
    ],
    notes: `
~~~bash
#!/usr/bin/env bash
set -Eeuo pipefail
status=0
terraform fmt -check -recursive
terraform init -input=false
terraform validate
terraform plan -detailed-exitcode -input=false -lock-timeout=60s -out=release.tfplan || status=$?
case "$status" in
  0) printf 'No changes\\n' ;;
  2) printf 'Review saved plan before apply\\n' ;;
  *) exit "$status" ;;
esac
~~~

An approved apply uses the protected job and the exact saved artifact. Restrict artifact access and lifetime because plans can embed secret values. Lock and serialize at the environment and backend key, and pin the workflow commit, providers, module versions and runner identity. A stale plan is regenerated and reapproved rather than applied from memory. A policy step distinguishes creating safer subnets from replacement or public exposure.

**Interview.** The approved plan fails as stale. **Strong answer.** Determine what changed, regenerate under expected identity and request review of the new plan. **Weak answer.** Apply an unreviewed automatically regenerated plan.
`,
    quiz: [
      [
        "What does detailed-exitcode 2 mean?",
        "The plan succeeded and contains changes.",
        [
          "Terraform initialization failed.",
          "No changes.",
          "The state lock is stale.",
        ],
        "Detailed exit code 2 means a valid plan with changes.",
      ],
      [
        "What artifact should the approved job apply?",
        "The exact reviewed saved plan.",
        [
          "The latest arbitrary plan.",
          "A copy regenerated without approval.",
          "A screenshot of terminal output.",
        ],
        "Approval must bind to the exact applied plan.",
      ],
      [
        "Why keep the plan artifact private?",
        "It can embed sensitive values.",
        [
          "It always contains live STS credentials by definition.",
          "It exposes the GitHub theme.",
          "It contains the UI's radio labels.",
        ],
        "Binary Terraform plans can contain sensitive data.",
      ],
      [
        "What should follow a stale-plan rejection?",
        "Generate and review a new plan.",
        [
          "Disable state locking.",
          "Run Terraform with a production root user.",
          "Overwrite state using the old plan.",
        ],
        "Fresh reviewed evidence is required after state changes.",
      ],
      [
        "What prevents simultaneous writers to one state?",
        "Shared backend locking and per-state CI concurrency.",
        [
          "A randomized log filename.",
          "Different CI runner labels.",
          "An S3 lifecycle rule alone.",
        ],
        "Backend locks coordinate all writers; CI serialization adds an early boundary.",
      ],
    ],
  }),
];
