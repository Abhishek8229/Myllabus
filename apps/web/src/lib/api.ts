import { z } from "zod";
import { buildDiagnosticSchema } from "@myllabus/config";
import type { BillingPack } from "@myllabus/config";
import { courseTypeIds } from "./course-types.ts";
import type { ApiFailure } from "./errors.ts";

export type ApiResult<T> = { ok: true; data: T; status: number } | ApiFailure;

/** Why the input guard refused a field. Mirrors `GuardNotice` in packages/core. */
export const guardNoticeSchema = z.object({
  field: z.enum([
    "topic",
    "search",
    "priorKnowledge",
    "steerDirection",
    "tutorMessage",
    "title",
  ]),
  verdict: z.enum(["TOO_BROAD", "UNSAFE_EXPLICIT", "INVALID_OR_INJECTION"]),
  suggestions: z.array(z.string().max(80)).max(4),
  selfHarm: z.boolean(),
});
export type GuardNotice = z.infer<typeof guardNoticeSchema>;
const errorBody = z.object({
  error: z.string(),
  guard: guardNoticeSchema.optional(),
});
/** The failure fields of an error body, keeping a guard notice when the server sent one. */
function failureOf(body: unknown) {
  const parsed = errorBody.safeParse(body);
  if (!parsed.success) return { error: "UNAVAILABLE" };
  return {
    error: parsed.data.error,
    ...(parsed.data.guard ? { guard: parsed.data.guard } : {}),
  };
}

function retryAfterOf(response: Response) {
  const retry = Number(response.headers.get("retry-after"));
  return Number.isFinite(retry) && retry > 0 ? retry : undefined;
}

export async function request<T>(
  url: string,
  schema: z.ZodType<T>,
  init: RequestInit & { json?: unknown } = {},
): Promise<ApiResult<T>> {
  const { json, headers: extra, ...rest } = init;

  const headers = new Headers(extra);
  headers.set("Accept", "application/json");
  if (json !== undefined) headers.set("Content-Type", "application/json");
  let response: Response;
  try {
    response = await fetch(url, {
      credentials: "same-origin",
      ...rest,
      headers,
      ...(json === undefined ? {} : { body: JSON.stringify(json) }),
    });
  } catch {
    return { ok: false, status: 0, error: "OFFLINE" };
  }
  const isJson =
    response.headers.get("content-type")?.includes("application/json") ?? false;
  const retryAfter = retryAfterOf(response);
  if (!isJson) {
    return {
      ok: false,
      status: response.status,
      error: response.ok ? "INVALID_RESPONSE" : "UNAVAILABLE",
      ...(retryAfter ? { retryAfter } : {}),
    };
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      ...failureOf(body),
      ...(retryAfter ? { retryAfter } : {}),
    };
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success)
    return { ok: false, status: response.status, error: "INVALID_RESPONSE" };
  return { ok: true, data: parsed.data, status: response.status };
}

// ---------------------------------------------------------------- Stage 1-4 routes

export const intakeInput = z.object({
  topic: z.string().trim().min(1).max(200),
  startFromBeginner: z.boolean(),
  courseType: z.enum(courseTypeIds),
  priorKnowledge: z.string().trim().min(1).max(2000).optional(),
  steerDirection: z.string().trim().min(1).max(500).optional(),
});
export type IntakeInput = z.infer<typeof intakeInput>;

const generateResponse = z.union([
  z.object({
    ok: z.literal(true),
    requestId: z.uuid(),
    minRevealAt: z.string(),
  }),
  z.object({
    ok: z.literal(false),
    error: z.string(),
    guard: guardNoticeSchema.optional(),
  }),
]);

/**
 * POST /api/courses/generate. 202 on success, 422 with `{ ok: false, error }` for intake problems,
 * including `guard` when the input guard refused a field.
 */
