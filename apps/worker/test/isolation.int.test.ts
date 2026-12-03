import {
  createHmac,
  generateKeyPairSync,
  randomBytes,
  sign,
} from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { GenericContainer, Wait } from "testcontainers";
import { beforeAll, afterAll, it, expect, vi } from "vitest";
import { z } from "zod";
import { getAuth } from "@myllabus/core/auth";
import {
  closeDatabase,
  getDatabase,
  indexLesson,
  tutorChunks,
} from "@myllabus/db";
import { closeQueues, closeRedis } from "@myllabus/queue";
import {
  GET,
  PATCH,
  DELETE,
} from "../../web/src/app/api/courses/[id]/route.ts";
import { POST as fork } from "../../web/src/app/api/courses/[id]/fork/route.ts";
import { POST as tutor } from "../../web/src/app/api/tutor/[lessonId]/route.ts";
import { POST as generate } from "../../web/src/app/api/courses/generate/route.ts";
import { editCourseAction } from "../../web/src/features/forks/actions.ts";
// Resolve Next from the web workspace; this test harness also runs the worker.
const { actionHeaders, headersModule } = await vi.hoisted(async () => {
  const { createRequire } = await import("node:module");
  return {
    actionHeaders: { value: new Headers() },
    headersModule: createRequire(
      new URL("../../web/package.json", import.meta.url),
    ).resolve("next/headers"),
  };
});
vi.mock(headersModule, () => ({
  headers: () => Promise.resolve(actionHeaders.value),
}));
import {
  GET as authGet,
  POST as authRoute,
} from "../../web/src/app/api/auth/[...all]/route.ts";
let owner: string,
  peer: string,
  canonical: string,
  moduleId: string,
  lessonId: string;
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
function request(
  method: string,
  cookie = "",
  body?: unknown,
  ip = "192.0.2.4",
  path = "/api/courses",
) {
  return new Request("http://localhost:3000" + path, {
    method,
    headers: {
      cookie,
      origin: "http://localhost:3000",
      "x-forwarded-for": ip,
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
async function session(id: string) {
  await getDatabase().user.create({
    data: { id, email: id + "@example.test", name: id },
  });
  const auth = await getAuth()?.$context;
  if (!auth) throw new Error("Missing auth");
  const s = await auth.internalAdapter.createSession(id);
  const mac = createHmac("sha256", auth.secret)
    .update(s.token)
    .digest("base64");
  return (
    auth.authCookies.sessionToken.name +
    "=" +
    encodeURIComponent(s.token + "." + mac)
  );
}
let pg: Awaited<ReturnType<PostgreSqlContainer["start"]>> | undefined;
let redis: Awaited<ReturnType<GenericContainer["start"]>> | undefined;

beforeAll(async () => {
  [pg, redis] = await Promise.all([
    new PostgreSqlContainer("pgvector/pgvector:pg17").start(),
    new GenericContainer("valkey/valkey:8")
      .withCommand(["valkey-server", "--maxmemory-policy", "noeviction"])
      .withExposedPorts(6379)
      .withWaitStrategy(Wait.forLogMessage(/Ready to accept connections/))
      .start(),
  ]);
  vi.stubEnv("DATABASE_URL", pg.getConnectionUri());
  vi.stubEnv(
    "REDIS_URL",
    "redis://" + redis.getHost() + ":" + redis.getMappedPort(6379).toString(),
  );
  vi.stubEnv("GENERATION_MODE", "fixture");
  vi.stubEnv("FIRECRAWL_API_KEYS", "fixture-a,fixture-b");
  const root = resolve(import.meta.dirname, "../../..");
  execFileSync(
    process.execPath,
    [resolve(root, "node_modules/prisma/build/index.js"), "migrate", "deploy"],
    { cwd: root, env: { DATABASE_URL: pg.getConnectionUri() } },
  );
  vi.stubEnv("BETTER_AUTH_SECRET", randomBytes(32).toString("hex"));
  vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
  vi.stubEnv("CLIENT_IP_HEADER", "x-forwarded-for");
  vi.stubEnv("TRUSTED_PROXY_COUNT", "1");
  vi.stubEnv("GOOGLE_OAUTH_CLIENT_ID", "fixture");
  vi.stubEnv("GOOGLE_OAUTH_CLIENT_SECRET", "fixture");
  owner = await session("alice");
  peer = await session("bob");
  const db = getDatabase();
  canonical = (
    await db.course.create({
      data: {
        slug: "test",
        title: "SQL",
        kind: "CANONICAL",
        status: "PUBLISHED",
        publishedAt: new Date(),
        topic: "SQL",
        level: "BEGINNER",
        summary: "SQL",
        cacheKey: "a".repeat(64),
      },
    })
  ).id;
  moduleId = (
    await db.module.create({
      data: { courseId: canonical, position: 1024, title: "Tables" },
    })
  ).id;
  lessonId = (
    await db.lesson.create({
      data: {
        courseId: canonical,
        moduleId,
        slug: "tables",
        title: "Tables",
        position: 1024,
        summary: "A table has rows.",
        estimatedMinutes: 5,
        sourceType: "WEB_ARTICLE",
        sourceUrl: "https://fixture.test/tables",
        sourceTitle: "Tables",
        sourceVerifiedAt: new Date(),
        transcriptOrMarkdown: "A table has rows.",
        contentCompleteness: "FULL_TEXT",
        contentHash: "b".repeat(64),
        contentTokenCount: 5,
        cachedQuizJson: { answer: "private-key" },
        quizSchemaVersion: 1,
        quizGeneratedAt: new Date(),
        quizModel: "fixture",
        chunks: {
          create: { ordinal: 0, text: "A table has rows.", tokenCount: 5 },
        },
        practiceLinks: {
          create: {
            provider: "OTHER",
            url: "https://fixture.test/practice",
            title: "Practice",
            position: 1024,
            verifiedAt: new Date(),
          },
        },
      },
    })
  ).id;
  const vector = Array<number>(1024).fill(1);
  await db.$transaction(
    (tx) => indexLesson(tx, lessonId, vector, "fixture/hash-v1", [vector]),
    { isolationLevel: "ReadCommitted" },
  );
});
afterAll(async () => {
  try {
    await closeQueues();
    await closeDatabase();
    closeRedis();
  } finally {
    await Promise.all([pg?.stop(), redis?.stop()]);
    vi.unstubAllEnvs();
  }
});

it("clones curriculum and enforces ownership and version checks", async () => {
  expect((await GET(request("GET"), ctx(canonical))).status).toBe(200);
  expect((await fork(request("POST"), ctx(canonical))).status).toBe(401);
  expect(
    (await fork(request("POST", owner, { ownerId: "bob" }), ctx(canonical)))
      .status,
  ).toBe(422);
  const result = await fork(request("POST", owner), ctx(canonical));
  expect(result.status).toBe(201);
  const { id } = z.object({ id: z.uuid() }).parse(await result.json());
  const db = getDatabase();
  const copy = await db.course.findUniqueOrThrow({
    where: { id },
    include: {
      lessons: { include: { practiceLinks: true, chunks: true } },
      modules: true,
    },
  });
  expect(copy).toMatchObject({
    parentCourseId: canonical,
    rootCourseId: canonical,
    ownerId: "alice",
    visibility: "PRIVATE",
    status: "DRAFT",
  });
  const lesson = copy.lessons[0];
  if (!lesson) throw new Error("Missing copy");
  expect(lesson.id).not.toBe(lessonId);
  expect(lesson.moduleId).not.toBe(moduleId);
  expect(lesson.moduleId).toBe(copy.modules[0]?.id);
  expect(lesson.cachedQuizJson).toEqual({ answer: "private-key" });
  expect(lesson.chunks).toHaveLength(1);
  expect(
    (
      await tutorChunks(
        lesson.id,
        Array<number>(1024).fill(1),
        "fixture/hash-v1",
      )
    ).map((c) => c.id),
  ).toEqual(lesson.chunks.map((c) => c.id));
  expect(lesson.practiceLinks).toHaveLength(1);
  for (const cookie of ["", peer])
    expect((await GET(request("GET", cookie), ctx(id))).status).toBe(404);
  expect((await fork(request("POST", peer), ctx(id))).status).toBe(404);
  const rename = {
    action: "rename",
    version: 1,
    target: "lesson",
    id: lesson.id,
    title: "My tables",
  };
  expect((await PATCH(request("PATCH", peer, rename), ctx(id))).status).toBe(
    403,
  );
  expect(
    (await DELETE(request("DELETE", peer, { version: 1 }), ctx(id))).status,
  ).toBe(403);
  expect(
    (await PATCH(request("PATCH", owner, rename), ctx(canonical))).status,
  ).toBe(403);
  expect(
    (await PATCH(request("PATCH", owner, { ...rename, id: lessonId }), ctx(id)))
      .status,
  ).toBe(404);
  expect((await PATCH(request("PATCH", owner, rename), ctx(id))).status).toBe(
    200,
  );
  expect((await PATCH(request("PATCH", owner, rename), ctx(id))).status).toBe(
    409,
  );
  expect(
    await (await GET(request("GET", owner), ctx(id))).text(),
  ).not.toContain("private-key");
  expect(
    (await db.lesson.findUniqueOrThrow({ where: { id: lessonId } })).title,
  ).toBe("Tables");
  expect(
    (
      await tutor(request("POST", peer, { message: "Explain" }), {
        params: Promise.resolve({ lessonId: lesson.id }),
      })
    ).status,
  ).toBe(404);
  actionHeaders.value = new Headers();
  await expect(
    editCourseAction(id, { action: "delete", version: 2 }),
  ).resolves.toMatchObject({ ok: false, status: 401 });
  actionHeaders.value = new Headers({ cookie: peer });
  await expect(
    editCourseAction(id, { action: "delete", version: 2 }),
  ).resolves.toMatchObject({ ok: false, status: 403 });
  actionHeaders.value = new Headers({ cookie: owner });
  await expect(
    editCourseAction(id, { action: "update", status: "PUBLISHED", version: 2 }),
  ).resolves.toMatchObject({ ok: true });
  expect((await GET(request("GET", peer), ctx(id))).status).toBe(404);
  expect(
    (
      await PATCH(
        request("PATCH", owner, {
          action: "update",
          status: "DRAFT",
          visibility: "PUBLIC",
          version: 3,
        }),
        ctx(id),
      )
    ).status,
  ).toBe(200);
  expect((await GET(request("GET", peer), ctx(id))).status).toBe(404);
  expect(
    (await DELETE(request("DELETE", owner, { version: 4 }), ctx(id))).status,
  ).toBe(200);
});
function limited(response: Response) {
  expect(response.status).toBe(429);
  expect(Number(response.headers.get("Retry-After"))).toBeGreaterThan(0);
}
it("enforces user and shared IP caps before admitting work", async () => {
  vi.stubEnv("LIMIT_COURSE_GENERATIONS_PER_DAY", "1");
  vi.stubEnv("LIMIT_GENERATIONS_PER_IP_PER_DAY", "1");
  expect(
    (await generate(request("POST", owner, { topic: "math" }))).status,
  ).toBe(202);
  limited(
    await generate(request("POST", owner, { topic: "art" }, "192.0.2.99")),
  );
  limited(await generate(request("POST", peer, { topic: "music" })));
  expect(await getDatabase().generationJob.count()).toBe(1);
  vi.stubEnv("LIMIT_READS_PER_IP_PER_DAY", "1");
  expect(
    (await GET(request("GET", "", undefined, "192.0.2.70"), ctx(canonical)))
      .status,
  ).toBe(200);
  limited(
    await GET(request("GET", peer, undefined, "192.0.2.70"), ctx(canonical)),
  );
  vi.stubEnv("LIMIT_FORKS_PER_DAY", "1");
  const other = await session("carol");
  expect((await fork(request("POST", other), ctx(canonical))).status).toBe(201);
  limited(await fork(request("POST", other), ctx(canonical)));
  vi.stubEnv("LIMIT_TUTOR_MESSAGES_PER_DAY", "1");
  const tctx = { params: Promise.resolve({ lessonId }) };
  const first = await tutor(
    request("POST", peer, { message: "Explain" }),
    tctx,
  );
  expect(first.status).toBe(200);
  expect(await first.text()).toContain("event: reply");
  limited(await tutor(request("POST", peer, { message: "Again" }), tctx));
});
it("blocks alternate auth methods and rejects a tampered session", async () => {
  expect(
    (
      await authRoute(
        request(
          "POST",
          "",
          { provider: "github" },
          "192.0.2.4",
          "/api/auth/sign-in/social",
        ),
      )
    ).status,
  ).toBe(400);
  expect(
    (
      await authRoute(
        request("POST", "", {}, "192.0.2.4", "/api/auth/sign-up/email"),
      )
    ).status,
  ).toBe(404);
  expect(
    (await fork(request("POST", owner + "tampered"), ctx(canonical))).status,
  ).toBe(401);
  const login = await authRoute(
    request(
      "POST",
      "",
      { provider: "google", callbackURL: "/" },
      "192.0.2.4",
      "/api/auth/sign-in/social",
    ),
  );
  expect(login.status).toBe(200);
  expect(
    new URL(z.object({ url: z.url() }).parse(await login.json()).url).hostname,
  ).toBe("accounts.google.com");
  const signout = await authRoute(
    request("POST", peer, {}, "192.0.2.4", "/api/auth/sign-out"),
  );
  expect(signout.status).toBe(200);
  expect((await fork(request("POST", peer), ctx(canonical))).status).toBe(401);
});

it("exchanges a Google code from a NextRequest and redirects with a session cookie", async () => {
  const requireWeb = createRequire(
    new URL("../../web/package.json", import.meta.url),
  );
  const { NextRequest } = z
    .object({
      NextRequest: z.custom<new (url: string, init?: RequestInit) => Request>(
        (value) => typeof value === "function",
      ),
    })
    .parse(requireWeb("next/server"));
  const login = await authRoute(
    new NextRequest("http://localhost:3000/api/auth/sign-in/social", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
        "x-forwarded-for": "192.0.2.20",
      },
      body: JSON.stringify({ provider: "google", callbackURL: "/" }),
    }),
  );
  expect(login.status).toBe(200);
  const authorizationUrl = new URL(
    z.object({ url: z.url() }).parse(await login.json()).url,
  );
  const state = z
    .string()
    .min(1)
    .parse(authorizationUrl.searchParams.get("state"));
  const stateCookies = login.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
  expect(stateCookies).toContain("better-auth.state=");

  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const now = Math.floor(Date.now() / 1000);
  const jwtSegments = [
    { alg: "RS256", kid: "test-google-key" },
    {
      iss: "https://accounts.google.com",
      aud: "fixture",
      sub: "google-callback-regression",
      email: "callback@example.test",
      email_verified: true,
      name: "Callback learner",
      iat: now,
      exp: now + 300,
    },
  ]
    .map((value) => Buffer.from(JSON.stringify(value)).toString("base64url"))
    .join(".");
  const idToken =
    jwtSegments +
    "." +
    sign("sha256", Buffer.from(jwtSegments), privateKey).toString("base64url");
  const tokenRequest = vi.fn(async (...args: Parameters<typeof fetch>) => {
    const request = new Request(...args);
    if (request.url === "https://www.googleapis.com/oauth2/v3/certs")
      return Response.json({
        keys: [
          {
            ...publicKey.export({ format: "jwk" }),
            kid: "test-google-key",
            alg: "RS256",
          },
        ],
      });
    expect(request.url).toBe("https://oauth2.googleapis.com/token");
    const body = new URLSearchParams(await request.text());
    expect(body.get("code")).toBe("fixture-code");
    expect(body.get("code_verifier")).toBeTruthy();
    return Response.json({
      access_token: "fixture-token",
      id_token: idToken,
      token_type: "Bearer",
      expires_in: 300,
    });
  });
  // Replace outbound provider I/O while keeping the Next and Node request classes intact.
  vi.stubGlobal("fetch", tokenRequest);
  try {
    const callback = new URL("http://localhost:3000/api/auth/callback/google");
    callback.search = new URLSearchParams({
      state,
      code: "fixture-code",
    }).toString();
    const callbackRequest = new NextRequest(callback.href, {
      headers: {
        cookie: stateCookies,
        "x-forwarded-for": "192.0.2.99, 192.0.2.20",
      },
    });
    const redirected = await authGet(callbackRequest);
    expect(redirected.status).toBe(302);
    const location = z.string().parse(redirected.headers.get("location"));
    expect(new URL(location, callback).href).toBe("http://localhost:3000/");
    expect(redirected.headers.getSetCookie()).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^better-auth\.session_token=.+;.*HttpOnly/i),
      ]),
    );
    const account = await getDatabase().account.findFirstOrThrow({
      where: { providerId: "google", accountId: "google-callback-regression" },
    });
    expect(
      await getDatabase().session.findFirst({
        where: { userId: account.userId },
        select: { ipAddress: true },
      }),
    ).toEqual({ ipAddress: "192.0.2.20" });
  } finally {
    vi.unstubAllGlobals();
  }
});
