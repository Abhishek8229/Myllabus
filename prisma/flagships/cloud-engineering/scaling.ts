import { lesson } from "./material.ts";

export const scaling = [
  lesson({
    key: "packaging",
    title: "Helm charts, Kustomize overlays and manifest contracts",
    minutes: 48,
    summary:
      "Render deterministic manifests and control environment differences.",
    objectives: [
      "Choose Helm packaging versus Kustomize overlays by ownership",
      "Validate rendered API, target namespace and resource selectors",
    ],
    notes: `
~~~yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources:
  - ../../base
images:
  - name: checkout
    newName: registry.example.com/platform/checkout
    digest: sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
~~~

This overlay uses an illustrative digest. Pin chart and dependencies, validate values with a schema when possible and inspect templated output. Use Kustomize when you own a common declarative base and want small patches per environment. Avoid changing identifying selectors accidentally, and keep immutable digests outside generic templates where they are easier to review. Encrypted or external secrets should remain separate from rendered plaintext artifacts.

~~~bash
helm template checkout ./chart -f values-staging.yaml > /tmp/checkout-rendered.yaml
kubectl kustomize overlays/staging
kubectl apply --dry-run=server -k overlays/staging
~~~

**Interview.** A chart upgrade quietly changes labels. **Strong answer.** Render and diff against API constraints before rollout. **Weak answer.** Rely on YAML parse alone.
`,
    quiz: [
      [
        "What is Helm best suited for here?",
        "A versioned reusable package with configurable values.",
        [
          "Replacing every controller's work.",
          "Issuing AWS identity automatically.",
          "Storing a persistent volume's data.",
        ],
        "Helm packages and renders reusable Kubernetes resources.",
      ],
      [
        "What does a Kustomize overlay do?",
        "Applies targeted environment changes to a base.",
        [
          "Rebuilds the OCI image from source.",
          "Disables all admission checks.",
          "Stores cloud credentials in the cluster.",
        ],
        "Kustomize composes declarative base and overlay resources.",
      ],
      [
        "What should promotional differences update?",
        "A reviewed immutable artifact digest.",
        [
          "The identity selector without checking it.",
          "The underlying binary at the same digest.",
          "All namespace labels globally.",
        ],
        "Make the exact promoted digest explicit and reviewable.",
      ],
      [
        "Which step catches cluster API admission errors?",
        "Server-side dry run against a representative cluster.",
        [
          "Checking file indentation alone.",
          "Trusting chart stars.",
          "Reading only Helm release history.",
        ],
        "Server-side dry run evaluates the target API and admission path.",
      ],
      [
        "Why pin chart dependencies?",
        "To reproduce rendered output for reviewed releases.",
        [
          "To bypass rollback gates.",
          "To grant namespace admin.",
          "To embed dynamic tokens in the chart.",
        ],
        "Pinning dependencies reduces unintended render drift.",
      ],
    ],
  }),
  lesson({
    key: "gitops",
    title: "Argo CD reconciliation, drift and controlled promotion",
    minutes: 65,
    summary:
      "Design pull-based GitOps with authenticated desired state and safe drift handling.",
    objectives: [
      "Define source ownership and AppProject boundaries",
      "Distinguish sync, health, prune, self-heal and manual recovery",
    ],
    notes: `
~~~yaml
apiVersion: argoproj.io/v1alpha1
kind: Application
"metadata":
  name: checkout-staging
  namespace: argocd
spec:
  project: checkout
  source:
    repoURL: git@github.com:example-org/platform-config.git
    targetRevision: main
    path: checkout/overlays/staging
  destination:
    name: staging
    namespace: checkout
  syncPolicy:
    automated:
      prune: false
      selfHeal: true
~~~

Register the named staging destination, trust the SSH host key and grant a narrow repository deploy key. Use AppProject restrictions for source, destination and resource kinds. Use protected environment-specific PRs for digest promotion. Sync compares desired and live state. Health checks runtime conditions. Enable pruning only for explicitly managed resources with review. Scope ignoreDifferences for controller-owned fields such as replicas only as required. Configure sync semantics accordingly.

**Interview.** A hotfix applied via kubectl immediately disappears. **Strong answer.** Explain self-heal and use an approved Git revert or time-bounded emergency procedure. **Weak answer.** Fight the reconciler with a permanent shell loop.
`,
    quiz: [
      [
        "Where does desired GitOps production state live?",
        "The reviewed configuration repository.",
        [
          "An operator's terminal history.",
          "A mutable latest image tag.",
          "An email thread.",
        ],
        "Git is the reviewed source for desired state.",
      ],
      [
        "What does self-heal do?",
        "Reconcile qualifying live drift toward Git.",
        [
          "Repair all app dependencies automatically.",
          "Always recreate every persistent volume.",
          "Disable pull-based delivery.",
        ],
        "Self-heal addresses divergence from desired Git state.",
      ],
      [
        "What does prune govern?",
        "Removal of managed resources absent from desired state.",
        [
          "Canary request weight.",
          "Every application rollback decision.",
          "Container memory enforcement.",
        ],
        "Pruning removes tracked resources that are no longer declared.",
      ],
      [
        "What should AppProject scope?",
        "Allowed repositories, destinations and kinds.",
        [
          "AWS CloudTrail billing only.",
          "S3 object retention.",
          "Docker build argument values.",
        ],
        "AppProjects restrict the scope of application reconciliation.",
      ],
      [
        "How should an ordinary rollback be expressed?",
        "A reviewed revert or equivalent desired-state update in Git.",
        [
          "A permanent live patch outside Git.",
          "Deleting the source repository.",
          "Rebuilding latest.",
        ],
        "A Git-backed revision drives consistent rollback through reconciliation.",
      ],
    ],
  }),
  lesson({
    key: "progressive",
    title: "Rolling, blue/green and canary releases",
    minutes: 68,
    summary:
      "Select a rollout strategy and make mixed-version data safety testable.",
    objectives: [
      "Compare exposure control, capacity overhead and recovery",
      "Define a canary experiment with a sample floor and rollback conditions",
    ],
    notes: `
| Strategy | Advantage | Cost and failure mode |
| --- | --- | --- |
| Rolling | Modest extra capacity | Versions coexist and need compatibility |
| Blue/green | Fast traffic switch | Duplicate capacity and migration compatibility across colors |
| Canary | Observe a smaller cohort first | Needs representative traffic, routing and cohort measurements |

On a staged rollout, require at least 1,000 candidate requests and compare success rate and p95 latency with the baseline. With insufficient data, hold the step. With candidate failure, abort and shift traffic to stable. Ensure the Gateway or rollout controller supports desired traffic weights and verify observed distribution. A backward-compatible migration progresses through expand, dual-read or dual-write as needed, backfill, verification and contract after the rollback floor.

**Interview.** Canary reads fail only after schema migration. **Strong answer.** Confirm both app versions and their compatibility, contain candidate exposure and decide whether to revert app, forward-fix or restore. **Weak answer.** Delete old columns and roll back the app.
`,
    quiz: [
      [
        "Which strategy spends extra full-environment capacity for a quick switch?",
        "Blue/green.",
        ["Recreate only.", "One unweighted RollingUpdate.", "No deployment."],
        "Blue/green keeps parallel eligible deployments for switch and recovery.",
      ],
      [
        "Why require a minimum sample before canary promotion?",
        "To avoid drawing conclusions from very little traffic.",
        [
          "To ensure containers always use root.",
          "To raise every limit.",
          "To prevent configuration reads.",
        ],
        "A sample floor reduces misleading low-traffic comparisons.",
      ],
      [
        "What compatibility is essential during a rolling update?",
        "Old and new versions can coexist with data and protocol changes.",
        [
          "Only the newest code accesses data in all cases.",
          "Every old database column is removed immediately.",
          "The old DNS name is always revoked.",
        ],
        "Mixed versions must safely use shared APIs and storage during transition.",
      ],
      [
        "What should happen when candidate errors breach the guardrail?",
        "Stop promotion, shift traffic and verify baseline recovery.",
        [
          "Increase canary to 100 percent.",
          "Ignore the aggregate and declare success.",
          "Turn off telemetry.",
        ],
        "Contain exposure before further investigation.",
      ],
      [
        "When should destructive schema contraction happen?",
        "After old clients and the rollback window are retired.",
        [
          "Before the first canary request.",
          "On every readiness failure.",
          "At the start of backfill.",
        ],
        "Delay contract until mixed-version and rollback requirements end.",
      ],
    ],
  }),
  lesson({
    key: "hpa",
    title: "Horizontal Pod Autoscaler, custom metrics and tolerances",
    minutes: 53,
    summary:
      "Tune HPA decisions from observed load, metric quality and startup time.",
    objectives: [
      "Calculate a desired replica estimate and examine status",
      "Apply conservative scale-down and verify optional tolerance support",
    ],
    notes: `
~~~yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
"metadata":
  name: checkout
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: checkout
  minReplicas: 3
  maxReplicas: 12
  metrics:
    - type: Resource
      resource:
        name: cpu
        target: {type: Utilization, averageUtilization: 60}
  behavior:
    scaleUp:
      tolerance: 0.05
    scaleDown:
      stabilizationWindowSeconds: 300
      tolerance: 0.15
~~~

Verify directional tolerance support and the cluster feature gate before applying. Server-side dry run helps confirm the schema and behavior. CPU utilization needs valid requests and metric collection. An approximate target is ceil(current replicas times current metric over target metric). Controller rules also account for missing metrics, readiness and stabilization. For custom metrics, select a leading signal such as per-replica work rate, and verify the adapter's freshness and series labels.

**Interview.** HPA stopped scaling during traffic. **Strong answer.** Inspect conditions, missing data, resource requests and cap before editing thresholds. **Weak answer.** Assume the metrics server provides every application metric.
`,
    quiz: [
      [
        "Three replicas at 90 percent versus 60 percent target gives what naïve estimate?",
        "Five replicas.",
        ["Two replicas.", "Three replicas exactly.", "Nine replicas."],
        "Ceil of three times 90 divided by 60 is five before controller adjustments.",
      ],
      [
        "What does CPU utilization percentage use as its denominator?",
        "CPU requests.",
        ["Image compressed bytes.", "Memory capacity.", "The node count."],
        "CPU utilization targeting needs declared CPU requests.",
      ],
      [
        "What dampens scale-down churn?",
        "A stabilization window.",
        [
          "Removing all min replicas.",
          "A mutable image tag.",
          "Turning off the metrics API.",
        ],
        "Scale-down stabilization smooths fluctuating recommendations.",
      ],
      [
        "What should precede use of directional tolerance?",
        "Verify feature support and apply validation on the target cluster.",
        [
          "Assume all API servers honor it.",
          "Remove probes.",
          "Use synchronous shell scaling instead.",
        ],
        "Optional behavior fields require verification against target cluster feature support.",
      ],
      [
        "What enables a Prometheus-based custom metric for HPA?",
        "An appropriate metrics adapter and correctly labeled fresh series.",
        [
          "Only a Grafana dashboard.",
          "A test image shell.",
          "An EBS snapshot.",
        ],
        "HPA needs Kubernetes-accessible metrics with the expected scope and freshness.",
      ],
    ],
  }),
  lesson({
    key: "event-scaling",
    title: "VPA, KEDA and cluster capacity",
    minutes: 48,
    summary:
      "Coordinate pod sizing, event-driven scaling and node capacity without feedback loops.",
    objectives: [
      "Assign separate owners to horizontal, vertical and node decisions",
      "Verify backlog age, metrics freshness and schedulable capacity",
    ],
    notes: `
~~~text
queue depth and age -> KEDA / HPA -> replicas -> pending Pods -> node autoscaler
workload measurements -> VPA recommendation -> reviewed resource budget
~~~

Begin with VPA recommendation mode, then evaluate update and disruption behavior on the exact controller implementation. Avoid letting VPA rewrite CPU requests while CPU-utilization HPA uses those requests as the denominator without a design that handles the interaction. One horizontal controller owns each target. A KEDA ScaledObject commonly manages an HPA for that workload. Set min and max replica counts against queue latency and downstream capacity. Idle activation and fallback behavior depend on supported scaler configuration.

**Lab.** Publish a bounded test batch and measure oldest message age, Pods Ready, unschedulable replicas, node provisioning delay and dead-letter behavior. Focus on service recovery after metric failure and node quota exhaustion.

**Interview.** The HPA requests twelve replicas but only six start. **Strong answer.** Inspect Pod events, quotas, constraints and node autoscaler logs. **Weak answer.** Raise the HPA maximum and assume compute appears.
`,
    quiz: [
      [
        "What is an appropriate initial VPA use?",
        "Recommendation only while measuring impact.",
        [
          "Unreviewed every-second pod recreation.",
          "CPU-limit traffic shifting.",
          "Automatically granting node admin.",
        ],
        "Recommendation mode helps evaluate resource changes before enforcement.",
      ],
      [
        "Why can VPA interact badly with CPU-utilization HPA?",
        "Changing CPU requests changes the utilization denominator.",
        [
          "VPA installs DNS records in HPA.",
          "CPU counters are always removed.",
          "KEDA disables all memory metrics.",
        ],
        "Vertical adjustments can alter the signal used for horizontal decisions.",
      ],
      [
        "What typically signals that more nodes are needed?",
        "Pending Pods that cannot fit eligible capacity.",
        [
          "Any image pull success.",
          "A new S3 object.",
          "A short certificate lifetime.",
        ],
        "Node autoscalers respond to scheduling pressure subject to policy and capacity.",
      ],
      [
        "Which metric captures whether consumers are keeping up over time?",
        "Oldest message age plus backlog trend.",
        [
          "Container tag length.",
          "An arbitrary DNS TTL.",
          "The number of Helm repositories.",
        ],
        "Queue latency and backlog trend indicate demand relative to processing capacity.",
      ],
      [
        "Why limit worker replica maxima?",
        "Protect downstream capacity and control cost.",
        [
          "Avoid TLS.",
          "Force every deployment to be single-AZ.",
          "Ensure queue metadata is public.",
        ],
        "Autoscaling must respect dependencies and resource budgets.",
      ],
    ],
  }),
];
