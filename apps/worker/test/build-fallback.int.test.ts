// The fallback banner's server side: health-driven unblurring, essential versus non-essential
// locking of the limited-source continuation, the persistent FIFO build queue with live
// positions, promo-code priority, and the queue starting builds once the blocking quota resets.
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { z } from "zod";
import { dispatchBuildQueue } from "@myllabus/core";
import { closeDatabase, getDatabase } from "@myllabus/db";
import { closeRedis, getRedis, markProviderExhausted } from "@myllabus/queue";
import { GET as fallback } from "../../web/src/app/api/requests/[id]/fallback/route.ts";
import {
  DELETE as leave,
  POST as join,
} from "../../web/src/app/api/requests/[id]/queue/route.ts";
import { POST as promo } from "../../web/src/app/api/requests/[id]/promo/route.ts";
import { POST as limited } from "../../web/src/app/api/requests/[id]/limited/route.ts";
import {
  call,
  configureAuth,
  configureFixtureGeneration,
  providerStub,
  read,
  resetProviderWindows,
  route,
  signIn,
  submitIntake,
} from "./support/harness.ts";

// No worker runs in this file: every build stays queued, as it does while quotas are spent.
const stub = providerStub();
const cookies = new Map<string, string>();
const requests = new Map<string, string>();
const cookie = (id: string) => cookies.get(id) ?? "";

beforeAll(async () => {
  configureFixtureGeneration();
  configureAuth();
  vi.stubEnv("PROMO_CODES", "BUILDER-PASS:2,SPARE-CODE");
  vi.stubEnv("BUILDER_CONTACT_EMAIL", "builder@example.test");
  vi.stubEnv(
    "BUILDER_LINKEDIN_URL",
    "https://www.linkedin.com/in/myllabus-builder",
  );
  stub.server.listen({ onUnhandledRequest: "error" });
  for (const [id, topic] of [
    ["ana", "Volcanic soil chemistry"],
    ["ben", "Renaissance source coverage"],
    ["cy", "Physics source coverage"],
  ] as const) {
    cookies.set(id, await signIn(id));
    requests.set(id, (await submitIntake(cookie(id), { topic })).requestId);
  }
});
afterAll(async () => {
  try {
    await closeDatabase();
    closeRedis();
    stub.server.close();
  } finally {
    vi.unstubAllEnvs();
  }
});
beforeEach(resetProviderWindows);

const service = z.object({
  service: z.string(),
  state: z.string(),
  essential: z.boolean(),
  window: z.string().optional(),
  resetAt: z.string().optional(),
});
const queueView = z
  .object({
    status: z.string(),
    position: z.number().nullable(),
    priority: z.boolean(),
    startedRequestId: z.string().nullable(),
  })
  .nullable();
const view = z.object({
  active: z.boolean(),
  reason: z.string(),
  essentialDown: z.boolean(),
  blockedProvider: z.string().nullable(),
  limited: z.object({ locked: z.boolean(), reason: z.string().nullable() }),
  problems: z.array(service),
  queue: queueView,
  contact: z.object({
    gmail: z.string().nullable(),
    linkedin: z.string().nullable(),
    promoEnabled: z.boolean(),
  }),
});
async function banner(user: string) {
  const id = requests.get(user) ?? "";
  return read(
    await fallback(
      call("GET", `/api/requests/${id}/fallback`, { cookie: cookie(user) }),
      route(id),
    ),
    view,
  );
}
async function act(
  handler: typeof join,
  user: string,
  action: string,
  body?: unknown,
) {
  const id = requests.get(user) ?? "";
  return handler(
    call("POST", `/api/requests/${id}/${action}`, {
      cookie: cookie(user),
      ...(body ? { body } : {}),
    }),
    route(id),
  );
}

describe("fallback banner", () => {
  it("stays inactive while healthy and unblurs with the exact capped provider", async () => {
    const healthy = await banner("ana");
    expect(healthy).toMatchObject({
      active: false,
      reason: "healthy",
      essentialDown: false,
      limited: { locked: true },
    });
    expect(healthy.contact.gmail).toMatch(
      /^https:\/\/mail\.google\.com\/mail\/\?view=cm/,
    );
    expect(healthy.contact.gmail).toContain("to=builder%40example.test");
    expect(healthy.contact.linkedin).toBe(
      "https://www.linkedin.com/in/myllabus-builder",
    );
    // Nothing to queue for while the build is healthy.
    expect((await act(join, "ana", "queue")).status).toBe(409);

    await markProviderExhausted("youtube", "pacific-day", 3600000, "searches");
    const capped = await banner("ana");
    expect(capped).toMatchObject({
      active: true,
      reason: "exhausted",
      essentialDown: false,
      blockedProvider: "youtube",
      limited: { locked: false, reason: null },
    });
    expect(capped.problems).toEqual([
      expect.objectContaining({
        service: "youtube",
        state: "exhausted",
        essential: false,
        window: "searches",
      }),
    ]);
    // Another learner cannot read this request's banner.
    const id = requests.get("ana") ?? "";
    expect(
      (
        await fallback(
          call("GET", `/api/requests/${id}/fallback`, {
            cookie: cookie("ben"),
          }),
          route(id),
        )
      ).status,
    ).toBe(404);
    expect(
      (await fallback(call("GET", `/api/requests/${id}/fallback`), route(id)))
        .status,
    ).toBe(401);
  });

  it("locks the limited-source continuation while an essential service fails and allows it otherwise", async () => {
    await markProviderExhausted("youtube", "pacific-day", 3600000, "searches");
    await markProviderExhausted("llm", "utc-day", 3600000, "budget");
    const locked = await banner("ben");
    expect(locked).toMatchObject({
      active: true,
      essentialDown: true,
      limited: { locked: true, reason: "essential-down" },
    });
    const refused = await act(limited, "ben", "limited");
    expect(refused.status).toBe(423);
    expect(await refused.json()).toEqual({ error: "ESSENTIAL_SERVICE_DOWN" });

    await getRedis().del("cap:llm:state");
    expect((await banner("ben")).limited.locked).toBe(false);
    const ok = await act(limited, "ben", "limited");
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ requestId: requests.get("ben") });
    const job = await getDatabase().courseRequest.findUniqueOrThrow({
      where: { id: requests.get("ben") ?? "" },
      select: { generationJob: { select: { limitedSources: true } } },
    });
    expect(job.generationJob?.limitedSources).toBe(true);
  });
});

