import { lesson } from "./material.ts";

export const workloadBlueprint = lesson({
  key: "examples-repo",
  title: "Repository workshop — validate a Kubernetes workload blueprint",
  minutes: 33,
  summary:
    "Review an upstream Kubernetes example as a starting point for a hardened workload.",
  objectives: [
    "Trace selectors, owner references and runtime dependencies",
    "Produce a targeted production-readiness diff",
  ],
  notes: `
## What to inspect
Use the repository's guestbook examples to identify the stateless web tier and its storage dependencies. Trace Deployment selector to Pod labels and Service target port to the listener. List what a demo leaves for the operator: namespace policy, resource sizing, readiness semantics, durable storage, known image provenance and rollback. Use the example as an architecture reference and re-express the infrastructure in the locked course stack.

~~~bash
kubectl -n checkout get deployments,services,pods -o wide
kubectl -n checkout get pods -l app=checkout --show-labels
kubectl apply --dry-run=server -k gitops/apps/checkout/overlays/staging
~~~

Check the selected upstream revision and inspect its actual workload API versions before borrowing anything. In a disposable cluster, record which replica or port receives traffic after a readiness failure. Capture only non-sensitive fields in the review.

**Interview.** A worked demo becomes a production candidate. **Strong answer.** Use the demo to validate relationships, then add reproducible images, scoped privileges, operational checks and rollback. **Weak answer.** Apply upstream main unreviewed.
`,
  quiz: [
    [
      "What is the key relationship to inspect before Service networking?",
      "The controller and Service selectors versus Pod labels.",
      [
        "The number of repo contributors.",
        "The content of unrelated Secrets.",
        "Only the port on the developer laptop.",
      ],
      "Selectors bind controllers and Services to explicitly labeled Pods.",
    ],
    [
      "How should an upstream example revision be referenced for review?",
      "A specific reviewed revision.",
      [
        "The mutable default branch alone.",
        "A random screenshot.",
        "An unspecified copy from chat.",
      ],
      "A pinned revision makes the example reproducible.",
    ],
    [
      "What adds confidence beyond a successful server dry run?",
      "Runtime readiness and application traffic evidence.",
      [
        "Only reading the image tag name.",
        "A count of GitHub stars.",
        "A larger local tmp directory.",
      ],
      "Server-side validation does not demonstrate runtime traffic.",
    ],
    [
      "What is essential when adopting an example for production?",
      "Review provenance, resources, identity and rollback.",
      [
        "Accept every demo dependency automatically.",
        "Delete protection rules for the namespace.",
        "Treat image startup as proof of durable data.",
      ],
      "Production adoption needs workload and operational controls beyond the demo.",
    ],
    [
      "How can a readiness experiment prove traffic selection?",
      "Compare endpoint eligibility and request outcomes after the check fails.",
      [
        "Only check the new manifest is valid YAML.",
        "Remove the oldest Git commit.",
        "Compare two unmatched namespaces.",
      ],
      "Connect readiness changes to EndpointSlice and request-level evidence.",
    ],
  ],
});

export const upgradePlanning = lesson({
  key: "upgrade-read",
  title: "Article workshop — Kubernetes v1.37 upgrade and API compatibility",
  minutes: 39,
  summary:
    "Build a managed-cluster upgrade plan that accounts for feature stability, add-ons and rollback scope.",
  objectives: [
    "Classify capabilities by release stage and managed-provider availability",
    "Rehearse a staged Kubernetes upgrade with readiness and data checks",
  ],
  notes: `
## Release audit
Use the upstream v1.37 release announcement to choose one stable feature and one beta workflow improvement. Verify existing workload API versions, version skew and the EKS availability and add-on matrix for the target region. Feature maturity and managed-service support are separate constraints. Check metrics-server and adapter compatibility, Gateway CRD/controller versions, the storage driver and policy admission before scheduling the change.

Document the upgrade sequence: baseline and backup/restore test, staging control plane update, staged add-on and node transitions in their supported order, drain with a disruption budget, verify autoscaling/traffic/storage and then approach production. A managed control plane downgrade is generally unavailable on EKS. Plan workload reverts, node group replacement and a separately staged recovery strategy as appropriate.

**Lab.** Export a read-only inventory of API resources and controller versions. Run server-side dry runs for affected manifests on a target-version staging cluster. Record compatibility limits for pod-level resource options and custom HPA tuning.

**Interview.** A storage add-on currently lacks the target minor's support. **Strong answer.** Pause the promotion, align compatibility and test restore before proceeding. **Weak answer.** Upgrade the control plane and debug by changing random fields.
`,
  quiz: [
    [
      "What must be checked separately from upstream feature maturity?",
      "Managed-service availability and add-on compatibility.",
      [
        "Pod label alphabetization.",
        "Vendor logo color.",
        "The name of a local shell profile.",
      ],
      "Upstream stability does not guarantee availability in a managed service or add-on.",
    ],
    [
      "What should the upgrade start with?",
      "A baseline, version inventory and tested recovery path.",
      [
        "A blind production rollout.",
        "Removing all disruption budgets.",
        "Deleting the state bucket.",
      ],
      "Establish health and recovery before a change that is difficult to reverse.",
    ],
    [
      "What helps catch deprecated or rejected manifest fields?",
      "Server-side dry run against the target version.",
      [
        "Applying to production immediately.",
        "Comparing repository stars.",
        "Reading an unrelated image label.",
      ],
      "The target API validates admitted objects and available fields.",
    ],
    [
      "Which assumption is unsafe for EKS control-plane rollback?",
      "An in-place downgrade is always available.",
      [
        "Workload rollback can be planned separately.",
        "Restore rehearsal is warranted.",
        "Add-ons require version review.",
      ],
      "Plan recovery without relying on an in-place managed control-plane downgrade.",
    ],
    [
      "When should a target-version deployment stop?",
      "When a required add-on or customer-facing check lacks validated support.",
      [
        "As soon as all checks pass.",
        "When a documentation title changes.",
        "Only after a new cloud invoice appears.",
      ],
      "Pause before advancing with an unvalidated dependency or service outcome.",
    ],
  ],
});