export async function generateCourse(
  input: IntakeInput,
): Promise<ApiResult<{ requestId: string; minRevealAt: string }>> {
  const result = await request("/api/courses/generate", generateResponse, {
    method: "POST",
    json: input,
  });
  if (!result.ok) return result;
  if (!result.data.ok)
    return {
      ok: false,
      status: 422,
      error: result.data.error,
      ...(result.data.guard ? { guard: result.data.guard } : {}),
    };
  return {
    ok: true,
    status: result.status,
    data: {
      requestId: result.data.requestId,
      minRevealAt: result.data.minRevealAt,
    },
  };
}

const failureDetailSchema = buildDiagnosticSchema.extend({ label: z.string() });
export type FailureDetail = Pick<
  z.infer<typeof failureDetailSchema>,
  "label" | "code"
>;

export const progressSchema = z.object({
  minRevealAt: z.string(),
  status: z.enum(["WAITING", "READY", "FAILED"]),
  stage: z.string().nullable(),
  pct: z.number(),
  error: z.string().nullable(),
  diagnostics: z.array(failureDetailSchema).optional(),
  slug: z.string().optional(),
  courseId: z.string().optional(),
});
export type Progress = z.infer<typeof progressSchema>;

/** GET /api/requests/[id]: polling fallback for the SSE stream. */
export function fetchProgress(id: string) {
  return request(`/api/requests/${encodeURIComponent(id)}`, progressSchema, {
    cache: "no-store",
  });
}

const versionSchema = z.object({ id: z.string(), version: z.number() });

/** DELETE /api/courses/[id] with the current version. Soft-deletes an owned fork. */
export function deleteCourse(id: string, version: number) {
  return request(`/api/courses/${encodeURIComponent(id)}`, versionSchema, {
    method: "DELETE",
    json: { version },
  });
}

/** POST /api/courses/[id]/fork. Server Actions are preferred in components; this is the HTTP twin. */
export function forkCourseHttp(id: string) {
  return request(`/api/courses/${encodeURIComponent(id)}/fork`, versionSchema, {
    method: "POST",
  });
}

const courseSummary = z.object({
  id: z.string(),
  title: z.string(),
  summary: z.string(),
  status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]),
  visibility: z.enum(["PUBLIC", "UNLISTED", "PRIVATE"]),
  version: z.number(),
  isOwner: z.boolean().optional(),
  modules: z.array(
    z.object({ lessons: z.array(z.object({ id: z.string() })) }),
  ),
});
export type CourseSummary = z.infer<typeof courseSummary>;

/** GET /api/courses/[id]: readable curriculum (owners also see their drafts and private forks). */
export function fetchCourse(id: string) {
  return request(`/api/courses/${encodeURIComponent(id)}`, courseSummary, {
    cache: "no-store",
  });
}

export const tutorReply = z.object({
  answer: z.string(),
  citations: z.array(z.string()),
  onTopic: z.boolean().optional(),
});
export type TutorReply = z.infer<typeof tutorReply>;

/**
 * POST /api/tutor/[lessonId]. The route admits the request, then holds an SSE stream open with
 * heartbeats until one `reply` (or `error`) event arrives. JSON responses are admission failures.
 */
export async function askTutor(
  lessonId: string,
  message: string,
  signal?: AbortSignal,
): Promise<ApiResult<TutorReply>> {
  let response: Response;
  try {
    response = await fetch(`/api/tutor/${encodeURIComponent(lessonId)}`, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify({ message }),
      ...(signal ? { signal } : {}),
    });
  } catch {
    return {
      ok: false,
      status: 0,
      error: signal?.aborted ? "ABORTED" : "OFFLINE",
    };
  }
  if (!response.headers.get("content-type")?.includes("text/event-stream")) {
    const body: unknown = await response.json().catch(() => null);
    const retryAfter = retryAfterOf(response);
    return {
      ok: false,
      status: response.status,
      ...failureOf(body),
      ...(retryAfter ? { retryAfter } : {}),
    };
  }
  const reader = response.body?.getReader();
  if (!reader) return { ok: false, status: 503, error: "TUTOR_UNAVAILABLE" };
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const chunk = await reader.read().catch(() => null);
    if (!chunk || chunk.done) break;
    buffer += decoder.decode(chunk.value, { stream: true });
    let split = buffer.indexOf("\n\n");
    while (split !== -1) {
      const block = buffer.slice(0, split);
      buffer = buffer.slice(split + 2);
      const event = /^event: (.+)$/m.exec(block)?.[1];
      const data = /^data: (.+)$/m.exec(block)?.[1];
      if (event === "reply" && data) {
        const parsed = tutorReply.safeParse(JSON.parse(data));
        return parsed.success
          ? { ok: true, status: 200, data: parsed.data }
          : { ok: false, status: 503, error: "TUTOR_UNAVAILABLE" };
      }
      if (event === "error")
        return { ok: false, status: 503, error: "TUTOR_UNAVAILABLE" };
      split = buffer.indexOf("\n\n");
    }
  }
  return { ok: false, status: 503, error: "TUTOR_UNAVAILABLE" };
}

