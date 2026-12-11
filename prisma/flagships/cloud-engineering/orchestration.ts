import { lesson } from "./material.ts";

export const orchestration = [
  lesson({
    key: "control-plane",
    title: "Kubernetes v1.37 control plane and node data path",
    minutes: 48,
    summary:
      "Trace a workload from API admission through scheduling, reconciliation and runtime.",
    objectives: [
      "Explain apiserver, etcd, scheduler and controller roles",
      "Identify kubelet, CRI, networking and managed-service boundaries",
    ],
    notes: `
~~~text
kubectl -> kube-apiserver -> etcd
controllers watch API -> create desired child objects
scheduler watches unscheduled Pods -> binds node
kubelet -> containerd through CRI -> running containers
Service forwarding -> kube-proxy or CNI implementation
~~~

API admission controls object persistence. Scheduler placement does not start a process. The kubelet reconciles the node's assigned Pods. Stateful control-plane data belongs in etcd, while runtime health is observed through nodes and controllers. Existing traffic may keep working during API service loss, while rollouts and new placements can stall. In v1.37 standard workload APIs still apply. Check version skew, API removals, controller support and managed add-on compatibility before an upgrade.

**Lab.** Observe create, scheduled and container-start timestamps for a Deployment and map failures to each boundary. **Interview.** API requests fail while existing Pods serve traffic. **Strong answer.** Distinguish control and data planes, check blast radius and pause changes. **Weak answer.** Assume every process stopped.
`,
    quiz: [
      [
        "Which component stores Kubernetes API state?",
        "etcd.",
        ["kube-proxy.", "CoreDNS.", "The image registry."],
        "etcd is the persistent store of Kubernetes API state.",
      ],
      [
        "Who binds a pending Pod to a node?",
        "The scheduler.",
        [
          "The kubelet.",
          "The application readiness probe.",
          "The OCI registry.",
        ],
        "The scheduler chooses and binds eligible nodes.",
      ],
      [
        "Which component asks the runtime to start containers?",
        "The kubelet via CRI.",
        [
          "The Deployment controller directly.",
          "The DNS controller.",
          "The APIServer via a Dockerfile.",
        ],
        "The node kubelet calls the runtime through CRI.",
      ],
      [
        "Where can service forwarding happen?",
        "kube-proxy or a compatible CNI dataplane.",
        [
          "Only in etcd.",
          "Only on the API client host.",
          "In the namespace's quota object.",
        ],
        "Service traffic may be implemented by kube-proxy or the CNI dataplane.",
      ],
      [
        "What can an API outage affect while traffic still flows?",
        "Scheduling and reconciliation changes.",
        [
          "All process execution immediately.",
          "Only GitHub comments.",
          "Only browser DNS caches.",
        ],
        "Existing data-plane traffic can outlast a control-plane interruption.",
      ],
    ],
  }),
  lesson({
    key: "borg-paper",
    title: "Paper workshop — Borg, Omega and Kubernetes",
    minutes: 37,
    summary:
      "Study the lineage of declarative orchestration and articulate its trade-offs.",
    objectives: [
      "Compare cluster abstractions across three generations",
      "Apply reconciliation and scheduling lessons to an interview design",
    ],
    notes: `
## Paper trace
Use the paper's public record to distinguish shared scheduling and flexible logical application structure from the mechanics of today's API. Model a desired object, observed state and a controller that retries safely. Explain why a persistent convergent loop handles departures better than a one-shot shell script. Compare a central admission or placement decision with multiple controllers sharing a coherent API.

| Design dimension | Question for a platform team |
| --- | --- |
| API abstraction | Which concepts remain stable when placement changes? |
| State coordination | How are competing changes detected and reconciled? |
| Late failure | What does the controller observe and retry? |

**Interview.** A node disappears after a deployment succeeded. **Strong answer.** Separate controller replacement, scheduling and application data safety. **Weak answer.** Point to the original successful client response.
`,
    quiz: [
      [
        "What enables reconciliation after the original command exits?",
        "Persistent desired state observed by controllers.",
        [
          "A desktop shell history.",
          "A fixed node IP in a runbook.",
          "A one-time artifact signature alone.",
        ],
        "Controllers continue comparing durable desired state with observations.",
      ],
      [
        "Which separation keeps an app spec portable across nodes?",
        "Desired workload properties versus concrete placement.",
        [
          "Sharing one mutable IP among all clusters.",
          "Embedding credentials in the scheduler.",
          "Storing every request in a Docker layer.",
        ],
        "Placement can change while the declared application specification stays stable.",
      ],
      [
        "What makes retries safe after a controller interruption?",
        "Idempotent reconciliation based on current observation.",
        [
          "Unconditionally creating replicas each time.",
          "Skipping reads after startup.",
          "Deleting the API state daily.",
        ],
        "Reconciliation should converge on desired state across repeated attempts.",
      ],
      [
        "Why check application data when a node vanishes?",
        "Replacing a process does not guarantee durable data recovery.",
        [
          "A new Pod has the exact old memory contents.",
          "Every volume is globally replicated.",
          "Every StatefulSet is a managed database.",
        ],
        "Process replacement and application data durability are distinct guarantees.",
      ],
      [
        "Which evidence best demonstrates recovery?",
        "Desired replicas, healthy actual placement and user traffic.",
        [
          "Only the initial API response.",
          "The controller's marketing name.",
          "One timestamp before the incident.",
        ],
        "Verify recovery at the control-plane and service boundaries.",
      ],
    ],
  }),
  lesson({
    key: "workload-controllers",
    title: "Pods, Deployments, StatefulSets, DaemonSets and batch",
    minutes: 55,
    summary:
      "Choose a controller that matches lifecycle, identity and work semantics.",
    objectives: [
      "Model a stateless API, a stateful service, an agent and a recurring job",
      "Explain replica replacement and batch idempotency",
    ],
    notes: `
| Controller | Contract | Operational caveat |
| --- | --- | --- |
| Deployment | Replaceable replicas managed through ReplicaSets | Stable selector and compatible revision overlap |
| StatefulSet | Stable identities and per-replica storage | App controls replication, leadership and recovery |
| DaemonSet | One Pod per eligible node | Review tolerations, resource footprint and privileged access |
| Job or CronJob | Completion or scheduled Job creation | Retries and duplicate starts require idempotency |

~~~yaml
apiVersion: batch/v1
kind: CronJob
"metadata":
  name: checkout-report
spec:
  schedule: "15 2 * * *"
  timeZone: Etc/UTC
  concurrencyPolicy: Forbid
  startingDeadlineSeconds: 300
  jobTemplate:
    spec:
      backoffLimit: 2
      template:
        spec:
          restartPolicy: Never
          containers:
            - name: report
              image: checkout-report:lab
~~~

Use an approved image in a real manifest. Define a deterministic job key for the report period. Forbid reduces overlap from this CronJob. The application still needs idempotency. Compare controller owner references and status after replacing a Pod.

**Interview.** An hourly billing job ran twice. **Strong answer.** Discuss scheduling guarantees, idempotency keys and deduplicated writes. **Weak answer.** Swap to a Deployment and run a sleep loop.
`,
    quiz: [
      [
        "What gives a workload stable ordinal identities?",
        "StatefulSet.",
        ["Deployment.", "DaemonSet without a selector.", "CronJob alone."],
        "StatefulSets supply stable identities useful for stateful workloads.",
      ],
      [
        "Which controller matches node-level agents?",
        "DaemonSet.",
        [
          "CronJob.",
          "Deployment with one replica total.",
          "A naked Pod on every worker by hand.",
        ],
        "DaemonSets reconcile a Pod on eligible nodes.",
      ],
      [
        "What should a recurring report use to handle repeats?",
        "An idempotency key for the report period.",
        [
          "A mutable image tag.",
          "A random key on every retry.",
          "A private network alone.",
        ],
        "Batch processing should tolerate retry and duplicate execution.",
      ],
      [
        "What does a Deployment normally manage through ReplicaSets?",
        "Replaceable replicas.",
        [
          "Persistent volume storage capacity directly.",
          "Node operating-system versions.",
          "External IAM token issuance.",
        ],
        "ReplicaSets maintain Pods for a Deployment revision.",
      ],
      [
        "What does Forbid constrain?",
        "Overlap among Jobs created by that CronJob.",
        [
          "Every Job in the cluster.",
          "Duplicate side effects inside the application.",
          "All node scheduling.",
        ],
        "Concurrency policy applies to Jobs of the defining CronJob.",
      ],
    ],
  }),
  lesson({
    key: "workload-config",
    title: "ConfigMaps, Secrets and external secret rotation",
    minutes: 49,
    summary:
      "Deliver settings and secrets with an explicit reload and rotation contract.",
    objectives: [
      "Distinguish config source, secret representation and workload identity",
      "Show how to verify safe rotation without logging secret material",
    ],
    notes: `
~~~text
managed secret store <- scoped workload IAM -> ESO controller -> Kubernetes Secret -> mounted file
~~~

ConfigMaps carry non-sensitive configuration. Kubernetes Secret data encoding is not encryption. Use API encryption where appropriate and scope RBAC. An External Secrets Operator uses workload identity and a limited store path to synchronize keys. A deployment receiving environment variables generally needs replacement to see updates. Mounted Secret files can update eventually except subPath mounts. The app must reload, and projection is not instant.

**Lab.** Rotate a synthetic sandbox credential with an overlap window, verify ExternalSecret readiness and application acceptance, then revoke the old credential. Restrict who can list Secrets and create workloads that can mount them. Never dump values to debug output.

**Interview.** The store shows a new version but the app still authenticates with the old one. **Strong answer.** Walk store, reconciliation conditions, Secret resource version, projection and app reload. **Weak answer.** Place the value directly in Git.
`,
    quiz: [
      [
        "Is base64 a confidentiality boundary for a Secret?",
        "No, it is an encoding.",
        [
          "Yes, it is KMS encryption.",
          "Yes, with a long Secret name.",
          "Only on worker nodes.",
        ],
        "Secret base64 representation is not encryption.",
      ],
      [
        "What normally refreshes a Secret injected as an environment variable?",
        "Creating a new process or Pod.",
        [
          "Waiting for the variable to change in place.",
          "Updating a DNS A record.",
          "Scaling an unrelated workload.",
        ],
        "An existing process environment is not automatically rewritten.",
      ],
      [
        "How should an external secret reader be scoped?",
        "To specific store paths it requires.",
        [
          "To all secrets in every account.",
          "Through shared root credentials.",
          "Through an app image's build token.",
        ],
        "Give the synchronizer only the identities and key paths it needs.",
      ],
      [
        "What should be verified before revoking the old credential?",
        "That the new value was synchronized and accepted by the app.",
        [
          "That a Jira ticket exists.",
          "That Pod CPU is idle.",
          "That the cluster version changed.",
        ],
        "Safe rotation verifies propagation and app acceptance before revocation.",
      ],
      [
        "Which mount style does not receive automated projection updates?",
        "subPath mount.",
        [
          "Ordinary projected Secret volume.",
          "ConfigMap volume without subPath.",
          "A fresh Pod mount.",
        ],
        "subPath bypasses the ordinary mounted volume update mechanism.",
      ],
    ],
  }),
  lesson({
    key: "probes",
    title: "Startup, readiness and liveness probes",
    minutes: 45,
    summary:
      "Design health checks that protect availability without causing restart storms.",
    objectives: [
      "Define probe contracts and failure budgets",
      "Predict endpoints and restart behavior for a failed probe",
    ],
    notes: `
~~~yaml
startupProbe:
  httpGet: {path: /startupz, port: 8080}
  periodSeconds: 5
  failureThreshold: 24
readinessProbe:
  httpGet: {path: /readyz, port: 8080}
  periodSeconds: 5
  timeoutSeconds: 2
livenessProbe:
  httpGet: {path: /livez, port: 8080}
  periodSeconds: 10
  failureThreshold: 3
~~~

Place these on a container that serves the named endpoints. Start-up shields slow initialization from other probes. Readiness decides ordinary service eligibility. Liveness checks whether a restart can fix a stuck local process. Do not make liveness fail because any shared dependency is down. Coordinate termination, endpoint removal and connection draining.

**Lab.** Inject a wrong readiness path in staging. Compare Events, restarts and EndpointSlice readiness before and after restoring the contract. **Interview.** Readiness fails during a DB incident. **Strong answer.** Discuss admission, load shedding and controlled recovery. **Weak answer.** Make the same check liveness to force restarts.
`,
    quiz: [
      [
        "Which failed probe removes a Pod from ordinary service traffic?",
        "Readiness.",
        [
          "A successful startup probe.",
          "Every metric scrape.",
          "A Deployment watch.",
        ],
        "Readiness controls endpoint eligibility.",
      ],
      [
        "Which probe gives a slow start time before normal checks?",
        "Startup.",
        ["A storage attach event.", "Readiness alone.", "A DNS query."],
        "Startup provides an initialization budget before liveness and readiness checks.",
      ],
      [
        "Which failure should liveness target?",
        "A local unrecoverable process stall.",
        [
          "Any loss of a shared database dependency.",
          "A policy mismatch in another namespace.",
          "Low incoming traffic.",
        ],
        "Liveness should represent an issue that a process restart can address.",
      ],
      [
        "A readiness-only change caused failed checks. What should you inspect?",
        "Probe responses and EndpointSlice readiness.",
        [
          "Only the restart count.",
          "Only the ECR scan.",
          "The ingress certificate issuer alone.",
        ],
        "Failed readiness affects endpoints even without restarts.",
      ],
      [
        "What must be coordinated during termination?",
        "Endpoint removal and request draining.",
        [
          "Provider lock version and Docker build stage.",
          "NAT creation and DNS analytics only.",
          "The audit log rotation interval.",
        ],
        "Allow traffic updates and in-flight request draining during shutdown.",
      ],
    ],
  }),
  lesson({
    key: "resources",
    title: "Resource requests, CPU throttling and OOMKilled",
    minutes: 52,
    summary:
      "Diagnose per-container and Pod resource pressure using limits, scheduling and evidence.",
    objectives: [
      "Separate CPU throttling from memory kill and eviction",
      "Set resource requests from measured load and assess Pod-level support",
    ],
    notes: `
~~~yaml
resources:
  requests: {cpu: 250m, memory: 128Mi}
  limits: {cpu: 1, memory: 256Mi}
~~~

The scheduler fits based mainly on requests. The workload can be throttled at CPU enforcement boundaries. Memory pressure can trigger a cgroup OOM kill. Exit 137 indicates SIGKILL, so confirm lastState reason OOMKilled and compare memory usage and node events. Node pressure eviction is a separate condition. Pod-level CPU and memory budgets, where supported in the v1.37 cluster, allow shared limits or requests. Confirm feature state and compatible controllers before enabling them. HPA container resource metrics are useful when a sidecar skews Pod averages.

**Lab.** Compare throttled time, memory working set, restarts and latency at one controlled load. Change one setting and retest. Evaluate a larger limit versus profiling, cache caps or wider scale.

**Interview.** Latency rose after CPU limit was reduced. **Strong answer.** Compare throttling and saturation before assigning fault to memory. **Weak answer.** Diagnose every exit 137 as an app memory leak.
`,
    quiz: [
      [
        "What normally drives scheduler resource fit?",
        "Resource requests.",
        [
          "Only declared memory limits.",
          "Current log length.",
          "Readiness thresholds.",
        ],
        "The scheduler places Pods based on requested capacity and other constraints.",
      ],
      [
        "What does exit 137 directly indicate?",
        "SIGKILL termination.",
        [
          "Proof of an application memory leak.",
          "A failed readiness probe by definition.",
          "A DNS resolver timeout.",
        ],
        "Exit 137 indicates SIGKILL and needs corroborating evidence.",
      ],
      [
        "Which evidence supports a container OOM diagnosis?",
        "OOMKilled last state plus cgroup and memory evidence.",
        [
          "A CPU throttling counter alone.",
          "A 404 readiness response alone.",
          "A GitHub job cancellation.",
        ],
        "Use the container reason and memory evidence together.",
      ],
      [
        "What often explains higher latency with unchanged memory?",
        "CPU throttling under increased load or a lower quota.",
        [
          "S3 state locking.",
          "A name change to the Pod.",
          "A mounted config's license.",
        ],
        "CPU limits can throttle work and increase latency without a memory change.",
      ],
      [
        "What should precede adopting Pod-level budgets?",
        "Check cluster feature support and controller compatibility.",
        [
          "Assume every older managed cluster provides it.",
          "Remove all sizing evidence.",
          "Set all requests to zero.",
        ],
        "Pod-level resource features must be verified in the specific cluster.",
      ],
    ],
  }),
  lesson({
    key: "scheduling",
    title: "Taints, tolerations, affinity and topology spread",
    minutes: 43,
    summary:
      "Place workloads across AZs without making them permanently pending.",
    objectives: [
      "Separate permission to schedule from preferred placement",
      "Diagnose conflicting topology, capacity and disruption constraints",
    ],
    notes: `
~~~yaml
affinity:
  nodeAffinity:
    requiredDuringSchedulingIgnoredDuringExecution:
      nodeSelectorTerms:
        - matchExpressions:
            - {key: workload, operator: In, values: [checkout]}
tolerations:
  - {key: workload, operator: Equal, value: checkout, effect: NoSchedule}
topologySpreadConstraints:
  - maxSkew: 1
    topologyKey: topology.kubernetes.io/zone
    whenUnsatisfiable: ScheduleAnyway
    labelSelector:
      matchLabels: {app: checkout}
~~~

Toleration allows a Pod onto a matching tainted node. Affinity selects the eligible pool. Required constraints can keep Pods Pending. Preferred spread can relax when one AZ loses capacity. A PDB constrains voluntary eviction but cannot prevent involuntary failures. Simulate a drain in a sandbox and examine scheduler events, autoscaler response, surviving replicas and budget.

**Interview.** Matching toleration exists and Pods run on the wrong node pool. **Strong answer.** Add matching affinity and explain eligibility versus attraction. **Weak answer.** Increase replica count alone.
`,
    quiz: [
      [
        "What does a toleration provide?",
        "Permission to schedule despite a matching taint.",
        [
          "A guarantee of placement on a tainted node.",
          "A fixed replica percentage.",
          "A persistent volume.",
        ],
        "Tolerations permit but do not attract placement.",
      ],
      [
        "What requires a matching node label?",
        "Required node affinity.",
        [
          "A toleration by itself.",
          "A PodDisruptionBudget.",
          "A readiness probe.",
        ],
        "Required node affinity restricts eligible labels.",
      ],
      [
        "What gives topology spread flexibility during zone capacity loss?",
        "ScheduleAnyway.",
        [
          "A higher readiness threshold.",
          "A failed liveness check.",
          "A deleted namespace.",
        ],
        "ScheduleAnyway makes spread preferred rather than an absolute requirement.",
      ],
      [
        "Which evidence explains unscheduled Pods first?",
        "Scheduler events and available constraints and capacity.",
        [
          "Only application logs, which may not exist.",
          "The workload's repository stars.",
          "A CDN cache hit.",
        ],
        "Scheduling events report placement constraints and resource fit failures.",
      ],
      [
        "What does a PDB primarily govern?",
        "Voluntary disruptions.",
        [
          "All hardware failures.",
          "All image pulls.",
          "Control-plane upgrades unconditionally.",
        ],
        "PodDisruptionBudgets govern voluntary evictions.",
      ],
    ],
  }),
];
