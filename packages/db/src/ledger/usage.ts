import { getDatabase } from "../index.ts";
import type { Prisma } from "../index.ts";
import { generationConfig } from "@myllabus/config";

export class BudgetExceeded extends Error {
  readonly scope: "daily" | "job";
  constructor(scope: "daily" | "job") {
    super("BUDGET_" + scope.toUpperCase());
    this.scope = scope;
  }
}
type Charge = Pick<
  Prisma.LlmUsageUncheckedCreateInput,
  | "operation"
  | "provider"
  | "model"
  | "generationJobId"
  | "promptVersion"
  | "userId"
>;
// A pessimistic charge survives a crash or an ambiguous provider timeout.
export async function reserveUsage(charge: Charge, maximum: number) {
  const cfg = generationConfig();
  const db = getDatabase();
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(138331917)`;
      const start = new Date();
      start.setUTCHours(0, 0, 0, 0);
      const daily = await tx.llmUsage.aggregate({
        where: { createdAt: { gte: start } },
        _sum: { costMicroUsd: true },
      });
      const pending = await tx.usageReservation.aggregate({
        where: { createdAt: { gte: start } },
        _sum: { costMicroUsd: true },
      });
      if (
        (daily._sum.costMicroUsd ?? 0) +
          (pending._sum.costMicroUsd ?? 0) +
          maximum >
        Math.round(cfg.LLM_DAILY_BUDGET_USD * 1e6)
      )
        throw new BudgetExceeded("daily");
      if (charge.generationJobId) {
        const job = await tx.generationJob.findUniqueOrThrow({
          where: { id: charge.generationJobId },
        });
        if (
          job.costMicroUsd + maximum >
          Math.round(cfg.LLM_JOB_BUDGET_USD * 1e6)
        )
          throw new BudgetExceeded("job");
        await tx.generationJob.update({
          where: { id: job.id },
          data: { costMicroUsd: { increment: maximum } },
        });
      }
      return tx.usageReservation.create({
        data: { ...charge, costMicroUsd: maximum },
      });
    },
    { isolationLevel: "ReadCommitted" },
  );
}
export async function settleUsage(
  charge: Awaited<ReturnType<typeof reserveUsage>>,
  inputTokens: number,
  outputTokens: number,
  costMicroUsd: number,
  succeeded: boolean,
) {
  const db = getDatabase();
  await db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(138331917)`;
      const consumed = await tx.usageReservation.deleteMany({
        where: { id: charge.id },
      });
      if (!consumed.count) return;
      const user = charge.userId
        ? await tx.user.findUnique({
            where: { id: charge.userId },
            select: { id: true },
          })
        : null;
      const job = charge.generationJobId
        ? await tx.generationJob.findUnique({
            where: { id: charge.generationJobId },
            select: { id: true },
          })
        : null;
      await tx.llmUsage.create({
        data: {
          ...charge,
          userId: user?.id ?? null,
          generationJobId: job?.id ?? null,
          inputTokens,
          outputTokens,
          costMicroUsd,
          succeeded,
          latencyMs: Math.min(
            2_147_483_647,
            Math.max(0, Date.now() - charge.createdAt.getTime()),
          ),
        },
      });
      if (job)
        await tx.generationJob.update({
          where: { id: job.id },
          data: {
            costMicroUsd: { increment: costMicroUsd - charge.costMicroUsd },
          },
        });
    },
    { isolationLevel: "ReadCommitted" },
  );
}

export async function settleAbandonedUsage() {
  // Provider timeouts are at most one minute. Preserve the maximum charge if a worker died mid-call.
  const rows = await getDatabase().usageReservation.findMany({
    where: { createdAt: { lt: new Date(Date.now() - 10 * 60_000) } },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
  for (const row of rows) await settleUsage(row, 0, 0, row.costMicroUsd, false);
}
