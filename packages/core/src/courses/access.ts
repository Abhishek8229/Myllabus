import { isIP } from "node:net";
import { accessConfig } from "@myllabus/config";
import { getDatabase } from "@myllabus/db";
import type { Prisma } from "@myllabus/db";
import { z } from "zod";
import { admit as admitRate, RateLimited } from "@myllabus/queue";
export { RateLimited } from "@myllabus/queue";
import type { GuardNotice } from "../guard/screen.ts";

export async function hasUnlimitedAccess(actor: string | null) {
  if (!actor) return false;
  const user = await getDatabase().user.findUnique({
    where: { id: actor },
    select: { unlimited: true },
  });
  return user?.unlimited ?? false;
}

export async function admit(
  action: Parameters<typeof admitRate>[0],
  actor: string | null,
  ip: string,
) {
  if (!(await hasUnlimitedAccess(actor))) await admitRate(action, actor, ip);
}
export type AccessResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      status: number;
      error: string;
      retryAfter?: number;
      guard?: GuardNotice;
    };
// Inside a transaction, a rejection must unwind all writes. Convert it at the use-case boundary.
export function accessUseCase<Args extends unknown[], T>(
  operation: (...args: Args) => Promise<T>,
) {
  return async (...args: Args): Promise<AccessResult<T>> => {
    try {
      return { ok: true, value: await operation(...args) };
    } catch (error) {
      if (error instanceof RateLimited)
        return {
          ok: false,
          status: 429,
          error: "RATE_LIMITED",
          retryAfter: error.retryAfter,
        };
      if (error instanceof GuardBlocked)
        return {
          ok: false,
          status: error.status,
          error: error.message,
          ...(error.retryAfter !== undefined
            ? { retryAfter: error.retryAfter }
            : {}),
          ...(error.notice ? { guard: error.notice } : {}),
        };
      if (error instanceof AccessError)
        return { ok: false, status: error.status, error: error.message };
      throw error;
    }
  };
}
export class AccessError extends Error {
  readonly status: number;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
  }
}
/** A refused input: 422 with the guard notice, or 429 while an abuse cooldown runs. */
export class GuardBlocked extends AccessError {
  readonly notice: GuardNotice | null;
  readonly retryAfter: number | undefined;
  constructor(
    status: number,
    code: string,
    notice: GuardNotice | null,
    retryAfter?: number,
  ) {
    super(status, code);
    this.notice = notice;
    this.retryAfter = retryAfter;
  }
}
const courseKey = z.uuid().brand<"CourseId">();
const lessonKey = z.uuid().brand<"LessonId">();
export type CourseId = z.infer<typeof courseKey>;
export type LessonId = z.infer<typeof lessonKey>;
export function courseId(raw: string): CourseId {
  const result = courseKey.safeParse(raw);
  if (!result.success) throw new AccessError(404, "NOT_FOUND");
  return result.data;
}
export function lessonId(raw: string): LessonId {
  const result = lessonKey.safeParse(raw);
  if (!result.success) throw new AccessError(404, "NOT_FOUND");
  return result.data;
}
export function clientIp(headers: Headers) {
  const c = accessConfig(),
    name = c.CLIENT_IP_HEADER.toLowerCase(),
    value = headers.get(name);
  const ip = (
    name === "x-forwarded-for"
      ? value?.split(",").at(-c.TRUSTED_PROXY_COUNT)
      : value
  )?.trim();
  if (!ip || !isIP(ip)) return "unknown";
  if (isIP(ip) !== 6) return ip;
  if (ip.includes("%")) return "unknown";
  return new URL("http://[" + ip + "]").hostname.slice(1, -1);
}
export function readable(actor: string | null): Prisma.CourseWhereInput {
  return {
    deletedAt: null,
    OR: [
      { status: "PUBLISHED", visibility: { in: ["PUBLIC", "UNLISTED"] } },
      ...(actor ? [{ ownerId: actor }] : []),
    ],
  };
}
