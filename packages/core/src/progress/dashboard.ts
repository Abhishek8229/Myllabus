import { z } from "zod";
import { getDatabase } from "@myllabus/db";
import { accessConfig } from "@myllabus/config";
import { getRedis } from "@myllabus/queue";
import {
  AccessError,
  accessUseCase,
  admit,
  courseId,
  readable,
} from "../courses/access.ts";
import { requestProgressFields, requestSnapshot } from "../intake/generate.ts";
import { localDay, streakView } from "../streaks/activity.ts";
import { progressView } from "./lessons.ts";

export const courseProgress = accessUseCase(
  async (actor: string, raw: string, ip: string) => {
    await admit("read", actor, ip);
    const course = await getDatabase().course.findFirst({
      where: { id: courseId(raw), ...readable(actor) },
      select: {
        enrollments: {
          where: { userId: actor },
          select: {
            progress: {
              select: {
                lessonId: true,
                status: true,
                skipReason: true,
                videoPositionSeconds: true,
                bestQuizScore: true,
                updatedAt: true,
              },
            },
          },
        },
      },
    });
    if (!course) throw new AccessError(404, "NOT_FOUND");
    return Object.fromEntries(
      (course.enrollments[0]?.progress ?? []).map((row) => [
        row.lessonId,
        progressView(row),
      ]),
    );
  },
);
export const dashboard = accessUseCase(async (actor: string, ip: string) => {
  await admit("read", actor, ip);
  const db = getDatabase();
  const now = new Date();
  const user = await db.user.findUniqueOrThrow({
    where: { id: actor },
    select: { timezone: true },
  });
  const since = new Date(
    localDay(user.timezone, now).getTime() - 139 * 86400000,
  );
  const [enrollments, forks, upvotes, requests, streak, days, total] =
    await Promise.all([
      db.enrollment.findMany({
        where: {
          userId: actor,
          course: {
            ...readable(actor),
            NOT: {
              requests: {
                some: { userId: actor, minRevealAt: { gt: now } },
                none: { userId: actor, minRevealAt: { lte: now } },
              },
            },
          },
        },
        orderBy: [{ updatedAt: "desc" }, { courseId: "desc" }],
        take: 50,
        select: {
          updatedAt: true,
          course: {
            select: {
              id: true,
              title: true,
              _count: { select: { lessons: true } },
            },
          },
          progress: {
            orderBy: { lastViewedAt: { sort: "desc", nulls: "last" } },
            take: 1,
            select: { lessonId: true },
          },
        },
      }),
      db.course.findMany({
        where: { ownerId: actor, kind: "FORK", deletedAt: null },
        orderBy: { id: "desc" },
        take: 50,
        select: { id: true, title: true, createdAt: true },
      }),
      db.courseUpvote.findMany({
        where: { userId: actor, course: readable(actor) },
        orderBy: [{ createdAt: "desc" }, { courseId: "desc" }],
        take: 50,
        select: { course: { select: { id: true, title: true } } },
      }),
      db.courseRequest.findMany({
        where: { userId: actor },
        orderBy: { id: "desc" },
        take: 50,
        select: {
          id: true,
          topicRaw: true,
          createdAt: true,
          ...requestProgressFields,
        },
      }),
      db.userStreak.findUnique({ where: { userId: actor } }),
      db.userActivityDay.findMany({
        where: { userId: actor, day: { gte: since } },
        select: { day: true, lessonsCompleted: true, quizzesTaken: true },
      }),
      db.userActivityDay.aggregate({
        where: { userId: actor },
        _sum: { lessonsCompleted: true },
      }),
    ]);
  return {
    learning: enrollments.map((row) => ({
      id: row.course.id,
      title: row.course.title,
      lessonCount: row.course._count.lessons,
      lessonId: row.progress[0]?.lessonId ?? null,
      visitedAt: row.updatedAt.toISOString(),
    })),
    forks: forks.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    })),
    upvoted: upvotes.map((vote) => vote.course),
    requests: requests.map((row) => ({
      id: row.id,
      topic: row.topicRaw,
      createdAt: row.createdAt.toISOString(),
      ...requestSnapshot(row),
    })),
    activity: Object.fromEntries(
      days.map((row) => [
        row.day.toISOString().slice(0, 10),
        row.lessonsCompleted + row.quizzesTaken,
      ]),
    ),
    totalCompleted: total._sum.lessonsCompleted ?? 0,
    streak: streakView(user.timezone, streak, days.length, now),
    timezone: user.timezone,
  };
});
export const updateTimezone = accessUseCase(
  async (actor: string, ip: string, input: unknown) => {
    const result = z
      .strictObject({ timezone: z.string().trim().min(1).max(64) })
      .safeParse(input);
    if (!result.success) throw new AccessError(422, "INVALID_TIMEZONE");
    const { timezone } = result.data;
    try {
      new Intl.DateTimeFormat("en", { timeZone: timezone });
    } catch {
      throw new AccessError(422, "INVALID_TIMEZONE");
    }
    await admit("edit", actor, ip);
    return getDatabase().user.update({
      where: { id: actor },
      data: { timezone },
      select: { timezone: true },
    });
  },
);
export const learnerLimits = accessUseCase(
  async (actor: string, ip: string) => {
    await admit("read", actor, ip);
    const limits = accessConfig();
    const count = async (action: "gen" | "tutor", limit: number) => {
      const result = await getRedis().eval(
        `
 local now=tonumber(redis.call('TIME')[1])
 local used=redis.call('ZCOUNT',KEYS[1],'('..(now-86400),'+inf')
 local oldest=redis.call('ZRANGEBYSCORE',KEYS[1],'('..(now-86400),'+inf','WITHSCORES','LIMIT',0,1)
 return {used,tonumber(oldest[2] or 0)}
 `,
        1,
        action + ":user:" + actor,
      );
      const [used, oldest] = z.tuple([z.number(), z.number()]).parse(result);
      return {
        used,
        limit,
        resetsAt: oldest
          ? new Date((oldest + 86400) * 1000).toISOString()
          : null,
      };
    };
    const [gen, tutor] = await Promise.all([
      count("gen", limits.LIMIT_COURSE_GENERATIONS_PER_DAY),
      count("tutor", limits.LIMIT_TUTOR_MESSAGES_PER_DAY),
    ]);
    return { gen, tutor };
  },
);