// ---------------------------------------------------------------- Stage 5 routes (planned)

export const courseCard = z.object({
  id: z.string(),
  title: z.string(),
  summary: z.string(),
  level: z.enum(["BEGINNER", "INTERMEDIATE", "ADVANCED"]),
  estimatedMinutes: z.number(),
  lessonCount: z.number(),
  upvoteCount: z.number(),
  forkCount: z.number(),
  enrollmentCount: z.number(),
  sourceMix: z.array(
    z.enum(["video", "article", "paper", "qa", "wiki", "repo", "other"]),
  ),
  kind: z.enum(["CANONICAL", "FORK"]),
  /** An official Powered by Myllabus (Ultimate) course from the starter catalog. */
  platform: z.boolean(),
  track: z.enum(["DEEP_MASTERY", "ESSENTIALS", "CRASH_COURSE"]),
  forkedFrom: z
    .object({ id: z.string(), title: z.string(), owner: z.string().nullable() })
    .nullable(),
  viewerUpvoted: z.boolean(),
});
export type CourseCard = z.infer<typeof courseCard>;
const courseList = z.object({
  items: z.array(courseCard),
  nextCursor: z.string().nullable(),
  /** Courses matching the search and filters across all pages. */
  total: z.number().int().nonnegative(),
  guard: guardNoticeSchema.optional(),
});

export interface CourseListQuery {
  q?: string;
  sort: "trending" | "top" | "new";
  by?: string;
  category?: string;
  track?: string;
  level?: string;
  source?: string;
  cursor?: string;
  limit?: number;
}

/** GET /api/courses: library search, filters and ranking (platform courses first). */
export function fetchCourseList(query: CourseListQuery) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    const text = value === undefined ? "" : String(value);
    if (text) params.set(key, text);
  }
  return request(`/api/courses?${params.toString()}`, courseList);
}

export const inputCheckSchema = z.object({
  field: z.enum(["topic", "search"]),
  verdict: z.enum([
    "BOUNDED_COURSE",
    "TOO_BROAD",
    "UNSAFE_EXPLICIT",
    "INVALID_OR_INJECTION",
  ]),
  blocked: z.boolean(),
  suggestions: z.array(z.string().max(80)).max(4),
  selfHarm: z.boolean(),
});
export type InputCheck = z.infer<typeof inputCheckSchema>;

/** POST /api/guard: screen a submitted topic or search before acting on it. */
export function checkInput(field: "topic" | "search", text: string) {
  return request("/api/guard", inputCheckSchema, {
    method: "POST",
    json: { field, text },
  });
}

/** The notice to show for a check, or null when the text is fine. */
export function noticeFromCheck(check: InputCheck): GuardNotice | null {
  if (check.verdict === "BOUNDED_COURSE") return null;
  return {
    field: check.field,
    verdict: check.verdict,
    suggestions: check.suggestions,
    selfHarm: check.selfHarm,
  };
}

/** POST / DELETE /api/courses/[id]/upvote (Stage 5). */
export function setUpvote(id: string, upvoted: boolean) {
  return request(
    `/api/courses/${encodeURIComponent(id)}/upvote`,
    z.object({ upvoteCount: z.number() }),
    {
      method: upvoted ? "POST" : "DELETE",
    },
  );
}

