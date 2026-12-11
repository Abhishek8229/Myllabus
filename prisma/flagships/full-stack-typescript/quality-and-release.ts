import { lesson } from "./material.ts";

export const qualityAndRelease = [
  lesson(
    "vitest",
    "Vitest unit, component and database integration tests",
    75,
    "Build a test suite that distinguishes deterministic logic, user-visible behavior and persistence guarantees.",
    [
      "Write strict TypeScript unit and component tests",
      "Test policy and transaction behavior against real PostgreSQL",
    ],
    "Unit → pure policy and parsers. Component → form behavior through accessible roles. Integration → real migration, PostgreSQL constraints and transaction isolation. Stub external dependencies at owned boundaries and run database cases against a disposable migrated database with the same runtime role. Avoid tests tied to hook internals or random delays; use explicit hooks, injected clocks and state predicates. Check rollback, isolation and duplicate races with separate connections. A test that only mocks SQL can prove service branching but cannot show that a constraint or policy holds.",
    `\`\`\`ts
import { expect, test } from "vitest";
import { parseProject } from "./parse-project";

test("the server rejects client-owned fields", () => {
  expect(parseProject({ title: "Renewal", ownerId: "different-user" }))
    .toEqual({ ok: false, code: "INVALID_PROJECT" });
});

test("default visibility is explicit in the parsed result", () => {
  expect(parseProject({ title: "  Renewal  " })).toEqual({
    ok: true, value: { title: "Renewal", visibility: "team" },
  });
});
\`\`\``,
    "Save the Zod lab as parse-project.ts and run the tests with Vitest. Add one component test using the form's visible label and status. Create an integration suite with two database clients, known fixtures and a barrier controlling the concurrent write. Record that one update commits and one conflicts, and verify rollback by reading the data after the command exits.",
    "Explain why PostgreSQL RLS belongs in integration tests and why full-browser tests are a poor replacement for exhaustive pure-policy checks. Describe how you'd find a flaky test that passes locally.",
    [
      [
        "Which test verifies RLS is actually applied?",
        "An integration test on real PostgreSQL using the app role",
        [
          "A mock of the query result",
          "A CSS screenshot",
          "A schema type assertion only",
        ],
        "RLS runs in PostgreSQL and should be verified using the deployment role.",
      ],
      [
        "How do you reproduce an intended race?",
        "Coordinate separate transactions with an explicit barrier",
        [
          "Add arbitrary sleeps",
          "Assume tests always run in order",
          "Run only one client",
        ],
        "Explicit coordination yields a repeatable concurrency scenario.",
      ],
      [
        "What should a form test prefer?",
        "Queries by visible label and status",
        [
          "Internal hook positions",
          "CSS class text only",
          "A private renderer field",
        ],
        "Accessible queries measure the experience people use.",
      ],
      [
        "What can test the Zod parser cheaply?",
        "A pure unit test with boundary inputs",
        [
          "A production payment",
          "A deployed monitoring collector",
          "A four-browser matrix",
        ],
        "Parser decisions can run quickly and deterministically without infrastructure.",
      ],
      [
        "What should rollback coverage assert?",
        "The durable state after failure",
        [
          "Only that an exception was thrown",
          "Browser viewport width",
          "The random transaction ID",
        ],
        "A rollback test checks that failed effects were never committed.",
      ],
    ],
  ),
  lesson(
    "playwright",
    "Playwright end-to-end tests and release gates",
    85,
    "Verify sign-in, workspace editing, keyboard flow and tenant isolation in real browser contexts.",
    [
      "Use resilient locators and isolated auth state",
      "Collect traces and gate release on user-visible paths",
    ],
    "Test the production-like web server with isolated browser contexts and independent seeded data. Authenticate using reusable test-only storage state which stays out of source control. Use getByRole and getByLabel, wait for expected UI state and capture traces on failure. Mix positive browser flows with API denial tests so absence of a button does not stand in for authorization. Test owner, viewer and another tenant separately. A retry can capture diagnostics, but a flaky pass still warrants investigation.",
    `\`\`\`ts
import { expect, test } from "@playwright/test";

test("anonymous visitors are routed to sign-in", async ({ page }) => {
  await page.goto("/workspaces/studio");
  await expect(page).toHaveURL(/\\/sign-in(?:\\?|$)/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});
\`\`\``,
    "Set baseURL in Playwright config and seed a known studio workspace. Implement the example redirect and assert a signed-out browser sees no private content. Add an owner rename, a viewer denial and a second-tenant denial with separate storage state files. Run keyboard-only paths and capture a trace with a deliberately failing assertion, then restore the passing test.",
    "Describe where to put deterministic policy tests versus browser smoke coverage. Explain how you would distinguish slow transitions, missing waits and genuine application race conditions using a trace.",
    [
      [
        "What does a role-based locator represent?",
        "A user-visible semantic contract",
        ["A database column", "An exact stylesheet rule", "A build cache key"],
        "Accessible role queries follow the interface's semantics.",
      ],
      [
        "How should two tenants be tested in a browser?",
        "With independent browser contexts and auth state",
        [
          "With one unscoped session cookie",
          "With different screen sizes only",
          "By mocking all data to one tenant",
        ],
        "Independent browser state avoids accidentally sharing authentication.",
      ],
      [
        "What should be waited on?",
        "An observable app state using expectations",
        [
          "A fixed five-second delay",
          "A random timer",
          "An unrelated resource load",
        ],
        "Playwright's state-based expectations remove unnecessary timing assumptions.",
      ],
      [
        "Can a hidden edit button prove authorization?",
        "No, test endpoint denial too",
        [
          "Yes, it guarantees server scope",
          "Yes, with TypeScript",
          "Only if the button was disabled",
        ],
        "Backend authorization must hold independently of UI state.",
      ],
      [
        "What is a good artifact for an E2E failure?",
        "A Playwright trace",
        [
          "A production token",
          "Only the viewport dimensions",
          "A database dump with secrets",
        ],
        "Traces capture browser actions and evidence to diagnose the failure.",
      ],
    ],
  ),
  lesson(
    "otel",
    "OpenTelemetry traces, metrics and production diagnosis",
    70,
    "Instrument the Next.js process and the worker, then diagnose a slow request without leaking sensitive data.",
    [
      "Correlate HTTP, database and queue work",
      "Choose useful metrics with bounded cardinality",
    ],
    "Next.js instrumentation → OTLP collector → observable service signals. Traces show the time and dependencies of one request, metrics show aggregate latency and errors, and structured logs carry selective contextual facts. Propagate trace context through job creation and processing, using links when asynchronous work should be correlated without extending a request span. Use bounded labels such as route template and outcome. Keep raw queries, access tokens, email and tenant IDs out of metric labels and public traces. Measure the user-facing SLO and queue lag before alerting on each worker exception.",
    `\`\`\`ts
import { registerOTel } from "@vercel/otel";

export function register() {
  registerOTel({ serviceName: "studio-web" });
}
\`\`\``,
    "Place the example in instrumentation.ts and connect a local collector with environment configuration. Use a separate service name for the worker. Measure one route across a slow database operation and a subsequent async job, and confirm context is correlated with the expected policy. Simulate exporter unavailability, ensure the app stays responsive and verify queue-age and error alerts in staging. Sanitize events before export.",
    "A trace shows the handler at 90 ms but the user sees 1.5 seconds. Explain what the trace covers, what client or boundary evidence is missing and which additional span or metric would separate the possibilities.",
    [
      [
        "What is a good metric dimension?",
        "A bounded route template",
        [
          "The raw path for every tenant",
          "An access token",
          "A unique request ID on each metric series",
        ],
        "Route templates keep cardinality controlled.",
      ],
      [
        "What shows latency distribution over many requests?",
        "A metric histogram",
        ["One log line", "A single trace only", "A stored cookie"],
        "Histograms aggregate observations into a latency distribution.",
      ],
      [
        "What helps correlate background work?",
        "Propagated trace context or a span link",
        [
          "Republishing a session secret",
          "A raw SQL query in every label",
          "A static page title",
        ],
        "Context propagation or links correlate work across asynchronous boundaries.",
      ],
      [
        "What should never be logged in full?",
        "Secret tokens and sensitive request data",
        ["A redacted route template", "A bounded status code", "A duration"],
        "Sensitive data must be removed from exported telemetry.",
      ],
      [
        "Which observation reflects queue health?",
        "Oldest waiting job age",
        [
          "Number of rendered CSS classes",
          "Number of directory entries",
          "Last hostname alphabetically",
        ],
        "Queue age measures how long pending work waits for service.",
      ],
    ],
  ),
  lesson(
    "docker-ci",
    "Docker multi-stage builds, CI/CD and rollback",
    90,
    "Package a standalone Next.js web service and separate worker, then release and roll back by image digest.",
    [
      "Trace build layers and runtime files",
      "Gate migration and rollout with checks and smoke tests",
    ],
    "Install from the lockfile → build and test → copy standalone runtime into a smaller non-root image → publish digest → migrate → deploy → smoke test. Build separately from runtime to keep compilers and development packages outside the runtime image. Next.js standalone needs its traced server artifacts and any public and static assets copied to their expected paths. Run the worker as a separate process with graceful shutdown. Use platform-injected secrets, readiness checks and limits. Promote the same tested digest between environments. Rolling deploys require compatible database changes; rollback the application image while preserving database compatibility.",
    `\`\`\`ts
import type { NextConfig } from "next";

const config: NextConfig = { output: "standalone" };
export default config;
\`\`\``,
    "Build with a maintained Node LTS image and a frozen package lockfile. Copy the standalone tree, public assets when present and the static tree into the runtime stage. Launch its server as a non-root user bound to 0.0.0.0. Check liveness independent of downstreams and readiness with short PostgreSQL and Redis checks. In CI gate on typecheck, lint, unit, integration and E2E. Run reviewed migrations in a dedicated job, smoke-test auth, assets and a worker job, then rehearse rollback to the prior digest.",
    "Compare readiness and liveness failures during a database outage. Describe how to drain active requests and jobs during a rolling deploy and when a forward fix is safer than reverting a release.",
    [
      [
        "What should be promoted between environments?",
        "The tested immutable image digest",
        [
          "A new unpinned build each time",
          "A developer's local cache",
          "A temporary session file",
        ],
        "Promoting the same digest preserves the artifact that passed checks.",
      ],
      [
        "Where should runtime secrets be placed?",
        "In runtime secret injection",
        ["In an image layer", "In public client config", "In source control"],
        "Runtime injection avoids shipping credentials inside published artifacts.",
      ],
      [
        "What should readiness decide?",
        "Whether this instance is ready to receive traffic",
        [
          "Whether source files are formatted",
          "Whether every user is logged in",
          "Whether access logs should be printed",
        ],
        "Readiness gates traffic based on current service suitability.",
      ],
      [
        "How should schema changes support rollback?",
        "Remain compatible with older and newer binaries during overlap",
        [
          "Require both versions to start at exactly the same instant",
          "Drop old columns before first deploy",
          "Give each replica its own schema migration",
        ],
        "Compatible expansion makes rolling deploy and image rollback possible.",
      ],
      [
        "Which process should consume background jobs in this setup?",
        "A separately managed worker",
        ["Browser JavaScript", "The image build", "Git hooks"],
        "A worker lifecycle can scale and drain independently of web requests.",
      ],
    ],
  ),
];
