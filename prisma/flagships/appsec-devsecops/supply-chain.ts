import { lesson } from "./material.ts";

export const supplyChain = [
  lesson({
    key: "supply-chain-attacks",
    title: "Anatomy of software supply-chain attacks: the xz backdoor",
    minutes: 46,
    summary:
      "Explain how the 2024 xz backdoor moved from a trusted maintainer account into release tarballs, and choose defenses such as tarball diffing, provenance and reproducible builds for each class of supply-chain attack.",
    objectives: [
      "Trace the xz backdoor from maintainer takeover to build-time injection and detection",
      "Explain why source review of the repository missed the activation logic",
      "Map typosquatting, dependency confusion and compromised actions to specific controls",
    ],
    notes: `
## Why this matters in production
Every dependency, build tool and CI action your service uses runs with some of your privileges. The xz backdoor showed that a patient attacker can become a trusted maintainer and ship a backdoor through the normal release process. You need to know where each defense would have fired, and where none would.

## How the xz backdoor worked
xz-utils provides liblzma, a compression library present on most Linux systems. The attack ran for more than two years:

- **Maintainer takeover through social engineering.** A contributor using the name "Jia Tan" sent useful patches from about 2021. Other accounts, widely believed to be sock puppets, pressured the overworked original maintainer, and the contributor gained commit and release rights.
- **Payload hidden in test files.** The obfuscated malicious object code was committed to the repository as binary "corrupt" compression test fixtures. Nobody reviews such fixtures byte by byte.
- **Activation only in release tarballs.** A modified autotools m4 macro, present in the release tarballs of versions 5.6.0 and 5.6.1 but not in the git repository, extracted the payload during the build and linked it into liblzma. It activated only under specific conditions, such as x86-64 Linux builds for Debian or RPM packages.
- **Reaching sshd.** Several distributions patch OpenSSH to notify systemd, which pulls in libsystemd and therefore liblzma. The injected code interfered with sshd's public-key authentication so that a holder of a specific attacker key could run commands. It was tracked as CVE-2024-3094.

In March 2024 Andres Freund, a PostgreSQL developer, noticed that SSH logins on a Debian unstable system used unusual CPU and took about half a second longer, along with valgrind errors. He traced the latency to liblzma and disclosed it on 29 March 2024, before the backdoored versions reached most stable distribution releases.

~~~text
2021        2022-2023            Feb-Mar 2024              29 Mar 2024
 |              |                     |                         |
patches   pressure campaign,    5.6.0 / 5.6.1 tarballs     slow sshd logins
accepted  release rights        carry modified m4 macro    traced to liblzma
                                 + payload in test files     -> disclosure
   [ git repo: reviewed ]  ---X---  [ tarball: what distros built ]
              ^ the trust gap the attacker used
~~~

## Why source review missed it
Reviewers read git, but distributions built the tarball. The trigger lived only in the tarball, the payload was opaque binary, and the person cutting releases was a trusted maintainer. The attack used the gaps between controls.

## Defending the release path
The script compares a release tarball with its tag. Autotools tarballs legitimately add generated files, so it prints differences and fails only on high-risk categories.

~~~bash
#!/usr/bin/env bash
# Usage: ./release-diff.sh owner/name v1.2.3
set -euo pipefail
REPO="$1"
TAG="$2"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# What distributions build: the uploaded release tarball.
gh release download "$TAG" --repo "$REPO" --pattern '*.tar.gz' --dir "$work/dl"
mkdir "$work/tarball"
tar -xzf "$work"/dl/*.tar.gz -C "$work/tarball" --strip-components=1

# What reviewers read: the tagged tree. verify-tag needs the maintainers' keys.
gh repo clone "$REPO" "$work/git" -- --quiet --depth 1 --branch "$TAG"
git -C "$work/git" verify-tag "$TAG"

# Generated files (configure, Makefile.in) are expected to differ.
diff -rq --exclude=.git "$work/git" "$work/tarball" > "$work/diff.txt" || true
cat "$work/diff.txt"

# Build macros, scripts and binary fixtures that differ are never routine.
if grep -E '\\.(m4|sh|xz|lzma|bin)( |$)' "$work/diff.txt"; then
  echo "high-risk files differ between tag and tarball" >&2
  exit 1
fi
~~~

| Defense | Catches | Misses | Cost |
| --- | --- | --- | --- |
| Build from the signed tag, not the tarball | Tarball-only injection like the xz macro | Malicious code committed to git | Regenerating autotools output |
| Release artifact diffing | Files added or changed after tagging | Payloads already in the repository | Review time each release |
| Reproducible builds, independent rebuilders | A compromised build machine | Malicious source that rebuilds faithfully | Removing non-determinism |
| Two-person review of releases | One compromised maintainer | Colluding or sock-puppet reviewers | Maintainer time |
| Pinning plus a minimum release age | Freshly published malicious versions | Long-con maintainers like xz | Slower security updates |

## Production failure modes
- **Dependency confusion:** a build installs version 99.0.0 of an internal package name. Root cause: the same name exists publicly with a higher version and the resolver may use the public registry. Detection: the lockfile diff shows a new registry host. Fix: bind the scope to the private registry.
- **Typosquat with an install script:** CI makes an unexpected outbound connection during install. Root cause: a dependency named one keystroke from a popular one. Detection: dependency review, egress logs. Fix: allow install scripts only for listed packages.
- **Mutable action tag:** secrets appear in public logs with no workflow change. In March 2025 the tags of the tj-actions/changed-files action were moved to a malicious commit that printed CI secrets into logs; workflows pinned to a full commit SHA kept running reviewed code. Fix: SHA pinning, then rotate every secret the job could read.

## Using the resource
The video tells the xz story as an investigation. Mark each moment where a control could have intervened (release rights, binary fixtures, the tarball-only macro, the latency anomaly) and compare with the defense table.

## Interview drill
"A compression library deep in your dependency tree ships a release from a co-maintainer who joined two years ago. How would you catch an xz-style backdoor, and what would you miss?"

**Strong answer.** Build the dependency from the signed tag rather than the uploaded tarball, or diff the two and review high-risk files. Prefer packages with provenance and reproducible builds, apply a minimum release age, and watch latency and CPU regressions after upgrades. Then admit the limit: a backdoor committed in plain sight by a trusted maintainer passes all of these, so maintainer support and anomaly detection still matter.

**Weak answer.** "We run a vulnerability scanner on every build." Scanners match known advisories, and the xz versions had no advisory until after disclosure.

## Lab
Run the script against the latest tag of a project that publishes autotools release tarballs on GitHub. Pass criterion: every differing path is classified as expected or flagged with a reason, and you can name the high-risk category that would have caught the xz macro.
`,
    quiz: [
      [
        "Reviewers read every commit in the xz repository and found nothing suspicious. Why did that review miss the activation logic?",
        "The macro that injected the payload during the build shipped only in the release tarballs.",
        [
          "The malicious commits were force-pushed away after the signed release tags were created.",
          "The payload was downloaded from an attacker server at runtime, so no malicious code was in source.",
          "The repository host hid the commits once the maintainer account was flagged as abusive.",
        ],
        "The xz payload sat in binary test fixtures in git, but the modified m4 macro that extracted and linked it during the build existed only in the release tarballs, so reviewing git alone could not reveal it.",
      ],
      [
        "How was the xz backdoor first detected in March 2024?",
        "An engineer traced slow, CPU-heavy SSH logins and valgrind errors back to liblzma.",
        [
          "A distribution's reproducible-builds checker flagged a hash mismatch in liblzma.",
          "A static analysis scan of the repository flagged an obfuscated test-suite function.",
          "An antivirus signature for the payload matched during a scan of a package mirror.",
        ],
        "Andres Freund noticed that SSH logins used extra CPU and took about half a second longer, plus valgrind errors, and traced the anomaly to liblzma before disclosing it on 29 March 2024.",
      ],
      [
        "Which single control would have directly flagged the xz tarball-only trigger before the package was built?",
        "Diffing the release tarball against the tagged tree and reviewing files present only in the tarball.",
        [
          "Pinning xz to an exact version in the lockfile so that every upgrade needs a reviewed pull request first.",
          "Generating an SBOM of the built package so that every linked component is listed by name and hash.",
          "Requiring two-factor authentication on every maintainer account that can publish a release.",
        ],
        "Comparing the uploaded release tarball with the signed tag exposes files added or changed after tagging, which is exactly where the xz build macro lived.",
      ],
      [
        "CI starts installing version 99.0.0 of the internal package acme-auth, whose real latest version is 1.4.2. What is the most likely root cause?",
        "The resolver can reach the public registry, where a package with the same name has a higher version.",
        [
          "A developer mistyped the dependency name, so a lookalike package was resolved from the registry.",
          "The private registry's certificate expired, so the client silently used a cached tarball instead.",
          "The lockfile allowed a caret range, which always selects the newest major version that the registry has.",
        ],
        "Dependency confusion works when an internal package name also exists publicly with a higher version and the resolver is allowed to prefer it; binding the scope to the private registry fixes it.",
      ],
      [
        "In March 2025 the tags of a popular GitHub Action were moved to a malicious commit. Which workflows kept running the code they had reviewed?",
        "Workflows that referenced the action by its full 40-character commit SHA.",
        [
          "Workflows that referenced a major version tag such as v45 instead of a minor tag.",
          "Workflows that set top-level permissions to an empty map and granted none per job.",
          "Workflows that ran only on pull_request events opened from forks of the repository.",
        ],
        "When the tj-actions/changed-files tags were repointed, only workflows pinned to a full commit SHA kept executing the previously reviewed code; tag references picked up the malicious commit.",
      ],
    ],
  }),
  lesson({
    key: "actions-hardening",
    title: "Hardening GitHub Actions workflows",
    minutes: 86,
    summary:
      "Write GitHub Actions workflows that pin actions and images immutably, grant the job token only what each job needs, keep untrusted event data out of scripts and gate deployments behind protected environments.",
    objectives: [
      "Pin actions to full commit SHAs and images to digests, and explain what each pin protects",
      "Apply empty default permissions with per-job grants and disable credential persistence",
      "Prevent script injection and isolate privileged triggers, runners and deployments",
    ],
    notes: `
## Why this matters in production
A CI workflow holds the keys to your source, packages and cloud accounts, and it runs code from many parties: contributors, every action you reference and every package your build installs. Most real Actions compromises come from mutable tags, write-all tokens, untrusted text pasted into shell scripts and privileged triggers running fork code.

## The controls, one by one
- **Pin actions to full commit SHAs.** A tag such as v4 can be moved by whoever controls the action repository. A full 40-character SHA names one immutable commit. Keep the version in a trailing comment so humans and update bots such as Dependabot or Renovate can bump it. Organization and repository policies can also require SHA pinning.
- **Pin container images by digest.** \`postgres:17\` is a tag; \`postgres:17@sha256:<digest>\` fixes the exact image.
- **Empty default permissions.** Set \`permissions: {}\` at the top so jobs start with no token scopes, then grant per job. Older organizations may still default the job token to read-write.
- **No persisted credentials.** By default actions/checkout writes the job token into \`.git/config\`, where later steps and any artifact that uploads the workspace can read it. Set \`persist-credentials: false\` unless a step must push.
- **Untrusted input through env.** Expressions are substituted into the script text before the shell runs, so a PR title containing a quote and a command substitution becomes code. Pass such values through \`env\` and quote the variable.
- **Privileged triggers.** \`pull_request\` from a fork runs with a read-only token and no secrets. \`pull_request_target\` runs with the base repository's token and secrets, so it must never execute PR code (next lesson).
- **Runner isolation.** Never run untrusted pull requests on persistent self-hosted runners. Use GitHub-hosted runners, or ephemeral self-hosted runners in an isolated network.
- **Environment protection rules.** A job that names an environment waits for required reviewers and branch rules, and only then receives that environment's secrets.

~~~text
 event (push / PR / tag)
        |
        v
 +-------------- workflow: permissions {} ---------------+
 |  job test        token: contents read                 |
 |    actions @ full SHA, images @ digest                |
 |    untrusted fields --> env --> "$VAR" (never inline) |
 |                         |                             |
 |  job deploy  needs: test, main branch only            |
 |    environment: production --[required reviewer]--+   |
 |    token: contents read, id-token write           |   |
 |    environment secrets released only after approval   |
 +-------------------------------------------------------+
~~~

## A hardened workflow
~~~yaml
name: ci
on:
  pull_request:
  push:
    branches: [main]
permissions: {} # every job starts with no token scopes
concurrency:
  group: ci-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  test:
    runs-on: ubuntu-24.04
    timeout-minutes: 15
    permissions:
      contents: read # clone only
    services:
      postgres:
        # Tag kept for readers, digest is what the runner pulls.
        image: postgres:17@sha256:97fb53376be3e4fb1a8a61421daa69dcc3bf2fa39bda3259f5245f9a455af1a9
        env:
          POSTGRES_PASSWORD: ci-only-password
        ports: ["5432:5432"]
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false # no token left in .git/config
      - run: npm ci --ignore-scripts
      - run: npm test
      - name: Report the PR title safely
        if: github.event_name == 'pull_request'
        env:
          PR_TITLE: \${{ github.event.pull_request.title }} # data, not script text
        run: echo "Testing PR: $PR_TITLE"
  deploy:
    needs: test
    if: github.event_name == 'push' && github.ref == 'refs/heads/main'
    runs-on: ubuntu-24.04
    environment: production # required reviewers gate the secrets
    permissions:
      contents: read
      id-token: write # short-lived cloud credentials, see the OIDC lesson
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - run: ./scripts/deploy.sh
~~~

The update bot bumps the image tag and digest together, and the postgres password is a throwaway value for an ephemeral service container.

| Control | Blocks | Does not block | Cost |
| --- | --- | --- | --- |
| SHA pinning | Repointed tags and branches | A malicious commit you pinned yourself | Update bot noise, reviewing diffs |
| Empty default permissions | Token abuse in jobs that need nothing | Abuse of scopes a job really needs | Writing per-job grants |
| Env indirection for event fields | Script injection from titles, branch names, bodies | Unsafe use of the variable inside your own scripts | One extra line per value |
| Protected environments | Deploys and secret access without approval | A reviewer approving a malicious change | Slower releases |

## Production failure modes
- **Secret in an artifact:** a token appears in a downloaded workspace archive. Root cause: checkout persisted credentials and the job uploaded the whole directory. Fix: \`persist-credentials: false\`, upload explicit paths, rotate.
- **Injected command from a branch name:** a workflow runs an unexpected download. Root cause: \`github.head_ref\` inlined into \`run\`. Detection: zizmor or actionlint findings. Fix: env indirection.
- **Write-all token in a lint job:** a compromised linter pushes a commit. Root cause: no \`permissions\` block on an old repository. Fix: \`permissions: {}\` plus grants.
- **Persistent runner backdoor:** later jobs on a self-hosted runner leak secrets. Root cause: a fork job left a process behind. Fix: ephemeral runners and no untrusted triggers on them.

## Using the resource
The talk covers both attacking and hardening Actions. For each attack it demonstrates, find the line in the workflow above that stops it, and note any attack this workflow would still allow.

## Interview drill
"Your company has 400 repositories with workflows written over six years. You have one quarter. How do you harden them?"

**Strong answer.** Start with organization settings: read-only default token, an allowed-actions policy that requires SHA pinning, and approval for fork PRs from outside contributors. Inventory workflows with zizmor and rank by privilege, putting \`pull_request_target\`, \`workflow_run\`, secrets and deploy rights first. Fix injection and privileged triggers by hand, automate SHA pinning with an update bot, add \`permissions: {}\` defaults, move deploy secrets into protected environments and track progress per repository.

**Weak answer.** "Add a security checklist to the pull request template." It relies on every author remembering every rule and does nothing about the existing 400 repositories.

## Lab
Harden one real workflow to the pattern above. Pass criterion: zizmor reports no high-severity findings, every \`uses\` line has a full SHA with a version comment, and a deliberately malicious test PR title prints as plain text in the log.
`,
    quiz: [
      [
        "A step runs echo with the PR title expression inlined inside double quotes. Why is that exploitable?",
        "The expression is substituted into the script text before the shell parses it, so the title becomes code.",
        [
          "The runner logs the title unmasked, which exposes secrets that attackers place in the PR description.",
          "The title is exported as an environment variable that the shell then expands a second time while the step runs.",
          "Echo interprets escape sequences in the title, which lets it overwrite files in the runner workspace.",
        ],
        "GitHub expands expressions into the run script before the shell sees it, so untrusted event fields must reach scripts through env variables and be quoted.",
      ],
      [
        "What does setting persist-credentials to false on actions/checkout prevent?",
        "Later steps or uploaded workspace artifacts reading the token that checkout would store in .git/config.",
        [
          "Checkout fetching submodules from other private repositories in the organization with the job token.",
          "The runner caching the job token across separate jobs that land on the same hosted machine.",
          "Git signing commits with the job token when a later step creates and pushes a release tag.",
        ],
        "By default actions/checkout writes the job token into .git/config, where later steps and workspace artifacts can read it; persist-credentials false keeps it out.",
      ],
      [
        "Why pin an action to a full 40-character commit SHA instead of a version tag?",
        "A tag can be repointed by the action's owner, while a full SHA names one immutable commit.",
        [
          "A full SHA makes the runner verify the publisher's signature, which a version tag never does.",
          "Tags resolve through the Marketplace cache, which can serve outdated versions for a whole day.",
          "A full SHA stops update bots from proposing changes, so the action stays frozen until edited.",
        ],
        "Tags and branches are mutable references controlled by the action repository, so only a full commit SHA guarantees the reviewed code runs; a version comment keeps it readable and updatable.",
      ],
      [
        "What does adding environment: production with required reviewers to a deploy job provide?",
        "The job waits for approval, and only then receives the secrets scoped to that environment.",
        [
          "Pull requests into main cannot merge until a security reviewer approves the code change.",
          "Each step's secrets are encrypted separately so a compromised step cannot read the others.",
          "The job is forced onto a fresh self-hosted runner that is destroyed after every deployment.",
        ],
        "Environment protection rules hold a job until required reviewers approve, and environment secrets are released to the job only after those rules pass.",
      ],
      [
        "A public repository runs fork pull_request jobs on a persistent self-hosted runner inside the office network. What is the main risk?",
        "Fork code can execute on that machine, persist between jobs and reach internal network services.",
        [
          "Fork jobs receive repository secrets, because self-hosted runners ignore the fork restrictions.",
          "The job token gains write access to the base repository whenever a fork job uses that runner.",
          "Fork jobs bypass required status checks, so maintainers can merge them without any CI result at all.",
        ],
        "Untrusted pull requests must never run on persistent self-hosted runners, because their code runs on the machine, can survive into later jobs and can reach whatever network the runner sits in.",
      ],
    ],
  }),
  lesson({
    key: "pwn-requests",
    title: "Article: OWASP CI/CD risks and preventing pwn requests",
    minutes: 45,
    summary:
      "Recognize pwn-request patterns in privileged workflows and replace them with an unprivileged build plus a privileged workflow_run consumer that treats artifacts, caches and labels as untrusted.",
    objectives: [
      "Explain why checking out PR head code under pull_request_target exposes secrets and write tokens",
      "Implement the pull_request plus workflow_run split with validated artifact handling",
      "Describe cache poisoning and the limits of label-gated runs",
    ],
    notes: `
## Why this matters in production
Bots that comment on pull requests or report coverage need a write token that fork PRs do not get. \`pull_request_target\` provides one, and it became a common way for public repositories to leak secrets. A "pwn request" is a fork PR that gets its own code executed inside such a privileged workflow.

## Why pull_request_target is dangerous
\`pull_request\` from a fork runs the PR's workflow file with a read-only token and no repository secrets. \`pull_request_target\` runs the workflow file from the base branch, in the base repository's context, with its secrets and a token that can write. By default it checks out the base commit, which is safe. The danger starts when a workflow explicitly checks out \`github.event.pull_request.head.sha\` and runs anything from it: \`npm install\` lifecycle scripts, a test runner, even a config file read by a linter. That is attacker code running with your secrets.

~~~text
UNSAFE                                   SAFE SPLIT
pull_request_target                      pull_request (fork)       workflow_run
  base workflow, secrets, write token      PR code, read-only token  base workflow, write token
  checkout PR head  ---> npm install         build + test               download artifact
  attacker code runs with secrets            upload artifact  ------->  validate as data
                                             (untrusted output)         comment / label
~~~

## The safe split
Do the untrusted work in an unprivileged \`pull_request\` workflow and upload only the results. A second workflow triggered by \`workflow_run\` runs from the default branch with the permissions it needs. It downloads the artifact and treats every byte as attacker-controlled: the PR job could write anything into it.

~~~yaml
# .github/workflows/pr-build.yml: untrusted, read-only
name: pr-build
on: pull_request
permissions:
  contents: read
jobs:
  build:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - run: npm ci && npm test -- --coverage > coverage.txt
      - run: echo "$PR_NUMBER" > pr-number.txt
        env:
          PR_NUMBER: \${{ github.event.number }}
      - uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        with:
          name: pr-results
          path: |
            coverage.txt
            pr-number.txt
---
# .github/workflows/pr-comment.yml: privileged, never runs PR code
name: pr-comment
on:
  workflow_run:
    workflows: [pr-build]
    types: [completed]
permissions: {}
jobs:
  comment:
    if: github.event.workflow_run.conclusion == 'success'
    runs-on: ubuntu-24.04
    permissions:
      pull-requests: write
      actions: read # to download the other run's artifact
    steps:
      - uses: actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2
        with:
          name: pr-results
          path: \${{ runner.temp }}/pr-results # outside the workspace
          run-id: \${{ github.event.workflow_run.id }}
          github-token: \${{ github.token }}
      - name: Validate and comment
        env:
          GH_TOKEN: \${{ github.token }}
          GH_REPO: \${{ github.repository }}
          DIR: \${{ runner.temp }}/pr-results
        run: |
          pr="$(head -c 16 "$DIR/pr-number.txt")"
          [[ "$pr" =~ ^[0-9]+$ ]] || { echo "invalid PR number" >&2; exit 1; }
          head -c 60000 "$DIR/coverage.txt" > body.txt
          gh pr comment "$pr" --body-file body.txt
~~~

The two documents are separate files in a real repository. The consumer never checks out code, extracts outside the workspace, accepts the PR number only as digits and posts coverage as a comment body. \`workflow_run\` uses the workflow file from the default branch, so a PR cannot change the privileged half.

## Cache poisoning
Actions caches are scoped by branch. A run on a pull request can restore caches from the base branch but saves entries into its own scope. A \`pull_request_target\` run executes in the base branch scope, so untrusted code in it can save a poisoned dependency cache that a later release build on main restores. Keep untrusted code out of privileged triggers, and do not let release jobs restore caches that lower-trust jobs could write.

## Label-gated runs and their limits
Running privileged tests only after a maintainer adds a "safe to test" label has two gaps: the author can push a new commit after review, which a workflow that checks out the head ref then runs, and labels get applied by habit. If you must use labels, check out the exact SHA that was reviewed, remove the label on every \`synchronize\` event and still limit the job's secrets.

| Pattern | Runs PR code with secrets? | Main risk | Use when |
| --- | --- | --- | --- |
| pull_request only | No | None for secrets; no write access | Build and test |
| pull_request_target without PR checkout | No | Injection through PR fields in scripts | Labeling and triage bots |
| pull_request plus workflow_run | No | Artifact poisoning if outputs are trusted | Comments, coverage, previews |
| Label-gated pull_request_target checkout | Yes, after approval | New commits after review | Rarely, pinned to the reviewed SHA |

## Production failure modes
- **Secrets exfiltrated from a coverage bot:** an outside PR triggers outbound traffic. Root cause: \`pull_request_target\` plus head checkout plus \`npm install\`. Detection: zizmor dangerous-triggers finding, egress logs. Fix: the split above, then rotate all secrets.
- **Artifact overwrites a script:** the consumer runs a modified helper. Root cause: artifact extracted into the workspace over checked-out files. Fix: extract to a temporary directory and never execute artifact content.
- **Branch name injection in workflow_run:** \`github.event.workflow_run.head_branch\` is attacker-chosen. Fix: pass it through env and treat it as data.
- **Poisoned release cache:** a release ships a modified dependency. Fix: separate cache keys for releases.

## Using the resource
The OWASP Top 10 CI/CD Security Risks page names this class poisoned pipeline execution (CICD-SEC-4) and lists neighbors such as insufficient flow control, inadequate identity and access management, dependency chain abuse, insufficient credential hygiene and improper artifact integrity validation. Map each risk to a control in this module, then for the pwn-request pattern identify the trigger, what code is checked out and which secrets are reachable, and compare with the consumer above.

## Interview drill
"A popular open-source project wants a bot that posts benchmark results from fork PRs. The current workflow uses pull_request_target and checks out the PR. Redesign it."

**Strong answer.** Run benchmarks under \`pull_request\` with a read-only token and upload results. A \`workflow_run\` consumer with only \`pull-requests: write\` and \`actions: read\` downloads the artifact to a temporary directory, validates the PR number and result format, and posts text. Rotate secrets the old workflow exposed and add zizmor so the pattern cannot return.

**Weak answer.** "Keep pull_request_target but require an approved label." It still executes attacker code with secrets, and the label does not cover commits pushed after review.

## Lab
In a test repository with the unsafe pattern, open a fork PR that prints whether a secret is set (never its value). Then convert to the split. Pass criterion: the fork PR can no longer observe the secret, and the comment still appears.
`,
    quiz: [
      [
        "A pull_request_target workflow checks out the PR head SHA and runs npm install and npm test. What is the vulnerability?",
        "The PR's install scripts and tests run with the base repository's secrets and a write-capable token.",
        [
          "The PR's modified workflow file replaces the base branch workflow file and runs in its place.",
          "The fork's own repository secrets are printed into the base repository's public workflow run logs.",
          "The PR code runs read-only, but npm caches the base branch's secrets for the next forked build.",
        ],
        "pull_request_target runs the base branch workflow with the base repository's secrets and a write token, so explicitly checking out and executing PR code hands attackers those privileges.",
      ],
      [
        "Which design lets a bot comment on fork PRs without ever running PR code with write access?",
        "A pull_request job builds and uploads results; a workflow_run job downloads them and posts text.",
        [
          "A pull_request_target job checks out the PR head but runs only tests listed in the base branch config.",
          "A pull_request job receives a write token after a maintainer approves the run for that fork.",
          "A workflow_run job checks out the PR head commit and reruns the build with secrets available.",
        ],
        "The safe split runs untrusted work under pull_request with a read-only token, and a workflow_run job from the default branch consumes the uploaded artifact with only the write scope it needs.",
      ],
      [
        "The workflow_run consumer reads pr-number.txt from the downloaded artifact. What must it do before passing the value to gh?",
        "Check that it is a bare integer, because the PR job could have written any content into it.",
        [
          "Nothing more, because GitHub signs artifacts so that PR jobs cannot alter their contents.",
          "Compare its checksum with the one the PR job printed into its own public workflow logs.",
          "Wrap it in single quotes inside the run script, which makes any content safe to interpolate.",
        ],
        "Artifacts from the pull_request run are attacker-controlled, so the privileged consumer extracts them outside the workspace and validates every value, such as accepting the PR number only as digits.",
      ],
      [
        "Why can untrusted code running under pull_request_target poison caches that later release builds restore?",
        "It runs in the base branch cache scope, so entries it saves can be restored by later runs on main.",
        [
          "Actions caches are shared across every repository in the organization, so any job can write to them.",
          "Fork pull_request runs always save into the default branch scope unless caching is disabled.",
          "Cache keys are derived from the pull request title, which lets an attacker choose any key.",
        ],
        "Caches are scoped by branch and pull_request_target executes in the base branch scope, so untrusted code there can save entries that default-branch release jobs later restore.",
      ],
      [
        "A maintainer reviews a PR and adds the safe-to-test label, and the author then pushes a new commit. What is the gap in a label-gated workflow that checks out the head ref?",
        "The privileged run can check out the newer, unreviewed commit unless it pins the reviewed SHA.",
        [
          "The label is removed automatically on push, so the privileged run never starts for the PR.",
          "Labels can only be read by pull_request runs, so the gate silently evaluates to false.",
          "The new commit is rejected by branch protection until the maintainer applies the label a second time.",
        ],
        "Label gates approve a moment in time: if the workflow checks out the head ref, a commit pushed after review runs unreviewed, so pin the reviewed SHA and remove the label on every synchronize event.",
      ],
    ],
  }),
  lesson({
    key: "zizmor-repo",
    title: "Repository lab: auditing workflows with zizmor and actionlint",
    minutes: 50,
    summary:
      "Run zizmor and actionlint locally and in CI, upload results as SARIF to code scanning, and triage or suppress findings with a recorded justification.",
    objectives: [
      "Name the main zizmor audits and the workflow weakness each one detects",
      "Run zizmor and actionlint in a pinned, least-privilege CI job with SARIF upload",
      "Triage findings and suppress accepted ones narrowly with a written reason",
    ],
    notes: `
## Why this matters in production
Rules applied by hand drift within months, especially across hundreds of repositories. Static analysis of workflow files turns the previous lessons into checks that run on every pull request, so a new \`pull_request_target\` or an unpinned action is caught at review time instead of after an incident.

## What zizmor checks
zizmor is a static analyzer for GitHub Actions workflows and action definitions. It reasons about triggers, permissions and expressions. Audits to recognize by name:

- **template-injection:** attacker-controllable expressions, such as PR titles or branch names, expanded inside \`run\` scripts.
- **unpinned-uses:** actions referenced by tag or branch instead of a full SHA.
- **excessive-permissions:** missing or overly broad \`permissions\` blocks.
- **artipacked:** checkout persisting credentials that may end up in artifacts.
- **dangerous-triggers:** \`pull_request_target\` and \`workflow_run\`, which deserve manual review.
- **cache-poisoning:** cache use in workflows that publish releases.
- **impostor-commit** and **ref-confusion:** a SHA that exists only in a fork network, or a ref name that is both a tag and a branch.
- **known-vulnerable-actions:** pinned versions with published advisories.

Some audits, including impostor-commit, ref-confusion and known-vulnerable-actions, query the GitHub API and need a token; \`--offline\` skips them. Findings carry a severity and a confidence, and output formats include plain text, JSON, SARIF and GitHub annotations.

## What actionlint adds
actionlint is a linter focused on correctness: YAML structure, unknown keys, expression syntax and types, invalid \`needs\` references, runner labels and shellcheck on \`run\` scripts when shellcheck is installed. Run both, because a workflow that does not parse correctly cannot be reasoned about for security.

~~~text
 developer laptop                    pull request CI
 +----------------------+            +--------------------------------+
 | actionlint           |  push -->  | job workflow-audit              |
 | zizmor --offline .   |            |   actionlint (pinned image)     |
 +----------------------+            |   zizmor --format sarif (token) |
                                     |        |                        |
                                     |        v                        |
                                     |   upload SARIF --> code scanning|
                                     |   fail if zizmor found issues   |
                                     +--------------------------------+
~~~

## Running it
Locally, install from a package manager (pipx, Homebrew or cargo) and run from the repository root:

~~~bash
actionlint                          # correctness first
zizmor --offline .                  # security audits without API calls
GH_TOKEN="$(gh auth token)" zizmor . # adds the API-backed audits
~~~

In CI, pin the tool version, grant only the needed scopes and upload SARIF even when findings exist, then fail the job:

~~~yaml
name: workflow-audit
on:
  pull_request:
    paths: [".github/**"]
  push:
    branches: [main]
permissions: {}
jobs:
  audit:
    runs-on: ubuntu-24.04
    permissions:
      contents: read
      security-events: write # upload SARIF to code scanning
    env:
      ZIZMOR_VERSION: "1.33.1" # exact release, bumped by the update bot
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - name: actionlint
        run: docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:1.7.12@sha256:b1934ee5f1c509618f2508e6eb47ee0d3520686341fec936f3b79331f9315667
      - name: zizmor
        id: zizmor
        env:
          GH_TOKEN: \${{ github.token }} # enables the online audits
        run: |
          pipx install "zizmor==$ZIZMOR_VERSION"
          set +e
          zizmor --format sarif . > zizmor.sarif
          echo "status=$?" >> "$GITHUB_OUTPUT"
      - uses: github/codeql-action/upload-sarif@819595899d1cfe1cc8699600736abce75d59edb3 # v4.39.6
        if: always()
        with:
          sarif_file: zizmor.sarif
          category: zizmor
      - name: Fail on findings
        if: steps.zizmor.outputs.status != '0'
        run: exit 1
~~~

The update bot bumps the zizmor version, the actionlint digest and the upload action SHA in reviewed pull requests. The job records zizmor's exit status instead of failing at once, so code scanning always receives the SARIF before the gate fails.

## Triage and suppression
For each finding ask: is the input attacker-controlled, is the permission needed, is the trigger privileged? Fix by default. When a finding is accepted, suppress it narrowly: zizmor supports an inline comment such as \`# zizmor: ignore[excessive-permissions]\` on the offending line, and a \`zizmor.yml\` configuration with per-rule ignore entries. Record the reason and an owner next to it and review suppressions like code.

| Approach | Signal quality | Risk | When |
| --- | --- | --- | --- |
| Fix the workflow | Best, finding disappears | Small effort per finding | Default |
| Inline ignore with a reason | Precise, visible in review | Reason goes stale | Documented exception |
| Ignore a whole file or audit | Poor, hides future findings | New issues land silently | Almost never |
| Dismiss the alert in the UI only | Invisible to code reviewers | Returns or hides on edits | Never as the only record |

## Production failure modes
- **Gate never fails:** the job is green but code scanning shows alerts. Root cause: \`continue-on-error\` or an ignored exit status. Fix: record the status and fail in a final step.
- **API audits silently skipped:** no impostor-commit findings ever. Root cause: missing token, or \`--offline\` copied from a local script. Fix: pass the job token.
- **Suppression sprawl:** dozens of ignores without reasons. Fix: require a reason and owner, audit quarterly.
- **Unpinned scanner:** a new zizmor release adds audits and breaks every repository at once. Fix: pin the version and let the update bot raise it.

## Using the resource
The repository README and documentation list every audit with examples. Read three audits from the list above and reproduce one finding in a scratch workflow before running the tool on real code.

## Interview drill
"zizmor reports 600 findings across your organization on the first run. Leadership asks whether to turn it off. What do you recommend?"

**Strong answer.** Triage by severity and privilege, not count. Fix template injection and dangerous triggers in repositories with secrets or deploy rights first, bulk-fix unpinned actions with an update bot, and make zizmor blocking for new findings while the backlog burns down with owners and dates.

**Weak answer.** "Suppress everything that exists today and block only new findings." Freezing a backlog without triage leaves exploitable injections in production workflows indefinitely.

## Lab
Copy a vulnerable workflow from the previous lessons into a scratch repository, fix every actionlint and zizmor finding and add the audit job. Pass criterion: a pull request that reintroduces an inlined PR title fails the audit job and shows a code scanning alert.
`,
    quiz: [
      [
        "Which zizmor audit reports actions/checkout leaving the job token in the workspace for later artifacts?",
        "artipacked",
        ["excessive-permissions", "template-injection", "dangerous-triggers"],
        "zizmor's artipacked audit flags checkout steps that persist credentials which could end up inside uploaded artifacts.",
      ],
      [
        "How do actionlint and zizmor divide the work of checking workflow files?",
        "actionlint checks correctness such as syntax, expression types and run scripts; zizmor audits security weaknesses.",
        [
          "actionlint audits security weaknesses such as unpinned actions; zizmor checks only that YAML syntax is valid.",
          "actionlint runs workflows in a local sandbox to observe them; zizmor statically reads only the action.yml files.",
          "actionlint uploads SARIF to code scanning by itself; zizmor only prints plain text that must then be parsed by hand.",
        ],
        "actionlint focuses on workflow correctness, including expression types and shellcheck on run scripts, while zizmor focuses on security weaknesses such as injection, permissions and dangerous triggers.",
      ],
      [
        "A team runs zizmor with --offline in CI. Which findings will they never receive?",
        "Audits that query the GitHub API, such as impostor-commit and known-vulnerable-actions.",
        [
          "Template injection findings, which need the live PR title from the API to evaluate.",
          "Excessive permissions findings, which need the organization's default token permission setting.",
          "Unpinned uses findings, which need the API to check whether a tag currently exists.",
        ],
        "Some zizmor audits, including impostor-commit, ref-confusion and known-vulnerable-actions, call the GitHub API and need a token; offline mode skips them.",
      ],
      [
        "A release job genuinely needs contents write, and zizmor flags it. What is the best way to handle the finding?",
        "Suppress only that line with an inline ignore comment that records the reason and an owner.",
        [
          "Raise the minimum severity in CI so that medium findings stop failing every pull request.",
          "Dismiss the alert in the code scanning UI so the next run starts from a clean baseline.",
          "Add the release workflow file to the ignore list so zizmor skips it on every future run.",
        ],
        "Accepted zizmor findings should be suppressed narrowly with an inline ignore and a written reason reviewed like code, not by ignoring whole files or dismissing alerts where reviewers cannot see them.",
      ],
      [
        "The audit job uploads zizmor's SARIF output to code scanning. Which job permission grants that upload?",
        "security-events: write",
        ["checks: write", "contents: write", "repository-projects: write"],
        "Uploading SARIF results to code scanning requires the security-events write permission on the job, alongside contents read for checkout.",
      ],
    ],
  }),
  lesson({
    key: "actions-oidc",
    title: "OIDC federation from CI to the cloud",
    minutes: 48,
    summary:
      "Replace long-lived cloud keys in CI with OIDC federation, writing trust conditions on sub and aud that bind a role to one repository and environment, and audit every assumption in cloud logs.",
    objectives: [
      "Explain how a GitHub Actions job obtains and exchanges an OIDC token for cloud credentials",
      "Write a trust policy whose sub and aud conditions bind a deploy role to one repository and environment",
      "Identify wildcard and claim-format mistakes that let other workflows assume the role",
    ],
    notes: `
## Why this matters in production
A static cloud access key stored as a CI secret is valid for months, works from anywhere and leaks through logs, forks and compromised actions. OIDC federation replaces it with credentials that last about an hour and can only be minted by a specific workflow. The security then depends on the trust policy conditions, which is where most real mistakes are.

## How the exchange works
1. A job with \`permissions: id-token: write\` can ask GitHub's OIDC provider for a signed JWT. The runner exposes a request URL and a request token to the job through environment variables.
2. The JWT's issuer is the GitHub Actions token service (host token.actions.githubusercontent.com). Its claims describe the run: \`sub\`, \`aud\`, \`repository\`, \`repository_id\`, \`repository_owner\`, \`ref\`, \`environment\`, \`job_workflow_ref\`, \`event_name\`, \`sha\` and more.
3. The job sends the JWT to the cloud's token service. On AWS that is STS \`AssumeRoleWithWebIdentity\`; Google Cloud uses Workload Identity Federation and Azure uses federated credentials.
4. The cloud checks the signature against the registered identity provider, evaluates the role's trust conditions on the claims and returns temporary credentials.

The default \`sub\` claim has different shapes:

- a branch run: \`repo:acme/api:ref:refs/heads/main\`
- a job that names an environment: \`repo:acme/api:environment:production\`
- a pull request: \`repo:acme/api:pull_request\`

When a job uses an environment, the subject names the environment instead of the ref. Organizations can customize the subject template, for example to include \`repository_id\`, which survives renames and stops a deleted repository's name from being reused by someone else.

~~~text
 GitHub runner (job: deploy, environment: production)
   | 1. request JWT (needs id-token: write)
   v
 GitHub OIDC provider -- signs --> JWT { iss, aud: sts.amazonaws.com,
   |                                     sub: repo:acme/api:environment:production }
   | 2. AssumeRoleWithWebIdentity(JWT, role)
   v
 AWS STS -- checks signature + trust conditions on aud and sub
   | 3. temporary credentials (1 hour)
   v
 deploy step --> CloudTrail records the role session and token subject
~~~

## Trust policy and workflow
The CloudFormation role below trusts only the production environment of one repository. The OIDC provider is created once per account and passed in by ARN.

~~~yaml
Parameters:
  GitHubOidcProviderArn:
    Type: String # arn of the account's existing GitHub OIDC provider
Resources:
  ApiProdDeployRole:
    Type: AWS::IAM::Role
    Properties:
      RoleName: api-prod-deploy
      MaxSessionDuration: 3600 # credentials expire within an hour
      AssumeRolePolicyDocument:
        Version: "2012-10-17"
        Statement:
          - Effect: Allow
            Principal:
              Federated: !Ref GitHubOidcProviderArn
            Action: sts:AssumeRoleWithWebIdentity
            Condition:
              StringEquals: # exact match, no wildcards
                "token.actions.githubusercontent.com:aud": "sts.amazonaws.com"
                "token.actions.githubusercontent.com:sub": "repo:acme/api:environment:production"
      ManagedPolicyArns:
        - !Ref ApiDeployPolicy # scoped to this service's resources only
~~~

\`ApiDeployPolicy\` is a separate managed policy resource, omitted here, that grants only this service's deploy actions. The matching job:

~~~yaml
  deploy:
    runs-on: ubuntu-24.04
    environment: production # required reviewers, and sets the sub claim
    permissions:
      contents: read
      id-token: write # lets this job request the OIDC token
    steps:
      - uses: aws-actions/configure-aws-credentials@dc15517bef6b1d2dbba9c6871a971c61ecfbc08e # v6.3.2
        with:
          role-to-assume: arn:aws:iam::123456789012:role/api-prod-deploy
          role-session-name: gha-\${{ github.run_id }} # traceable in CloudTrail
          aws-region: eu-west-1
      - run: aws sts get-caller-identity
~~~

The role session name carries the run ID, so every CloudTrail event traces back to one workflow run.

| Trust condition | Who can assume the role | Risk |
| --- | --- | --- |
| \`sub\` = \`repo:acme/api:environment:production\` | Jobs in that repository's production environment | Low, plus environment reviewers |
| \`sub\` = \`repo:acme/api:ref:refs/heads/main\` | Any workflow on main in that repository | Any workflow merged to main can deploy |
| \`sub\` like \`repo:acme/api:*\` | Any branch, PR or environment in the repository | A feature branch can deploy to production |
| \`sub\` like \`repo:acme/*\` | Any workflow in any repository of the organization | Anyone who can create a repository can assume it |
| No \`sub\` condition | Any GitHub Actions workflow anywhere, if \`aud\` matches | Effectively public |

## Production failure modes
- **AssumeRole denied after adding an environment:** the deploy job suddenly fails. Root cause: the trust policy expects the \`ref\` subject, but naming an environment changes \`sub\`. Detection: decode the token claims in a debug run. Fix: update the condition.
- **Wildcard subject:** CloudTrail shows the role assumed from an unfamiliar repository. Root cause: \`StringLike\` on \`repo:acme/*\`. Fix: exact subjects per repository and environment, or custom claims with \`repository_id\`.
- **Missing id-token permission:** the action cannot fetch a token. Root cause: \`permissions: {}\` without a per-job grant. Fix: grant \`id-token: write\` only to the deploy job.
- **Overbroad role:** a compromised build step deletes unrelated resources. Root cause: one administrator role for all repositories. Fix: one role per service and environment.

## Auditing
Each assumption appears in CloudTrail as an \`AssumeRoleWithWebIdentity\` event that records the identity provider and the token's subject. Alert on unexpected subjects, unusual times or session names without a matching workflow run ID.

## Using the resource
The video configures the identity provider, role and workflow on AWS. Write down the exact \`sub\` value the demo trusts and decide which row of the table it falls into.

## Interview drill
"Your organization has one AWS role trusted by \`repo:acme/*\` that every repository uses to deploy. Plan the migration."

**Strong answer.** Inventory which repositories assume the role from CloudTrail. Create one role per service and environment with exact \`sub\` and \`aud\` conditions and scoped permissions, move each deploy job into a protected environment, switch workflows over one at a time, then remove the wildcard trust and flag wildcard subjects in policy reviews.

**Weak answer.** "OIDC credentials are short-lived, so the wildcard is fine." Short lifetime limits how long a stolen credential works, not who can mint one, and with this policy any repository in the organization can.

## Lab
In a sandbox account, create the role above for a test repository. Pass criterion: the production environment job assumes the role, a feature branch job without the environment is denied, and you can find both attempts' subjects in CloudTrail.
`,
    quiz: [
      [
        "A role's trust policy uses StringLike with sub repo:acme/*. Who can assume it?",
        "Any workflow in any repository of the acme organization, including newly created ones.",
        [
          "Only workflows on the default branch of repositories that the acme organization owns.",
          "Only jobs that name an environment, because wildcards match environment subjects only.",
          "Only workflows in repositories whose names begin with acme, across all organizations.",
        ],
        "A sub condition of repo:acme/* matches every workflow in every repository of the organization, so any member who can create a repository can assume the role.",
      ],
      [
        "A deploy job using configure-aws-credentials fails because it cannot request an OIDC token. The workflow sets permissions to an empty map. What fixes it?",
        "Granting id-token: write to that deploy job only.",
        [
          "Granting contents: write to that deploy job only.",
          "Adding a long-lived access key as a fallback secret.",
          "Setting persist-credentials to true on the checkout.",
        ],
        "A job can request a GitHub OIDC token only when it has the id-token write permission, so with empty defaults the deploy job needs that grant explicitly.",
      ],
      [
        "A deploy job worked until environment: production was added, and now AssumeRoleWithWebIdentity is denied. The trust policy expects repo:acme/api:ref:refs/heads/main. Why?",
        "Naming an environment changes the default sub claim to the environment form instead of the ref.",
        [
          "Environments issue tokens from a separate issuer that the AWS provider has not registered.",
          "Environment jobs send their tokens with an aud value equal to the environment's own name.",
          "Required reviewers delay the job past the lifetime of a token minted when the run was queued.",
        ],
        "When a job references an environment, GitHub's default sub claim becomes repo:owner/name:environment:name, so a trust policy written for the ref subject no longer matches.",
      ],
      [
        "What does the trust policy condition on the aud claim protect against?",
        "A token minted for some other relying party being presented to your cloud account.",
        [
          "A token from another repository in your organization being used to assume the role.",
          "A token being replayed after its expiry, because aud carries the issue timestamp.",
          "A token whose signature was made with a key that the provider has since rotated.",
        ],
        "The aud condition ensures the token was requested for your cloud token service, so a token issued for a different audience cannot be exchanged for credentials.",
      ],
      [
        "After moving from stored access keys to OIDC federation, which risk remains?",
        "A compromised step in an authorized job can use the issued credentials until they expire.",
        [
          "A leaked repository secret still grants cloud access for months from any network location.",
          "Any fork pull request can mint a token for the role because forks inherit the trust policy.",
          "The cloud provider cannot attribute assumptions, since federated sessions are not logged.",
        ],
        "OIDC removes long-lived keys, but code running inside an authorized job can still use the temporary credentials while they are valid, so least-privilege roles and protected environments still matter.",
      ],
    ],
  }),
  lesson({
    key: "sbom-slsa",
    title: "SBOMs, SLSA levels and build provenance",
    minutes: 74,
    summary:
      "Generate SPDX or CycloneDX SBOMs with syft, explain what they do and do not prove, map builds to SLSA Build levels and verify in-toto provenance before deploying an artifact.",
    objectives: [
      "Generate and query an SBOM and state what it can and cannot prove",
      "Distinguish SLSA Build levels 1, 2 and 3 by the guarantees each adds",
      "Verify an artifact's provenance against digest, source and builder before deployment",
    ],
    notes: `
## Why this matters in production
When a critical advisory drops, the first question is "where do we run this component?", which an SBOM answers in minutes. The second, "was this artifact built from our reviewed source by our pipeline?", needs provenance. Keep the two apart.

## SBOMs: inventory, not proof
A software bill of materials lists the components in an artifact: names, versions, package URLs, hashes, licenses and relationships. Two formats dominate:

- **SPDX:** a Linux Foundation project that started with license compliance, published as ISO/IEC 5962:2021.
- **CycloneDX:** an OWASP project designed around security use cases, including vulnerability and VEX data.

syft generates either from a directory, an archive or a container image by reading package manifests, lockfiles and installed package databases. An SBOM records what the generator detected. It does not prove the artifact was built from those inputs, that no component is malicious or that no vulnerability is present, and vendored code without metadata may simply be missing. Treat it as an index for vulnerability matching, license policy and incident scoping.

## SLSA Build levels
SLSA (Supply-chain Levels for Software Artifacts) v1.0 defines a Build track; newer revisions add a Source track.

- **L0:** no guarantees.
- **L1, provenance exists:** the build produces provenance describing how the artifact was built. It may be unsigned and forgeable, but it documents the process and prevents mistakes.
- **L2, hosted build platform:** a hosted platform generates and signs the provenance, so tampering after the build is detectable.
- **L3, hardened builds:** the platform isolates runs from each other and keeps signing material out of reach of user-defined build steps, so even a malicious build script cannot forge provenance.

## in-toto attestations
Provenance is usually an in-toto statement with a \`subject\` (artifact names and digests), a \`predicateType\` (such as the SLSA provenance v1 type) and a \`predicate\`. The SLSA predicate holds a \`buildDefinition\` (build type, external parameters such as source repository and ref, resolved dependencies) and \`runDetails\` (builder ID, invocation metadata). The statement is wrapped in a signed DSSE envelope, and the digest in \`subject\` binds it to one exact artifact.

~~~text
 source repo @ commit ----> hosted builder (L2/L3) ----> artifact (sha256:abc...)
                                  |                            |
                                  v                            v
                     provenance: subject = sha256:abc     SBOM: components
                     builder.id, source, ref, params      (what was detected)
                     signed (DSSE)                              |
                                  \\                            /
                                   v                          v
                       deploy gate: digest match + signer identity + source/ref
                                    + builder ID + SBOM policy (licenses, CVEs)
~~~

## Generating and checking
~~~bash
#!/usr/bin/env bash
set -euo pipefail
ARTIFACT="dist/api.tgz"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# 1. SBOMs in both formats. Scan the unpacked artifact you ship, not the repo,
#    so dev-only dependencies do not pollute the inventory.
tar -xzf "$ARTIFACT" -C "$work"
syft scan "dir:$work" -o spdx-json=sbom.spdx.json -o cyclonedx-json=sbom.cdx.json

# 2. Incident scoping: is a given package in this release?
jq -r '.packages[] | [.name, .versionInfo] | join("@")' sbom.spdx.json | grep -i '^xz' || true

# 3. License policy: anything not on the allowlist goes to review, including
#    unknown (NOASSERTION) and compound expressions such as "MIT OR Apache-2.0".
jq -r --argjson allow '["MIT", "Apache-2.0", "BSD-3-Clause", "ISC"]' '
  .packages[]
  | (.licenseDeclared // "NOASSERTION") as $l
  | select($allow | any(. == $l) | not)
  | [.name, $l] | join("  ")' sbom.spdx.json

# 4. Provenance before deploy: signature, subject digest, signer workflow and repo.
gh attestation verify "$ARTIFACT" \\
  --repo acme/api \\
  --signer-workflow acme/api/.github/workflows/release.yml
~~~

The license check is an allowlist on purpose: a denylist of copyleft identifiers silently passes unknown licenses. \`gh attestation verify\` checks that the attestation's subject digest matches the file, that the Sigstore signature chain is valid and that the signing workflow belongs to the expected repository.

| Artifact | Answers | Does not answer | Typical consumer |
| --- | --- | --- | --- |
| SBOM | What components were detected in this artifact | Whether they are safe or how it was built | Vulnerability and license scanners |
| SLSA provenance | Which builder made this digest from which source | Whether the source was benign | Deploy gate, auditors |
| VEX statement | Whether a known CVE affects this product | Unknown vulnerabilities | Triage and customers |
| Signature only | Who signed this digest | What was built or from where | Admission policy |

## Production failure modes
- **SBOM misses a component:** a vulnerable library ships undetected. Root cause: vendored or statically linked code without package metadata. Fix: generate from the shipped artifact and review vendored code explicitly.
- **Provenance verified, wrong source:** a build from a fork passes. Root cause: the gate checks only that a valid signature exists. Fix: also require the expected repository, ref and builder ID.
- **Digest mismatch ignored:** the gate verifies one artifact and deploys another with the same tag. Fix: deploy by digest and verify that digest.
- **Stale SBOMs:** incident scoping returns wrong answers. Fix: generate and store an SBOM for every release next to its provenance.

## Using the resource
Sort each concept the talk introduces into one row of the table above, and note which SLSA level a GitHub Actions release with signed provenance reaches.

## Interview drill
"A customer asks for an SBOM and proof that our container image was built from our repository. What do you give them, and what does it not prove?"

**Strong answer.** Provide an SPDX or CycloneDX SBOM generated from the shipped image, plus signed SLSA provenance whose subject is the image digest and whose builder and source identify our hosted release workflow, with the verification command. Explain that the SBOM is an inventory and the provenance proves where and how the digest was built, but neither proves the source is free of vulnerabilities or malicious code; offer VEX statements for known CVEs.

**Weak answer.** "Here is our SBOM, which proves the image is secure." It confuses inventory with assurance and ignores the build-origin question.

## Lab
Generate both SBOM formats for one of your artifacts, list every component with an unknown or non-allowlisted license, and verify a provenance attestation for a public project's release. Pass criterion: you can show the subject digest matching the file and name the builder ID.
`,
    quiz: [
      [
        "Which claim can an SBOM generated from a container image support on its own?",
        "It lists the components that the generator detected in that specific image.",
        [
          "It proves the image was built from the reviewed commit of your repository.",
          "It proves none of the listed components has any known vulnerability today.",
          "It proves each component was downloaded from its official package registry.",
        ],
        "An SBOM records what the generator detected in an artifact; it does not prove build origin, absence of vulnerabilities or that components are benign.",
      ],
      [
        "Under SLSA v1.0, which guarantee first appears at Build L3?",
        "Runs are isolated and signing material is unreachable from user-defined build steps.",
        [
          "Provenance exists and describes how the artifact was built, even if it is unsigned.",
          "Provenance is generated and signed by a hosted platform rather than by the developer.",
          "Every source change was reviewed by two people before the build platform accepted it.",
        ],
        "SLSA Build L1 requires provenance, L2 requires a hosted platform that signs it, and L3 adds hardened builds where runs are isolated and user-defined steps cannot reach the signing material.",
      ],
      [
        "In an in-toto attestation, what binds the statement to one exact artifact?",
        "The cryptographic digest listed in the statement's subject.",
        [
          "The artifact file name listed in the predicate's parameters.",
          "The builder ID recorded in the provenance's run details.",
          "The timestamp of the DSSE envelope that wraps the statement.",
        ],
        "An in-toto statement names its artifacts in the subject field by digest, which is what ties the signed provenance to one exact artifact.",
      ],
      [
        "A deploy gate finds a validly signed provenance for an image, but the source repository is a fork and the builder is a different workflow. What should it do?",
        "Reject it, because policy must also match the expected source, ref and builder, not just a signature.",
        [
          "Accept it, because a valid Sigstore signature already proves the image came from our own pipeline.",
          "Accept it, but regenerate the SBOM, since a fresh inventory confirms that the contents are unchanged.",
          "Reject it only when the image digest also differs from the digest published in the latest release tag.",
        ],
        "A valid provenance signature shows who signed; the deploy gate must also require the expected source repository, ref and builder ID before it accepts an artifact.",
      ],
      [
        "Which pairing of SBOM formats and their origins is accurate?",
        "SPDX began with license compliance and is ISO/IEC 5962; CycloneDX is an OWASP format built for security use.",
        [
          "SPDX is an OWASP format built for VEX data; CycloneDX is the ISO standard for license compliance records.",
          "SPDX and CycloneDX are the same schema under two names, published by one Linux Foundation working group.",
          "SPDX covers only container images; CycloneDX covers only language packages, so most teams need both files.",
        ],
        "SPDX is a Linux Foundation format that started with license compliance and is published as ISO/IEC 5962:2021, while CycloneDX is an OWASP project designed around security use cases including VEX.",
      ],
    ],
  }),
  lesson({
    key: "signing-provenance",
    title: "Signing images and verifying provenance with Sigstore",
    minutes: 42,
    summary:
      "Sign container images keylessly from GitHub Actions, verify signatures with exact identity and issuer constraints, sign digests rather than tags and enforce signatures at admission.",
    objectives: [
      "Explain how Fulcio, Rekor and OIDC identities make keyless signing possible",
      "Sign an image by digest in CI and verify it with certificate identity and issuer constraints",
      "Design admission enforcement that rejects unsigned or wrongly signed images",
    ],
    notes: `
## Why this matters in production
A leaked registry credential or a compromised mirror can put an image you never built into production. Signatures let the cluster refuse anything your release pipeline did not produce, and keyless signing with workload identity avoids long-lived signing keys that are hard to protect and rotate.

## How keyless signing works
1. In the release job, cosign obtains an OIDC token for the workflow identity (on GitHub Actions this needs \`id-token: write\`).
2. cosign generates an ephemeral key pair in memory.
3. **Fulcio**, the Sigstore certificate authority, verifies the OIDC token and issues a short-lived X.509 certificate (valid for about ten minutes) binding the public key to the identity. For GitHub Actions it records the workflow identity (repository, workflow file and ref), the issuer, the commit SHA and the trigger.
4. cosign signs the image digest and records the signature and certificate in **Rekor**, an append-only transparency log. Rekor's inclusion proof and timestamp show the signature was made while the certificate was valid.
5. The signature is stored alongside the image in the registry, and the private key is discarded.

Verification checks the signature, the certificate chain, the Rekor entry and, critically, that the certificate identity and issuer match what you expect. Anyone can get a Fulcio certificate for their own identity, so without identity constraints any GitHub workflow's signature would pass. Since cosign 2.0, keyless verification requires identity and issuer flags.

~~~text
 release job --OIDC token--> Fulcio --cert(identity, 10 min)--> cosign
      |                                                           |
      | ephemeral key signs image DIGEST                          v
      +--> registry (signature)                 Rekor (signature + cert, public log)
                     |
 admission controller on pod create:
   resolve tag -> digest, fetch signature, check Fulcio chain + Rekor entry,
   require identity = acme/api release workflow on main, issuer = GitHub Actions
   -> allow, or deny the pod
~~~

## Sign digests, not tags
A tag is a mutable pointer. If someone pushes a different image to \`api:1.4.0\` after you sign it, a tag-based check can evaluate one image while the kubelet pulls another. Sign \`image@sha256:...\`, deploy by digest, and have admission require digests or resolve and pin them.

## The release job
~~~yaml
  release:
    runs-on: ubuntu-24.04
    permissions:
      contents: read
      packages: write # push to the registry
      id-token: write # Fulcio and attestation signing
      attestations: write # store GitHub artifact attestations
    env:
      REGISTRY: ghcr.io
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: sigstore/cosign-installer@881c63bd87e38389154debd8331404ce7ca8a3ab # v4.1.4
      - name: Build, push and sign by digest
        id: build
        env:
          TOKEN: \${{ github.token }}
        run: |
          image="$REGISTRY/$GITHUB_REPOSITORY"
          echo "$TOKEN" | docker login "$REGISTRY" -u "$GITHUB_ACTOR" --password-stdin
          docker buildx build --push -t "$image:$GITHUB_SHA" --metadata-file meta.json .
          digest="$(jq -r '."containerimage.digest"' meta.json)"
          cosign sign --yes "$image@$digest" # the digest, never the tag
          echo "image=$image" >> "$GITHUB_OUTPUT"
          echo "digest=$digest" >> "$GITHUB_OUTPUT"
      - uses: actions/attest-build-provenance@4d101475d8b20a2381f78447822ac1eab6504dd8 # v4.2.2
        with:
          subject-name: \${{ steps.build.outputs.image }}
          subject-digest: \${{ steps.build.outputs.digest }}
          push-to-registry: true
~~~

Verification before deploy pins both the issuer (the GitHub Actions token service on host token.actions.githubusercontent.com) and the release workflow's full identity, with the expected values read from deployment config.

~~~bash
cosign verify "$IMAGE@$DIGEST" \\
  --certificate-oidc-issuer "$EXPECTED_ISSUER" \\
  --certificate-identity "$EXPECTED_RELEASE_WORKFLOW_IDENTITY" \\
  --certificate-github-workflow-repository acme/api \\
  --certificate-github-workflow-ref refs/heads/main
~~~

GitHub artifact attestations are checked with \`gh attestation verify\` and \`--repo acme/api\`. Public repositories sign through the public Sigstore infrastructure; private repositories use GitHub's own Sigstore instance, so entries stay out of the public log.

## Admission enforcement
In Kubernetes, an admission controller such as the Sigstore policy-controller or Kyverno's image verification rules checks signatures on pod creation. Policies should require the exact identity and issuer above, enforce digests and fail closed, rolled out in audit mode first and then enforced per namespace.

| Approach | Strength | Weakness | Use when |
| --- | --- | --- | --- |
| Keyless with OIDC identity | No key to leak or rotate, public audit log | Depends on Sigstore services and identity rules | CI releases |
| Long-lived key in KMS | Works offline, simple identity model | Key protection, rotation and revocation burden | Air-gapped or regulated builds |
| GitHub artifact attestations | Built in, SLSA provenance by default | Tied to GitHub as the signing identity | Repositories on GitHub |
| No signing, registry ACLs only | Simple | Any registry write becomes a deploy | Never for production |

## Production failure modes
- **Verification passes for a stranger's image:** admission checks only the issuer. Root cause: missing identity constraint or a regexp like \`.*\`. Fix: exact identity or a tightly anchored pattern for your release workflow.
- **Signed image, different image running:** deployment uses a tag that was later repointed. Fix: deploy by digest and enforce digests at admission.
- **Cluster outage during a Sigstore incident:** pods cannot start. Root cause: verification fails closed with no cached trust material. Fix: plan for it, for example cached trust roots and break-glass procedures with audit.

## Using the resource
The video signs images with cosign in GitHub Actions and pushes them to GitHub Container Registry. Check whether it signs by tag or digest and which identity flags it verifies with.

## Interview drill
"Your admission policy verifies cosign signatures but someone deployed an image built from a personal fork. How did it pass and how do you fix it?"

**Strong answer.** The policy most likely constrained only the issuer, so any GitHub Actions workflow signature was accepted, including one from the fork. Require the exact repository, workflow file and ref of the release workflow, enforce digests, search Rekor for unexpected identities signing your images, and add a policy test that denies a fork-signed image.

**Weak answer.** "Switch to a long-lived signing key so only we can sign." It misses the actual bug, weak identity matching, and adds a key management problem.

## Lab
Sign a test image keylessly from a scratch repository, then verify it twice: with the correct identity, and with a wrong repository in the identity flags. Pass criterion: the first verification succeeds and the second fails with an identity mismatch.
`,
    quiz: [
      [
        "In keyless signing, what does the Fulcio certificate attest to?",
        "That an ephemeral public key belonged to a specific OIDC identity at signing time.",
        [
          "That the image contents were scanned and found free of known vulnerabilities.",
          "That the signer's long-lived private key is stored in a hardware security module.",
          "That the image was built from source by an isolated SLSA Build L3 platform.",
        ],
        "Fulcio verifies an OIDC token and issues a short-lived certificate binding the ephemeral public key to that identity, which is what lets signatures be tied to a workflow without long-lived keys.",
      ],
      [
        "Why should a release pipeline sign image@sha256 digests instead of tags?",
        "A tag can be repointed later, so a check by tag may evaluate a different image than the one signed.",
        [
          "Registries reject signatures on tags, because cosign can only store signatures under a digest name.",
          "Digests are shorter than tags, which keeps the Rekor transparency log entries under its size limit.",
          "Tags are hashed with SHA-1 for compatibility, which makes tag signatures easy to forge offline.",
        ],
        "Tags are mutable pointers, so signatures, deployments and admission checks should all refer to the immutable image digest.",
      ],
      [
        "An admission policy verifies keyless signatures but constrains only the issuer to GitHub Actions. What is the consequence?",
        "A signature from any GitHub Actions workflow, including a stranger's fork, will pass verification.",
        [
          "Only workflows in your organization can sign, but any branch in those repositories can sign.",
          "Signatures pass only when the Rekor entry is less than ten minutes old at the time of deploy.",
          "Verification fails for every image, because cosign rejects policies without a public key file path.",
        ],
        "Anyone can obtain a Fulcio certificate for their own workflow identity, so verification must constrain the certificate identity as well as the issuer, or any GitHub workflow's signature passes.",
      ],
      [
        "What role does the Rekor transparency log play in keyless verification?",
        "It proves the signature was logged while the short-lived certificate was valid.",
        [
          "It stores the signer's private key so verifiers can recompute the signature.",
          "It scans every logged image digest for malware before accepting the entry.",
          "It issues the short-lived certificate that binds the signing key to the OIDC identity.",
        ],
        "Rekor records the signature and certificate in an append-only log, and its inclusion proof and timestamp show the signature was made while the roughly ten-minute certificate was valid.",
      ],
      [
        "Why should an image admission policy also require digest references or pin tags to digests?",
        "So the image the kubelet pulls is the same digest whose signature admission checked.",
        [
          "So the controller can skip signature checks for digests it has already seen once.",
          "So the policy can verify images without contacting the registry or the Rekor log.",
          "So Fulcio can issue certificates that remain valid for the lifetime of the pod.",
        ],
        "If admission verifies a tag that is later repointed, the node can pull a different image, so policies require digests or resolve and pin them at admission time.",
      ],
    ],
  }),
  lesson({
    key: "reproducible-builds",
    title: "Paper: reproducible builds and supply-chain integrity",
    minutes: 55,
    summary:
      "Define reproducible builds precisely, remove common sources of non-determinism with SOURCE_DATE_EPOCH and normalized archives, and explain how independent rebuilds complement signed provenance.",
    objectives: [
      "State the bit-for-bit definition of a reproducible build and what it lets independent parties verify",
      "Identify and remove common sources of non-determinism in a build",
      "Explain how reproducibility complements provenance and where it stops protecting you",
    ],
    notes: `
## Why this matters in production
Signed provenance tells you which builder claims to have produced an artifact. If that builder is compromised, it signs whatever it produced, as the SolarWinds build compromise showed in 2020. Reproducible builds let independent parties rebuild from the same source and check that they get the same bytes, turning a claim you must trust into one anyone can test.

## The definition
The paper by Chris Lamb and Stefano Zacchiroli, drawing on the Reproducible Builds project's work in Debian and other distributions, uses the project's definition: a build is reproducible if, given the same source code, build environment and build instructions, any party can recreate bit-by-bit identical copies of all specified artifacts. The environment (compiler and dependency versions) is part of the input and must be recorded.

"Identical" means identical hashes. "Functionally equivalent" is not enough, because a rebuilder cannot tell a harmless timestamp difference from an injected backdoor without inspecting every difference, and attacks hide in that noise.

## Sources of non-determinism
- **Timestamps:** build dates in binaries, archive member mtimes, generated headers.
- **File ordering:** directory listing order differs between filesystems, so archives and link order change.
- **Locale and timezone:** sort order and date formatting vary with LANG and TZ.
- **Build paths:** absolute paths embedded in debug info or source maps.
- **Build IDs and randomness:** random UUIDs, hash seeds or temporary names in output.
- **Archive attributes:** owner names, permissions from the umask, gzip headers with names and times.
- **Parallelism:** output order that depends on which job finishes first.

**SOURCE_DATE_EPOCH** is an environment variable holding a Unix timestamp, usually the last commit time, that tools use instead of the current clock; many compilers and archivers honor it. **diffoscope** shows exactly where two builds differ, recursing into archives, and **reprotest** rebuilds while varying the environment to expose hidden inputs.

~~~text
          same source commit + recorded environment + instructions
                  /                         |                     \\
       official CI builder         independent rebuilder A     rebuilder B
              |                             |                       |
          sha256: 9f2c...               sha256: 9f2c...        sha256: 9f2c...
              \\____________________________|_______________________/
                                            v
                       hashes match: the builder did not add anything
                       hashes differ: diffoscope -> fix non-determinism or investigate
~~~

## A reproducibility check
The script builds one commit twice in different paths, umasks and timezones, and compares the normalized package.

~~~bash
#!/usr/bin/env bash
set -euo pipefail
COMMIT="$1"
export SOURCE_DATE_EPOCH="$(git log -1 --format=%ct "$COMMIT")" # commit time, not now
export LC_ALL=C

build() {  # $1 = scratch dir, $2 = timezone, $3 = umask
  local dir="$1"
  git worktree add --detach "$dir" "$COMMIT" > /dev/null
  (
    cd "$dir"
    umask "$3"
    export TZ="$2"
    npm ci --ignore-scripts && npm run build
    # Normalized archive: sorted names, fixed mtime, numeric owner, no gzip header.
    tar --sort=name --mtime="@$SOURCE_DATE_EPOCH" --owner=0 --group=0 \\
      --numeric-owner --mode='u+rwX,go+rX,go-w' -cf - dist | gzip -n > ../out-"$(basename "$dir")".tgz
  )
  git worktree remove --force "$dir"
}

build "$(mktemp -u -d /tmp/rb-a.XXXX)" UTC 022
build "$(mktemp -u -d /var/tmp/rb-b.XXXX)" Asia/Kolkata 077

sha256sum /tmp/out-rb-a.*.tgz /var/tmp/out-rb-b.*.tgz
if ! cmp -s /tmp/out-rb-a.*.tgz /var/tmp/out-rb-b.*.tgz; then
  diffoscope /tmp/out-rb-a.*.tgz /var/tmp/out-rb-b.*.tgz || true  # show every difference
  exit 1
fi
~~~

The fixed \`--mode\` cancels the umask difference, and \`gzip -n\` omits the file name and timestamp from the gzip header. If the bundler embeds absolute paths, for example in source maps, the check fails and diffoscope shows the path, which is why it builds in two locations.

| Approach | Detects | Does not detect | Cost |
| --- | --- | --- | --- |
| Signed provenance only | Tampering after the build | A compromised builder signing its own output | Low |
| Reproducible build, one builder | Accidental non-determinism | Builder compromise, since nobody else checks | Moderate engineering |
| Independent rebuilders | A builder that injects code | Malicious code in the source itself | Infrastructure for rebuilds |
| Diverse double-compiling | A compromised compiler toolchain | Source-level backdoors | High, specialist |

## Production failure modes
- **Rebuilds differ by a date string:** hashes never match. Root cause: a step reads the current time. Detection: diffoscope shows the date. Fix: SOURCE_DATE_EPOCH or remove the timestamp.
- **Archive member order differs on some machines:** Root cause: filesystem directory order. Fix: sorted archiving and sorted inputs.
- **Embedded build path:** CI and laptop builds differ. Root cause: absolute paths in debug info or source maps. Fix: a fixed build path or the toolchain's path prefix mapping.
- **Reproducible from the wrong source:** a tarball with injected files rebuilds identically. Root cause: the "source" input was the release tarball rather than the reviewed tag. Fix: define the source as the signed repository commit.

## Limits
Reproducibility proves the output matches the input, not that the input is benign; a backdoor committed to the repository rebuilds faithfully everywhere. In the xz case, a rebuild from the release tarball would have matched, while a rebuild from the git tag would have exposed that the tarball was not the tagged source. Pair it with source review, provenance and release diffing.

## Using the resource
List each source of non-determinism the paper describes, match it to a line in the script above, and note its cost and adoption arguments for distributions.

## Interview drill
"Your release images are built by one CI system and signed. Leadership asks why reproducible builds are worth it as well."

**Strong answer.** Signing proves which builder produced the image, but if that builder or its toolchain is compromised, the signature covers the malicious output. Reproducible builds let a second, independently operated builder rebuild the same commit and compare hashes before release, so one compromised builder cannot ship code unnoticed. The cost is removing non-determinism and running the second builder.

**Weak answer.** "Reproducible builds mean the code has no bugs or backdoors." It confuses matching inputs and outputs with the safety of the inputs.

## Lab
Run the script against one of your TypeScript projects. Pass criterion: two builds produce the same SHA-256, or you can name, from diffoscope output, each remaining source of non-determinism and its fix.
`,
    quiz: [
      [
        "Which statement matches the Reproducible Builds definition used by the paper?",
        "Given the same source, environment and instructions, any party recreates bit-for-bit identical artifacts.",
        [
          "Given the same source, any builder produces artifacts that pass the same automated test suite.",
          "Given the same lockfile, every builder installs dependency versions with matching version numbers.",
          "Given a signed provenance file, any party can confirm the hosted builder that produced the final artifact.",
        ],
        "A build is reproducible when, given the same source code, build environment and build instructions, any party can recreate bit-by-bit identical copies of the specified artifacts.",
      ],
      [
        "What is SOURCE_DATE_EPOCH?",
        "A Unix timestamp, usually the last commit time, that tools use instead of the current clock.",
        [
          "The time a release tag was signed, which tools embed so verifiers can check the signing key's age.",
          "A build counter that increments on each run so artifacts from one commit can be ordered.",
          "The expiry time of the build's signing certificate, which tools record in the output.",
        ],
        "SOURCE_DATE_EPOCH is an environment variable holding a Unix timestamp, typically the last commit time, that compilers and archivers use in place of the current time.",
      ],
      [
        "Two builds of the same commit differ only where one embeds a laptop home directory and the other a CI workspace path. What is the fix?",
        "Build in a fixed path or use the toolchain's path prefix mapping so output does not embed it.",
        [
          "Set SOURCE_DATE_EPOCH to the commit time so every embedded path is normalized to a date.",
          "Sort the archive members by name so that directory differences no longer affect the hash.",
          "Run gzip with the n flag so that file names are dropped from every file stored inside the archive.",
        ],
        "Absolute build paths embedded in debug info or source maps make builds differ by location, so build in a fixed path or apply the toolchain's path prefix mapping.",
      ],
      [
        "How do independent reproducible rebuilds complement signed provenance?",
        "Provenance records which builder claims the artifact; matching rebuild hashes test that claim.",
        [
          "Provenance proves the source is benign; rebuilds prove the artifact was signed by that builder.",
          "Rebuilds replace provenance entirely, since a matching hash also identifies the source commit.",
          "Provenance covers containers and rebuilds cover packages, so together they cover every format.",
        ],
        "Signed provenance shows which builder produced an artifact, and independent rebuilders that obtain the same hash from the same source show the builder did not add anything.",
      ],
      [
        "Which attack does a reproducible build, verified by independent rebuilders, fail to detect?",
        "A backdoor committed to the source tree, since every honest rebuild reproduces it.",
        [
          "A compromised CI builder that injects code into its output before signing it.",
          "A release tarball whose files were changed after the build that produced them.",
          "A build step that silently downloads an extra binary at build time on CI only.",
        ],
        "Reproducibility proves the output matches the input, not that the input is benign, so a backdoor committed to the source rebuilds faithfully on every honest machine.",
      ],
    ],
  }),
];
