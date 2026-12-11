import { lesson } from "./material.ts";

export const production = [
  lesson({
    key: "linux-triage",
    title: "Linux evidence collection across CPU, sockets, and memory",
    minutes: 80,
    summary:
      "Gather a minimal read-only incident snapshot and separate CPU pressure, blocked I/O, and broken connectivity.",
    objectives: [
      "Use ps, lsof, ss, strace, vmstat, dig, and curl in a safe sequence",
      "Correlate process and socket evidence with request timing",
    ],
    model: `
~~~text
impact/throughput -> processes -> scheduler/memory -> sockets -> safe sample
                    ps/lsof        vmstat             ss       strace
~~~

Start with symptoms and the time window. Record node, PID, process start time and sampling interval. Use lighter counters before heavier instrumentation. Restrict trace scope, duration and captured fields to avoid secrets or perturbing production.
`,
    trace: `
1. Use ps -eo pid,ppid,stat,pcpu,rss,wchan:24,comm to classify process state. Use vmstat 1 5 and distinguish run queue, blocked tasks, I/O wait, and swap activity. Linux load average includes certain uninterruptible tasks and need not imply CPU saturation.
2. Use lsof -nP -p PID for descriptors and ss -s plus ss -tan for state counts, backed up by app pool wait metrics. Use a short authorized strace summary of connection, readiness and synchronization calls on a sampled worker. A time spent in futex can indicate waiting but does not identify the owning application lock by itself.
3. Use dig against the resolver used by the service and curl -v against a synthetic endpoint with test inputs. Capture DNS, connect, TLS and response times, redacting authorization, cookies and customer data.
`,
    tradeoffs: `
| Symptom | First corroboration |
| --- | --- |
| Long run queue and low idle | CPU scheduler or cgroup quota |
| Many blocked tasks with read I/O | Storage or reclaim |
| Connect error plus socket churn | Remote path, local port or NAT capacity |
| Stalled threads with normal CPU | Lock, executor or network wait |
`,
    interview: `
**Question.** Load is high but CPU is mostly idle. Is that impossible?

**Weak.** The dashboard is broken. **Strong.** Linux load includes certain uninterruptible tasks. Compare process states, blocked count and I/O/memory pressure before interpreting the load signal.
`,
    quiz: [
      [
        "Which command summarizes TCP states?",
        "ss -s",
        ["git bisect", "dig", "A SELECT over application invoices"],
        "Linux ss reports socket and transport state.",
      ],
      [
        "What does futex wait identify directly?",
        "A wait operation, without explaining the owning application lock",
        [
          "The exact JavaScript line in every runtime",
          "The cert issuer",
          "A guaranteed deadlock",
        ],
        "Futex syscall evidence needs application-level lock ownership or stack correlation.",
      ],
      [
        "Which tool helps identify leaked descriptors?",
        "lsof",
        ["dig", "A browser window query", "git merge"],
        "lsof enumerates open files and descriptors.",
      ],
      [
        "Why use a short scoped strace sample?",
        "It can perturb the process and expose sensitive arguments",
        [
          "It can read only public DNS",
          "It changes kernel architecture",
          "It has no performance cost",
        ],
        "Tracing adds overhead and may reveal sensitive data, so scope and duration matter.",
      ],
      [
        "What should follow high load with idle CPU?",
        "Compare blocked state and I/O pressure",
        [
          "Immediately add threads",
          "Assume the CPU has no work queued anywhere",
          "Discard the load signal",
        ],
        "A Linux load reading can include uninterruptible waits.",
      ],
    ],
  }),
  lesson({
    key: "perf-workshop",
    title: "Linux performance workshop: validate competing hypotheses",
    minutes: 47,
    summary:
      "Use the linked observability toolkit as a reference and build a controlled evidence matrix for a slow worker.",
    objectives: [
      "Choose the least intrusive observation for a hypothesis",
      "Differentiate runnable delay, file reclaim, and lock waits",
    ],
    model: `
~~~text
symptom -> hypothesis -> expected evidence -> control -> reversible change
                   +-> choose existing counters before live tracing
~~~

The attached repository catalogs Linux perf and ftrace observability tools. Use its descriptions to choose useful signals. In this read-only exercise, use an isolated authorized fixture or the supplied trace below. A flame graph shows relative sampled work on its axis; time mode and grouping determine what conclusions are justified.
`,
    trace: `
1. Compare three samples per worker group: A has runnable latency 60 ms and throttling 220 ms/s; B has low runnable delay, file refaults 3,600/s and high read wait; C spends 900 ms in an application lock span with negligible CPU. Identify the first discriminating measurement for each.
2. Keep incoming rate constant while isolating A to a test CPU budget or pausing the synthetic scanner for B. For C record ownership and wait edges. Ask whether the suspected owner continues progressing before claiming deadlock.
3. Present process and cgroup scope, timing window, observer overhead and limits. A container average can conceal one throttled cgroup or one blocked pool.
`,
    tradeoffs: `
| Evidence class | Supports | Does not establish by itself |
| --- | --- | --- |
| Scheduler delay | Contention for execution | Whether the cause is CPU policy or host saturation |
| File refaults | Recently evicted cached files needed again | Whether swap is active |
| Lock wait spans | Blocking on one shared resource | Circular wait |
`,
    interview: `
**Question.** A hot function disappears from the CPU profile when the service slows further. What's possible?

**Weak.** That function stopped existing. **Strong.** The service may now be off CPU. Check scheduling, blocking and I/O evidence with matched sampling and request identifiers.
`,
    quiz: [
      [
        "What distinguishes sample A?",
        "Runnable delay plus CPU throttling",
        [
          "Persistent lock cycle proven by one frame",
          "Mainly file refaults",
          "No scheduling symptoms",
        ],
        "Runnable delay and throttling point to restricted CPU service.",
      ],
      [
        "What distinguishes sample B?",
        "File refaults and read waits",
        [
          "A claim validation error",
          "A failed Git test",
          "A wrong certificate SAN",
        ],
        "File reuse with read waits suggests cache churn and storage reload.",
      ],
      [
        "What observation establishes whether C has a cycle?",
        "Lock ownership and wait-for edges",
        ["High elapsed time alone", "Low RSS", "A larger CPU sample count"],
        "Deadlock analysis requires dependencies between waiters and owners.",
      ],
      [
        "Why keep incoming rate constant across a change?",
        "To make the intervention's effect easier to interpret",
        [
          "To guarantee cache is cleared",
          "To hide counters",
          "To eliminate all noise",
        ],
        "A matched workload reduces a major confounding factor.",
      ],
      [
        "What can an on-CPU sample miss?",
        "Time spent blocked or runnable off CPU",
        [
          "All active computation",
          "The tool's process name",
          "Every instruction on a CPU",
        ],
        "On-CPU profiling samples execution and can omit important wait time.",
      ],
    ],
  }),
  lesson({
    key: "git-bisect",
    title: "Git objects, history, and deterministic regression bisection",
    minutes: 46,
    summary:
      "Find a regression in a changing commit graph and explain when merge or rebase is appropriate.",
    objectives: [
      "Map blobs, trees, commits, and parent edges",
      "Bisect a regression with a repeatable predicate",
    ],
    model: `
~~~text
ref main -> commit C -> parent B -> parent A
             | tree -> names, modes, blob or subtree IDs
             + metadata (commit message and authorship)
~~~

A blob stores content; a tree connects entry names, modes and object IDs; a commit points to a tree and zero or more parents. Branches move as references. Merges can preserve the original graph, and a merge commit can have multiple parents. Rebase replays changes onto another base, creating new commit IDs even when much of the file content is unchanged.
`,
    trace: `
1. Mark a known-good release and known-bad tip. Establish a fixture that fails on the bad revision, passes on good, and handles environment setup consistently.
2. Run git bisect start, git bisect bad BAD, git bisect good GOOD, then test proposed revisions or use git bisect run with a deterministic command. Skip untestable revisions explicitly; inspect the final candidate and its parent using the same setup. Return to the original starting point with git bisect reset.
3. For 128 linear candidates a reliable balanced predicate takes about seven classifications. Flaky tests, an intermittent regression or several independent introductions undermine the result. With merges, review the relevant graph and parent path before declaring root cause.
`,
    tradeoffs: `
| Workflow | Use | Cost |
| --- | --- | --- |
| Merge | Preserve shared history | Additional graph complexity |
| Rebase | Update private branch with clean history | Rewritten commit IDs |
| Bisect | Narrow change window | Requires comparable builds and a trustworthy predicate |
`,
    interview: `
**Question.** Bisection identified a merge commit. Does that prove the merge command broke production?

**Weak.** Yes, revert any merge. **Strong.** Test relevant parents, inspect differences and merge resolution and check whether the regression only manifests when both changes interact.
`,
    quiz: [
      [
        "What stores a committed file's name and mode?",
        "A tree entry",
        ["The blob bytes alone", "A branch name", "An HTTP response header"],
        "A tree names blob or tree objects and records their modes.",
      ],
      [
        "Why can a rebased commit ID change even with identical file bytes?",
        "Parent and commit metadata contribute to its identity",
        [
          "Git assigns IDs at random",
          "Every blob is renamed",
          "A repository branches only with timestamps",
        ],
        "Commit identity includes its parent links and other commit content.",
      ],
      [
        "How many classifications for 128 ideal linear candidates?",
        "About seven",
        ["Two", "Sixteen", "One hundred twenty-eight"],
        "Balanced bisection over 128 candidates requires about seven decisions.",
      ],
      [
        "What do you do with an unbuildable revision?",
        "Mark it skipped and report any ambiguity",
        [
          "Automatically mark it bad",
          "Delete its parent",
          "Rewrite shared history to remove it",
        ],
        "Untestable revisions should be skipped without fabricating a classification.",
      ],
      [
        "Which action validates the result?",
        "Reproduce on the candidate and relevant parent with the same fixture",
        [
          "Assume graph position alone proves causality",
          "Disable the test after the first fail",
          "Choose the newest commit automatically",
        ],
        "Comparable failures around the boundary establish stronger regression evidence.",
      ],
    ],
  }),
  lesson({
    key: "crypto",
    title: "Hashing, encryption, signatures, and password storage",
    minutes: 46,
    summary:
      "Select a primitive for integrity, secrecy, identity, or password verification and explain operational costs.",
    objectives: [
      "Distinguish hash, MAC, encryption, and signatures",
      "Design salted Argon2id or bcrypt password verification",
    ],
    model: `
~~~text
password + unique salt + cost -> password KDF -> stored verifier
plaintext + key + nonce -> authenticated encryption -> ciphertext + tag
message + private key -> signature -> verify with public key
~~~

A cryptographic hash is unkeyed and one-way. A MAC authenticates with a shared secret. Symmetric encryption uses shared keys, and authenticated encryption also checks integrity. Asymmetric cryptography can provide signatures, key agreement or encryption depending on the scheme. Password storage uses a deliberately costly password-specific KDF rather than reversible encryption or a fast general-purpose digest.
`,
    trace: `
1. Two accounts choose the same password. With separately generated salts their stored verifiers differ. Store the salt and KDF parameters with the verifier. A pepper is optional secret material and needs its own rotation and storage policy.
2. Prefer Argon2id when available. Choose parameters based on current guidance and representative latency and memory measurements. Use bcrypt for supported legacy deployments while accounting for implementation-dependent input-length limits and planned upgrades.
3. Verify via vetted libraries. Exercise parameter upgrades at successful login, rate limiting, and overload when many users authenticate. Separate login response timing and storage failure telemetry without exposing verifiers.
`,
    tradeoffs: `
| Need | Primitive | Main caveat |
| --- | --- | --- |
| Detect corruption | Hash with a trusted reference | No secret holder authentication on its own |
| Authenticate a message | MAC or signature | Key scope and rotation |
| Confidentiality and integrity | Authenticated encryption | Correct nonce usage for the scheme |
| Verify password | Salted password KDF | Tune resource cost and rate limits |
`,
    interview: `
**Question.** Why can't SHA-256 plus a salt replace Argon2id for passwords?

**Weak.** All encryption is equally strong. **Strong.** Salt prevents shared precomputation but a fast digest remains cheap to guess offline. Use a tuned password KDF and benchmark verification memory and latency.
`,
    quiz: [
      [
        "Why use a different salt for each verifier?",
        "To prevent identical passwords producing the same verifier under the same parameters",
        [
          "To make passwords decryptable",
          "To replace all rate limiting",
          "To use a shared signing key",
        ],
        "Unique salts make offline work less reusable across accounts.",
      ],
      [
        "Which primitive checks integrity with a shared secret?",
        "MAC",
        [
          "Unkeyed digest alone",
          "A public file timestamp",
          "A network connection ID",
        ],
        "A MAC requires a shared secret to authenticate a message.",
      ],
      [
        "What distinguishes a password KDF from a fast hash here?",
        "Deliberate computation and often memory cost per guess",
        [
          "Guaranteed deterministic ciphertext decryption",
          "A requirement to publish the password",
          "Automatic identity verification",
        ],
        "Password KDF cost slows offline guessing.",
      ],
      [
        "How should an Argon2id migration handle older verifiers?",
        "Verify existing records and upgrade under a defined login policy",
        [
          "Discard salts for old accounts",
          "Treat bcrypt hashes as plaintext",
          "Set all users to one password",
        ],
        "A successful existing verification can support upgrading the stored parameters or format.",
      ],
      [
        "What does authenticated encryption provide?",
        "Confidentiality and integrity under the scheme's assumptions",
        [
          "Only filename encoding",
          "Password recovery by anyone",
          "An authorization decision",
        ],
        "Authenticated encryption protects content secrecy and detects tampering with valid key and nonce management.",
      ],
    ],
  }),
  lesson({
    key: "browser-security",
    title: "Defensive browser and API security: JWT, CORS, SQLi, XSS, CSRF",
    minutes: 55,
    summary:
      "Audit browser and API trust boundaries with negative tests for token claims, origins, data binding, and output handling.",
    objectives: [
      "Verify JWT contract and server-side authorization",
      "Separate CORS from authentication and CSRF protection",
      "Specify parameter binding and contextual output defenses",
    ],
    model: `
~~~text
browser origin -> edge CORS response policy -> API authentication
                                      -> resource authorization -> bound SQL
display data -> context-aware output encoding -> browser
~~~

A JWT claims set needs cryptographic verification, not just decoding. Enforce accepted algorithms and key source plus issuer, audience and time claims; authorize each resource independently. CORS is a browser policy governing script access across origins. CSRF defenses are needed where the browser automatically attaches credentials to a state-changing request. SQL injection defenses preserve data as parameters. XSS defenses encode untrusted content for the output context and sanitize explicitly permitted rich markup.
`,
    trace: `
1. Build an acceptance matrix for valid, expired, wrong issuer/audience, wrong key and missing permission. Use trusted issuer key discovery, bound network or rotation failures and fail closed. Do not log raw tokens.
2. For a credentialed origin, use an exact allowlist, return the appropriate CORS headers and Vary: Origin when outputs vary. Exercise preflight plus actual request. Check auth on the actual request independently. Use CSRF tokens or verified origin as appropriate, supported by SameSite cookie policy.
3. Bind SQL values even when they come from a verified user. Map allowed sort identifiers to fixed SQL fragments. Encode HTML text and attributes with their proper contexts, use safe rendering APIs and a restrictive CSP as defense in depth.
`,
    tradeoffs: `
| Control | Addresses | Separate responsibility |
| --- | --- | --- |
| JWT verify and claim checks | Token authenticity and intended service | Resource authorization |
| CORS + CSRF controls | Browser access and credentialed state changes | Direct-client authorization |
| Bound SQL values | SQL code/data boundary | Authorization and query cost |
| Contextual encoding | Unsafe output interpretation | Content policy and input expectations |
`,
    interview: `
**Question.** A browser says the request was blocked by CORS. Is the mutation guaranteed not to happen?

**Weak.** Yes, CORS is authentication. **Strong.** Distinguish a blocked preflight from an unreadable response to a sent request. Require authorization and CSRF checks before any mutation regardless of the client's ability to read the response.
`,
    quiz: [
      [
        "What must follow decoding a JWT?",
        "Verify its signature, claims and authorization context",
        [
          "Trust every claim as returned",
          "Refresh all browser tabs",
          "Use CORS as the sole access check",
        ],
        "Decoding exposes fields but does not authenticate them.",
      ],
      [
        "What is needed for credentialed CORS response sharing?",
        "An allowed explicit origin and credential policy",
        [
          "A wildcard origin with any credentials",
          "A database index",
          "A public cache key shared by all users",
        ],
        "Credentialed CORS requires explicit origin handling.",
      ],
      [
        "What should gate cookie-backed mutations against CSRF?",
        "An appropriate token or verified-origin policy",
        [
          "CORS alone",
          "A timestamp in an ignored field",
          "Only a new TLS connection",
        ],
        "Cookie-backed mutations need explicit protection against cross-site request submission.",
      ],
      [
        "How are user-supplied SQL values normally handled?",
        "Bound as parameters",
        [
          "Concatenated into SQL text",
          "Encoded as HTML only",
          "Accepted as SQL syntax after authentication",
        ],
        "Parameters preserve the separation between query code and supplied values.",
      ],
      [
        "Which defense fits untrusted text rendered into a page?",
        "Context-appropriate output encoding",
        [
          "Base64 as sole sanitization",
          "Changing TCP congestion control",
          "Disabling TLS identity verification",
        ],
        "Output encoding prevents text from being interpreted as markup or script in its target context.",
      ],
    ],
  }),
];
