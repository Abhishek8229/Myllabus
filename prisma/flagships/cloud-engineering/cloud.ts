import { lesson } from "./material.ts";

export const cloud = [
  lesson({
    key: "iam",
    title: "Cloud shared responsibility and least-privilege IAM",
    minutes: 46,
    summary:
      "Reason about identity decisions across accounts, roles and managed services.",
    objectives: [
      "Separate platform and customer responsibilities",
      "Trace an authorization decision to the effective policies",
    ],
    notes: `
## Responsibility matrix
AWS operates the physical and managed service infrastructure. The workload owner remains responsible for data classification, identity, application risks, network exposure and recovery decisions. Managed Kubernetes shifts control-plane operations while workloads and their policy stay with the operator. Distinguish human federation, app identity and automation.

Permission evaluation involves identity and resource policies, applicable organization or permissions boundaries and explicit denies. Varying resource-based policy and session principal cases make simplistic set formulas unreliable. Check CloudTrail, requested action, resource and conditions, then make the narrow change.

~~~bash
aws sts get-caller-identity --output json
aws eks describe-cluster --name "$CLUSTER" \\
  --query 'cluster.{name:name,version:version}' --output table
~~~

**Lab.** Sketch distinct read-only incident, deployment and application roles. Test an expected allowed action and an unrelated denied action in a sandbox. **Interview.** An expected allow returns AccessDenied. **Strong answer.** Identify the caller and applicable policy boundaries. **Weak answer.** Attach administrator access.
`,
    quiz: [
      [
        "Which responsibility remains with the workload owner on EKS?",
        "Application IAM, data and workload policy.",
        [
          "AWS facility physical access.",
          "Managed etcd hardware replacement.",
          "Operation of the AWS global network.",
        ],
        "Managed services remove some infrastructure work while workload policy remains with the customer.",
      ],
      [
        "What rules out an otherwise allowed action?",
        "An applicable explicit deny.",
        [
          "A human-friendly role name.",
          "A low dashboard threshold.",
          "A missing Makefile.",
        ],
        "Applicable explicit denies take precedence.",
      ],
      [
        "Which command identifies current AWS credentials?",
        "aws sts get-caller-identity",
        ["aws s3 ls alone", "kubectl get nodes", "terraform fmt"],
        "GetCallerIdentity identifies the AWS principal using the current credentials.",
      ],
      [
        "How should an authorization fix be tested?",
        "With one expected allow and a clearly unrelated deny.",
        [
          "By granting administrator and stopping analysis.",
          "Only with the root account.",
          "By disabling audit trails.",
        ],
        "Positive and negative tests verify the scope of the change.",
      ],
      [
        "Why split runtime and deployment roles?",
        "Limit each principal to its operational purpose.",
        [
          "Make both roles inherit administrator.",
          "Force identical trust rules.",
          "Share a single static key.",
        ],
        "Distinct duties justify separate policies and trust relationships.",
      ],
    ],
  }),
  lesson({
    key: "compute",
    title: "Compute trade-offs across VMs, managed containers and serverless",
    minutes: 41,
    summary:
      "Choose a compute operating model from constraints rather than service names.",
    objectives: [
      "Compare boot time, isolation and operational ownership",
      "Place a burst workload, a long-running service and a bespoke workload",
    ],
    notes: `
| Choice | Fits | Operational cost |
| --- | --- | --- |
| VM | Custom OS, host tooling, legacy agents | Patch and size hosts and coordinate deployments |
| Managed containers | Long-running services, portability, shared platform | Manage runtime policy, resource tuning and rollout design |
| Functions | Bursty events with bounded execution | Design for cold start, concurrency, idempotency and downstream quotas |

Translate requirements into queue age, latency, sustained traffic, execution limits and control plane ownership. A function can scale quickly enough to overload its database. Cap concurrency and shape retries. Kubernetes gives a flexible scheduling model and increases operational surface. Compare cross-region recovery and observability costs across options as well.

**Interview.** Choose for 20x daytime bursts and an inflexible database limit. **Strong answer.** Give an explicit concurrency cap and load-test plan alongside the compute choice. **Weak answer.** Say serverless automatically eliminates capacity planning.
`,
    quiz: [
      [
        "Which compute choice gives the most direct OS configuration control?",
        "VMs.",
        ["Managed functions.", "S3 object notifications.", "An ALB listener."],
        "VMs expose guest operating-system control.",
      ],
      [
        "What prevents burst workers overwhelming a database?",
        "Bound concurrency and backpressure against downstream capacity.",
        [
          "Maximize all replica counts without limits.",
          "Raise DNS TTL.",
          "Disable retry jitter.",
        ],
        "Compute scale must respect downstream capacity.",
      ],
      [
        "Which variable particularly affects low-latency function workloads?",
        "Initialization and cold-start cost.",
        [
          "File mode on an unrelated host.",
          "Terraform module folder name.",
          "The number of private CIDRs alone.",
        ],
        "Cold starts can contribute to tail latency.",
      ],
      [
        "What is a recurring responsibility of managed containers?",
        "Rollout and resource policy for the workloads.",
        [
          "AWS switch replacement.",
          "Operating public DNS roots.",
          "Manually restarting every replica.",
        ],
        "The operator still owns app deployment and tuning.",
      ],
      [
        "What should justify a compute choice in an interview?",
        "Constraint, trade-off, evidence and a reconsideration trigger.",
        [
          "Brand affinity alone.",
          "The newest service name.",
          "A generic scalability claim.",
        ],
        "Tie the decision to measurable constraints and future thresholds.",
      ],
    ],
  }),
  lesson({
    key: "managed-storage",
    title: "Managed relational, NoSQL and object storage",
    minutes: 46,
    summary:
      "Match access patterns and durability targets to RDS, DynamoDB and S3.",
    objectives: [
      "Compare transactions, partition keys and object lifecycle",
      "Define backup restore tests, encryption ownership and deletion behavior",
    ],
    notes: `
| Store | Fits | Failure mode |
| --- | --- | --- |
| RDS PostgreSQL | Relational constraints and transactions | Connection storms during failover |
| DynamoDB | Known key-based access patterns | Hot partition or insufficient capacity |
| S3 | Objects, artifacts and versioned exports | Overbroad bucket access or lifecycle deleting needed versions |

Define recovery point and recovery time separately. Ensure database failover behavior, client reconnect and backups are tested. S3 versioning and lifecycle have separate behavior for current and noncurrent versions. Encrypt with governed KMS keys where required. Protect key access during restore. DynamoDB design starts with read/write access patterns and key distribution rather than the number of attributes.

**Lab.** For a checkout, place orders in an RDS transactional store, status events in a keyed projection only when useful, and immutable reports in private encrypted S3. Specify fast and archival retention tiers and a restore drill. **Interview.** Explain why Multi-AZ does not replace backup.
`,
    quiz: [
      [
        "Which store fits transactions across related order and payment rows?",
        "RDS PostgreSQL.",
        ["S3 object listings.", "An ALB target group.", "A CDN cache."],
        "A relational database fits a workflow with relational constraints and transactions.",
      ],
      [
        "What can concentrate DynamoDB traffic despite ample table capacity?",
        "A hot partition key.",
        [
          "An S3 lifecycle rule.",
          "A short ALB timeout.",
          "A new database schema name.",
        ],
        "Poor key distribution can create a hot partition.",
      ],
      [
        "Which requirement measures acceptable data loss?",
        "Recovery point objective.",
        [
          "Recovery time objective.",
          "Cache hit ratio.",
          "Request success percentile.",
        ],
        "Recovery point describes the tolerated amount of lost data.",
      ],
      [
        "Why test restore access to the encryption key?",
        "A backup may be unreadable without the intended key permissions.",
        [
          "Keys automatically travel to every account.",
          "Encryption removes the need for restores.",
          "A restore always decrypts anonymously.",
        ],
        "Recovery must include working access to the required key.",
      ],
      [
        "What is S3 noncurrent-version lifecycle useful for?",
        "Managing retention and cost of older object versions.",
        [
          "Replacing database transaction isolation.",
          "Scheduling Pods.",
          "Turning a public bucket private.",
        ],
        "Lifecycle can expire or transition previous versions independently.",
      ],
    ],
  }),
  lesson({
    key: "cloud-edge",
    title: "Load balancing, CDN and multi-AZ availability",
    minutes: 44,
    summary:
      "Diagnose traffic and failure boundaries from cache and load balancer to regional dependencies.",
    objectives: [
      "Compare ALB and NLB choices",
      "Plan cross-zone capacity, health checks and cache behavior",
    ],
    notes: `
~~~text
DNS -> CDN -> ALB -> healthy targets in multiple AZs -> regional data services
~~~

ALB supports HTTP routing and target health at layer 7. NLB is useful for transport requirements. A CDN reduces origin traffic through safe cache keys, origin policy and cache-control. Never cache personalized checkout responses in a shared cache. Multiple AZs lower zone failure impact but require healthy remaining capacity, correctly scoped dependencies and representative health checks.

| Symptom | Evidence |
| --- | --- |
| Edge stale response | Cache age, cache key dimensions and origin response |
| ALB 5xx | Compare load balancer and target codes plus target health |
| One AZ failover overload | Per-AZ healthy capacity, dependency saturation and observed retry rate |

**Interview.** Losing one AZ floods the healthy zone. **Strong answer.** Capacity-plan for survivor load and prove failover with a controlled test. **Weak answer.** Point out that two subnets already exist.
`,
    quiz: [
      [
        "Which load balancer primarily provides path-aware HTTP routing?",
        "ALB.",
        ["An internet gateway.", "A VPC endpoint.", "A NAT gateway."],
        "An ALB can route on layer-7 HTTP properties.",
      ],
      [
        "What should be excluded from a public cache?",
        "Personalized checkout responses.",
        [
          "Public immutable image assets.",
          "Public static documentation.",
          "Versioned nonpersonalized UI assets.",
        ],
        "Shared caches must not mix personalized response content.",
      ],
      [
        "What should be compared when diagnosing origin 5xx?",
        "Edge, load balancer and target error measurements.",
        [
          "Only request header capitalization.",
          "The Dockerfile's author.",
          "Disk allocation on a laptop.",
        ],
        "Compare error sources across the request path.",
      ],
      [
        "What makes multi-AZ resilient to loss of an AZ?",
        "Enough healthy capacity and available dependencies in survivors.",
        [
          "Two subnet names alone.",
          "A high DNS TTL.",
          "A single AZ dependency for all requests.",
        ],
        "Availability depends on usable surviving capacity and dependencies.",
      ],
      [
        "What does a cache key control?",
        "Which requests share cached content.",
        [
          "How IAM sessions are signed.",
          "The Terraform state lock path.",
          "The node kernel version.",
        ],
        "A cache key determines response reuse boundaries.",
      ],
    ],
  }),
  lesson({
    key: "retry-guide",
    title: "Article workshop — timeouts, retries, backoff and jitter",
    minutes: 36,
    summary:
      "Use the AWS Builders' Library reliability model to prevent retry amplification.",
    objectives: [
      "Set end-to-end and per-hop deadlines",
      "Budget retry attempts against survivor capacity",
    ],
    notes: `
## Worked incident
An API calls an inventory service, which calls a database. Three attempts at both the API-to-inventory and inventory-to-database edges can produce nine DB calls for one incoming request. Choose a single retry owner, cap attempts and use backoff with jitter. Deadline budgets should leave time for downstream work and the response. Retry side effects only if the operation is idempotent or protected by a key with explicit semantics.

| Condition | Policy |
| --- | --- |
| Timeout before known non-idempotent write completion | Resolve outcome by key or reconcile |
| Brief transient failure and time remaining | Bounded retry with jitter |
| Sustained overload | Backpressure, shedding and capped retries |

**Lab.** Model one AZ losing 50% of available targets. Calculate peak downstream attempts and choose a concurrency and retry cap with a recovery trigger. **Interview.** Explain why retries can keep a dependency overloaded after its initial fault ends.
`,
    quiz: [
      [
        "Three attempts at each of two nesting levels can produce how many database calls?",
        "Nine.",
        ["Three.", "Six.", "One."],
        "Attempts can multiply across retrying layers.",
      ],
      [
        "Why use jitter?",
        "Avoid synchronized retry bursts.",
        ["Make writes atomic.", "Extend credentials.", "Disable deadlines."],
        "Jitter spreads retries across time.",
      ],
      [
        "What makes retrying an ambiguous write safer?",
        "An idempotency key and reconciliation.",
        [
          "Increasing every timeout indefinitely.",
          "Changing its hostname.",
          "Adding an extra retry layer.",
        ],
        "Establish outcome or idempotency before retrying a side effect.",
      ],
      [
        "What should an inner timeout respect?",
        "The remaining end-to-end deadline.",
        [
          "Only its own average latency.",
          "The deployment's name.",
          "The age of the IAM role.",
        ],
        "Per-hop timing should fit the remaining request budget.",
      ],
      [
        "How should a team react to sustained overload?",
        "Use backpressure and capped retries.",
        [
          "Add unbounded rapid retries.",
          "Ignore queue age.",
          "Delete rollback history.",
        ],
        "Bound work so retry traffic cannot sustain the overload.",
      ],
    ],
  }),
];
