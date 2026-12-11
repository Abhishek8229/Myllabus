import { lesson } from "./material.ts";

export const foundations = [
  lesson({
    key: "linux-access",
    title: "Linux identities, permissions and path traversal",
    minutes: 30,
    summary:
      "Diagnose why a service account cannot read or write a deployment path.",
    objectives: [
      "Trace effective identity and directory traversal",
      "Repair access with a narrow group grant",
    ],
    notes: `
## Diagnose in order
A process needs execute permission on every parent directory and read permission on the target data file. The inode owner, mode and ACL combine with the process credentials. A changed supplementary group may require a new process. If ordinary mode checks pass, check mandatory access policy and mount flags.

~~~bash
id
namei -l /srv/checkout/config.env
stat -c '%A %U:%G %n' /srv/checkout/config.env
sudo -u checkout test -r /srv/checkout/config.env
~~~

In a disposable directory, reproduce denied traversal, grant the dedicated group traversal without granting world write, and verify both the service and an unrelated identity. Apply a restrictive umask when creating credential files.

**Interview.** The file is group-readable, yet startup gets EACCES. **Strong answer.** Inspect actual process credentials and path components, then verify the smallest repair. **Weak answer.** Change the whole directory tree to mode 777.
`,
    quiz: [
      [
        "Which directory permission controls traversal?",
        "Execute.",
        ["File read only.", "Write only.", "File execute only."],
        "Directory execute permits path traversal.",
      ],
      [
        "Which tool exposes every path component's permissions?",
        "namei -l",
        ["df -h", "ss -lnt", "ps -ef"],
        "namei -l shows path components and their modes.",
      ],
      [
        "Which identity should verify a config grant?",
        "The service identity.",
        ["Only root.", "The deployment author.", "An unrelated operator."],
        "Test the actual service identity to reproduce access.",
      ],
      [
        "Why can a running service miss a new group grant?",
        "Its process credentials predate it.",
        [
          "DNS still caches the group.",
          "The filesystem resets permissions hourly.",
          "The VPC hides group membership.",
        ],
        "New supplementary group membership may need a new process.",
      ],
      [
        "Mode and ACL checks pass. What next?",
        "Check mount flags and mandatory access policy.",
        ["Restart DNS.", "Increase CPU quota.", "Rotate the registry tag."],
        "Mount and mandatory access controls can still deny the operation.",
      ],
    ],
  }),
  lesson({
    key: "linux-service",
    title: "systemd, process lifecycle and port diagnostics",
    minutes: 65,
    summary:
      "Separate startup failure, bind failure and downstream reachability.",
    objectives: [
      "Correlate service state, journal and listener evidence",
      "Distinguish loopback binding from a remote path fault",
    ],
    notes: `
## Trace the boundary
Client -> socket -> service PID -> dependency. Local success plus remote failure moves the investigation outward. Capture recent logs and the service exit before changing anything. A restart policy should be bounded so a dependency outage does not create a restart storm. For a custom unit use a dedicated User, explicit WorkingDirectory and absolute ExecStart.

~~~bash
systemctl status checkout.service --no-pager
systemctl show checkout.service -p MainPID -p ExecMainStatus -p NRestarts
journalctl -u checkout.service -b --no-pager -n 80
sudo ss -lntp 'sport = :8080'
ps -eo pid,ppid,user,stat,comm
~~~

After editing a unit, reload definitions and restart deliberately. In a disposable service, compare a wrong working directory with a second process occupying the port. Record the journal signature and listener ownership for each.

**Interview.** A deployment returns connection refused. **Strong answer.** Check listener address, socket ownership and service exits before tracing routes. **Weak answer.** Open the firewall first.
`,
    quiz: [
      [
        "A listener binds 127.0.0.1:8080. Who can use it normally?",
        "Clients in that network namespace.",
        ["All VPC peers.", "Every TLS client.", "Only external users."],
        "A loopback bind is local to its network namespace.",
      ],
      [
        "What makes systemd reread changed unit files?",
        "systemctl daemon-reload",
        ["systemctl reset-failed only", "journalctl --rotate", "ss -lntp"],
        "Reload systemd unit definitions after editing them.",
      ],
      [
        "Which evidence identifies a port collision?",
        "The bind error and current socket owner.",
        [
          "A DNS TTL.",
          "A cloud instance tag.",
          "The service's stdout language.",
        ],
        "Correlate the bind error with the current listener PID.",
      ],
      [
        "What matters before restarting a crash-looping service?",
        "Prior exit status and recent logs.",
        [
          "First clearing the journal.",
          "Renaming the unit.",
          "Wiping package caches.",
        ],
        "Capture failure evidence before a restart changes it.",
      ],
      [
        "Which field helps quantify supervisor retries?",
        "NRestarts.",
        [
          "WorkingDirectory alone.",
          "The user home path.",
          "The image architecture.",
        ],
        "NRestarts counts supervisor restarts.",
      ],
    ],
  }),
  lesson({
    key: "bash-automation",
    title: "Bash automation with deliberate failure handling",
    minutes: 41,
    summary:
      "Write a shell check that preserves expected exit codes and cleans up.",
    objectives: [
      "Use Bash quoting, traps and pipefail",
      "Test failure, retry and repeat execution paths",
    ],
    notes: `
## Lab
Strict mode catches many errors. Conditional contexts suppress some errexit behavior, so critical operations in helpers should explicitly propagate errors. Treat grep status 1 as an expected no-match when appropriate, distinguish it from an I/O error, and preserve pipeline failures.

~~~bash
#!/usr/bin/env bash
set -Eeuo pipefail
input=$1
scratch=$(mktemp)
trap 'rm -f -- "$scratch"' EXIT
if [[ ! -r $input ]]; then
  printf 'Unreadable input: %s\\n' "$input" >&2
  exit 2
fi
install -m 0600 -- "$input" "$scratch"
sha256sum -- "$scratch"
~~~

Exercise spaces in paths, missing arguments, failing producers and two successive invocations. For a config replacement, stage a file on the same filesystem and rename after validation. Retry only transient operations with idempotent semantics and cap the attempts.

**Interview.** The formatter exited zero after the downloader failed. **Strong answer.** Explain pipeline status and demonstrate a reproducible failure test. **Weak answer.** Globally ignore errors to keep the pipeline green.
`,
    quiz: [
      [
        "Which option captures a failing pipeline stage?",
        "pipefail",
        ["noclobber", "noglob", "nounset alone"],
        "pipefail allows a failure in an upstream stage to fail the pipeline.",
      ],
      [
        "What preserves a filename with spaces?",
        "A quoted parameter expansion.",
        [
          "Unquoted word splitting.",
          "eval around the whole command.",
          "Concatenating shell source.",
        ],
        "Quoting keeps the supplied path as one argument.",
      ],
      [
        "Why use an EXIT trap here?",
        "To centralize temporary file cleanup.",
        [
          "To grant access to the input.",
          "To retry indefinitely.",
          "To ignore every signal safely.",
        ],
        "The EXIT trap centralizes ordinary shell exit cleanup.",
      ],
      [
        "How should expected grep no-match be handled?",
        "With an explicit conditional that distinguishes errors.",
        [
          "Accept every nonzero code.",
          "Ignore only the end of the log.",
          "Run grep as root.",
        ],
        "An expected nonzero result belongs in explicit control flow.",
      ],
      [
        "Why stage configuration before a same-filesystem rename?",
        "Readers see one complete version.",
        [
          "It enables DNS caching.",
          "It encrypts the file.",
          "It disables pipefail.",
        ],
        "Staging and same-filesystem rename allow atomic replacement.",
      ],
    ],
  }),
  lesson({
    key: "cidr-dns",
    title: "CIDR subnetting and DNS fault isolation",
    minutes: 41,
    summary:
      "Plan nonoverlapping address blocks and trace a lookup to a working socket.",
    objectives: [
      "Calculate CIDR capacity and route precedence",
      "Distinguish resolver, routing and application failures",
    ],
    notes: `
## Work the numbers
A /24 contains four /26s starting at .0, .64, .128 and .192. A /26 has 64 IPv4 addresses, ordinarily 59 usable in an AWS subnet. Leave space for endpoints, nodes and Pod IPs. The longest matching route prefix normally wins. DNS success only identifies an address. Continue through route, security controls, TCP/TLS and handler health.

~~~bash
ip -br address
ip route get 10.40.2.25
getent ahostsv4 checkout.internal
dig +time=2 +tries=1 checkout.internal A
~~~

In a lab, capture NXDOMAIN for a missing record, a timeout from an unreachable resolver and a correct answer for an address with no listener. Compare real client and in-network resolver views. A lower TTL reduces convergence time for future lookups at the cost of higher resolver load.

**Interview.** A service resolves but times out after a subnet move. **Strong answer.** Compare the new answer, route and return path before inspecting TLS. **Weak answer.** Flush DNS for every client.
`,
    quiz: [
      [
        "How many IPv4 addresses are in a /26?",
        "64",
        ["26", "62 by definition", "256"],
        "Six remaining address bits produce 64 addresses.",
      ],
      [
        "How many are ordinarily usable in an AWS IPv4 /26?",
        "59",
        ["64", "62", "26"],
        "AWS normally reserves five IPv4 addresses per subnet.",
      ],
      [
        "A /24 and /20 both match. Which wins?",
        "The /24.",
        ["The /20.", "The oldest route.", "The smallest gateway IP."],
        "The longest matching prefix normally wins.",
      ],
      [
        "What does DNS success prove?",
        "The resolver supplied an address.",
        [
          "The target accepted a TCP connection.",
          "TLS succeeded.",
          "The app is serving healthy responses.",
        ],
        "Lookup success establishes only the resolver result.",
      ],
      [
        "Which result indicates an absent name rather than resolver timeout?",
        "NXDOMAIN.",
        ["A dropped query.", "A long TTL.", "A filtered connection."],
        "NXDOMAIN and timeout identify different failure boundaries.",
      ],
    ],
  }),
  lesson({
    key: "vpc-routing",
    title: "AWS VPC routes, private egress and packet filters",
    minutes: 47,
    summary:
      "Trace ingress and egress across public and private subnets and across AZs.",
    objectives: [
      "Explain IGW and NAT requirements for IPv4 paths",
      "Compare security groups, NACLs and per-AZ egress",
    ],
    notes: `
~~~text
internet -> public ALB -> private targets in AZ A and AZ B
private A -> NAT A -> internet gateway -> public dependency
private B -> NAT B -> internet gateway -> public dependency
~~~

A subnet is public when its route table has an internet gateway route. A directly reachable IPv4 instance also needs a public address and permitted traffic. Private workloads can reach supported AWS services through VPC endpoints and use NAT for selected internet egress. A NAT gateway does not accept unsolicited incoming connections.

| Control | Scope | Evidence |
| --- | --- | --- |
| Security group | Network interface, stateful | Expected source group and destination port |
| Network ACL | Subnet, stateless and ordered | Rule ordering and ephemeral return ports |
| Routes | Associated subnet and destination | Next hop, longest match, return path |

**Lab.** Draw both directions for a private target's package fetch and an inbound ALB request. Compare normal and failed AZ flow logs before changing rules. **Interview.** Private egress fails in one AZ. **Strong answer.** Compare route associations, NAT health, resolver and flow logs. **Weak answer.** Assign every private node a public IP.
`,
    quiz: [
      [
        "How can a private subnet reach public IPv4 dependencies?",
        "Public NAT and a working internet gateway path.",
        [
          "An ALB target group.",
          "A DNS answer alone.",
          "A local VPC route only.",
        ],
        "Private IPv4 egress can use public NAT with an internet gateway route.",
      ],
      [
        "Which filter evaluates both directions independently?",
        "A network ACL.",
        [
          "A security group's tracked return traffic.",
          "A DNS alias.",
          "A route metric.",
        ],
        "Network ACLs are stateless.",
      ],
      [
        "How can an AZ egress deployment limit shared failure?",
        "Use a NAT and route path local to each AZ.",
        [
          "Share a single NAT across both AZs.",
          "Place all nodes in the NAT subnet.",
          "Point traffic at the ALB.",
        ],
        "Per-AZ NAT reduces shared dependencies and cross-AZ traffic.",
      ],
      [
        "What can keep S3 traffic off the NAT path?",
        "A correctly routed S3 VPC endpoint.",
        [
          "A bigger CPU limit.",
          "A pod traffic probe.",
          "An instance public IP.",
        ],
        "A suitable VPC endpoint provides a private AWS service path.",
      ],
      [
        "What should be compared first when one AZ fails?",
        "Routes, flow logs and effective policy in both AZs.",
        [
          "The Docker build author.",
          "The app source license.",
          "Only the browser cache.",
        ],
        "Comparative path evidence isolates one-AZ routing or policy drift.",
      ],
    ],
  }),
];
