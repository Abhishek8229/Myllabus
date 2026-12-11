import { lesson } from "./material.ts";

export const capstone = [
  lesson({
    key: "project-network",
    title: "Capstone phase 1 — design and provision the multi-AZ platform",
    minutes: 100,
    summary:
      "Plan a production checkout platform with isolated staging and production and prove its AWS network boundaries.",
    objectives: [
      "Provision and explain a two-AZ VPC and EKS v1.37 plan",
      "Document the operating model, service contracts and acceptance tests",
    ],
    notes: `
## Problem and deliverables
A small retail platform must run checkout API and receipt-worker services. The API serves /checkout and /startupz, /readyz and /livez on port 8080. Start with the Bash endpoint fixture in Phase 3 for the delivery and health-check exercises, or bring architecture-matched service executables. The production API accepts an idempotency key, records the order transaction in a managed relational store and enqueues a receipt through an outbox or a fixture with equivalent durable behavior. The worker can safely see duplicate deliveries. If using mock fixtures, keep the same HTTP and telemetry contracts, model queue delivery with a Bash-driven fixture and document which behavior the fixture establishes.

Production target: 99.9% successful valid requests over 30 days, p95 below 300 ms at 100 valid requests per second, and controlled recovery after one AZ is lost. Proposed RPO 5 minutes and RTO 30 minutes require restore evidence. Staging targets the same API behavior at lower throughput. Provision billable infrastructure only in a learner-controlled sandbox. A local v1.37 cluster can exercise workload and GitOps behavior and a reviewed Terraform plan can demonstrate infrastructure design. An actual cloud launch requires AWS access.

~~~text
client -> HTTPS Gateway -> checkout API -> private PostgreSQL
                      -> metrics, logs, traces -> observability
outbox or queue -> receipt worker -> external delivery boundary

AWS account/environment:
public subnets A/B: load balancer, controlled NAT
private A/B: EKS nodes and Pods, data tiers and endpoints
CI -> OIDC -> ECR -> digest promotion PR -> Argo CD -> EKS
~~~

## Build steps
1. Create infra/bootstrap, infra/envs/staging and infra/envs/production roots. Use distinct AWS identities and state keys. Pin Terraform, provider lockfiles, EKS module release and add-on versions after reviewing compatibility.
2. Define a nonoverlapping /16 per environment, two public /24s and two private /20s in separate AZs, plus explicit data subnets if required. Verify CIDR IP headroom including node and Pod allocation.
3. Provision internet gateway routes for public subnets. Use per-AZ NAT in production where internet egress is necessary. Add private endpoints for ECR, S3 and other dependencies as justified. Route tests must prove private nodes lack public IPs yet can pull trusted images.
4. Plan an EKS v1.37 cluster with private endpoint, managed nodes across both AZs, encrypted storage, restricted cluster access entries, control-plane audit logging and pinned CNI, CoreDNS, kube-proxy and CSI where needed. Apply through the private connectivity path approved for operators and automation. Document managed control plane versus workload ownership.
5. Use a managed Multi-AZ relational store with encrypted backups and a queue with bounded retention, dead-letter policy and redrive review. Scope target-group and database security groups to exact role/port relationships. Fork staging and production configuration only by per-environment variables and protected state boundaries.

~~~hcl
variable "network" {
  type = object({
    cidr           = string
    azs            = list(string)
    public_cidrs   = list(string)
    private_cidrs  = list(string)
  })
}

locals {
  kubernetes_minor = "1.37"
  az_subnets       = zipmap(var.network.azs, var.network.private_cidrs)
  platform_tags    = { Application = "checkout", ManagedBy = "Terraform" }
}

module "vpc" {
  source  = "terraform-aws-modules/vpc/aws"
  version = "6.9.0"

  name                   = "checkout-platform"
  cidr                   = var.network.cidr
  azs                    = var.network.azs
  public_subnets         = var.network.public_cidrs
  private_subnets        = var.network.private_cidrs
  enable_dns_hostnames   = true
  enable_nat_gateway     = true
  one_nat_gateway_per_az = true
  tags                   = local.platform_tags
}
~~~

**Acceptance.** Capture topology diagram, account and redacted plan identifiers, reachable private-node dependencies, no unexpected public IPs and replicas eligible in both zones. Write an ADR for NAT versus endpoint cost. **Interview.** Explain which dependencies still fail if one AZ disappears and how testing will quantify survivor capacity.
`,
    quiz: [
      [
        "Which production topology limits one-AZ failure impact?",
        "Private workers and dependencies with tested capacity across both AZs.",
        [
          "All targets and the database in one AZ.",
          "One subnet and a public NodePort.",
          "A single zone with two Docker layers.",
        ],
        "Multi-AZ topology needs actual workload and dependency capacity in surviving zones.",
      ],
      [
        "What safely separates staging and production Terraform?",
        "Separate state keys and authorized environment identities.",
        [
          "An identical writable state key and role.",
          "Only different folder colors.",
          "A shared public artifact directory.",
        ],
        "State and IAM boundaries independently isolate environments.",
      ],
      [
        "What must a private cluster operator plan for?",
        "Connectivity and authorization to reach the private API.",
        [
          "A public IP on every Pod.",
          "An always-public database.",
          "Using root credentials to access nodes.",
        ],
        "Private endpoint access needs an approved network and identity path.",
      ],
      [
        "What proves nodes pull required artifacts privately?",
        "A controlled image-pull test and verified egress paths.",
        ["A diagram only.", "A Docker label.", "One chart repository entry."],
        "Test the real network and registry flow from private worker capacity.",
      ],
      [
        "What does RPO five minutes specify?",
        "Acceptable maximum recovery data loss of five minutes.",
        [
          "Maximum checkout processing time.",
          "The alert burn window.",
          "The number of minutes between liveness checks.",
        ],
        "RPO bounds tolerated recovery-point data loss.",
      ],
    ],
  }),
  lesson({
    key: "project-blueprints",
    title: "Capstone phase 2 — audit the EKS module and prepare the sandbox",
    minutes: 60,
    summary:
      "Review a real Terraform blueprint and validate state, roles, network paths and add-ons.",
    objectives: [
      "Pin one EKS module release and trace its input and output contract",
      "Produce an isolated plan and reviewed evidence pack",
    ],
    notes: `
## Repository workshop
Use the repository's release metadata to choose a pinned module release and inspect the module's documented inputs for that version when doing the lab. Map VPC ID, both private subnet IDs, Kubernetes version, managed node groups, cluster endpoint access, access entries and audit logs. Record the provider lockfile and selected AWS add-on versions. Avoid composing two modules that both claim node security group or IAM role ownership.

~~~hcl
variable "environment" {
  type = string
}

module "eks" {
  source  = "terraform-aws-modules/eks/aws"
  version = "21.30.2"

  name                                      = "checkout-\${var.environment}"
  kubernetes_version                        = local.kubernetes_minor
  endpoint_private_access                   = true
  endpoint_public_access                    = false
  enable_cluster_creator_admin_permissions  = false
  enabled_log_types                        = ["api", "audit", "authenticator", "controllerManager", "scheduler"]
  vpc_id                                   = module.vpc.vpc_id
  subnet_ids                               = module.vpc.private_subnets
  eks_managed_node_groups = {
    workloads = {
      instance_types = ["m7i.large"]
      min_size       = 2
      max_size       = 8
      desired_size   = 3
    }
  }
  tags = local.platform_tags
}
~~~

Add access entries for the environment's scoped bootstrap and on-call roles before deployment. Verify that the operator or runner has an approved route to the private endpoint. When using an AWS load balancer implementation, give the selected subnets the discovery tags required by that controller and test intentional public versus internal load-balancer placement.

~~~bash
set -Eeuo pipefail
aws sts get-caller-identity --output json
aws eks describe-cluster-versions --region "$AWS_REGION" \\
  --cluster-versions 1.37 --output table
terraform -chdir=infra/envs/staging init -input=false
terraform -chdir=infra/envs/staging fmt -check -recursive
terraform -chdir=infra/envs/staging validate
terraform -chdir=infra/envs/staging plan -input=false -lock-timeout=60s -out=platform.tfplan
~~~

Use the saved-plan pipeline from Module 5. Bootstrap the state bucket separately, with versioning, server-side encryption and native locking. The plan reviewer checks for topology, unexpected public endpoint flags, IAM scope, deletes, subnet IP exhaustion and private egress. For a sandbox cloud apply, first confirm account, state key, budget and cleanup ownership. Verify cluster version, nodes, DNS and allowed route probes before adding apps. On teardown preserve incident artifacts, backups and audit data required by the exercise.

**Interview.** A module update replaces a node group and changes security policy. **Strong answer.** Split the infrastructure changes, verify upgrade order and disruption budget, then record the new plan. **Weak answer.** Assume module updates are intrinsically safe.
`,
    quiz: [
      [
        "Which source version should the plan depend on?",
        "A reviewed explicit release compatible with pinned providers.",
        [
          "The mutable module main branch.",
          "The last opened README.",
          "The newest random community fork.",
        ],
        "A module version is part of the reproducible infrastructure input.",
      ],
      [
        "What should the reviewer inspect for private EKS?",
        "API exposure, subnet routes, node placement and egress.",
        [
          "Only README wording.",
          "The current shell prompt.",
          "The app image's compressed size.",
        ],
        "Verify network and API boundary decisions in the actual plan.",
      ],
      [
        "Where should the state bucket be bootstrapped?",
        "In a separately controlled lifecycle.",
        [
          "Inside the state that needs it before init.",
          "Inside the running checkout container.",
          "In a public GitHub action cache.",
        ],
        "Bootstrap the backend before workloads depend on it.",
      ],
      [
        "What does describe-cluster-versions verify?",
        "Availability of the requested EKS version in the selected region.",
        [
          "Current Pod liveness.",
          "The readiness controller's source tree.",
          "A Terraform state lock owner.",
        ],
        "Check service and regional version availability before provisioning.",
      ],
      [
        "What should happen if the module plans unintended replacement?",
        "Investigate causes and replan for explicit review.",
        [
          "Apply immediately to get the latest release.",
          "Disable auditing.",
          "Rename the IAM user and retry.",
        ],
        "Treat replacements as intentional only after review and verified impact.",
      ],
    ],
  }),
  lesson({
    key: "project-build",
    title: "Capstone phase 3 — build and promote two signed images",
    minutes: 90,
    summary:
      "Harden the checkout and receipt worker images and publish exact digests from OIDC CI.",
    objectives: [
      "Connect a protected GitHub release to short-lived AWS credentials",
      "Test image evidence, secret hygiene and non-root operation",
    ],
    notes: `
## Build checkpoints
1. Define two Docker build contexts, docker/api and docker/worker. Use the probe fixture below or build from approved, architecture-matched service executables. Use multi-stage Dockerfiles, pinned stage digests, numeric UID/GID and exec-form entrypoints for promotion. Validate every target platform and TLS CA requirement.
2. Test read-only root, writable scratch, SIGTERM, startup/readiness, fixture idempotency and queue consumer shutdown locally. Run SBOM and vulnerability gates for both digests.
3. On a trusted branch, require a protected publish environment and scope OIDC trust to exact repo and environment. Restrict the role to the two named ECR repositories and token issuance required by ECR. Give CI no production cluster write credentials. A different Git identity opens a promotion PR after evidence checks.
4. Keep the commit SHA as a lookup tag, enable immutable tag policy, output and verify the digest from the registry. On a retry, reuse the existing immutable digest only after verifying provenance for the commit instead of trying to overwrite it. Promote the identical digest to staging and production. Record SBOM, scan database age, source commit, target platform and signer.
5. Resolve the digest from a registry response and attach signed provenance to it. Admission or a promotion policy must reject an unsigned digest and any signature that verifies under an unrelated identity.

### Bootstrap the HTTP contract locally
This Bash fixture makes health checks and controlled readiness failures repeatable. Save it as docker/api/serve.sh. Its GET /checkout response is a smoke-test marker. The durable order-write and worker delivery requirements need the production service or a separate idempotent queue fixture.

~~~bash
#!/usr/bin/env bash
set -Eeuo pipefail
IFS=' ' read -r -t 2 method path protocol || exit 0
for ((header=0; header<32; header++)); do
  IFS= read -r -t 2 line || exit 0
  [[ $line == $'\\r' || -z $line ]] && break
done
status='200 OK'
body='checkout fixture'
case "$method $path" in
  'GET /startupz'|'GET /livez') body='healthy' ;;
  'GET /readyz')
    if [[ -e /tmp/maintenance ]]; then
      status='503 Service Unavailable'
      body='paused'
    else
      body='ready'
    fi
    ;;
  'GET /checkout') ;;
  *) status='404 Not Found'; body='route not found' ;;
esac
printf 'HTTP/1.1 %s\\r\\nContent-Type: text/plain\\r\\nContent-Length: %d\\r\\nConnection: close\\r\\n\\r\\n%s' \\
  "$status" "\${#body}" "$body"
~~~

~~~dockerfile
ARG BASE_IMAGE
FROM $BASE_IMAGE AS fixture
COPY serve.sh /input/serve.sh
RUN install -D -m 0555 /input/serve.sh /out/serve.sh

FROM $BASE_IMAGE
RUN apk add --no-cache bash socat
COPY --from=fixture --chown=65532:65532 /out/serve.sh /app/serve.sh
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["socat", "TCP-LISTEN:8080,reuseaddr,fork", "EXEC:/app/serve.sh"]
~~~

Set BASE_IMAGE to an approved Alpine digest. A production builder should pin package inputs as well, and the fixture server stays confined to the sandbox. For a durable worker lab use a queue with at-least-once delivery and make receipt creation an idempotent conditional write keyed by order ID. First deliver one message twice, then interrupt a worker after the write but before acknowledgement. Observe one receipt, eventual acknowledgement and an auditable retry.

~~~yaml
name: Publish checkout
on:
  push:
    branches: [main]
permissions: {}
jobs:
  publish:
    runs-on: ubuntu-latest
    environment: artifact-publish
    permissions:
      contents: read
      id-token: write
    concurrency:
      group: checkout-ecr-publish
      cancel-in-progress: false
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
      - uses: aws-actions/configure-aws-credentials@dc15517bef6b1d2dbba9c6871a971c61ecfbc08e
        with:
          role-to-assume: \${{ vars.ECR_PUBLISH_ROLE_ARN }}
          aws-region: us-east-1
      - name: Build and publish approved contexts
        env:
          AWS_REGION: us-east-1
          REGISTRY: \${{ vars.ECR_REGISTRY }}
        run: bash ci/build-and-publish.sh
~~~

The workflow pins checkout v7.0.1 and aws-actions/configure-aws-credentials v6.3.2. Use the artifact-publish subject in its IAM role, distinct from Terraform or production Git approvals. The shell script should validate the account and explicitly select the build context and destination. In the sandbox test a denied untrusted branch, registry rejection of a replacement tag and a failed provenance check.

**Interview.** How do you prove staging and production ran the same tested artifact? Show the signed digest, Git promotion diff, running image IDs and registry agreement.
`,
    quiz: [
      [
        "What protects the production API from CI publisher access?",
        "A distinct scoped ECR role with no production cluster write permission.",
        [
          "A short lifetime for a cluster-admin token given to CI.",
          "A shared long-lived AWS key.",
          "Repository visibility alone.",
        ],
        "Short-lived credentials and separate capability boundaries both matter.",
      ],
      [
        "What should be promoted after the build?",
        "The exact verified digest for each service.",
        [
          "A new rebuild in production.",
          "The latest mutable tag.",
          "The local runner cache.",
        ],
        "Both environments should use the same verified bytes.",
      ],
      [
        "What should happen if an immutable SHA tag already exists on retry?",
        "Verify its matching provenance and reuse its digest if valid.",
        [
          "Overwrite the registry tag.",
          "Turn off tag immutability.",
          "Promote an unrelated image.",
        ],
        "Retries should reconcile existing immutable artifacts rather than overwrite them.",
      ],
      [
        "What must admission tie to the artifact?",
        "Expected provenance or signer identity for that digest.",
        [
          "Any signature from any account.",
          "A commit message alone.",
          "A team chat message.",
        ],
        "Verify both the digest binding and the authorized signing identity.",
      ],
      [
        "What test demonstrates a restricted runtime contract?",
        "Run with read-only root, a non-root UID and the declared writable paths.",
        [
          "Run with all capabilities permanently.",
          "Mount the host filesystem as writable.",
          "Use root to mask errors.",
        ],
        "Test the exact privilege and filesystem profile intended for deployment.",
      ],
    ],
  }),
  lesson({
    key: "project-delivery",
    title: "Capstone phase 4 — GitOps launch, TLS and autoscaling",
    minutes: 106,
    summary:
      "Deploy the application through Argo CD and verify traffic, tenant policy and production reliability signals.",
    objectives: [
      "Render a workload, Gateway route and HPA and verify their operating contract",
      "Stage digest promotion, telemetry and rollback gates",
    ],
    notes: `
## Repository layout and launch
Use gitops/apps/checkout/base for workload, Service, accounts, policy and HPA. Put tested digest and environment-specific changes in staging and production overlays. Review Argo AppProjects and permissions. Install compatible Gateway CRDs and a controller, secret synchronization, metrics, OpenTelemetry Collector and tracing backend. Keep cluster and app ownership separate. Apply versioned namespace Pod Security Restricted controls and deny cross-namespace ingress except the approved Gateway and telemetry paths. Verify default-deny egress with explicit DNS, DB, queue and telemetry destinations.

~~~yaml
apiVersion: apps/v1
kind: Deployment
"metadata":
  name: checkout
spec:
  replicas: 3
  selector:
    matchLabels: {app: checkout}
  strategy:
    rollingUpdate:
      maxUnavailable: 0
      maxSurge: 1
  template:
    "metadata":
      labels: {app: checkout}
    spec:
      serviceAccountName: checkout
      automountServiceAccountToken: false
      terminationGracePeriodSeconds: 30
      securityContext:
        runAsNonRoot: true
        runAsUser: 65532
        fsGroup: 65532
        seccompProfile: {type: RuntimeDefault}
      topologySpreadConstraints:
        - maxSkew: 1
          topologyKey: topology.kubernetes.io/zone
          whenUnsatisfiable: ScheduleAnyway
          labelSelector:
            matchLabels: {app: checkout}
      containers:
        - name: checkout
          image: checkout
          ports:
            - {name: http, containerPort: 8080}
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities: {drop: ["ALL"]}
          resources:
            requests: {cpu: 250m, memory: 128Mi}
            limits: {cpu: 1, memory: 256Mi}
          startupProbe:
            httpGet: {path: /startupz, port: http}
            periodSeconds: 5
            failureThreshold: 24
          readinessProbe:
            httpGet: {path: /readyz, port: http}
            periodSeconds: 5
          livenessProbe:
            httpGet: {path: /livez, port: http}
            periodSeconds: 10
          volumeMounts:
            - {name: scratch, mountPath: /tmp}
      volumes:
        - name: scratch
          emptyDir: {sizeLimit: 64Mi}
---
apiVersion: v1
kind: Service
"metadata":
  name: checkout
spec:
  selector: {app: checkout}
  ports:
    - {name: http, port: 8080, targetPort: http}
---
apiVersion: policy/v1
kind: PodDisruptionBudget
"metadata":
  name: checkout
spec:
  minAvailable: 2
  selector:
    matchLabels: {app: checkout}
~~~

### Hard requirements
- For the production listener, adapt the following Gateway and create checkout-tls through the platform's certificate workflow. Apply a controlled checkout label to each allowed namespace and ensure the certificate covers the actual hostname.

~~~yaml
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
"metadata":
  name: public
  namespace: platform
spec:
  gatewayClassName: platform-gateway
  listeners:
    - name: https
      hostname: checkout.example.com
      port: 443
      protocol: HTTPS
      tls:
        mode: Terminate
        certificateRefs:
          - {kind: Secret, name: checkout-tls}
      allowedRoutes:
        namespaces:
          from: Selector
          selector:
            matchLabels: {platform.example.com/checkout-route: "approved"}
~~~

- Apply the Module 7 HTTPRoute with production hostname and explicit HTTPS parent. Configure platform Gateway TLS certificate and verifiable DNS. Test certificate identity, route acceptance, correct Host routing, client authorization and safe termination.
- Render overlay with the two verified ECR digests. Verify server-side dry run in staging. Provision distinct ServiceAccount/IAM association for the queue worker and follow the AWS Pod Identity or projected-token requirements of the chosen mechanism. Checkout API stays token-free unless its own managed service integration needs a scoped token.
- Apply the autoscaling/v2 HPA from Module 8, with the API minimum of three. Use explicit CPU requests and add custom metrics only after verifying telemetry. Keep HPA's scale subresource ownership from fighting Argo CD. For the worker choose KEDA queue age or queue depth as a standalone scaling loop with a downstream limit and a dead-letter alarm.
- Deploy Prometheus recording rules for checkout good and valid events, p95 and scrape health. Grafana shows both versions, AZ distribution, throttled CPU and memory. Propagate OpenTelemetry trace context into structured logs. Page on SLO burn and separately detect missing telemetry.
- Prove new deployment with invalid readiness stays out of normal target traffic, an unauthorized peer cannot connect, a duplicate checkout does not double-charge and a transient worker crash does not lose orders.
- Promote an approved staging digest to production. An accepted launch needs at least 1,000 candidate requests, a 99.9% success threshold and p95 at most 300 ms at target load, or a demonstrated automatic hold and safe rollback. Keep a healthy baseline and record measured rollout recovery time.

**Interview.** Explain why Gateway Accepted, Argo Synced and Pods Ready each prove a different boundary. Show how the gate catches a failure none of the three independently observes.
`,
    quiz: [
      [
        "What controls the actual image in each overlay?",
        "The approved digest entries for both services.",
        [
          "The placeholder image name alone.",
          "The benchmark's first Pod name.",
          "The HPA target percentage.",
        ],
        "The overlay should render the exact promoted image identities.",
      ],
      [
        "What verifies traffic routing independently of Argo sync?",
        "Gateway and HTTPRoute status plus a matching HTTPS request.",
        [
          "Only Git commit time.",
          "An RDS backup event.",
          "The node group AMI name.",
        ],
        "Git convergence and data path success need separate proof.",
      ],
      [
        "What happens when the candidate's sample floor is not met?",
        "Hold and gather more evidence or abort explicitly.",
        [
          "Promote by timer alone.",
          "Drop the baseline to zero.",
          "Disable metrics charging.",
        ],
        "Insufficient samples are an inconclusive release outcome.",
      ],
      [
        "What prevents application and GitOps replicas from fighting HPA?",
        "Declare and verify replica field ownership or ignore behavior.",
        [
          "Scale each controller manually every minute.",
          "Run KEDA and a second HPA on the same target.",
          "Make maximum replicas equal zero.",
        ],
        "Assign one owner to desired replica count and configure reconciliation accordingly.",
      ],
      [
        "Which integration best confirms a production latency alert is actionable?",
        "A repeatable traffic test with a threshold breach and correlated traces and logs.",
        [
          "A chart with no traffic.",
          "An arbitrary log line selected after deployment.",
          "A successful dry run alone.",
        ],
        "Test the full signal path from user request to page and diagnosis.",
      ],
    ],
  }),
  lesson({
    key: "project-incident",
    title:
      "Capstone phase 5 — investigate OOMKilled, broken readiness and drift",
    minutes: 100,
    summary:
      "Work a staged three-fault incident from detection through verified mitigation.",
    objectives: [
      "Distinguish cgroup memory evidence, readiness failure and Terraform drift",
      "Restore service through approved changes and write a timeline",
    ],
    notes: `
## Inject three independent failures in staging
1. Under a bounded load and approved fixture, add a canary memory pressure profile or reduce its memory limit below measured working set. Keep stable serving. Capture last termination reason, exit code, memory limit, workload curve and node pressure events.
2. In a candidate overlay, change readiness path to a path the fixture does not serve. Compare endpoint conditions and failed checks with container restarts. Verify the change does not silently move traffic to an unready candidate.
3. With approval, change a sandbox-only tag on a noncritical managed resource out of band. Record actor, timestamp and intended rollback, then run a refresh-only and a normal plan. Add a controlled active lock drill by coordinating two runners. Keep the first operation bounded and wait for its confirmed release.

~~~bash
set -Eeuo pipefail
kubectl config current-context
kubectl -n checkout get pods -l app=checkout -o wide
kubectl -n checkout describe pod "$POD"
kubectl -n checkout logs "$POD" -c checkout --previous --tail=80
kubectl -n checkout get endpointslices -l kubernetes.io/service-name=checkout
terraform -chdir=infra/envs/staging plan -refresh-only -lock-timeout=60s
terraform -chdir=infra/envs/staging plan -lock-timeout=60s
~~~

### Triage and mitigation
Declare severity from customer indicators, hold promotions, assign incident lead, communications and evidence roles, then compare baseline and candidate. Use the last termination reason and memory evidence to confirm memory pressure and prefer a Git revert to the stable digest or previous resource config while profiling. Correct the readiness contract separately and confirm ready EndpointSlices. For the drift, decide under review whether it is authorized and should be codified or restored to desired state. Keep lock safety and IAM restrictions. Never run the staging drill against a shared production state key.

### Acceptance
Show the pre- and post-mitigation available endpoints, candidate and stable error/latency, reconciled Git revision, clean approved Terraform plan, and no remaining stale coordination. Demonstrate that duplicate receipt delivery and a denied workload-identity call are handled after recovery. Write a blameless timeline and assign owners and testable due dates for right-sizing, probe-contract CI and state change controls.

**Interview.** Compare evidence and mitigation for a SIGKILL, HTTP probe 404 and drift plan. Explain why co-occurrence does not prove one cause.
`,
    quiz: [
      [
        "What corroborates exit 137 as a memory cgroup incident?",
        "OOMKilled last state and matching memory evidence.",
        [
          "No errors from Terraform.",
          "A Git merge timestamp alone.",
          "An old Grafana annotation.",
        ],
        "Exit 137 identifies SIGKILL; verify OOMKilled and memory evidence.",
      ],
      [
        "What is expected for a pure readiness route error?",
        "The Pod may stay running but the endpoint is ineligible.",
        [
          "Every container restarts on each failure.",
          "Terraform state is overwritten.",
          "The image disappears from ECR.",
        ],
        "Readiness affects traffic eligibility without requiring restarts.",
      ],
      [
        "How should the incident lead treat overlapping symptoms?",
        "Track distinct hypotheses and correlate timestamps and blast radius.",
        [
          "Assume the first observed fault caused every symptom.",
          "Disable all policies while testing.",
          "Change all limits in production at once.",
        ],
        "Independent evidence separates coincidental faults from causation.",
      ],
      [
        "What proves the sandbox drift is reconciled?",
        "A reviewed intended-state choice and a subsequent normal plan with no unexpected changes.",
        [
          "S3 returning HTTP success.",
          "A successful API readiness response.",
          "The deletion of state history.",
        ],
        "Use the approved configuration and a follow-up plan to verify drift recovery.",
      ],
      [
        "What should be done with a demonstrably active state lock?",
        "Coordinate with the writer and wait for release.",
        [
          "Delete the lock before calling the writer.",
          "Start concurrent applies without locking.",
          "Import the state bucket into itself.",
        ],
        "An active writer's lock must protect the state until released.",
      ],
    ],
  }),
  lesson({
    key: "project-defense",
    title: "Capstone phase 6 — architecture defense and launch review",
    minutes: 75,
    summary:
      "Present a production readiness review and defend the platform in a DevOps, Cloud, Platform or SRE interview.",
    objectives: [
      "Score operational evidence and defend failure boundaries",
      "Present rollout, incident, cost and recoverability trade-offs in one interview",
    ],
    notes: `
## Deliverables
Submit the platform diagram, CIDR/AZ map, role/permission matrix and threat model, reviewed Terraform plans, Dockerfiles, release provenance per digest, Argo application and overlay diff, policy test evidence, service dashboard and alert definition, timeline, restore rehearsal result, rollback record and a short ADR naming the next likely constraint. Cite measured numbers and timestamps where allowed. Classify cloud-only claims as plan evidence if using a local cluster.

## Interview evaluation rubric
| Area | Points | Full-credit signal |
| --- | --- | --- |
| AWS and Terraform | 20 | Two AZs, private API and workload paths, isolated state/roles, controlled drift/lock recovery |
| Build and trust | 20 | Two hardened images, OIDC denies unauthorized jobs, digest-bound evidence and immutable promotion |
| Kubernetes and GitOps | 20 | Ready TLS route, scoped identities, policy proof, scalable resource ownership, rollback evidence |
| Reliability and incident | 25 | SLO burn, trace and log correlation, diagnosis of three distinct faults, verifiable recovery |
| Communication and FinOps | 15 | User impact, ADR, cost per unit, trade-offs, next action with owner and validation |

### Launch criteria and edge cases
Passing score is 80 with measured recovery, working positive and negative authorization tests, exact digests and successful staging rollback. Treat a failing critical safety test as a no-go regardless of score. Defend what happens if one AZ drains, a signing check fails, telemetry disappears, the metrics adapter stops, a stale plan is discovered, the DB schema still has older consumers, or staging traffic is too low to distinguish versions.

### Stretch
Exercise blue/green and weighted canary against one API contract. Compare per-AZ NAT and endpoint cost. Rehearse key rotation, a managed cluster patch upgrade and clean restore in a second region. Add per-cohort burn and intake shedding, an SBOM re-scan policy or namespace chargeback. Name the evidence needed before adopting each change.

**Interview rehearsal.** **Strong answer.** Explain the customer SLO, smallest safe failure mitigation, data rollback constraints and stop signals for promotion. **Weak answer.** Read a service list and offer no test or decision threshold.
`,
    quiz: [
      [
        "What is the strongest evidence that production can run the approved build?",
        "Staging test evidence and signed provenance for the same exact deployed digests.",
        [
          "Matching mutable tag names.",
          "The old developer laptop image.",
          "Review of the Dockerfile without a build.",
        ],
        "Trace the immutable content from trusted build through actual runtime.",
      ],
      [
        "What should happen when canary telemetry is absent?",
        "Hold or abort promotion under the gate policy.",
        [
          "Assume zero failures.",
          "Force rollout to get more events from production.",
          "Replace both databases.",
        ],
        "Missing evidence cannot qualify a release.",
      ],
      [
        "What is a safe response to schema incompatibility during rollback?",
        "Maintain both versions through expand-contract and choose recovery with reviewed data impact.",
        [
          "Delete unused-looking columns immediately.",
          "Trust that Git rollback restores data.",
          "Ignore failed old clients.",
        ],
        "App rollback depends on backward-compatible data boundaries and confirmed recovery options.",
      ],
      [
        "What evidence supports surviving one AZ failure?",
        "A controlled test showing reachable dependencies, capacity and SLI under survivor load.",
        [
          "A plan containing two subnets alone.",
          "One replica Ready in each AZ before failure.",
          "The average healthy-day throughput only.",
        ],
        "Prove continued service with actual survivor capacity and dependency behavior.",
      ],
      [
        "What should decide a launch despite a high numerical score?",
        "All critical safety tests pass and the measured release and recovery gates are satisfied.",
        [
          "The rubric total alone.",
          "The manager's preferred image tag.",
          "The count of files submitted.",
        ],
        "A failing critical check remains a launch blocker despite a high score.",
      ],
    ],
  }),
];
