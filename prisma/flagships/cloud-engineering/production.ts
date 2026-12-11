import { lesson } from "./material.ts";

export const production = [
  lesson({
    key: "services",
    title: "Kubernetes Services, EndpointSlices and CoreDNS",
    minutes: 47,
    summary:
      "Trace a service name through discovery, readiness and traffic forwarding.",
    objectives: [
      "Compare ClusterIP, NodePort, LoadBalancer and headless discovery",
      "Diagnose selector, target port and DNS failures independently",
    ],
    notes: `
~~~text
client -> CoreDNS -> Service name / ClusterIP
ClusterIP -> forwarding dataplane -> ready EndpointSlice -> targetPort -> Pod
~~~

A ClusterIP is a virtual internal address. NodePort publishes a port at nodes subject to implementation and policy. LoadBalancer delegates external load balancing to a controller. A headless Service returns endpoint DNS records rather than an ordinary virtual IP. DNS names are scoped by namespace and search domains. EndpointSlice membership and readiness explain many apparent DNS bugs.

~~~bash
kubectl -n checkout get svc checkout -o yaml
kubectl -n checkout get endpointslices \\
  -l kubernetes.io/service-name=checkout
kubectl -n checkout get pods -l app=checkout --show-labels
~~~

From an approved diagnostic Pod, compare lookup of the short name and namespace-qualified name, then test the service and a known ready endpoint. Wrong port, selector mismatch and a stalled controller can leave DNS intact with no successful connection.

**Interview.** DNS resolves but the connection fails. **Strong answer.** Inspect EndpointSlices and target port before changing CoreDNS. **Weak answer.** Reinstall CoreDNS immediately.
`,
    quiz: [
      [
        "Which resource shows Service backend addresses and readiness?",
        "EndpointSlice.",
        ["StorageClass.", "NetworkAttachmentDefinition.", "RoleBinding."],
        "EndpointSlices track endpoints and readiness for a Service.",
      ],
      [
        "Which Service usually keeps a stable internal virtual IP?",
        "ClusterIP.",
        [
          "Headless with clusterIP None.",
          "A CronJob ServiceAccount.",
          "A volume claim.",
        ],
        "ClusterIP exposes an internal service virtual address.",
      ],
      [
        "What does a headless Service change?",
        "DNS can return endpoint addresses rather than a virtual IP.",
        [
          "It turns off all lookup.",
          "It provisions a public CDN automatically.",
          "It selects a service account.",
        ],
        "Headless service discovery publishes endpoints without ordinary ClusterIP forwarding.",
      ],
      [
        "What if a Service selector differs from Pod labels?",
        "Its expected endpoints may be absent.",
        [
          "CoreDNS must stop across the cluster.",
          "The image cannot be pulled.",
          "The PVC changes class.",
        ],
        "Selector mismatch can leave a working Service name with no backends.",
      ],
      [
        "When debugging a short name, what should you compare?",
        "The namespace-qualified name and the client's search rules.",
        [
          "The app build cache only.",
          "The object encryption key.",
          "The state bucket's region alone.",
        ],
        "DNS search context changes interpretation of short names.",
      ],
    ],
  }),
  lesson({
    key: "gateway",
    title: "Gateway API, Ingress and TLS routing",
    minutes: 63,
    summary:
      "Design ownership and debug an accepted HTTPS route to a healthy Service.",
    objectives: [
      "Compare GatewayClass, Gateway, HTTPRoute and Ingress",
      "Trace routing status, certificate and backend readiness",
    ],
    notes: `
~~~yaml
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
"metadata":
  name: checkout
  namespace: checkout
spec:
  parentRefs:
    - name: public
      namespace: platform
      sectionName: https
  hostnames: [checkout.example.com]
  rules:
    - matches:
        - path: {type: PathPrefix, value: /checkout}
      backendRefs:
        - {name: checkout, port: 8080}
~~~

Install a compatible controller and standard CRDs. The platform team owns GatewayClass and HTTPS Gateway, including listener certificates and allowed routes. The app team owns the route and local backend. Restrict route attachment with allowedRoutes. Cross-namespace backend references can require a ReferenceGrant. The example hostname is reserved for documentation. Use Ingress where existing and supported, plan migration, and preserve behavior and rollback.

**Lab.** Inspect Accepted, ResolvedRefs and relevant Gateway Programmed status. Verify SNI, host, path and target health. Test a disallowed namespace. **Interview.** Gateway is Programmed but returns 404. **Strong answer.** Check route attachment and hostname/path before touching Pods. **Weak answer.** Recreate the load balancer.
`,
    quiz: [
      [
        "Which object declares shared listener and TLS config?",
        "Gateway.",
        ["HTTPRoute backend Service.", "PodDisruptionBudget.", "StorageClass."],
        "A Gateway owns listeners and certificate references.",
      ],
      [
        "What controls which namespaces may attach routes to a listener?",
        "allowedRoutes.",
        [
          "ResourceQuota alone.",
          "An image pull policy.",
          "The Pod's DNS policy.",
        ],
        "Listener allowedRoutes controls route attachment.",
      ],
      [
        "Where does a cross-namespace backend reference need permission?",
        "A ReferenceGrant in the target namespace when required.",
        [
          "A Secret in the consumer namespace alone.",
          "An image tag annotation.",
          "A node label.",
        ],
        "ReferenceGrant authorizes supported cross-namespace references at their target.",
      ],
      [
        "Which condition helps identify unresolved backend or certificate references?",
        "ResolvedRefs where reported.",
        ["PodScheduled only.", "CronJob Active.", "VolumeBindingMode."],
        "ResolvedRefs identifies unresolved object references reported by controllers.",
      ],
      [
        "What evidence helps distinguish an unmatched route from an unhealthy backend?",
        "Routing status and a host/path-matched request, followed by endpoint health.",
        [
          "A single screenshot of Pod counts.",
          "Only the server certificate expiration.",
          "AWS billing totals.",
        ],
        "Trace the request through listener, route and backend in order.",
      ],
    ],
  }),
  lesson({
    key: "pod-network",
    title: "CNI, CoreDNS and enforceable NetworkPolicies",
    minutes: 49,
    summary:
      "Build a default-deny namespace and verify allowed service flows from real peers.",
    objectives: [
      "Separate routing, DNS and CNI policy enforcement",
      "Test a narrow allow list and explicit DNS dependencies",
    ],
    notes: `
~~~yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
"metadata":
  name: allow-api-from-gateway
  namespace: checkout
spec:
  podSelector:
    matchLabels: {app: checkout}
  policyTypes: [Ingress]
  ingress:
    - from:
        - namespaceSelector:
            matchLabels: {kubernetes.io/metadata.name: platform}
          podSelector:
            matchLabels: {app: gateway}
      ports:
        - {protocol: TCP, port: 8080}
~~~

The two selectors in one peer are conjunctive. Policies combine allowed flows additively. No matching ingress policy means regular default behavior, while an empty matching ingress allow list isolates. Use a CNI that implements policies and verify traffic from selected Pods. If both endpoints are isolated, egress and ingress must both allow the flow. Add DNS egress for the actual cluster DNS path, including TCP and UDP as appropriate for the CNI and NodeLocal DNS design.

**Interview.** A default-deny rollout broke all names. **Strong answer.** Test resolver IP and ports from the application namespace, then add only required egress. **Weak answer.** Remove every policy permanently.
`,
    quiz: [
      [
        "What enforces a NetworkPolicy resource?",
        "A network plugin that implements it.",
        [
          "etcd on the wire.",
          "The image registry.",
          "A Deployment's rolling strategy.",
        ],
        "NetworkPolicy enforcement depends on the cluster network implementation.",
      ],
      [
        "What is the effect of two selectors within one peer entry?",
        "Both selectors must match.",
        [
          "Either allows traffic.",
          "Only the node selector applies.",
          "The peer always allows the whole cluster.",
        ],
        "A peer namespace selector and Pod selector in the same item combine conjunctively.",
      ],
      [
        "Both endpoints are isolated. What allows a connection?",
        "Matching source egress and destination ingress.",
        [
          "Only destination liveness.",
          "Only source readiness.",
          "The presence of a Service label alone.",
        ],
        "When both sides are isolated, both policy directions must allow.",
      ],
      [
        "What breaks resolution after default-deny egress?",
        "No authorized DNS path to the actual resolver.",
        [
          "A CPU advisory.",
          "A correct A record.",
          "StorageClasses in another AZ.",
        ],
        "Default deny can block the cluster's resolver traffic.",
      ],
      [
        "How do you prove policy enforcement?",
        "Run allowed and denied connection tests from representative Pods.",
        [
          "Inspect object existence alone.",
          "Check Pod count only.",
          "Run all tests from the control plane.",
        ],
        "Traffic tests verify the effective dataplane behavior.",
      ],
    ],
  }),
  lesson({
    key: "volumes",
    title: "PersistentVolumes, claims and topology-aware storage",
    minutes: 47,
    summary:
      "Choose and diagnose storage from claim binding through mount and restore.",
    objectives: [
      "Interpret PV, PVC and StorageClass lifecycles",
      "Explain AZ attachment, reclaim policies and application backup",
    ],
    notes: `
~~~yaml
apiVersion: v1
kind: PersistentVolumeClaim
"metadata":
  name: checkout-log-replay
spec:
  storageClassName: gp3-platform
  accessModes: [ReadWriteOnce]
  resources:
    requests:
      storage: 20Gi
~~~

Create the gp3-platform class using the cluster's compatible CSI provisioner. WaitForFirstConsumer lets scheduling influence dynamic provisioning topology. An EBS volume is AZ-bound. A cross-AZ replica needs data replication or an explicit restore path. ReadWriteOnce refers to access from one node, while ReadWriteOncePod restricts to one Pod with supported CSI. Reclaim policy controls what happens after claim release. Application-consistent backups need their own tests.

**Lab.** Follow claim events from Pending to Bound, then reproduce a topology conflict using disposable data. Record reclaim and expansion choices. **Interview.** The Pod is Pending after moving AZ. **Strong answer.** Check volume topology and provisioning events against schedulable nodes. **Weak answer.** Delete the PVC without reviewing retention.
`,
    quiz: [
      [
        "What does a PVC express?",
        "Workload storage requirements.",
        [
          "An external DNS route.",
          "An IAM principal trust policy.",
          "A container restart policy.",
        ],
        "A PersistentVolumeClaim requests persistent storage.",
      ],
      [
        "Why prefer WaitForFirstConsumer for AZ-bound block storage?",
        "It aligns provisioning with placement topology.",
        [
          "It makes all EBS volumes cross-region.",
          "It disables storage encryption.",
          "It eliminates backups.",
        ],
        "WaitForFirstConsumer lets scheduling influence provisioning topology.",
      ],
      [
        "What does ReadWriteOnce normally describe?",
        "Read-write attachment from one node.",
        [
          "One HTTP request at a time.",
          "Exactly one Pod in all CSI cases.",
          "One volume across all AZs.",
        ],
        "ReadWriteOnce concerns node-level access.",
      ],
      [
        "What controls backing storage after claim release?",
        "The PV reclaim policy.",
        ["A liveness probe.", "The Service port.", "A container image label."],
        "Retain or Delete reclaim behavior controls backing resource lifecycle.",
      ],
      [
        "How should recovery be demonstrated?",
        "Restore a suitable snapshot or backup and verify application data.",
        [
          "Delete the claim and assume recovery.",
          "Use a second immutable tag.",
          "Increase CPU requests.",
        ],
        "Storage availability and application recovery require separate evidence.",
      ],
    ],
  }),
  lesson({
    key: "identity",
    title: "RBAC, ServiceAccounts, Pod Security Standards and mTLS",
    minutes: 54,
    summary:
      "Layer operator privileges, workload identity and mutually authenticated traffic.",
    objectives: [
      "Scope API verbs and runtime privileges separately",
      "Explain certificate identity, trust, rotation and authorization",
    ],
    notes: `
~~~yaml
apiVersion: v1
kind: ServiceAccount
"metadata":
  name: checkout
  namespace: checkout
automountServiceAccountToken: false
---
apiVersion: v1
kind: Namespace
"metadata":
  name: checkout
  labels:
    pod-security.kubernetes.io/enforce: restricted
    pod-security.kubernetes.io/enforce-version: v1.37
~~~

Create the namespace before its workloads. Use namespace Roles and bindings with minimal verbs and resource names where applicable. Explicitly mount projected, audience-bound tokens only for workloads that need them. Apply runAsNonRoot, seccomp RuntimeDefault, no privilege escalation and drop ALL capabilities for protected Linux Pods. App mesh identity may use workload certificates and short lifetimes. Server and client verify certificates and trust domains, then authorization policy decides which identities are allowed.

**Lab.** Test an intended API access via kubectl auth can-i, a forbidden list request and a rejected pod spec. Rotate lab workload certificates and check unknown CA, wrong identity and expiry behavior. **Interview.** mTLS succeeds for a client that should be forbidden. **Strong answer.** Verify identity and enforce explicit authorization. **Weak answer.** Conclude TLS means universal trust.
`,
    quiz: [
      [
        "What does a RoleBinding scope?",
        "Authorization within its namespace.",
        [
          "TLS trust for every workload.",
          "The entire AWS account by default.",
          "Linux filesystem ownership.",
        ],
        "A RoleBinding grants its referenced permissions within one namespace.",
      ],
      [
        "Why disable token automount for this app?",
        "It does not need an implicit API credential.",
        [
          "It disables Pod scheduling.",
          "It changes AWS networking.",
          "It makes the app a privileged controller.",
        ],
        "Reduce workload credentials to the identities actually needed.",
      ],
      [
        "Which is consistent with Restricted profile for this Linux workload?",
        "Drop ALL capabilities and use an allowed seccomp profile.",
        [
          "Use a privileged root container.",
          "Mount the host root directory.",
          "Add all Linux capabilities.",
        ],
        "Restricted policy limits privilege escalation and Linux capabilities.",
      ],
      [
        "What remains needed after mTLS proves workload identity?",
        "Authorization for the requested operation.",
        [
          "An unauthenticated fallback.",
          "A shared private key in Git.",
          "A NodePort for every request.",
        ],
        "Authentication identifies the peer; authorization constrains allowed requests.",
      ],
      [
        "How should workload certificates rotate safely?",
        "Use short-lived identities and overlap trusted material during replacement.",
        [
          "Share one indefinite key.",
          "Disable expiry verification.",
          "Restart all environments at once before testing.",
        ],
        "Trust overlap helps preserve availability during controlled certificate rotation.",
      ],
    ],
  }),
  lesson({
    key: "kubectl-workbench",
    title: "Reference workshop — kubectl evidence collection",
    minutes: 29,
    summary:
      "Build a concise evidence bundle for a production incident handoff.",
    objectives: [
      "Select read-only evidence across workload, endpoint and policy boundaries",
      "Redact operational output before sharing",
    ],
    notes: `
## Workshop
Use the official quick reference to locate output options for the least-privileged commands below. Confirm the context and namespace before querying. Summarize the object generation, container last state and healthy endpoint count. Store evidence in the approved channel with sensitive fields removed.

~~~bash
kubectl config current-context
kubectl -n checkout get pods -o wide
kubectl -n checkout get endpointslices
kubectl -n checkout get events --sort-by=.metadata.creationTimestamp
kubectl auth can-i list pods -n checkout
~~~

Use describe and previous logs for a single affected Pod after identifying it. Diff staging and production with approved manifests and read-only access. Avoid fetching Secret values merely because they are technically reachable.

**Interview.** You have seven minutes and read-only access. **Strong answer.** Verify context, record symptoms and collect bounded evidence before escalating. **Weak answer.** Execute a speculative restart or attach every namespace's logs.
`,
    quiz: [
      [
        "What must be checked before issuing scoped commands?",
        "Current context and intended namespace.",
        [
          "The system clock locale alone.",
          "The number of Git branches.",
          "Which tab is visible.",
        ],
        "Verify context and namespace to avoid looking at the wrong environment.",
      ],
      [
        "Which command checks authorization without trying a write?",
        "kubectl auth can-i",
        ["kubectl delete pod", "kubectl rollout restart", "kubectl apply"],
        "kubectl auth can-i reports whether an action is authorized.",
      ],
      [
        "Which resource shows traffic targets directly?",
        "EndpointSlice.",
        ["Secret data.", "Cron schedule.", "HPA behavior only."],
        "EndpointSlices show service backend targets.",
      ],
      [
        "Which logs help diagnose a previous crash?",
        "Previous logs from the affected container.",
        [
          "All namespace Secret values.",
          "Only fresh liveness logs.",
          "Only healthy Pods elsewhere.",
        ],
        "Previous logs preserve evidence from the terminated container instance.",
      ],
      [
        "What belongs in a safe handoff?",
        "A scoped and redacted evidence bundle.",
        [
          "All credentials and Secret values.",
          "An unexplained huge log archive.",
          "Only the command history with no results.",
        ],
        "Handoffs need relevant facts without credential or customer data exposure.",
      ],
    ],
  }),
];
