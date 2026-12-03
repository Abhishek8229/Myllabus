import { z } from "zod";
import type { ApiFailure } from "./errors.ts";

/**
 * Browser-side adapters for the Myllabus HTTP API.
 *
 * Existing routes (Stages 1-4) are called directly. Routes planned for Stage 5 go through the
 * same helpers; when a route does not exist yet, Next.js answers with its HTML 404 page, which
 * `request()` reports as `{ ok: false, status: 404, error: "NOT_AVAILABLE" }` so the UI can fall
 * back to an empty state or on-device storage without treating it as a real "not found".
 */
export type ApiResult<T> = { ok: true; data: T; status: number } | ApiFailure;

const errorBody = z.object({ error: z.string() });

// Planned routes that answered with Next's HTML 404 are skipped for the rest of the session,
// so pages don't re-request endpoints that don't exist yet.
const missingRoutes = new Set<string>();
function routeKey(url: string, method: string) {
  return `${method} ${url.split("?")[0]?.replace(/\/[0-9a-f-]{36}(?=\/|$)/gi, "/:id") ?? url}`;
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
  const key = routeKey(url, (init.method ?? "GET").toUpperCase());
  if (missingRoutes.has(key)) return { ok: false, status: 404, error: "NOT_AVAILABLE" };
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
  const isJson = response.headers.get("content-type")?.includes("application/json") ?? false;
  const retryAfter = retryAfterOf(response);
  if (!isJson) {
    if (response.status === 404 || response.status === 405) {
      missingRoutes.add(key);
      return { ok: false, status: 404, error: "NOT_AVAILABLE" };
    }
    return { ok: false, status: response.status, error: response.ok ? "INVALID_RESPONSE" : "UNAVAILABLE", ...(retryAfter ? { retryAfter } : {}) };
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = errorBody.safeParse(body);
    return {
      ok: false,
      status: response.status,
      error: parsed.success ? parsed.data.error : "UNAVAILABLE",
      ...(retryAfter ? { retryAfter } : {}),
    };
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return { ok: false, status: response.status, error: "INVALID_RESPONSE" };
  return { ok: true, data: parsed.data, status: response.status };
}

export const isUnavailable = (r: ApiResult<unknown>) => !r.ok && r.error === "NOT_AVAILABLE";

// ---------------------------------------------------------------- Stage 1-4 routes

export const intakeInput = z.object({
  topic: z.string().trim().min(1).max(200),
  startFromBeginner: z.boolean(),
  priorKnowledge: z.string().trim().min(1).max(2000).optional(),
  steerDirection: z.string().trim().min(1).max(500).optional(),
});
export type IntakeInput = z.infer<typeof intakeInput>;

const generateResponse = z.union([
  z.object({ ok: z.literal(true), requestId: z.uuid(), minRevealAt: z.string() }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);

/** POST /api/courses/generate. 202 on success, 422 with `{ ok: false, error }` for intake problems. */
export async function generateCourse(input: IntakeInput): Promise<ApiResult<{ requestId: string; minRevealAt: string }>> {
  const result = await request("/api/courses/generate", generateResponse, { method: "POST", json: input });
  if (!result.ok) return result;
  if (!result.data.ok) return { ok: false, status: 422, error: result.data.error };
  return { ok: true, status: result.status, data: { requestId: result.data.requestId, minRevealAt: result.data.minRevealAt } };
}

export const progressSchema = z.object({
  minRevealAt: z.string(),
  status: z.enum(["WAITING", "READY", "FAILED"]),
  stage: z.string().nullable(),
  pct: z.number(),
  error: z.string().nullable(),
  slug: z.string().optional(),
  courseId: z.string().optional(),
});
export type Progress = z.infer<typeof progressSchema>;

/** GET /api/requests/[id]: polling fallback for the SSE stream. */
export function fetchProgress(id: string) {
  return request(`/api/requests/${encodeURIComponent(id)}`, progressSchema, { cache: "no-store" });
}

const versionSchema = z.object({ id: z.string(), version: z.number() });

/** DELETE /api/courses/[id] with the current version. Soft-deletes an owned fork. */
export function deleteCourse(id: string, version: number) {
  return request(`/api/courses/${encodeURIComponent(id)}`, versionSchema, { method: "DELETE", json: { version } });
}

/** POST /api/courses/[id]/fork. Server Actions are preferred in components; this is the HTTP twin. */
export function forkCourseHttp(id: string) {
  return request(`/api/courses/${encodeURIComponent(id)}/fork`, versionSchema, { method: "POST" });
}

const courseSummary = z.object({
  id: z.string(),
  title: z.string(),
  summary: z.string(),
  status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]),
  visibility: z.enum(["PUBLIC", "UNLISTED", "PRIVATE"]),
  version: z.number(),
  isOwner: z.boolean().optional(),
  modules: z.array(z.object({ lessons: z.array(z.object({ id: z.string() })) })),
});
export type CourseSummary = z.infer<typeof courseSummary>;

/** GET /api/courses/[id]: readable curriculum (owners also see their drafts and private forks). */
export function fetchCourse(id: string) {
  return request(`/api/courses/${encodeURIComponent(id)}`, courseSummary, { cache: "no-store" });
}

export const tutorReply = z.object({ answer: z.string(), citations: z.array(z.string()) });
export type TutorReply = z.infer<typeof tutorReply>;

/**
 * POST /api/tutor/[lessonId]. The route admits the request, then holds an SSE stream open with
 * heartbeats until one `reply` (or `error`) event arrives. JSON responses are admission failures.
 */
export async function askTutor(lessonId: string, message: string, signal?: AbortSignal): Promise<ApiResult<TutorReply>> {
  let response: Response;
  try {
    response = await fetch(`/api/tutor/${encodeURIComponent(lessonId)}`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify({ message }),
      ...(signal ? { signal } : {}),
    });
  } catch {
    return { ok: false, status: 0, error: signal?.aborted ? "ABORTED" : "OFFLINE" };
  }
  if (!response.headers.get("content-type")?.includes("text/event-stream")) {
    const body: unknown = await response.json().catch(() => null);
    const parsed = errorBody.safeParse(body);
    const retryAfter = retryAfterOf(response);
    return {
      ok: false,
      status: response.status,
      error: parsed.success ? parsed.data.error : "UNAVAILABLE",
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
        return parsed.success ? { ok: true, status: 200, data: parsed.data } : { ok: false, status: 503, error: "TUTOR_UNAVAILABLE" };
      }
      if (event === "error") return { ok: false, status: 503, error: "TUTOR_UNAVAILABLE" };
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
  sourceMix: z.array(z.enum(["video", "readme", "article"])),
  kind: z.enum(["CANONICAL", "FORK"]),
  forkedFrom: z.object({ id: z.string(), title: z.string(), owner: z.string().nullable() }).nullable(),
  viewerUpvoted: z.boolean(),
});
export type CourseCard = z.infer<typeof courseCard>;
const courseList = z.object({ items: z.array(courseCard), nextCursor: z.string().nullable() });

