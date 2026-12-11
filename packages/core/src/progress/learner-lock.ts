// One lock order for every transaction that writes a learner's progress next to a course:
//   1. learner advisory locks, pg_advisory_xact_lock(hashtextextended(userId, 5)), in sorted order
//   2. then the `courses` row (FOR SHARE, an UPDATE, or an insert whose trigger updates it)
// Progress, notes and quiz writes (guardCourse), intake cache hits and topic assembly all follow
// it, so two of them can never each hold the lock the other is waiting for.
import type { Prisma } from "@myllabus/db";

/** Takes the learner advisory locks for `userIds`, deduplicated and in ascending order. */
export async function lockLearners(
  tx: Prisma.TransactionClient,
  userIds: Iterable<string>,
) {
  const sorted = [...new Set(userIds)].sort();
  for (const userId of sorted)
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${userId},5))`;
  return sorted;
}
