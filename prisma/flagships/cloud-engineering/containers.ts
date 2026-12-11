import { lesson } from "./material.ts";

export const containers = [
  lesson({
    key: "container-isolation",
    title: "Namespaces, cgroups and layered filesystems",
    minutes: 72,
    summary:
      "Explain where Linux container isolation starts and where it shares the host.",
    objectives: [
      "Identify namespace and cgroup boundaries",
      "Inspect mount and resource metadata for a lab process",
    ],
    notes: `
## Model and lab
A container is a process tree sharing the host kernel. Namespaces scope process, mount and network views. Cgroup v2 accounts for and constrains resources. Overlay mounts expose lower image layers and a writable upper layer. Modifying a lower file can copy it up. A read-only root plus explicit volumes makes runtime write paths visible.

~~~bash
pid=$(docker inspect --format '{{.State.Pid}}' checkout)
sudo ls -l "/proc/$pid/ns"
sudo cat "/proc/$pid/cgroup"
docker inspect --format '{{.GraphDriver.Name}}' checkout
~~~

Compare host and container PIDs. Read the process's cgroup hierarchy and identify the effective parent limit. Replace a disposable container and verify which mutations survive on its named volume. Rootless mode reduces privilege without adding a separate kernel.

**Interview.** The host sees PID 4920 and the container sees PID 1. **Strong answer.** Explain views and cgroup enforcement separately. **Weak answer.** Assume both run separate kernels.
`,
    quiz: [
      [
        "Which primitive gives different PID views?",
        "A PID namespace.",
        ["A CPU quota.", "An overlay lower layer.", "A route metric."],
        "The PID namespace scopes process identifiers.",
      ],
      [
        "Which primitive enforces memory ceilings?",
        "Memory cgroups.",
        ["The mount namespace alone.", "A Docker tag.", "A named volume."],
        "Cgroups account for and limit resources.",
      ],
      [
        "What can happen on first write to a lower-layer file?",
        "A writable copy is put in the upper layer.",
        [
          "The registry updates every layer.",
          "The image gets a separate kernel.",
          "The lower image disappears.",
        ],
        "Overlay filesystems can copy up files on write.",
      ],
      [
        "What survives a replacement with the same volume attached?",
        "Data in the preserved volume.",
        [
          "All prior writable-layer data automatically.",
          "The old PID namespace.",
          "The old cgroup counters.",
        ],
        "Persistent data belongs outside the disposable writable layer.",
      ],
      [
        "Why consider VM-backed separation between untrusted tenants?",
        "Ordinary containers share a kernel.",
        [
          "Their volumes all have the same CNAME.",
          "The scheduler runs inside every container.",
          "Images cannot name a user.",
        ],
        "A shared kernel remains a boundary even under rootless execution.",
      ],
    ],
  }),
  lesson({
    key: "docker-build",
    title: "Multi-stage Dockerfiles and minimal runtime images",
    minutes: 49,
    summary:
      "Build a small runtime image with explicit ownership, platform and termination behavior.",
    objectives: [
      "Separate build inputs and runtime artifacts",
      "Test non-root execution, binary compatibility and SIGTERM",
    ],
    notes: `
## Artifact contract
This capstone accepts a verified Linux executable as a build input. Check its architecture and dynamic loader, and supply a trusted digest-pinned distroless image as RUNTIME_IMAGE. The illustrative builder tag should also be pinned by digest for release. A shell-free image needs a separate diagnostic workflow.

~~~dockerfile
ARG RUNTIME_IMAGE
FROM alpine:3.23 AS artifact
COPY checkout /input/checkout
RUN mkdir -p /out && install -m 0555 /input/checkout /out/checkout

FROM $RUNTIME_IMAGE
COPY --from=artifact --chown=65532:65532 /out/checkout /app/checkout
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/app/checkout"]
~~~

Use a narrow .dockerignore, stable dependency inputs and ephemeral BuildKit secret mounts. Validate TLS trust, architecture, a read-only root and writable scratch mounts. Send SIGTERM under traffic and confirm drain behavior.

**Interview.** A valid executable fails after moving to distroless. **Strong answer.** Check loader, architecture, permissions and certificates before adding packages. **Weak answer.** Copy the full toolchain into production.
`,
    quiz: [
      [
        "Why use a second stage?",
        "Copy only selected artifacts into the runtime.",
        [
          "Install all build tooling in the runtime.",
          "Automatically sign the image.",
          "Persist runtime secrets.",
        ],
        "Multi-stage builds separate build-only components from runtime content.",
      ],
      [
        "Which identity is declared at run time?",
        "UID and GID 65532.",
        ["The Docker operator.", "UID 0.", "The GitHub workflow identity."],
        "The USER instruction declares exact numeric credentials.",
      ],
      [
        "Where do ephemeral build credentials belong?",
        "BuildKit secret mounts.",
        [
          "An image ENV instruction.",
          "A checked-in file deleted later.",
          "A public build cache key.",
        ],
        "A secret mount avoids copying the credential into a layer.",
      ],
      [
        "What could cause file-not-found when the executable exists?",
        "Its required dynamic loader is missing.",
        [
          "The image uses SHA tags.",
          "The image exposes 8080.",
          "The user can read the file.",
        ],
        "Dynamic binaries need a compatible loader at the expected path.",
      ],
      [
        "Why use exec-form ENTRYPOINT?",
        "Give the executable direct runtime signals.",
        [
          "Configure the AWS firewall.",
          "Encrypt the image.",
          "Enable registry mirroring.",
        ],
        "Exec form avoids an intermediate shell forwarding signals.",
      ],
    ],
  }),
  lesson({
    key: "docker-network",
    title: "Docker bridges, published ports and peer discovery",
    minutes: 56,
    summary:
      "Find where connectivity fails between hosts, containers and peers.",
    objectives: [
      "Explain bridge service discovery and port mapping",
      "Verify lab exposure and the application's listening address",
    ],
    notes: `
## Trace the connection
Host loopback:8080 -> Docker publication -> container interface:8080 -> application listener. A peer on a user-defined bridge uses the target container name and internal port. An app listening only on container loopback is not reachable through its bridge IP. EXPOSE is metadata.

~~~bash
docker network create checkout-lab
docker run -d --name checkout --network checkout-lab \\
  --publish 127.0.0.1:8080:8080 checkout:lab
docker port checkout
docker network inspect checkout-lab
ss -lnt 'sport = :8080'
~~~

Compare peer and host connection tests and the daemon's declared mapping. Publication may be NAT-based, so local socket output alone cannot disprove it. Host networking shares a network namespace and loses the ordinary port isolation.

**Interview.** The service works from its peers but fails from the host. **Strong answer.** Check mapping, listener and address, then firewall. **Weak answer.** Switch every container to host networking.
`,
    quiz: [
      [
        "What address should a peer use on the user-defined bridge?",
        "Checkout's name and internal port.",
        [
          "Its own localhost.",
          "The registry hostname.",
          "An arbitrary host port.",
        ],
        "User-defined bridges support container name resolution.",
      ],
      [
        "Which host mapping limits exposure to loopback?",
        "127.0.0.1:8080:8080",
        ["8080:8080", "EXPOSE 8080", "The first available external address"],
        "An explicit loopback host address confines ordinary host access.",
      ],
      [
        "What does EXPOSE do by itself?",
        "Records intended port metadata.",
        [
          "Publishes a host port.",
          "Starts the app listener.",
          "Changes the subnet route table.",
        ],
        "EXPOSE documents a port and publication is separate.",
      ],
      [
        "Why check Docker's mapping even with no socket in ss?",
        "A NAT implementation may lack a host listener PID.",
        [
          "ss only reports DNS names.",
          "Containers can never open sockets.",
          "The image digest hides ports.",
        ],
        "NAT can implement a working mapping without a listener process.",
      ],
      [
        "What boundary does host mode share?",
        "The host network namespace.",
        [
          "Every named volume.",
          "The registry's file tree.",
          "A virtual machine kernel.",
        ],
        "Host mode uses the host network namespace.",
      ],
    ],
  }),
  lesson({
    key: "docker-storage",
    title: "Docker Compose, volumes and service recovery",
    minutes: 82,
    summary:
      "Define which state survives replacement and verify dependency reconnects.",
    objectives: [
      "Compare named volumes, bind mounts and tmpfs",
      "Exercise Compose startup health and database recovery",
    ],
    notes: `
## Compose lab
Choose an approved PostgreSQL 18 image and place a disposable password in an ignored local file. This mount path assumes its PostgreSQL 18 layout. Run docker compose config, start both services, then restart the database while testing the app. Restore a backup into a separate disposable volume and compare verified records.

~~~yaml
services:
  db:
    image: $POSTGRES_IMAGE
    environment:
      POSTGRES_PASSWORD_FILE: /run/secrets/lab_password
    secrets: [lab_password]
    healthcheck:
      test: ["CMD", "pg_isready", "-U", "postgres"]
      interval: 5s
      timeout: 2s
      retries: 12
    volumes:
      - postgres-volume:/var/lib/postgresql
  checkout:
    image: checkout:lab
    depends_on:
      db:
        condition: service_healthy
secrets:
  lab_password:
    file: ./lab-password.txt
volumes:
  postgres-volume:
~~~

Bind mounts depend on a host path. Tmpfs is ephemeral. A named volume persists beyond an individual container but does not replicate or back up itself. Health-ordered startup does not remove the need for reconnects.

**Interview.** Container recreation lost orders. **Strong answer.** Verify the actual data path, mount and restore result. **Weak answer.** Raise the restart count.
`,
    quiz: [
      [
        "What waits for dependency health at initial start?",
        "service_healthy",
        ["service_started alone", "always", "EXPOSE"],
        "service_healthy waits for a declared health check.",
      ],
      [
        "What handles a later database restart?",
        "Application reconnect logic with bounded retries.",
        [
          "A permanent startup ordering guarantee.",
          "Deleting the data volume.",
          "Changing the image tag.",
        ],
        "Applications still need reconnect behavior after initial startup.",
      ],
      [
        "What must be mounted for persistence?",
        "The data directory expected by that specific image.",
        [
          "The source code directory only.",
          "Any path named database.",
          "The network namespace.",
        ],
        "Persistence requires mounting the correct image data path.",
      ],
      [
        "Which verifies a backup?",
        "An isolated restore and data assertions.",
        [
          "A successful image build.",
          "A healthy startup probe alone.",
          "The presence of a backup directory.",
        ],
        "Validate backup usability by restoring and checking data.",
      ],
      [
        "Which mount is tied directly to a host path?",
        "A bind mount.",
        ["A tmpfs.", "The original image layer.", "An OCI index."],
        "Bind mounts reference host filesystem paths.",
      ],
    ],
  }),
  lesson({
    key: "oci-supply",
    title: "OCI digests, image scanning and SBOMs",
    minutes: 46,
    summary:
      "Tie build, scanning and provenance evidence to the artifact that will run.",
    objectives: [
      "Distinguish tags, digests, SBOMs and signed provenance",
      "Verify platform coverage and exception expiry",
    ],
    notes: `
~~~text
commit -> image digest -> SBOM and scan -> signed evidence -> deployment admission
~~~

A commit-SHA tag helps operators correlate changes. Deploy by digest. An SBOM inventories components. A vulnerability scan compares an artifact against current advisories. Provenance describes its origin. Verify the signer identity and expected repository policy. For a multi-platform index record which platform manifests were scanned.

~~~bash
set -Eeuo pipefail
test -n "$IMAGE_REF"
syft "$IMAGE_REF" -o spdx-json=sbom.spdx.json
trivy image --exit-code 1 --severity HIGH,CRITICAL "$IMAGE_REF"
~~~

Set IMAGE_REF to an approved registry reference ending in its digest. Pin verification tooling and set advisory freshness expectations. Keep exceptions scoped, owned and expiring, and rescan shipped digests against new disclosures.

**Interview.** A scan passed, but production runs different bytes. **Strong answer.** Trace registry and running digests plus platform coverage. **Weak answer.** Compare mutable tags only.
`,
    quiz: [
      [
        "What binds a workload to immutable image content?",
        "A digest.",
        ["latest.", "A branch name.", "A repository description."],
        "A digest identifies immutable OCI content.",
      ],
      [
        "What does an SBOM contain?",
        "A component inventory.",
        [
          "A token permission grant.",
          "A production workload UID.",
          "A canary routing split.",
        ],
        "An SBOM records components while a scan evaluates advisories.",
      ],
      [
        "What needs checking for a multi-platform build?",
        "Evidence coverage of deployed platform manifests.",
        [
          "Only the image tag length.",
          "Only the build machine size.",
          "Only one image label.",
        ],
        "Manifest index and platform-specific evidence must align.",
      ],
      [
        "How should a release exception be recorded?",
        "With a named scope, owner and expiry.",
        [
          "As a permanent global bypass.",
          "Under an unrelated Git branch.",
          "Only in a chat message.",
        ],
        "An expiring exception preserves reviewability and accountability.",
      ],
      [
        "Why rescan a digest later?",
        "Advisories can change independently of image bytes.",
        [
          "Registry digests change each day.",
          "A scan changes RBAC.",
          "A deployment creates new image layers.",
        ],
        "New advisory information can alter an existing artifact's risk.",
      ],
    ],
  }),
];