describe("persistent build queue", () => {
  it("keeps FIFO positions, moves promo holders to the front and enforces code limits", async () => {
    await markProviderExhausted("youtube", "pacific-day", 3600000, "searches");
    for (const user of ["ana", "ben", "cy"])
      expect((await act(join, user, "queue")).status).toBe(200);
    const positions = async () =>
      Promise.all(
        ["ana", "ben", "cy"].map(
          async (u) => (await banner(u)).queue?.position ?? null,
        ),
      );
    expect(await positions()).toEqual([1, 2, 3]);
    // Joining twice keeps the place in line.
    expect(
      await read(await act(join, "ana", "queue"), queueView),
    ).toMatchObject({ position: 1 });

    expect((await act(promo, "cy", "promo", { code: "nope" })).status).toBe(
      422,
    );
    const redeemed = await read(
      await act(promo, "cy", "promo", { code: "builder-pass" }),
      queueView,
    );
    expect(redeemed).toMatchObject({
      status: "WAITING",
      priority: true,
      position: 1,
    });
    expect(await positions()).toEqual([2, 3, 1]);
    const again = await act(promo, "cy", "promo", { code: "BUILDER-PASS" });
    expect([again.status, await again.json()]).toEqual([
      409,
      { error: "PROMO_USED" },
    ]);
    // Within the priority lane, join order still decides.
    expect(
      (await act(promo, "ben", "promo", { code: "BUILDER-PASS" })).status,
    ).toBe(200);
    expect(await positions()).toEqual([3, 1, 2]);
    const spent = await act(promo, "ana", "promo", { code: "BUILDER-PASS" });
    expect([spent.status, await spent.json()]).toEqual([
      409,
      { error: "PROMO_EXHAUSTED" },
    ]);

    // Leaving and re-joining goes to the back of the line.
    const id = requests.get("ana") ?? "";
    expect(
      (
        await leave(
          call("DELETE", `/api/requests/${id}/queue`, {
            cookie: cookie("ana"),
          }),
          route(id),
        )
      ).status,
    ).toBe(200);
    expect((await banner("ana")).queue).toBeNull();
    expect((await act(join, "ana", "queue")).status).toBe(200);
    expect(await positions()).toEqual([3, 1, 2]);
  });

  it("waits for the blocking quota to reset, then starts builds in queue order", async () => {
    const db = getDatabase();
    vi.stubEnv("BUILD_QUEUE_DISPATCH_PER_TICK", "1");
    await markProviderExhausted("youtube", "pacific-day", 3600000, "searches");
    expect(await dispatchBuildQueue()).toBe(0);

    // Cy's build failed while the provider quota was spent; the queue starts a fresh job.
    const cyRequest = requests.get("cy") ?? "";
    const failed = await db.courseRequest.findUniqueOrThrow({
      where: { id: cyRequest },
    });
    await db.generationJob.update({
      where: { id: failed.generationJobId ?? "" },
      data: {
        status: "FAILED",
        finishedAt: new Date(),
        errorCode: "NO_VERIFIED_SOURCES",
      },
    });
    await db.courseRequest.update({
      where: { id: cyRequest },
      data: { resolution: "FAILED", resolvedAt: new Date() },
    });
    const before = await db.user.findUniqueOrThrow({ where: { id: "cy" } });

    await resetProviderWindows();
    expect(await dispatchBuildQueue()).toBe(1);
    const entries = await db.buildQueueEntry.findMany({
      orderBy: [{ priority: "desc" }, { id: "asc" }],
    });
    expect(entries.map((e) => [e.userId, e.status])).toEqual([
      ["ben", "STARTED"],
      ["cy", "WAITING"],
      ["ana", "WAITING"],
    ]);
    // Ben's build was still queued, so it simply keeps its request.
    expect(entries[0]?.startedRequestId).toBe(requests.get("ben"));

    expect(await dispatchBuildQueue()).toBe(1);
    const cy = await db.buildQueueEntry.findFirstOrThrow({
      where: { userId: "cy" },
    });
    expect(cy.status).toBe("STARTED");
    expect(cy.startedRequestId).not.toBe(cyRequest);
    const fresh = await db.courseRequest.findUniqueOrThrow({
      where: { id: cy.startedRequestId ?? "" },
      include: { generationJob: true },
    });
    expect(fresh).toMatchObject({
      userId: "cy",
      topicRaw: "Physics source coverage",
    });
    expect(fresh.generationJob?.status).toBe("QUEUED");
    expect(fresh.chargedCourseCredit).toBe(true);
    expect(
      await db.user.findUniqueOrThrow({ where: { id: "cy" } }),
    ).toMatchObject({ courseCredits: before.courseCredits - 1 });
    expect((await banner("cy")).queue).toMatchObject({
      status: "STARTED",
      startedRequestId: fresh.id,
    });
  });
});
