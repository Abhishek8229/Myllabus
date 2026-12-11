import { lesson } from "./material.ts";

export const reliability = [
  lesson({
    key: "slo",
    title: "SLIs, SLOs, SLAs and the four golden signals",
    minutes: 49,
    summary:
      "Turn user expectations into a reliability budget and an actionable page.",
    objectives: [
      "Define valid events, good events and a measurement window",
      "Calculate error budget and multiwindow burn",
    ],
    notes: `
## Measure a user journey
An SLI is a measurement, an SLO is its target over a window, an SLA is a contractual commitment. For checkout availability, count successful valid checkout attempts over all valid attempts at the gateway. Define which invalid requests are excluded and separately catch telemetry gaps. A 99.9% target leaves 0.1% bad requests. One million valid requests permit 1,000 bad. A 1% observed bad fraction burns a 0.1% budget at 10x.

| Golden signal | Example | Use |
| --- | --- | --- |
| Latency | Checkout duration percentiles | Compare cohort and tail behavior |
| Traffic | Requests per second | Check data and demand before interpretation |
| Errors | Failed or incorrect requests | Measure customer impact |
| Saturation | Queue age, memory or CPU pressure | Find the constrained resource |

Page for credible customer impact with paired short and long burn windows. Ticket slow burn. Define minimum traffic and missing-data handling. **Interview.** CPU looks good while checkout fails. **Strong answer.** Lead with SLI measurement and trace dependencies. **Weak answer.** Call infrastructure uptime the customer SLO.
`,
    quiz: [
      [
        "At 99.9 percent, how many bad events can one million valid events tolerate?",
        "1,000.",
        ["100.", "10,000.", "Zero."],
        "The allowed bad fraction is 0.1 percent.",
      ],
      [
        "What burn rate is a 1 percent bad fraction against a 0.1 percent allowance?",
        "10x.",
        ["1x.", "0.1x.", "100x."],
        "Burn rate is observed bad fraction divided by allowed bad fraction.",
      ],
      [
        "Which signal answers how much demand the service sees?",
        "Traffic.",
        ["Saturation alone.", "Latency alone.", "Error percentage alone."],
        "Traffic measures the volume of requests or events.",
      ],
      [
        "What makes an SLA distinct?",
        "It is a contractual commitment.",
        [
          "It is always the instantaneous measured value.",
          "It always matches CPU utilization.",
          "It cannot use a time window.",
        ],
        "An SLA formalizes commitments and may specify consequences.",
      ],
      [
        "Why pair short and long alert windows?",
        "Require both recent persistence and meaningful budget burn.",
        [
          "Guarantee every error pages someone.",
          "Hide traffic gaps.",
          "Skip the SLI definition.",
        ],
        "Multiple windows balance urgency with noise and sustained impact.",
      ],
    ],
  }),
  lesson({
    key: "metrics",
    title: "Prometheus, PromQL and Grafana decision dashboards",
    minutes: 55,
    summary:
      "Query request rates and latency without hiding resets, cardinality or missing traffic.",
    objectives: [
      "Build error-rate and latency panels from counters and histograms",
      "Distinguish recorded zero, absent series and incomplete traffic",
    ],
    notes: `
## PromQL trace
Aggregate counter rates after rate has handled resets. Include stable service and cohort labels only where needed. A request ID or raw URL can create unbounded cardinality. Preserve histogram bucket boundary label le when aggregating classic histograms.

~~~promql
sum(rate(checkout_http_requests_total{status=~"5.."}[5m]))
/
sum(rate(checkout_http_requests_total[5m]))
~~~

~~~promql
histogram_quantile(
  0.95, sum by (le) (rate(checkout_http_request_duration_seconds_bucket[5m]))
)
~~~

Pair both with traffic and up/target status. Use recording rules for frequently reused SLI queries, verify windows and labels, and compare rolling windows before paging. Exercise a counter reset, a missing scrape, a zero-traffic interval and a canary label that is absent.

**Interview.** The dashboard shows no errors after an exporter dies. **Strong answer.** Distinguish missing or zero denominator, check up and alert on telemetry gaps. **Weak answer.** Turn absent data into zero everywhere.
`,
    quiz: [
      [
        "Why apply rate before sum for each counter series?",
        "To handle per-series resets before aggregation.",
        [
          "To discard every scrape timestamp.",
          "To make histograms unnecessary.",
          "To enforce authentication.",
        ],
        "Counter resets are handled at the underlying series level.",
      ],
      [
        "What label must survive classic histogram aggregation for quantiles?",
        "le.",
        ["request_id.", "raw_url.", "pod_uid in every query."],
        "Classic histogram bucket boundaries use the le label.",
      ],
      [
        "Which label can cause excessive cardinality?",
        "A unique request identifier.",
        [
          "A small status class set.",
          "A fixed environment name.",
          "A bounded deployment cohort.",
        ],
        "Unique per-request labels produce many time series.",
      ],
      [
        "What must be displayed alongside error ratio?",
        "Traffic and scrape or metric availability.",
        [
          "Only the commit author.",
          "EBS utilization for an unrelated node.",
          "A hard-coded zero line alone.",
        ],
        "The denominator and telemetry availability determine interpretability.",
      ],
      [
        "What improves performance for widely reused derived metrics?",
        "Recording rules with reviewed labels and windows.",
        [
          "Raw request IDs on every metric.",
          "A different dashboard color.",
          "A new scrape endpoint per user.",
        ],
        "Recording rules precompute reusable expressions.",
      ],
    ],
  }),
  lesson({
    key: "telemetry",
    title: "OpenTelemetry traces, logs and metric correlation",
    minutes: 50,
    summary:
      "Trace one checkout across services while managing sampling and telemetry cost.",
    objectives: [
      "Configure a bounded Collector pipeline",
      "Use trace context and structured logs to isolate a cross-service timeout",
    ],
    notes: `
~~~yaml
receivers:
  otlp:
    protocols:
      grpc:
        endpoint: 0.0.0.0:4317
processors:
  memory_limiter:
    check_interval: 1s
    limit_mib: 256
    spike_limit_mib: 64
  batch: {}
exporters:
  otlp:
    endpoint: telemetry-backend.telemetry.svc.cluster.local:4317
service:
  pipelines:
    traces:
      receivers: [otlp]
      processors: [memory_limiter, batch]
      exporters: [otlp]
~~~

This example expects a reachable OTLP receiver with compatible TLS and trust. Expose the receiver through a scoped Service and NetworkPolicy. Add distinct logs and metrics pipelines where applicable and give the Collector bounded memory and export queues. Use environment/service metadata, propagate trace/span IDs in logs and redact PII. Audit sampling coverage before relying on the absence of traces. Tail sampling may require trace-affine routing and more memory.

**Interview.** A trace ends at the gateway. **Strong answer.** Check header propagation, downstream instrumentation, sampler and export drop counters. **Weak answer.** Assume the backend never received the call.
`,
    quiz: [
      [
        "What connects a log to a request trace?",
        "Trace and span IDs carried as structured fields.",
        [
          "The registry tag.",
          "A random dashboard color.",
          "The container image repository name.",
        ],
        "Structured trace context connects logs to relevant spans.",
      ],
      [
        "Why use memory limiting in the Collector?",
        "Bound memory pressure during bursts or slow exports.",
        [
          "Automatically encrypt application config files.",
          "Increase trace sampling to all requests forever.",
          "Enable AWS STS federation.",
        ],
        "The memory limiter protects the Collector from pressure.",
      ],
      [
        "What can missing traces indicate?",
        "Sampling, propagation, instrumentation or export failure.",
        [
          "The request definitely did not occur.",
          "All metrics have been erased.",
          "Only DNS misconfiguration.",
        ],
        "Absence of a trace has several possible causes.",
      ],
      [
        "What helps tail sampling make whole-trace decisions?",
        "Routing spans for one trace to the same decision point.",
        [
          "Assigning a new trace ID per hop.",
          "Sending trace IDs in public logs without policy.",
          "Disabling end-to-end context.",
        ],
        "Tail sampling benefits from trace affinity and complete spans.",
      ],
      [
        "What should operators inspect if the Collector stalls?",
        "Queue depth, dropped telemetry, memory and exporter health.",
        [
          "Only the service's images.",
          "Only the presence of one successful trace.",
          "The app's ServiceAccount name.",
        ],
        "Collector self-telemetry identifies pressure and failed exports.",
      ],
    ],
  }),
  lesson({
    key: "finops",
    title: "Kubernetes FinOps without trading away availability",
    minutes: 43,
    summary:
      "Find waste using measured cost and load while protecting the reliability envelope.",
    objectives: [
      "Allocate cost to owners and useful throughput",
      "Make a right-sizing proposal with a reliability rollback",
    ],
    notes: `
## Unit economics
Allocate node, storage, data and observability spend using ownership labels. Separate namespace usage from shared costs and idle capacity, and track a unit such as cost per 1,000 successful checkouts. Compare allocated CPU and memory with percentile demand over a representative period including spikes. Drain requirements and one-AZ survival bound how far capacity can fall.

| Lever | Verify before saving |
| --- | --- |
| Right-size requests | Scheduling, throttling, OOM and HPA effects |
| Spot or interruptible nodes | Interruption tolerance, drain and minimum stable capacity |
| Egress changes | NAT, cross-AZ traffic and endpoint costs |
| Telemetry retention | Incident and compliance evidence still fits retention |

**Lab.** Build a before-and-after cost estimate and price out zero-customer-impact rollback. Mark fixed costs and cost shifts. **Interview.** An executive asks for 20% savings. **Strong answer.** Offer measured changes, capacity floor and an SLO trigger. **Weak answer.** Reduce every limit by 20%.
`,
    quiz: [
      [
        "Which metric connects spend to useful work?",
        "Cost per 1,000 successful checkouts.",
        [
          "Spend per image tag character.",
          "Number of clusters alone.",
          "A raw invoice with no traffic or ownership.",
        ],
        "Unit cost relates cloud spend to completed service work.",
      ],
      [
        "What should right-sizing validate?",
        "Tail demand, OOMs, throttling and scheduling.",
        [
          "Only idle midnight CPU.",
          "Only dashboard color.",
          "Only one deployment's filesystem mode.",
        ],
        "Resource changes need evidence across production load and failure modes.",
      ],
      [
        "When are interruptible nodes a better fit?",
        "When workloads tolerate interruption and stable capacity remains.",
        [
          "When all critical replicas must disappear together.",
          "When persistent volumes cannot be restored.",
          "When the service cannot drain.",
        ],
        "Interruptible capacity requires recovery behavior and a stable floor.",
      ],
      [
        "Which cost can change when egress is centralized?",
        "Cross-AZ and NAT data-processing costs.",
        [
          "GitHub repository license fees by default.",
          "Pod spec maximum length.",
          "The order of terraform outputs.",
        ],
        "Egress architecture changes data paths and processing costs.",
      ],
      [
        "What invalidates a savings proposal?",
        "It violates the measured service reliability floor.",
        [
          "It names an owner.",
          "It includes a staging load test.",
          "It includes rollback criteria.",
        ],
        "Savings must stay within the reliability and capacity envelope.",
      ],
    ],
  }),
  lesson({
    key: "triage",
    title: "Kubernetes and Terraform incident runbooks",
    minutes: 50,
    summary: "Diagnose four common production failures from concrete evidence.",
    objectives: [
      "Triage crash, image pull, DNS and state-lock incidents separately",
      "Apply the least risky mitigation and confirm recovery",
    ],
    notes: `
| Symptom | First evidence | Correct next boundary |
| --- | --- | --- |
| CrashLoopBackOff | Last termination reason and previous logs | App config, executable, liveness or memory |
| ImagePullBackOff | Events and exact OCI name/digest | Registry permissions, artifact, platform or egress |
| Name lookup failure | Affected Pod resolver and a qualified query | DNS service, endpoints, policy or upstream |
| Terraform lock | Backend key, lock ID, owner and CI run | Coordinate with active holder or establish a stale lock |

~~~bash
kubectl -n checkout describe pod "$POD"
kubectl -n checkout logs "$POD" -c checkout --previous --tail=80
kubectl -n checkout get events --sort-by=.metadata.creationTimestamp
kubectl -n kube-system get svc,endpointslices -l k8s-app=kube-dns
~~~

Record timeline, blast radius, hypotheses and the next evidence command. Freeze unrelated promotions and mitigate based on the verified symptom. Avoid forced unlock until the appropriate owner confirms no writer can continue. After mitigation, verify user SLI, endpoints and state consistency.

**Interview.** Two symptoms surfaced simultaneously. **Strong answer.** Keep separate hypotheses, compare timelines and validate recovery at the user edge. **Weak answer.** Delete affected objects until the dashboard turns green.
`,
    quiz: [
      [
        "What should be checked for a restarting container?",
        "Last state and previous logs.",
        [
          "The S3 object's storage class alone.",
          "Only a fresh empty log.",
          "The number of CDN origins.",
        ],
        "Crash loops retain evidence in last termination state and previous logs.",
      ],
      [
        "What helps isolate ImagePullBackOff?",
        "Events and exact artifact digest, platform and registry access.",
        [
          "The running app's stack trace.",
          "A new readiness path.",
          "The IAM role used only by end users.",
        ],
        "Pull errors precede app start and appear in Events.",
      ],
      [
        "Where should DNS be tested?",
        "From an approved peer in the affected network and namespace.",
        [
          "Only from a developer laptop.",
          "Only from an unrelated external resolver.",
          "Only by changing CoreDNS settings.",
        ],
        "Run representative DNS tests where the fault is observed.",
      ],
      [
        "What should happen with a live state lock?",
        "Coordinate with its verified holder and wait for release.",
        [
          "Delete it to unblock a second writer.",
          "Turn off state encryption.",
          "Move state into the source tree.",
        ],
        "A live writer's lock protects the state from concurrent modification.",
      ],
      [
        "What closes the incident?",
        "Verified customer and infrastructure recovery plus a preserved timeline.",
        [
          "A single green Pod unrelated to the incident.",
          "No new messages for one minute.",
          "Deleting the failed build history.",
        ],
        "Closure requires recovery evidence and operational follow-through.",
      ],
    ],
  }),
  lesson({
    key: "crash-qa",
    title: "Q&A workshop — CrashLoopBackOff and previous logs",
    minutes: 28,
    summary:
      "Turn community guidance into a validated, read-only restart investigation.",
    objectives: [
      "Extract reliable evidence from the affected container",
      "Distinguish restart symptoms from root cause",
    ],
    notes: `
## Reproduce and interpret
Use the selected community answer as a starting point. Reproduce a short-lived process exit in a disposable namespace and compare current logs with previous logs for the same container. Include the container name for multi-container Pods. Confirm termination reason, exit code and Events. Logs can be empty if entrypoint execution failed. Observe exact failure on the node/runtime path through approved channels.

~~~bash
kubectl -n checkout logs "$POD" -c checkout --previous --tail=60
kubectl -n checkout get pod "$POD" \\
  -o jsonpath='{.status.containerStatuses[*].lastState.terminated.reason}'
~~~

Compare against an image-pull failure, where application logs do not yet exist. Keep recent rollouts and config changes in the incident timeline. Prefer observation to editing the live crashing workload.

**Interview.** kubectl logs shows no entries. **Strong answer.** Request the previous instance, inspect status and identify whether the process ever started. **Weak answer.** Assume an empty log establishes success.
`,
    quiz: [
      [
        "Which flag gets the prior container instance logs?",
        "--previous",
        ["--timestamps alone", "--all-namespaces", "--watch-only"],
        "Previous logs can expose output emitted before restart.",
      ],
      [
        "Why specify the container name?",
        "A Pod can run more than one container.",
        [
          "It chooses the AWS account.",
          "It changes the image digest.",
          "It measures saturation.",
        ],
        "Select the affected container within a multi-container Pod.",
      ],
      [
        "What does CrashLoopBackOff describe?",
        "Repeated restart backoff behavior.",
        [
          "A single root cause.",
          "A guaranteed OOM.",
          "A DNS failure by definition.",
        ],
        "The symptom identifies restart backoff and still needs diagnosis.",
      ],
      [
        "What can explain no application logs at all?",
        "The configured executable never started.",
        [
          "The DB definitely committed.",
          "The readiness status was always healthy.",
          "The GitOps state is current.",
        ],
        "Early container startup failures can occur before app logging.",
      ],
      [
        "What evidence distinguishes ImagePullBackOff from an application crash?",
        "Image-pull Events and no started app container.",
        [
          "Only the Pod label.",
          "An unrelated app chart version.",
          "The previous-month invoice.",
        ],
        "Events and container state separate pull failures from runtime crashes.",
      ],
    ],
  }),
  lesson({
    key: "promql-workbench",
    title: "Tool workshop — query trees, scrape gaps and SLI ratios",
    minutes: 32,
    summary:
      "Inspect a nested PromQL expression and explain how much evidence its output carries.",
    objectives: [
      "Trace query stages and label cardinality",
      "Prove different handling for absent series and recorded zero",
    ],
    notes: `
## Workshop
Open the public expression workbench and use a sample data source when available. Build a rate for one counter, aggregate by service, then derive a 5xx ratio. Use the query tree to inspect the units and label sets of each subexpression. Cross-check with a local Prometheus if public examples do not contain checkout series.

~~~promql
sum by (service) (rate(http_requests_total{status=~"5.."}[5m]))
/
sum by (service) (rate(http_requests_total[5m]))
~~~

Work three cases: traffic and 5xx, traffic with a present zero-valued error counter, and missing input series. Use a suitable up or absent check to detect lost data. Evaluate whether the expression needs zero-series initialization or a label-aware fallback, while guarding the denominator. An on-call panel must communicate no traffic and no data distinctly.

**Interview.** A chart has a blank period. **Strong answer.** Inspect each expression stage and source availability and state what can be inferred. **Weak answer.** Fill every blank with zero.
`,
    quiz: [
      [
        "What must match when dividing aggregate vectors?",
        "The intended label set for matching.",
        [
          "The window's color.",
          "The image manifest SHA.",
          "The TTL of the local DNS request.",
        ],
        "PromQL binary operators depend on vector label matching.",
      ],
      [
        "What makes the ratio meaningful?",
        "A positive valid denominator and trustworthy samples.",
        [
          "An empty numerator and denominator forced to zero.",
          "A new Grafana folder.",
          "A long Service name.",
        ],
        "A meaningful error ratio needs traffic and available telemetry.",
      ],
      [
        "What should a query tree help inspect?",
        "Intermediate units, label sets and series.",
        [
          "TLS private keys.",
          "Terraform state serial only.",
          "The OCI image license.",
        ],
        "Inspecting intermediate stages reveals aggregation and match errors.",
      ],
      [
        "What can identify a missing metric?",
        "An explicit missing-data expression or scrape status.",
        [
          "A green static legend.",
          "The calendar window alone.",
          "A guessed default of zero.",
        ],
        "Detecting absence requires checking for missing series or scrape failure.",
      ],
      [
        "Which distinction matters for a blank alert period?",
        "No valid traffic versus missing telemetry.",
        [
          "Ubuntu versus WSL shell cursor.",
          "The immutable tag display length.",
          "Current editor font.",
        ],
        "No traffic and missing data imply different reliability decisions.",
      ],
    ],
  }),
];
