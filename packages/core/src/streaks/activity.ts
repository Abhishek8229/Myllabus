import type { Prisma } from "@myllabus/db";
const dayMs = 86400000;
export function localDay(timezone: string, now: Date) {
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  } catch {
    format = new Intl.DateTimeFormat("en-CA", {
      timeZone: "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  }
  const parts = new Map(
    format.formatToParts(now).map((p) => [p.type, p.value]),
  );
  return new Date(
    [parts.get("year"), parts.get("month"), parts.get("day")].join("-") +
      "T00:00:00.000Z",
  );
}
export async function recordActivity(
  tx: Prisma.TransactionClient,
  userId: string,
  now: Date,
  lessonsCompleted: number,
  quizzesTaken: number,
  minutesStudied: number,
) {
  const user = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    select: { timezone: true },
  });
  const day = localDay(user.timezone, now);
  await tx.userActivityDay.upsert({
    where: { userId_day: { userId, day } },
    create: { userId, day, lessonsCompleted, quizzesTaken, minutesStudied },
    update: {
      lessonsCompleted: { increment: lessonsCompleted },
      quizzesTaken: { increment: quizzesTaken },
      minutesStudied: { increment: minutesStudied },
    },
  });
  const previous = await tx.userStreak.findUnique({ where: { userId } });
  const last = previous?.lastActiveDate?.getTime();
  const delta = day.getTime() - (last ?? 0);
  if (last !== undefined && delta <= 0) return;
  const currentDays = delta === dayMs ? (previous?.currentDays ?? 0) + 1 : 1;
  const longestDays = Math.max(previous?.longestDays ?? 0, currentDays);
  const data = { currentDays, longestDays, lastActiveDate: day };
  await tx.userStreak.upsert({
    where: { userId },
    create: { userId, ...data },
    update: data,
  });
}
export function streakView(
  timezone: string,
  row: {
    currentDays: number;
    longestDays: number;
    lastActiveDate: Date | null;
  } | null,
  activeDays: number,
  now: Date,
) {
  const today = localDay(timezone, now);
  return {
    today: today.toISOString().slice(0, 10),
    current:
      row?.lastActiveDate &&
      today.getTime() - row.lastActiveDate.getTime() <= dayMs
        ? row.currentDays
        : 0,
    longest: row?.longestDays ?? 0,
    activeDays,
  };
}