const quizQuestion = z.object({
  id: z.string(),
  prompt: z.string(),
  choices: z.array(z.object({ id: z.string(), text: z.string() })).length(4),
});
export const quizSchema = z.object({
  version: z.number(),
  questions: z.array(quizQuestion),
});
export type QuizView = z.infer<typeof quizSchema>;
export const quizResult = z.object({
  score: z.number(),
  correctCount: z.number(),
  totalCount: z.number(),
  bestScore: z.number().nullable(),
  results: z.array(
    z.object({
      questionId: z.string(),
      correct: z.boolean(),
      explanation: z.string(),
      evidence: z.string(),
    }),
  ),
});
export type QuizResult = z.infer<typeof quizResult>;

/** GET /api/lessons/[id]/quiz (Stage 5): questions without the answer key. */
export function fetchQuiz(lessonId: string) {
  return request(
    `/api/lessons/${encodeURIComponent(lessonId)}/quiz`,
    quizSchema,
  );
}

/** POST /api/lessons/[id]/quiz/attempts (Stage 5): server-side grading. */
export function submitQuiz(
  lessonId: string,
  answers: { questionId: string; choiceId: string }[],
) {
  return request(
    `/api/lessons/${encodeURIComponent(lessonId)}/quiz/attempts`,
    quizResult,
    { method: "POST", json: { answers } },
  );
}

export const lessonDetail = z.object({
  transcriptOrMarkdown: z.string().nullable(),
  aiNotesMarkdown: z.string().nullable(),
  practiceLinks: z.array(
    z.object({
      id: z.string(),
      provider: z.string(),
      title: z.string(),
      url: z.string(),
      difficulty: z.string().nullable(),
    }),
  ),
});
export type LessonDetail = z.infer<typeof lessonDetail>;

/** GET /api/lessons/[id] (Stage 5): reader body, AI notes and practice links. */
export function fetchLessonDetail(lessonId: string) {
  return request(`/api/lessons/${encodeURIComponent(lessonId)}`, lessonDetail);
}

const progressStatus = z.enum([
  "NOT_STARTED",
  "IN_PROGRESS",
  "COMPLETED",
  "SKIPPED",
]);
export type ProgressStatus = z.infer<typeof progressStatus>;
const lessonProgress = z.object({
  status: progressStatus,
  reason: z.enum(["USER_MARKED_KNOWN", "PRIOR_KNOWLEDGE_MATCH"]).nullable(),
  updatedAt: z.string().nullable(),
  bestQuizScore: z.number().nullable(),
  videoPositionSeconds: z.number().nullable(),
});
export type LessonProgress = z.infer<typeof lessonProgress>;
export function fetchCourseProgress(id: string) {
  return request(
    `/api/courses/${encodeURIComponent(id)}/progress`,
    z.record(z.string(), lessonProgress),
  );
}
export function visitCourse(id: string) {
  return request(
    `/api/courses/${encodeURIComponent(id)}/enrollment`,
    z.object({ id: z.string() }),
    { method: "PUT" },
  );
}
export type SkipReason = "USER_MARKED_KNOWN" | "PRIOR_KNOWLEDGE_MATCH";

/** PUT /api/lessons/[id]/progress (Stage 5). */
export function saveLessonProgress(
  lessonId: string,
  body: {
    status: ProgressStatus;
    reason?: SkipReason;
    videoPositionSeconds?: number;
    viewed?: true;
  },
) {
  return request(
    `/api/lessons/${encodeURIComponent(lessonId)}/progress`,
    lessonProgress,
    { method: "PUT", json: body },
  );
}

/** PUT /api/lessons/[id]/notes (Stage 5): personal notes. */
const personalNote = z.object({
  markdown: z.string(),
  updatedAt: z.string().nullable(),
});
export function fetchNotes(lessonId: string) {
  return request(
    `/api/lessons/${encodeURIComponent(lessonId)}/notes`,
    personalNote,
  );
}
export function saveNotesRemote(
  lessonId: string,
  markdown: string,
  options: { keepalive?: boolean } = {},
) {
  // keepalive lets a save started while the page unloads finish after it is gone.
  const keepalive = options.keepalive ? { keepalive: true } : {};
  return request(
    `/api/lessons/${encodeURIComponent(lessonId)}/notes`,
    personalNote,
    markdown
      ? { method: "PUT", json: { markdown }, ...keepalive }
      : { method: "DELETE", ...keepalive },
  );
}