export interface CourseListQuery {
  q?: string;
  sort: "trending" | "top" | "new";
  level?: string;
  source?: string;
  cursor?: string;
  limit?: number;
}

/** GET /api/courses (Stage 5): community library search and ranking. */
export function fetchCourseList(query: CourseListQuery) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    const text = value === undefined ? "" : String(value);
    if (text) params.set(key, text);
  }
  return request(`/api/courses?${params.toString()}`, courseList);
}

/** POST / DELETE /api/courses/[id]/upvote (Stage 5). */
export function setUpvote(id: string, upvoted: boolean) {
  return request(`/api/courses/${encodeURIComponent(id)}/upvote`, z.object({ upvoteCount: z.number() }), {
    method: upvoted ? "POST" : "DELETE",
  });
}

const quizQuestion = z.object({
  id: z.string(),
  prompt: z.string(),
  choices: z.array(z.object({ id: z.string(), text: z.string() })).length(4),
});
export const quizSchema = z.object({ version: z.number(), questions: z.array(quizQuestion) });
export type QuizView = z.infer<typeof quizSchema>;
export const quizResult = z.object({
  score: z.number(),
  correctCount: z.number(),
  totalCount: z.number(),
  bestScore: z.number().nullable(),
  results: z.array(
    z.object({ questionId: z.string(), correct: z.boolean(), correctChoiceId: z.string(), explanation: z.string(), evidence: z.string() }),
  ),
});
export type QuizResult = z.infer<typeof quizResult>;

/** GET /api/lessons/[id]/quiz (Stage 5): questions without the answer key. */
export function fetchQuiz(lessonId: string) {
  return request(`/api/lessons/${encodeURIComponent(lessonId)}/quiz`, quizSchema);
}

/** POST /api/lessons/[id]/quiz/attempts (Stage 5): server-side grading. */
export function submitQuiz(lessonId: string, answers: { questionId: string; choiceId: string }[]) {
  return request(`/api/lessons/${encodeURIComponent(lessonId)}/quiz/attempts`, quizResult, { method: "POST", json: { answers } });
}

export const lessonDetail = z.object({
  transcriptOrMarkdown: z.string().nullable(),
  aiNotesMarkdown: z.string().nullable(),
  practiceLinks: z.array(
    z.object({ id: z.string(), provider: z.string(), title: z.string(), url: z.string(), difficulty: z.string().nullable() }),
  ),
});
export type LessonDetail = z.infer<typeof lessonDetail>;

/** GET /api/lessons/[id] (Stage 5): reader body, AI notes and practice links. */
export function fetchLessonDetail(lessonId: string) {
  return request(`/api/lessons/${encodeURIComponent(lessonId)}`, lessonDetail);
}

export type ProgressStatus = "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED" | "SKIPPED";
export type SkipReason = "USER_MARKED_KNOWN" | "PRIOR_KNOWLEDGE_MATCH";

/** PUT /api/lessons/[id]/progress (Stage 5). */
export function saveLessonProgress(lessonId: string, body: { status: ProgressStatus; reason?: SkipReason; videoPositionSeconds?: number }) {
  return request(`/api/lessons/${encodeURIComponent(lessonId)}/progress`, z.object({ status: z.string() }), { method: "PUT", json: body });
}

/** PUT /api/lessons/[id]/notes (Stage 5): personal notes. */
export function saveNotesRemote(lessonId: string, markdown: string) {
  return request(`/api/lessons/${encodeURIComponent(lessonId)}/notes`, z.object({ updatedAt: z.string() }), { method: "PUT", json: { markdown } });
}

export const limitsSchema = z.object({
  gen: z.object({ used: z.number(), limit: z.number(), resetsAt: z.string().nullable() }),
  tutor: z.object({ used: z.number(), limit: z.number(), resetsAt: z.string().nullable() }),
});
export type Limits = z.infer<typeof limitsSchema>;

/** GET /api/me/limits (Stage 5): read quotas without consuming them. */
export function fetchLimits() {
  return request("/api/me/limits", limitsSchema, { cache: "no-store" });
}
