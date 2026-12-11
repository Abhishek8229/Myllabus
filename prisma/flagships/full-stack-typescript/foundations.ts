import { lesson } from "./material.ts";

export const foundations = [
  lesson(
    "http",
    "HTTP, HTTPS and the request lifecycle",
    50,
    "Trace a browser navigation from DNS and TLS to HTTP semantics, browser caching and a typed response boundary.",
    [
      "Trace a navigation in DevTools",
      "Set cache policy for public and private representations",
    ],
    `Browser → DNS → TLS → origin or CDN → HTTP response → browser. DNS resolves names and TLS authenticates the server and encrypts the connection. HTTP still defines methods, headers, authority and response semantics. HTTP/2 multiplexes over TCP whereas HTTP/3 uses QUIC. Multiplexing reduces connection pressure but does not eliminate bandwidth or server contention.

Use GET for safe reads and PUT for idempotent replacement. A retried POST can duplicate side effects unless the application establishes an idempotency contract. A 401 asks for authentication, a 403 denies an authenticated principal, and a 404 can deliberately hide the existence of private objects. Cache a public representation with an explicit freshness policy. Mark sensitive authenticated responses private or no-store as appropriate. An ETag validates freshness and a 304 has no representation body. CORS determines browser cross-origin access to a response, while server-side authorization determines whether to return it.`,
    `\`\`\`ts
export function workspaceResponse(name: string, isPublic: boolean): Response {
  return Response.json(
    { name },
    { headers: { "Cache-Control": isPublic ? "public, max-age=60" : "private, no-store" } },
  );
}
\`\`\``,
    "Run this in a Node.js TypeScript module and inspect both responses. In DevTools, record an HTTPS navigation twice with cache enabled and identify connection reuse, transferred bytes and any conditional request. Use a local authenticated request to verify the private response has no-store. Do not log cookies while recording network evidence.",
    "Draw where TLS ends at the edge and begins again for the origin. Explain how you would debug high time to first byte and distinguish an application error from a transport failure. Give an example of a retry that is HTTP-idempotent but still produces logs on both calls.",
    [
      [
        "A conditional GET returns 304. Where does the browser get the body?",
        "Its stored representation",
        ["The 304 response body", "A second TLS handshake", "The DNS cache"],
        "A 304 has no representation body, so the client reuses the stored representation.",
      ],
      [
        "Which response policy fits a personalized workspace snapshot?",
        "private, no-store",
        [
          "public, max-age=60",
          "public, immutable",
          "stale-while-revalidate only",
        ],
        "A personalized snapshot must not enter a shared cache, and no-store also prevents HTTP caches from storing it.",
      ],
      [
        "Which property makes repeating an identical PUT generally safe for the resource state?",
        "Idempotence",
        ["Confidentiality", "CORS", "Multiplexing"],
        "HTTP idempotence describes the intended effect of repeated identical requests.",
      ],
      [
        "What does CORS decide for cross-origin Fetch?",
        "Whether browser code can access the response under the browser policy",
        [
          "Whether the server trusts a user role",
          "Whether the network delivers the request",
          "Whether the browser stores cookies on disk",
        ],
        "CORS is a browser access policy and cannot replace server authorization.",
      ],
      [
        "Which stage authenticates the server via its certificate?",
        "TLS",
        [
          "DNS resolution",
          "HTTP content negotiation",
          "The browser layout pass",
        ],
        "TLS authenticates the server certificate and protects traffic in transit.",
      ],
    ],
  ),
  lesson(
    "browser-rendering",
    "Browser rendering and performance budgets",
    55,
    "Follow HTML and CSS through layout, paint and compositing, then instrument a small TypeScript UI.",
    [
      "Explain critical rendering stages",
      "Identify causes of LCP, INP and CLS regressions",
    ],
    `HTML → DOM and CSS → CSSOM → style calculation → layout → paint → compositing. Main-thread JavaScript can delay style, pixel updates and interaction processing. A large hero image may be the LCP element. INP reflects interaction responsiveness across the visit, including input delay, handler work and presentation delay. CLS measures unexpected layout instability. Reserve image dimensions, avoid font-driven movement, and move expensive work out of input handlers. A lab trace explains a bottleneck while field data establishes how often users experience it.

Inspect a trace before reaching for storage, memoization or a bundler upgrade. Hydration attaches React behavior after HTML exists; server content can be visible long before the client can respond. This lesson focuses on the browser pipeline. The React module diagnoses markup divergence separately.`,
    `\`\`\`ts
export function observePaint(report: (label: string, atMs: number) => void) {
  if (!PerformanceObserver.supportedEntryTypes.includes("largest-contentful-paint")) {
    return () => undefined;
  }
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) report(entry.name || entry.entryType, entry.startTime);
  });
  observer.observe({ type: "largest-contentful-paint", buffered: true });
  return () => observer.disconnect();
}
\`\`\``,
    "Call observePaint from a browser module with console.log as the callback. Compare throttled traces before and after specifying an image's intrinsic size and reducing an expensive click handler. Use the observer to explore candidate timings. For production metrics use a lifecycle-aware Web Vitals implementation and send an appropriately sampled measurement. Unsubscribe when the instrumentation owner ends.",
    "Explain why a page can have good LCP and poor INP. Present a hypothesis, identify visible evidence in a trace, then define a before/after expectation and a field segment such as mobile users on slow networks.",
    [
      [
        "A page paints quickly but clicks lag. Which metric is closest?",
        "INP",
        ["LCP", "CLS", "DNS lookup duration"],
        "INP tracks input, handler and presentation delays for interactions.",
      ],
      [
        "Which change addresses image-driven CLS?",
        "Reserve the intrinsic aspect ratio",
        [
          "Add more client state",
          "Retry image decoding",
          "Remove the document language",
        ],
        "Space reserved for an image avoids displacement when the resource arrives.",
      ],
      [
        "Why collect both lab traces and field metrics?",
        "Traces diagnose causes while field metrics show real exposure",
        [
          "Traces alone cover all devices",
          "Field data identifies every call stack",
          "Field and lab measurements are identical",
        ],
        "A controlled trace isolates an issue and field metrics describe real visits.",
      ],
      [
        "What follows CSS style calculation in the simplified pipeline?",
        "Layout",
        ["DNS resolution", "Hydration", "Promise parsing"],
        "Layout computes geometry after styles are resolved.",
      ],
      [
        "What does buffered observation enable?",
        "Receiving eligible entries recorded before registration",
        [
          "Running the callback in a worker",
          "Observing disabled metrics",
          "Persisting measurements across reloads",
        ],
        "Buffered observation can receive entries already recorded for that entry type.",
      ],
    ],
  ),
  lesson(
    "responsive-ui",
    "Semantic HTML and responsive Tailwind CSS v4",
    70,
    "Build an accessible workspace shell with semantic landmarks, responsive grid and a CSS-first Tailwind theme.",
    [
      "Choose native elements for interactions",
      "Design reusable responsive tokens and test keyboard behavior",
    ],
    `Start with a root layout declaring lang=en and a main landmark per page. Headings express content structure. Links navigate and buttons act. Use a label for every form input; placeholder text disappears and is not a substitute. Build mobile-first with grid and flex, min-width constraints, responsive variants and visible focus. Put the Tailwind import in the app's global CSS, use the Tailwind PostCSS integration, and define tokens under the v4 theme directive. Use full class names in a variant map so source detection can see them.

Styles can collapse at 200% zoom long before they fail at a nominal phone viewport. Use content-driven breakpoints, avoid clipping interaction targets and honor reduced motion. Contrast, focus and semantic roles must survive dark mode.`,
    `\`\`\`tsx
type WorkspaceProps = { title: string; projects: readonly string[] };

export function Workspace({ title, projects }: WorkspaceProps) {
  return <main className="mx-auto max-w-5xl px-4 py-8">
    <h1 className="text-2xl font-semibold">{title}</h1>
    <ul className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
      {projects.map((name) => <li key={name} className="min-w-0 break-words rounded border p-4">{name}</li>)}
    </ul>
  </main>;
}
\`\`\``,
    "Mount Workspace in an App Router page with two unique project names and one long unbroken title. Run the app at 320 CSS pixels, 200% zoom and desktop widths. Add a labeled action, test Tab order and check focus rings against the background. Use the course's Next.js 16 baseline for your project and follow the video's responsive layout chapters.",
    "Explain why semantic markup reduces UI state you would otherwise have to implement. Compare container queries for reusable cards with viewport breakpoints for the global shell. Demonstrate a user action with a keyboard.",
    [
      [
        "Which element fits navigation to a project detail page?",
        "A link",
        [
          "A div with onClick",
          "A text input",
          "A button with an empty click handler",
        ],
        "Use an anchor or Next Link for navigation so browser navigation semantics are preserved.",
      ],
      [
        "How should a compile-time Tailwind variant be represented?",
        "A map of complete class names",
        [
          "A string assembled from arbitrary pieces",
          "A remote expression built after deployment",
          "An inline class generated from user input",
        ],
        "Tailwind source detection can recognize complete class names in source files.",
      ],
      [
        "Where do CSS-first Tailwind theme tokens belong?",
        "The global CSS theme directive",
        ["The browser local storage", "A React effect", "A database migration"],
        "Tailwind v4 supports CSS-first theme configuration.",
      ],
      [
        "Why test at 200% zoom?",
        "Content and control geometry can reflow or clip",
        [
          "It disables CSS variables",
          "It bypasses accessibility roles",
          "It forces keyboard events to stop",
        ],
        "Zoom exposes overflow and control clipping missed by desktop viewport checks.",
      ],
      [
        "What gives a visible and accessible name to a text input?",
        "A connected label",
        ["Placeholder text only", "Its CSS class", "An unlabeled icon"],
        "A connected label names the control and remains visible when the input has content.",
      ],
    ],
  ),
  lesson(
    "async-typescript",
    "ESNext modules, promises and the event loop",
    60,
    "Predict asynchronous execution and coordinate cancellable I/O in a strict TypeScript module.",
    [
      "Distinguish tasks and microtasks",
      "Handle parallel requests with explicit failure behavior",
    ],
    `Each JavaScript job runs until completion. A promise reaction is a microtask and usually runs before the next timer task once the current stack unwinds. Browsers schedule rendering between work, and Node uses its own event-loop phases and queues. Avoid relying on the order of timers versus I/O callbacks across contexts. await suspends the function, not the whole process. CPU work in a promise still blocks a JavaScript thread.

Start independent reads concurrently when the upstream permits it. Promise.all fails on the first rejection but does not cancel siblings; use a shared signal or individually handle cancellation. Promise.allSettled works for dashboard sections with independent validity. TypeScript types model result shapes, not scheduling. ESM import type removes type-only imports from emitted runtime code.`,
    `\`\`\`ts
export async function parallelRead<T, U>(
  first: (signal: AbortSignal) => Promise<T>,
  second: (signal: AbortSignal) => Promise<U>,
): Promise<[T, U]> {
  const controller = new AbortController();
  const timeout = AbortSignal.timeout(2_000);
  const signal = AbortSignal.any([controller.signal, timeout]);
  try {
    return await Promise.all([first(signal), second(signal)]);
  } catch (error) {
    controller.abort();
    throw error;
  }
}
\`\`\``,
    "Run with two in-memory asynchronous functions, then make one fail and have the other listen for abort. Add console markers before a timer, inside a promise callback and after a synchronous statement. Explain the order. A timeout only cancels operations that honor the signal.",
    "Compare cancellation, deadline and retry. A deadline sets a bound, cancellation asks unfinished work to stop, and retry consumes some of the remaining budget. Explain why a worker thread suits CPU-heavy transformations and why database I/O usually does not need one.",
    [
      [
        "What typically runs first after the current browser stack?",
        "A queued Promise reaction before the next timer",
        [
          "The next timer before Promise reactions",
          "A fresh DNS lookup",
          "The oldest CSS paint only",
        ],
        "The browser drains microtasks before moving to the next task.",
      ],
      [
        "Does Promise.all cancel remaining operations on rejection?",
        "No, cancellation needs explicit cooperation",
        ["Yes, always", "Only when generics are specified", "Only in Node"],
        "Promise.all rejecting does not cancel already started operations.",
      ],
      [
        "What does await suspend?",
        "The current async function",
        [
          "The entire runtime",
          "Every stream on the origin",
          "The networking process",
        ],
        "Await lets the runtime continue other work while the async function is suspended.",
      ],
      [
        "What is suitable for independent dashboard sections?",
        "Promise.allSettled with per-section handling",
        [
          "Unbounded sequential retries",
          "Synchronous CPU work",
          "Blocking the event loop",
        ],
        "Independent operations can report individual successes and failures through Promise.allSettled.",
      ],
      [
        "What does import type contribute at runtime?",
        "No runtime import for that binding",
        [
          "A guarantee that network data is valid",
          "A synchronous module barrier",
          "A Promise scheduler",
        ],
        "Type-only imports are erased when TypeScript becomes runtime JavaScript.",
      ],
    ],
  ),
  lesson(
    "strict-typescript",
    "Strict TypeScript, constrained generics and domain types",
    75,
    "Configure strict checks and model nullable results, indexed access and generic reusable APIs.",
    [
      "Use generic constraints to retain inference",
      "Distinguish structural types from validated data",
    ],
    "Run TypeScript with strict, noUncheckedIndexedAccess, exactOptionalPropertyTypes and noEmit. Keep a tsconfig in the repository and run the checker in CI. Strict checks improve reasoning about code you control. External JSON, form fields and environment variables still require runtime validation. Prefer unknown over any at a trust boundary. A generic constraint preserves relations between argument and result; use a union when cases genuinely differ. An array can be empty even when every element has a known type. Structural typing also means unrelated identifiers with the same shape can be confused; keep parameter names specific and introduce branded IDs only where domain boundaries benefit.",
    `\`\`\`ts
export function pluck<T, K extends keyof T>(items: readonly T[], field: K): T[K][] {
  return items.map((item) => item[field]);
}

type Project = { id: string; seats?: number };
const rows: Project[] = [{ id: "p1", seats: 5 }, { id: "p2" }];
const firstSeatCount = pluck(rows, "seats")[0];
export const displaySeats = firstSeatCount?.toFixed(0) ?? "Unknown";
\`\`\``,
    "Run pluck against id and seats. Ask the checker to reject a bogus key and to require an undefined check for the first array element. Inspect the distinction between omitting seats and explicitly passing undefined. Use a default only when the business meaning of missing data is clear.",
    "Explain how TypeScript models the relationship between K and T. Compare this generic to overloads that have only a few real branches. Show an instance where an optional property and a nullable property express different product states.",
    [
      [
        "Which constraint keeps the field within keys of T?",
        "K extends keyof T",
        ["T extends K", "K extends string alone", "T equals unknown"],
        "K extends keyof T constrains a field while preserving inference.",
      ],
      [
        "Which check makes unchecked array reads include undefined?",
        "noUncheckedIndexedAccess",
        ["noEmit", "skipLibCheck", "isolatedModules"],
        "noUncheckedIndexedAccess includes undefined for an index that may be missing.",
      ],
      [
        "What is safe for ingress JSON before validation?",
        "unknown",
        [
          "A type assertion to Project",
          "any with strict enabled",
          "A generic return with no parsing",
        ],
        "Unknown requires narrowing before untrusted data is used.",
      ],
      [
        "What changes when exactOptionalPropertyTypes is enabled?",
        "An omitted optional property differs from explicitly assigning undefined unless permitted",
        [
          "Every property becomes nullable",
          "Generics stop inferring arrays",
          "Optional properties become required",
        ],
        "Exact optional properties preserve the difference between omission and an assigned undefined.",
      ],
      [
        "Why choose a generic for pluck?",
        "The return type depends on the selected key",
        [
          "It validates every value at runtime",
          "It caches property lookups",
          "It prevents empty arrays",
        ],
        "A generic captures the argument-to-result relationship.",
      ],
    ],
  ),
  lesson(
    "narrowing",
    "Discriminated unions and exhaustive state transitions",
    55,
    "Use the TypeScript Playground to model a UI state machine and prove invalid branches are excluded.",
    [
      "Narrow unions using a discriminant",
      "Enforce exhaustive matching and handle unknown inputs",
    ],
    "Represent UI as idle, loading, ready or failed. A discriminant ties data to the states that can carry it. Boolean flag combinations admit impossible states such as pending and complete with an unrelated error. Exhaustiveness with never tells the compiler that adding a case requires updating consumers. For untrusted input, first validate the discriminant and payload. Compile-time exhaustiveness cannot validate a third-party response or a future deployment's event.",
    `\`\`\`ts
type Load = { kind: "idle" } | { kind: "loading" }
  | { kind: "ready"; count: number } | { kind: "failed"; reason: string };

export function label(load: Load): string {
  switch (load.kind) {
    case "idle": return "Ready to load";
    case "loading": return "Loading";
    case "ready": return load.count + " projects";
    case "failed": return load.reason;
    default: {
      const unreachable: never = load;
      return unreachable;
    }
  }
}
\`\`\``,
    "Paste the snippet into the Playground in strict mode. Add a cancelled state and follow the error to the missing branch. Try expressing count on failed and observe the compiler. Sketch runtime validation for the same union and reject a ready value with a string count.",
    "When is a finite state machine preferable to an enum and independent payload? Explain how to roll out a new event version to older consumers while preserving the intent of exhaustive internal handling.",
    [
      [
        "Which field supports reliable narrowing here?",
        "kind",
        ["count", "The array index", "The constructor name"],
        "A stable literal discriminant lets TypeScript narrow each member.",
      ],
      [
        "What causes the never assignment to fail?",
        "Adding an unhandled union member",
        [
          "Renaming the generic parameter",
          "Adding an unrelated function",
          "Importing a type",
        ],
        "Exhaustiveness fails when a new case can reach the default branch.",
      ],
      [
        "What must happen before using an external object as Load?",
        "Runtime validation",
        ["Annotating it as Load", "Turning on noEmit", "Using a debugger"],
        "External objects need runtime validation because annotations are erased.",
      ],
      [
        "Why avoid three independent boolean state flags?",
        "They permit conflicting and impossible combinations",
        [
          "They cannot be serialized",
          "They always require classes",
          "They make async operations synchronous",
        ],
        "A union excludes incompatible combinations and associates fields with valid states.",
      ],
      [
        "Which is an example of a valuable contract test?",
        "A ready payload with a string count is rejected",
        [
          "An invalid event creates a React state anyway",
          "A timer runs before every microtask",
          "The count is silently converted for every input",
        ],
        "Contract tests should verify that malformed payloads are rejected at ingress.",
      ],
    ],
  ),
];