export const limitsSchema = z.object({
  courseCredits: z.number().int().nonnegative(),
  tutorMessages: z.number().int().nonnegative(),
  unlimited: z.boolean(),
});
export type Limits = z.infer<typeof limitsSchema>;

/** GET /api/me/limits: read the learner's lifetime balances. */
export function fetchLimits() {
  return request("/api/me/limits", limitsSchema, { cache: "no-store" });
}
export function redeemLifetimePromo(code: string) {
  return request(
    "/api/me/promo",
    limitsSchema.extend({
      pack: z.enum(["developer", "starter", "builder"]),
      applied: z.boolean(),
    }),
    { method: "POST", json: { code } },
  );
}

export function createRazorpayOrder(packId: BillingPack) {
  return request(
    "/api/billing/razorpay/order",
    z.object({
      orderId: z.string(),
      amount: z.number().int().positive(),
      currency: z.literal("INR"),
      keyId: z.string(),
    }),
    { method: "POST", json: { packId } },
  );
}

export const razorpayProof = z.object({
  razorpay_order_id: z.string(),
  razorpay_payment_id: z.string(),
  razorpay_signature: z.string(),
});
export function verifyRazorpayOrder(proof: z.infer<typeof razorpayProof>) {
  return request(
    "/api/billing/razorpay/verify",
    z.discriminatedUnion("status", [
      z.object({ status: z.literal("pending") }),
      z.object({ status: z.literal("paid"), balances: limitsSchema }),
    ]),
    { method: "POST", json: proof },
  );
}
const dashboardSchema = z.object({
  learning: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      lessonId: z.string().nullable(),
      lessonCount: z.number(),
      visitedAt: z.string(),
    }),
  ),
  forks: z.array(
    z.object({ id: z.string(), title: z.string(), createdAt: z.string() }),
  ),
  requests: z.array(
    progressSchema.extend({
      id: z.string(),
      topic: z.string(),
      createdAt: z.string(),
    }),
  ),
  upvoted: z.array(z.object({ id: z.string(), title: z.string() })),
  activity: z.record(z.string(), z.number()),
  totalCompleted: z.number(),
  streak: z.object({
    current: z.number(),
    longest: z.number(),
    activeDays: z.number(),
    today: z.string(),
  }),
  timezone: z.string(),
});
export type DashboardData = z.infer<typeof dashboardSchema>;
export const fetchDashboard = () =>
  request("/api/me", dashboardSchema, { cache: "no-store" });
export const saveTimezone = (timezone: string) =>
  request("/api/me", z.object({ timezone: z.string() }), {
    method: "PATCH",
    json: { timezone },
  });

// ---------------------------------------------------------------- long-course builds and fallback

export const buildSchema = z.object({
  status: z.enum(["BUILDING", "PAUSED", "COMPLETE"]),
  session: z.number(),
  total: z.number(),
  readyCount: z.number(),
  outcomes: z.array(z.string()).optional(),
  pendingCount: z.number(),
  unavailableCount: z.number(),
  sessionEndsAt: z.string(),
  pauseReason: z
    .enum([
      "SESSION_TIMEOUT",
      "PROVIDER_EXHAUSTED",
      "BUDGET_EXHAUSTED",
      "BUILD_ERROR",
    ])
    .nullable(),
  exhaustedProvider: z.string().nullable(),
  pausedAt: z.string().nullable(),
  resumeAvailableAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  canResume: z.boolean(),
  resumeInSeconds: z.number().nullable(),
  topics: z.array(
    z.object({
      key: z.string(),
      title: z.string(),
      objectives: z.array(z.string()),
      moduleId: z.string(),
      position: z.number(),
      status: z.enum(["PENDING", "BUILDING", "READY", "UNAVAILABLE"]),
      lessonId: z.string().nullable(),
      alternateShortfall: z.number().nullable().optional(),
      prerequisiteKeys: z.array(z.string()).optional(),
    }),
  ),
});
export type BuildState = z.infer<typeof buildSchema>;

