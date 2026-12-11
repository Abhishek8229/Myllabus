import { lesson } from "./material.ts";

export const appRouter = [
  lesson(
    "app-router",
    "Next.js 16 routing, layouts and async request APIs",
    80,
    "Implement nested workspace routes with async parameters, search state and clear loading and error boundaries.",
    [
      "Map folders to layouts and route segments",
      "Await and validate params, searchParams, cookies and headers",
    ],
    "app/layout.tsx owns the document shell. A route group keeps grouping out of the URL. A nested layout persists across child navigation, so read live URL search parameters from the page or a client hook rather than a persistent layout. A dynamic [workspace] directory receives Promise-based params in Next.js 16. searchParams on a page is also async, and cookies and headers require await. Parse request values before use. Use notFound for missing or hidden resources, loading.tsx for route-segment fallbacks and error.tsx as a client error boundary for that segment's content. A layout error is handled by its parent boundary. Use proxy.ts for request interception or optimistic routing checks; enforce authorization where data is read or written.",
    `\`\`\`tsx
import { notFound } from "next/navigation";

export default async function Page({ params }: {
  params: Promise<{ workspace: string }>;
}) {
  const { workspace } = await params;
  if (!/^[a-z0-9-]{1,40}$/.test(workspace)) notFound();
  return <main><h1>Workspace {workspace}</h1></main>;
}
\`\`\``,
    "Create app/(product)/workspaces/[workspace]/page.tsx, a workspace layout and a second child page. In the video, focus on project structure, routing and layouts rather than the full build. Navigate between siblings and confirm the shared layout state persists. Add a not-found page and prove invalid slugs reach it. Add a server cookie read inside the request-time code.",
    "Sketch the route tree for a tenant dashboard, its project pages and a marketing shell. Explain why an intercepted request or a hidden button is insufficient authorization for a database operation.",
    [
      [
        "What is the type of params in this Next.js 16 signature?",
        "Promise of the segment parameters",
        ["A synchronous record", "A cookie jar", "A browser event"],
        "Next.js 16 page params are asynchronous.",
      ],
      [
        "Do route group parentheses appear in URLs?",
        "No",
        ["Yes, always", "Only in production", "Only for dynamic routes"],
        "Route groups organize folders without adding URL segments.",
      ],
      [
        "Why read current query parameters outside a persistent layout?",
        "The layout can be reused across navigations",
        [
          "Layouts cannot include React",
          "A query parameter creates a new database",
          "Search only works in route handlers",
        ],
        "Persistent layouts can keep their previous render across child navigation.",
      ],
      [
        "Where does a nested layout's error propagate?",
        "To an ancestor error boundary",
        [
          "Its own segment error boundary always",
          "The browser DNS cache",
          "A Server Action only",
        ],
        "A segment's error boundary wraps its page and descendants below that segment's layout.",
      ],
      [
        "Where do authoritative permission checks belong?",
        "At the data or use-case boundary",
        [
          "Only in proxy.ts",
          "Only in middleware redirects",
          "In the metadata title",
        ],
        "Every protected read and write must authorize independently.",
      ],
    ],
  ),
  lesson(
    "rendering-modes",
    "SSR, SSG, ISR, streaming and partial prerendering",
    75,
    "Choose rendering strategy by freshness and personalization, then combine a cached shell with request-time content.",
    [
      "Compare SSR, SSG and incremental revalidation",
      "Stream a personalized section under Suspense",
    ],
    "SSG prepares an artifact before request time. ISR refreshes static or cached output according to configured policies and can trade immediate freshness for fast delivery. SSR renders with request-time data. Streaming sends independently ready portions rather than holding the whole response. With Next.js 16 Cache Components enabled, Partial Prerendering can ship a prerendered shell and stream a dynamic section. Put uncached request data inside a Suspense boundary and explicitly cache reusable data. Avoid unnecessary awaits in the parent or a waterfall reduces the benefit. Keep personalized output outside a shared cache.",
    `\`\`\`tsx
import { Suspense } from "react";
import { cookies } from "next/headers";

async function DisplayPreference() {
  const compact = (await cookies()).get("view")?.value === "compact";
  return <p>{compact ? "Compact view" : "Comfortable view"}</p>;
}

export default function Page() {
  return <main>
    <h1>Workspace</h1>
    <Suspense fallback={<p role="status">Loading preference</p>}>
      <DisplayPreference />
    </Suspense>
  </main>;
}
\`\`\``,
    "Enable cacheComponents in next.config.ts and test with a production build. Inspect initial HTML and the response stream, then throttle the dynamic section. Try two cookie values and verify the shell stays reusable while each request receives only its own preference. Check proxy buffering when the setup uses an ingress.",
    "Choose a strategy for an unauthenticated marketing page, a frequently updated public directory and a confidential dashboard. State the invalidation cost for each and how streaming changes perceived speed without necessarily reducing total work.",
    [
      [
        "What can a partial prerender combine?",
        "A prerendered shell and a streamed request-time section",
        [
          "Two client-only build artifacts",
          "A leak-free cache with no keys",
          "A database migration and a DNS lookup",
        ],
        "Partial prerendering combines a fast shell with sections rendered on demand.",
      ],
      [
        "What prevents the cookie read from blocking the shell?",
        "Moving it into the child under Suspense",
        [
          "Reading it in a parent before returning",
          "Saving it in a global variable",
          "Removing the fallback and awaiting the child",
        ],
        "Request data inside a Suspense boundary can stream after the shell.",
      ],
      [
        "What describes ISR?",
        "Refreshable static or cached output",
        [
          "A new full render for every request by definition",
          "A mandatory client polling loop",
          "A query planner feature",
        ],
        "Incremental revalidation refreshes output while preserving the benefits of static delivery.",
      ],
      [
        "A proxy buffers responses. What symptom should you expect?",
        "The user may receive the shell and slow content together",
        [
          "The cookie becomes public automatically",
          "Suspense stops compiling",
          "All Postgres queries run twice",
        ],
        "Proxy buffering can hide progressive delivery.",
      ],
      [
        "Can streaming guarantee less total work?",
        "No, it changes when parts are delivered",
        [
          "Yes, it removes every slow query",
          "Yes, it removes authentication",
          "Yes, it replaces workers",
        ],
        "Streaming can improve perceived latency while doing the same server work.",
      ],
    ],
  ),
  lesson(
    "server-actions",
    "Server Actions and secure mutation boundaries",
    80,
    "Build a progressive-enhancement mutation with validation, per-request authorization and deliberate error states.",
    [
      "Validate FormData without trusting hidden fields",
      "Test authentication, authorization and retry behavior",
    ],
    "Browser form → Server Action → validate → re-check actor → authorize object and operation → database commit → invalidate affected view. A Server Action is reachable as a server endpoint. Treat form fields, bound arguments and client-provided IDs as untrusted. Use a service that derives the actor from a session, scopes the row by tenant and checks the expected version. Keep failed validation a typed response. Redirect after the write if appropriate and keep redirect outside a catch intended for normal I/O errors because it signals control flow. Apply tag invalidation after the write commits.",
    `\`\`\`ts
"use server";

type RenameState = { ok: true; title: string } | { ok: false; message: string };
export async function parseRename(
  _previous: RenameState,
  form: FormData,
): Promise<RenameState> {
  const title = form.get("title");
  if (typeof title !== "string" || title.trim().length < 2 || title.trim().length > 80) {
    return { ok: false, message: "Enter a title with 2–80 characters." };
  }
  return { ok: true, title: title.trim() };
}
\`\`\``,
    "Save as app/actions.ts and wire parseRename into a client form with useActionState. This version validates and echoes input only. Replace the successful return with a session-checked persistent write once the database module is complete. Verify first with empty, file and overlong values. After adding persistence, test invalid role, changed tenant ID, a replayed request and invalidation after success. Use the reference's type-safe error pattern with the course's Next.js 16 setup.",
    "Explain where you would place the authorization check if the same operation is called from a form, a webhook and a job. Different authenticators can translate to explicit actors, but the write invariant should have one owner.",
    [
      [
        "What does use server declare here?",
        "An async function callable as a server action",
        [
          "A secret-only route that trusts every argument",
          "A database transaction",
          "An HTTP cache-control policy",
        ],
        "Server Actions run server-side but accept untrusted input.",
      ],
      [
        "Can a hidden project ID prove authorization?",
        "No, resolve actor and scope the write",
        [
          "Yes, hidden form input cannot change",
          "Yes, when rendered server-side",
          "Yes, if the project ID is a UUID",
        ],
        "Hidden fields can be modified and cannot establish access rights.",
      ],
      [
        "Where should expected validation feedback go?",
        "A serializable typed result",
        [
          "A raw stack trace",
          "A monitoring dashboard only",
          "A generic 200 with no state",
        ],
        "A typed result lets UI display appropriate feedback without leaking internals.",
      ],
      [
        "When is cache invalidation appropriate?",
        "After the transaction commits",
        [
          "Before validation",
          "Once while compiling",
          "Before establishing ownership",
        ],
        "Invalidation follows commit so the new read observes committed state.",
      ],
      [
        "Where does a shared write invariant belong?",
        "In a service invoked by each trusted entry point",
        ["Only in a button", "In the cache TTL", "In the URL route name"],
        "A shared service centralizes authorization and mutation invariants across entry points.",
      ],
    ],
  ),
  lesson(
    "route-handlers",
    "TypeScript Route Handlers and HTTP contracts",
    60,
    "Implement a versioned handler with method, status, headers and response body designed for a real consumer.",
    [
      "Use the Request and Response APIs correctly",
      "Design failure responses and an explicit caching policy",
    ],
    "App Router route.ts files export method handlers such as GET, POST and OPTIONS. Use them for mobile, webhook and other HTTP callers. Keep domain work in a TypeScript service that can also be called directly by a Server Component. Avoid fetching your own HTTP handler from the server when a direct service call has the same authorization semantics. For mutation requests enforce content type, size, schema, authentication and authorization. Keep error envelopes stable, avoid exposing internal exceptions, and choose cache headers explicitly.",
    `\`\`\`ts
export async function GET(request: Request): Promise<Response> {
  const view = new URL(request.url).searchParams.get("view") ?? "summary";
  if (view !== "summary" && view !== "detail") {
    return Response.json({ error: { code: "INVALID_VIEW" } }, { status: 400 });
  }
  return Response.json({ version: 1, view }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
\`\`\``,
    "Place in app/api/v1/projects/route.ts and test valid views, invalid input and unsupported methods. Build a matching typed consumer that still validates the response at runtime. Keep the endpoint free of real private data until session checks are wired. Add an authenticated POST using the lab in the backend module.",
    "Choose between a Server Action, a Route Handler and a direct service call. Justify the choice for a form, an external webhook and a Server Component. Include one way a stable API error code helps downstream clients.",
    [
      [
        "Which entry point fits a third-party webhook?",
        "An HTTP Route Handler",
        [
          "A browser-only effect",
          "A React Context reducer",
          "A root layout slot",
        ],
        "Webhook senders need a public HTTP contract.",
      ],
      [
        "What should a contract expose for an invalid view?",
        "A stable error code and a 400 status",
        [
          "A database stack trace",
          "A 301 to the error log",
          "A 200 containing a raw exception",
        ],
        "Stable error codes and appropriate status let clients respond predictably.",
      ],
      [
        "Why call a service directly from a Server Component?",
        "It avoids a redundant internal HTTP hop",
        [
          "It bypasses authorization requirements",
          "It avoids TypeScript",
          "It makes cookies globally public",
        ],
        "Direct server calls avoid self-fetching while still applying the service's authorization checks.",
      ],
      [
        "May a handler trust JSON because the client imports its type?",
        "No, it must parse incoming data",
        [
          "Yes, types are sent over HTTP",
          "Yes, for POST only",
          "Only when the response uses no-store",
        ],
        "TypeScript types are erased and cannot validate incoming data.",
      ],
      [
        "When should a response carry private, no-store?",
        "When it contains sensitive request-specific state",
        [
          "On every immutable public image",
          "Only for redirects",
          "Only for CORS preflight",
        ],
        "The policy avoids storing sensitive personalized results in shared or browser HTTP caches.",
      ],
    ],
  ),
  lesson(
    "cache-tags",
    "Cache Components, tag invalidation and cache safety",
    65,
    "Read the official revalidation guide and design a freshness policy for public SaaS plan data.",
    [
      "Use use cache, cacheLife and cacheTag",
      "Compare updateTag with stale-while-revalidate",
    ],
    "Cache only values whose audience and freshness policy are clear. With Cache Components enabled, use cache identifies a reusable function or component and cacheLife controls its policy. cacheTag attaches a domain tag for invalidation. Use updateTag from a Server Action when the author should immediately read their committed write. Use revalidateTag with the max profile for background stale-while-revalidate when serving old data temporarily is acceptable. Use path revalidation for route-scoped changes and tags for data shared by multiple routes. Do not read cookies inside a shared cache scope, and never cache an authorization decision as public data. A key must partition every property that governs safe reuse.",
    `\`\`\`ts
import { cacheLife, cacheTag } from "next/cache";

export async function publicPlanLabels() {
  "use cache";
  cacheLife("hours");
  cacheTag("public-plans");
  return [{ key: "team", label: "Team" }, { key: "studio", label: "Studio" }];
}
\`\`\``,
    "Render the list in a Server Component with Cache Components enabled. Replace the static data with a public repository read and call updateTag from the authorized mutation after commit. Trigger revalidateTag with max from an authenticated integration handler and demonstrate where stale then fresh can appear. With two replicas, verify cache propagation in staging or document the cache handler needed.",
    "Name cache scope, key, freshness, invalidator and failure behavior before choosing a mechanism. Compare a short TTL with tag-based invalidation when writes are bursty and many routes share one dataset.",
    [
      [
        "Which API fits an Action requiring read-your-own-writes?",
        "updateTag",
        [
          "A longer cacheLife",
          "An unawaited fetch",
          "A CDN purge from the browser",
        ],
        "updateTag is action-only and expires the tag for a fresh read.",
      ],
      [
        "What does revalidateTag with max allow?",
        "Serving stale content while it refreshes",
        [
          "Reusing private data for everybody",
          "Synchronous global purge before commit",
          "Deleting all route segments",
        ],
        "The max profile gives stale-while-revalidate behavior.",
      ],
      [
        "Where should a cookie be read?",
        "In request-time code outside the shared cache scope",
        [
          "Inside every public cached function",
          "In the cache tag itself",
          "In the build output",
        ],
        "Shared caches should avoid private request inputs unless the data and scope are explicitly safe.",
      ],
      [
        "Why tag data rather than just a path?",
        "Several routes can depend on the same data",
        [
          "Tags replace database keys",
          "Paths have no HTTP semantics",
          "Tags run transactions",
        ],
        "A domain tag lets multiple cached consumers respond to a shared change.",
      ],
      [
        "What must be checked before deployment with multiple replicas?",
        "Cache sharing and invalidation propagation",
        [
          "Whether the HTML language is a Redis key",
          "Whether every request sets cookies",
          "Whether DNS is inside Next.js",
        ],
        "Replicas can keep distinct cached values unless sharing and propagation match the deployment design.",
      ],
    ],
  ),
  lesson(
    "metadata-accessibility",
    "Next.js metadata, SEO and accessible navigation",
    55,
    "Implement metadata for public routes and accessible state for all routes while keeping private data out of crawlers.",
    [
      "Generate safe metadata from a public representation",
      "Test route focus, keyboard flow and announcements",
    ],
    "Root metadata provides defaults. A page can export generateMetadata and await params for a public route. Canonical metadata, sitemaps and structured data should only contain verified public destinations and facts. A noindex directive is an indexing instruction, so require authorization before returning private pages. Route changes need a meaningful heading and document title. Add skip navigation, logical tab order, labeled actions and visible focus. Use a small polite status region for non-urgent updates and avoid moving focus merely because a network request completes.",
    `\`\`\`ts
import type { Metadata } from "next";

export async function generateMetadata({ params }: {
  params: Promise<{ page: string }>;
}): Promise<Metadata> {
  const { page } = await params;
  return page === "pricing"
    ? { title: "Pricing", description: "Compare Workspace plans." }
    : { title: "Workspace" };
}
\`\`\``,
    "Put the example in a public dynamic page and give the page a corresponding h1. Inspect title and description in a production response. Check repeated navigations with a keyboard and a screen reader. Put a test behind auth and assert that neither the response nor its metadata exposes a confidential project title. The reference's metadata API example predates Next.js 16, so use the async params shown here.",
    "Explain how a crawler discovers public routes and why robots directives cannot protect private data. Walk through what keyboard and assistive tech users experience while a slow section streams.",
    [
      [
        "Can a noindex directive secure private content?",
        "No, enforce authorization",
        [
          "Yes, if it appears in a sitemap",
          "Yes, if JavaScript is disabled",
          "Only with a wildcard",
        ],
        "Indexing controls do not restrict unauthorized access.",
      ],
      [
        "What should public canonical metadata identify?",
        "The intended public representation",
        [
          "A private tenant URL and token",
          "Every test domain",
          "An arbitrary tracking query",
        ],
        "Canonical metadata describes the corresponding public representation.",
      ],
      [
        "What should name an actionable control?",
        "A visible or otherwise accessible label",
        ["Its animation speed", "The handler source code", "Its database ID"],
        "Users of assistive technology need a meaningful accessible name.",
      ],
      [
        "Which route signal also matters to assistive technology?",
        "A meaningful document title and main heading",
        [
          "The database pool size",
          "The image filename only",
          "A cache hit ratio",
        ],
        "Titles and headings establish context while navigating.",
      ],
      [
        "What belongs in a polite live region?",
        "A non-urgent save status",
        ["Every pixel update", "Every SQL row", "An unredacted session"],
        "A small polite status announces a meaningful update without interrupting current speech.",
      ],
    ],
  ),
];
