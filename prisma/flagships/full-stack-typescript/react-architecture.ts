import { lesson } from "./material.ts";

export const reactArchitecture = [
  lesson(
    "typed-components",
    "Typed React components, identity and composition",
    100,
    "Build reusable React 19 components around narrow props, stable keys and intentional ownership.",
    [
      "Compose a typed shell with slots",
      "Explain how component identity preserves or resets state",
    ],
    "Page → layout slot → pure list → interactive leaf. A component accepts inputs and describes UI. Model what it needs instead of passing a database row. Use ReactNode for renderable slots, narrow domain DTOs for data and native button props when extending a button. Keep lists keyed by persistent identity. Keying by index makes state follow a position when a row moves. A different key deliberately remounts a subtree. Avoid declaring a component inside another render since the type changes on each render.",
    `\`\`\`tsx
import type { ReactNode } from "react";

type Project = { id: string; title: string };
export function ProjectList({ projects, actions }: {
  projects: readonly Project[];
  actions?: ReactNode;
}) {
  return <section aria-labelledby="projects">
    <h2 id="projects">Projects</h2>
    {actions}
    <ul>{projects.map(({ id, title }) => <li key={id}>{title}</li>)}</ul>
  </section>;
}
\`\`\``,
    "Watch the chapters on typing React props and reusable components. Mount ProjectList with three projects and a separate button. Add an editable row, reorder, and demonstrate that draft state follows the project ID. Test the list with a semantic role query. Do not spread internal fields into HTML attributes.",
    "Distinguish controlled and uncontrolled inputs. Explain how to design a compound component with a slot, and when a render prop crosses a boundary that needs serializable client props.",
    [
      [
        "Which list key survives reorder?",
        "The persisted project ID",
        [
          "The array index",
          "A random value per render",
          "The translated display position",
        ],
        "React uses stable keys to connect a list item across renders.",
      ],
      [
        "What does a changed key intentionally do?",
        "Remount that subtree",
        [
          "Rewrite its existing state",
          "Move rendering to a worker",
          "Disable HTTP caching",
        ],
        "Changing identity causes React to mount new state for the subtree.",
      ],
      [
        "Why use a narrow Project DTO?",
        "It exposes just the data required by the view",
        [
          "It automatically authorizes the query",
          "It dynamically validates the database",
          "It eliminates the need for a key",
        ],
        "A UI DTO avoids coupling display to storage fields and reduces accidental exposure.",
      ],
      [
        "What type fits an optional renderable slot?",
        "ReactNode",
        ["Promise only", "CSSStyleDeclaration", "A database model type"],
        "ReactNode represents renderable React children.",
      ],
      [
        "Why avoid declaring component types inside render?",
        "A new type can reset subtree state",
        [
          "It makes all props optional",
          "It disables events forever",
          "It prevents static HTML",
        ],
        "A new component type changes identity between renders.",
      ],
    ],
  ),
  lesson(
    "hooks-state",
    "Hooks, reducer state, context and effect lifetimes",
    55,
    "Choose local, lifted, context or URL state and synchronize genuinely external resources with effects.",
    [
      "Model UI transitions with a typed reducer",
      "Separate derived rendering from external synchronization",
    ],
    "Use local state for transient UI such as an open menu, lift it to the common owner when siblings coordinate, use the URL for shareable navigation and scope Context for stable cross-tree dependencies. Context updates can re-render consumers when its value changes. Use a reducer for related transitions and keep the reducer pure. Derive display data during render. An effect manages a subscription, an imperative browser API or another external resource. Pair setup and cleanup, account for development Strict Mode rehearsals, and avoid copying props into state unless a separate draft is intended.",
    `\`\`\`ts
import { useReducer } from "react";

type Filter = { query: string; onlyOpen: boolean };
type Action = { type: "query"; value: string } | { type: "toggle" };
const initial: Filter = { query: "", onlyOpen: false };

function reduce(state: Filter, action: Action): Filter {
  switch (action.type) {
    case "query": return { ...state, query: action.value };
    case "toggle": return { ...state, onlyOpen: !state.onlyOpen };
  }
}

export function useFilter() {
  return useReducer(reduce, initial);
}
\`\`\``,
    "Add a controlled search field, apply the filter directly in render and build a context provider only if unrelated descendants need these controls. Add a storage-event subscription in an effect. Count registrations and removals when mounting and unmounting under Strict Mode.",
    "Compare URL state, reducer state and a server-state cache. Explain why an effect that sets a value derived from current props costs an extra render, and how a functional update avoids closing over a previous render's stale value.",
    [
      [
        "Where should a shareable search term live?",
        "In the URL",
        ["In a ref only", "In a timer", "In a concurrent database lock"],
        "URL state can be shared, bookmarked and restored on navigation.",
      ],
      [
        "Which responsibility fits an effect?",
        "Subscribe and unsubscribe to a browser API",
        [
          "Compute filtered rows from props",
          "Mutate a reducer argument",
          "Generate display labels",
        ],
        "Effects synchronize external systems and clean up their subscriptions.",
      ],
      [
        "How should the reducer handle an update?",
        "Return a fresh value without I/O",
        [
          "Make a server request inline",
          "Mutate state in place",
          "Trigger an unrelated action",
        ],
        "Reducers must be pure so repeated execution has predictable results.",
      ],
      [
        "Why split rapidly changing from stable context?",
        "To limit updates to relevant consumers",
        [
          "To bypass type checking",
          "To hide state from server",
          "To turn context into a message queue",
        ],
        "Context consumers can re-render when the provider value changes.",
      ],
      [
        "What does Strict Mode rehearse in development?",
        "Additional setup and cleanup of effects",
        [
          "A production load test",
          "Automatic retry of all failed effects",
          "Server cache invalidation",
        ],
        "Development Strict Mode helps reveal missing effect cleanup.",
      ],
    ],
  ),
  lesson(
    "react-compiler",
    "React Compiler and measured performance",
    55,
    "Enable automatic memoization for pure components and identify performance work it cannot do.",
    [
      "Use the Next.js React Compiler integration",
      "Measure render costs with React Profiler before changing code",
    ],
    "React Compiler reasons about React components and hooks at build time and can reuse calculations and JSX. It depends on pure rendering and the Rules of React. Enable it incrementally, measure a realistic interaction in a comparable build, and review compiler and lint diagnostics. A compiler can skip code it cannot optimize safely. It cannot reduce image transfer, database latency, excessive DOM size or doing all the computation in an event handler. Use virtualization, pagination or a smaller client boundary when those are the bottlenecks. Existing manual memoization should be removed only when semantics and measurements support it.",
    `\`\`\`ts
import type { NextConfig } from "next";

const config: NextConfig = { reactCompiler: true };
export default config;
\`\`\``,
    "Save as next.config.ts and install the compatible babel-plugin-react-compiler dependency. Profile a list while a sibling input updates. Compare render cost with compiler enabled and disabled, using the same data and device. Intentionally replace a pure calculation with a render-time mutation, run React lint and restore purity. Map the reference's compiler concepts to the App Router integration.",
    "Describe automatic memoization versus a manually controlled cache. Give a counterexample where lowering re-render count barely changes INP. Identify which work belongs on the server and which result still must be delivered to the browser.",
    [
      [
        "When does React Compiler analyze code?",
        "During the build",
        [
          "On every network response",
          "When DNS resolves",
          "In a PostgreSQL process",
        ],
        "React Compiler applies build-time transformations.",
      ],
      [
        "What makes a render suitable for automatic memoization?",
        "Following React purity and hook rules",
        [
          "Writing to shared mutable state on every render",
          "Updating the DOM during render",
          "Calling hooks conditionally",
        ],
        "Compiler reasoning relies on the Rules of React and render purity.",
      ],
      [
        "A 3 MB hero image delays LCP. Will compiler memoization fix transfer?",
        "No, optimize the resource and delivery",
        [
          "Yes, it shrinks all images",
          "Yes, if context is enabled",
          "Yes, if Suspense wraps the image",
        ],
        "React memoization targets render work and cannot reduce an image response.",
      ],
      [
        "Which is a sound evaluation?",
        "Compare the same profiled interaction before and after",
        [
          "Count hook names only",
          "Use development logs as a production baseline",
          "Compare two different pages on different devices",
        ],
        "A controlled benchmark isolates the effect of a compiler change.",
      ],
      [
        "What can the compiler do with unsupported code?",
        "Skip unsafe optimization",
        [
          "Guarantee every component is optimized",
          "Remove all hooks",
          "Move database calls to the browser",
        ],
        "The compiler can skip code where optimization would be unsafe.",
      ],
    ],
  ),
  lesson(
    "server-client",
    "React Server and Client Component boundaries",
    60,
    "Keep data and credentials server-side while shipping only interactive leaves to the browser.",
    [
      "Classify server and client module responsibilities",
      "Pass deliberate serializable props across a boundary",
    ],
    "Server Component → DTO in RSC payload → Client Component → browser event. Server Components can load server data directly and never ship their implementation as client JavaScript. Client Components use effects, browser APIs and handlers. They may still produce initial HTML on the server, so browser globals in render can fail. A use client directive marks an entry into the client module graph. Importing a heavy client dependency pulls it into that graph. Pass a Server Component as a rendered slot from a server parent when the client wrapper needs children. Import server-only in database and credential modules so an accidental client import fails the build.",
    `\`\`\`tsx
"use client";
import { useState } from "react";

export function ProjectDisclosure({ name, description }: {
  name: string; description: string;
}) {
  const [open, setOpen] = useState(false);
  return <section>
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{name}</button>
    {open && <p>{description}</p>}
  </section>;
}
\`\`\``,
    "Place the component in project-disclosure.tsx and render it from an async server page using only title and public description. Confirm that private billing data never enters HTML or the RSC response. Move the directive to a parent that imports a large UI library, compare the client bundle, then move it back. Use the external example for the boundary and use Next.js 16 APIs in the lab.",
    "Explain why server rendering and Server Components are independent ideas. Compare RSC data access with a client fetch and identify when client fetch is justified for live data or offline caching.",
    [
      [
        "What does use client establish?",
        "A client module entry point",
        [
          "A ban on initial server HTML",
          "An authentication policy",
          "A server-only module",
        ],
        "The directive marks the boundary of the client module graph.",
      ],
      [
        "Where should a database adapter be imported?",
        "A server-only module",
        [
          "A browser form component",
          "A client hydration script",
          "A CSS import",
        ],
        "Database adapters and secrets belong to server-only code.",
      ],
      [
        "What can cross into the example as ordinary props?",
        "The intended name and description strings",
        ["A database client", "A Node socket", "A closure with credentials"],
        "Send only intentionally serialized data across the boundary.",
      ],
      [
        "Can a Client Component contribute server-rendered initial HTML?",
        "Yes",
        [
          "No, it always starts after browser loading",
          "Only in static export",
          "Only with Redux",
        ],
        "Client Components can produce initial HTML on the server and then hydrate.",
      ],
      [
        "How can a client wrapper show server-rendered children?",
        "A parent Server Component passes rendered children",
        [
          "The wrapper imports the database adapter",
          "The wrapper uses the server private key as state",
          "The browser reruns the Server Component",
        ],
        "Passing server-rendered children as a slot preserves the boundary.",
      ],
    ],
  ),
  lesson(
    "hydration",
    "Diagnosing hydration mismatches",
    50,
    "Use an engineering Q&A as a debugging case and restore deterministic server and client initial markup.",
    [
      "Isolate differences between SSR markup and first client render",
      "Verify repair without suppressing warnings",
    ],
    "Hydration attaches behavior to the initial HTML and expects matching first render output. Time, locale, randomness, browser storage, invalid nesting and browser content modifications can diverge. Reproduce with production server code, a clean browser and controlled time and locale. Inspect the actual response and hydrated DOM. If user locale comes from a browser-only signal, first render a deterministic server representation, then localize in an effect. Prefer passing an explicit locale from the server when you have it. Treat suppression as a narrow escape hatch for an unavoidable difference rather than a global fix.",
    `\`\`\`tsx
"use client";
import { useEffect, useState } from "react";

export function LocalTime({ iso }: { iso: string }) {
  const [text, setText] = useState(iso);
  useEffect(() => {
    setText(new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium", timeStyle: "short",
    }).format(new Date(iso)));
  }, [iso]);
  return <time dateTime={iso}>{text}</time>;
}
\`\`\``,
    "Pass a valid ISO timestamp and load the same production build in two browser time zones. Observe that the first render is deterministic, then verify localization. For a prop changing across navigation, key the boundary by timestamp if preserving prior local display during the transition would be a bug. The link opens the public Stack Exchange answer record. Read its body field for diagnostic ideas and compare them with the root cause in your reproduction.",
    "Use a malformed nested interactive element and a locale mismatch as separate examples. Explain which fault is structural, which is environmental and why a blank screen until mounted is often unnecessarily expensive.",
    [
      [
        "What must match for hydration?",
        "Server markup and the first client render",
        [
          "The final resource timings",
          "Every user's locale forever",
          "All cached API keys",
        ],
        "Matching initial markup is a hydration contract.",
      ],
      [
        "Where can browser-only localization happen safely?",
        "An effect after deterministic initial render",
        [
          "Unconditionally inside the first render",
          "Inside a database migration",
          "In CSS media queries only",
        ],
        "An effect can perform browser-specific updates after hydration.",
      ],
      [
        "What does a clean browser profile help rule out?",
        "Extension changes to the HTML",
        [
          "A wrong server schema",
          "An unbounded SQL sort",
          "A stale provider token",
        ],
        "Browser extensions can alter markup before hydration.",
      ],
      [
        "Should the root layout suppress a recurring mismatch globally?",
        "No, diagnose the divergent render",
        [
          "Yes, it repairs the DOM",
          "Yes, it validates user locale",
          "Yes, it replaces code with static HTML",
        ],
        "Suppression hides a narrow warning and does not fix its cause.",
      ],
      [
        "Which test is relevant to a locale-dependent bug?",
        "Load one production build in two time zones",
        [
          "Test two SQL indexes",
          "Run a POST twice",
          "Read compressed image sizes",
        ],
        "Holding the build constant while changing time zone tests the suspected environmental cause.",
      ],
    ],
  ),
  lesson(
    "optimistic-forms",
    "React 19 Actions, form state and optimistic UX",
    65,
    "Render pending, success and failure paths while keeping the server authoritative for a collaborative mutation.",
    [
      "Use useActionState and useOptimistic in a form",
      "Handle rollback and deduplicate repeated mutations",
    ],
    "Form Action → optimistic display → server authorization and validation → commit → canonical result. useActionState tracks returned state and pending work. useOptimistic layers a prediction over canonical state while an Action runs. Keep the optimistic reducer pure and correlate temporary rows with a mutation ID or replace the list with canonical rows when the write succeeds. Expected validation errors should be serializable. Announce errors in a live region and let a learner retry a recoverable failure. Disable a submit button as feedback, but enforce deduplication at the write boundary.",
    `\`\`\`tsx
"use client";
import { useActionState, useOptimistic } from "react";

type State = { title: string; error: string };
export function RenameForm({ title, save }: {
  title: string;
  save: (title: string) => Promise<State>;
}) {
  const [state, submit, pending] = useActionState(async (previous: State, form: FormData) => {
    const input = form.get("title");
    if (typeof input !== "string" || !input.trim()) {
      return { ...previous, error: "Enter a title" };
    }
    setPreview(input.trim());
    return save(input.trim());
  }, { title, error: "" });
  const [preview, setPreview] = useOptimistic(state.title);
  return <form action={submit}>
    <p aria-live="polite">{preview}</p>
    <label>Title <input name="title" defaultValue={state.title} required /></label>
    <button disabled={pending}>Save</button>
    <p role="status">{state.error}</p>
  </form>;
}
\`\`\``,
    "Mount with an asynchronous save stub that returns the previous known title and a validation error for duplicate names. Add latency and watch the provisional title revert. Follow with a real Action after the router module. Add a concurrent rename and check a version at commit to avoid last-writer-wins surprises. If unsaved input must persist after a failure, manage it in controlled state.",
    "Which operations deserve optimistic behavior? Discuss reversible text updates versus billing or destructive deletes. Explain how a version conflict differs from a temporary network failure and why the UI should display the difference.",
    [
      [
        "Which value wins after a failed save?",
        "The last canonical title",
        [
          "The optimistic title forever",
          "The newest local storage entry",
          "The pending flag",
        ],
        "Pending optimistic state should resolve back to canonical data after failure.",
      ],
      [
        "Where does deduplication belong?",
        "At the server mutation boundary",
        [
          "Only in a disabled button",
          "In the CSS layer",
          "In a viewport breakpoint",
        ],
        "The server receives retries and parallel calls beyond the current browser button.",
      ],
      [
        "What does useActionState expose?",
        "State, a dispatch function and pending state",
        ["An OAuth token", "A database migration plan", "A build-time cache"],
        "useActionState exposes returned action state and pending feedback.",
      ],
      [
        "What prevents a stale rename from overwriting a newer one?",
        "A conditional update with an expected version",
        ["A longer spinner", "A public cache entry", "A random heading key"],
        "The server can detect conflicts by matching the client's expected version.",
      ],
      [
        "How should a declined optimistic edit be exposed?",
        "Roll back and announce the actionable error",
        [
          "Leave the UI silently incorrect",
          "Refresh until success",
          "Treat it as a completed edit",
        ],
        "An accessible error gives the user feedback and a recovery path.",
      ],
    ],
  ),
];