/** GET /api/courses/[id]/build: the master syllabus with each topic's build status. */
export function fetchBuild(courseId: string) {
  return request(
    `/api/courses/${encodeURIComponent(courseId)}/build`,
    buildSchema.nullable(),
    { cache: "no-store" },
  );
}

/** POST /api/courses/[id]/build/resume: starts the next build session once it unlocks. */
export function resumeBuild(courseId: string) {
  return request(
    `/api/courses/${encodeURIComponent(courseId)}/build/resume`,
    buildSchema,
    { method: "POST" },
  );
}

const serviceSchema = z.object({
  service: z.string(),
  label: z.string(),
  essential: z.boolean(),
  state: z.enum(["ok", "throttled", "error", "exhausted", "down"]),
  status: z.number().optional(),
  code: z.string().optional(),
  window: z.string().optional(),
  scope: z.string().optional(),
  resetAt: z.string().optional(),
});
export type ServiceView = z.infer<typeof serviceSchema>;
const queueSchema = z.object({
  status: z.enum(["WAITING", "STARTED"]),
  position: z.number().nullable(),
  waiting: z.number(),
  priority: z.boolean(),
  blockedProvider: z.string().nullable(),
  startedRequestId: z.string().nullable(),
  joinedAt: z.string(),
});
export type QueueState = z.infer<typeof queueSchema>;
export const fallbackSchema = z.object({
  active: z.boolean(),
  reason: z.enum(["healthy", "failed", "exhausted", "error"]),
  error: z.string().nullable(),
  diagnostics: z.array(failureDetailSchema).optional(),
  problems: z.array(serviceSchema),
  services: z.array(serviceSchema),
  essentialDown: z.boolean(),
  blockedProvider: z.string().nullable(),
  limited: z.object({
    locked: z.boolean(),
    reason: z.enum(["essential-down", "healthy"]).nullable(),
  }),
  topic: z.string(),
  limitedSources: z.boolean(),
  queue: queueSchema.nullable(),
  contact: z.object({
    gmail: z.string().nullable(),
    linkedin: z.string().nullable(),
    promoEnabled: z.boolean(),
  }),
});
export type FallbackState = z.infer<typeof fallbackSchema>;
/** When the API itself is down, the route still reports which core service failed. */
const degradedSchema = z.object({
  error: z.string(),
  services: z.array(serviceSchema),
});

/** GET /api/requests/[id]/fallback. A 503 still carries the service list when it can. */
export async function fetchFallback(
  requestId: string,
): Promise<ApiResult<FallbackState> & { services?: ServiceView[] }> {
  const url = `/api/requests/${encodeURIComponent(requestId)}/fallback`;
  const result = await request(url, fallbackSchema, { cache: "no-store" });
  if (result.ok || result.status !== 503) return result;
  try {
    const response = await fetch(url, {
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    const parsed = degradedSchema.safeParse(await response.json());
    return parsed.success
      ? { ...result, services: parsed.data.services }
      : result;
  } catch {
    return result;
  }
}

/** POST (join) or DELETE (leave) /api/requests/[id]/queue. */
export function setQueued(requestId: string, join: boolean) {
  return request(
    `/api/requests/${encodeURIComponent(requestId)}/queue`,
    queueSchema.nullable(),
    { method: join ? "POST" : "DELETE" },
  );
}

/** POST /api/requests/[id]/promo with the builder's code. */
export function redeemPromoCode(requestId: string, code: string) {
  return request(
    `/api/requests/${encodeURIComponent(requestId)}/promo`,
    queueSchema.nullable(),
    { method: "POST", json: { code } },
  );
}

/** POST /api/requests/[id]/limited: continue with the sources that still work. */
export function continueLimited(requestId: string) {
  return request(
    `/api/requests/${encodeURIComponent(requestId)}/limited`,
    z.object({ requestId: z.string() }),
    { method: "POST" },
  );
}
