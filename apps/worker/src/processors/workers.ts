import { Worker, WaitingChildrenError, UnrecoverableError } from "bullmq";
import {
  BudgetExceeded,
  settleAbandonedUsage,
  ModelRequestError,
  ProviderCapExceeded,
} from "@myllabus/ai";
import { generationConfig } from "@myllabus/config";
import { getDatabase } from "@myllabus/db";
import { dispatchBuildQueue, noteLlmBudgetExhausted } from "@myllabus/core";
import {
  ProviderBusy,
  ProviderError,
  ProviderExhausted,
} from "@myllabus/ingest";
import {
  queueFor,
  queueNames,
  workerConnection,
  closeQueues,
  enqueueGeneration,
  generationJobId,
  generationPayload,
} from "@myllabus/queue";
import type { Transport } from "./sources.ts";
import {
  processCourse,
  processChild,
  failCourse,
  refundFailedGeneration,
} from "./course-generate.ts";

async function reconcile() {
  await settleAbandonedUsage();
  const db = getDatabase();
  let cursor: string | undefined;
  for (;;) {
    const rows = await db.generationJob.findMany({
      where: {
        OR: [
          { status: { in: ["RUNNING", "QUEUED"] } },
          { status: "FAILED", requests: { some: { resolution: null } } },
        ],
        ...(cursor ? { id: { gt: cursor } } : {}),
      },
      orderBy: { id: "asc" },
      take: 100,
      select: { id: true, status: true, bullmqJobId: true },
    });
    for (const row of rows) {
      if (row.status === "FAILED") {
        await refundFailedGeneration(row.id);
        continue;
      }
      // Resumed sessions run under "course-generate-<id>-s<session>".
      const bullmqId = row.bullmqJobId ?? generationJobId(row.id);
      const job = await queueFor(queueNames.courseGenerate).getJob(bullmqId);
      if (!job) {
        const session = /-s(\d+)$/.exec(bullmqId)?.[1];
        await enqueueGeneration(row.id, session ? Number(session) : 1);
      } else if (await job.isFailed()) await failCourse(row.id, "JOB_FAILED");
    }
    cursor = rows.at(-1)?.id;
    if (rows.length < 100) break;
  }
  // The persistent build queue starts waiting builds once their blocking quota resets.
  await dispatchBuildQueue();
}
export async function startGenerationWorkers(
  onError: () => void,
  transport?: Transport,
) {
  const c = generationConfig();
  const connection = workerConnection();
  const configs = [
    { name: queueNames.courseGenerate, concurrency: 2 },
    { name: queueNames.sourceDiscover, concurrency: 4 },
    {
      name: queueNames.ingestWeb,
      concurrency: c.FIRECRAWL_GLOBAL_CONCURRENCY,
      limiter: { max: c.FIRECRAWL_GLOBAL_RPM, duration: 60000 },
    },
    {
      name: queueNames.ingestYoutube,
      concurrency: 2,
      limiter: { max: c.TRANSCRIPT_RPM, duration: 60000 },
    },
    {
      name: queueNames.ingestGithub,
      concurrency: 4,
      limiter: { max: c.GITHUB_RPM, duration: 60000 },
    },
    { name: queueNames.lessonEnrich, concurrency: 4 },
    { name: queueNames.ingestReference, concurrency: 4 },
    { name: queueNames.embedBatch, concurrency: 2 },
    { name: queueNames.maintenance, concurrency: 1 },
  ];
  await queueFor(queueNames.ingestWeb).setGlobalConcurrency(
    c.FIRECRAWL_GLOBAL_CONCURRENCY,
  );
  await queueFor(queueNames.maintenance).upsertJobScheduler(
    "dispatch-generations",
    { every: 30000 },
    { name: "dispatch", data: {} },
  );
  const workers = configs.map(({ name, ...config }) => {
    const worker: Worker<unknown, unknown> = new Worker<
      unknown,
      unknown,
      string
    >(
      name,
      async (job, token) => {
        try {
          if (name === queueNames.maintenance) {
            await reconcile();
            return;
          }
          if (name === queueNames.courseGenerate) {
            if (!token) throw new Error("Missing worker lock");
            await processCourse(job, token, transport);
            return;
          }
          return await processChild(job, transport);
        } catch (error) {
          if (error instanceof WaitingChildrenError) throw error;
          const providerError =
            error instanceof ProviderError ||
            error instanceof ModelRequestError;
          if (error instanceof BudgetExceeded && error.scope === "daily")
            await noteLlmBudgetExhausted().catch(() => undefined);
          // A spent 24-hour cap: children skip their source, the parent waits for the reset.
          const daily =
            (error instanceof ProviderCapExceeded && error.daily) ||
            error instanceof ProviderExhausted;
          if (daily && name !== queueNames.courseGenerate) {
            await job.log("Provider daily cap reached");
            throw new UnrecoverableError("PROVIDER_EXHAUSTED");
          }
          if (
            error instanceof ProviderBusy ||
            error instanceof ProviderCapExceeded ||
            (providerError && error.status === 429) ||
            (error instanceof BudgetExceeded && error.scope === "daily")
          ) {
            const ms =
              error instanceof BudgetExceeded
                ? 60000
                : Math.min(error.retryMs, 300000);
            await queueFor(name).rateLimit(ms);
            throw Worker.RateLimitError();
          }
          // Record only known categories and status codes; SDK messages may contain credentials.
          const reason = providerError
            ? "HTTP " + error.status.toString()
            : error instanceof Error &&
                [
                  "NO_QUIZ_EVIDENCE",
                  "INVALID_QUIZ_EVIDENCE",
                  "INVALID_LESSON_EVIDENCE",
                  "MODEL_OUTPUT_LINK",
                ].includes(error.message)
              ? error.message
              : "Provider, validation or storage failure";
          await job.log(reason);
          const permanent =
            error instanceof UnrecoverableError ||
            reason === "NO_QUIZ_EVIDENCE" ||
            error instanceof BudgetExceeded ||
            (providerError &&
              error.status >= 400 &&
              error.status < 500 &&
              error.status !== 408);
          if (
            name === queueNames.courseGenerate &&
            (permanent || job.attemptsMade + 1 >= (job.opts.attempts ?? 5))
          ) {
            await failCourse(
              generationPayload.parse(job.data).generationId,
              error instanceof UnrecoverableError
                ? error.message
                : "GENERATION_FAILED",
            );
          }
          if (permanent) throw new UnrecoverableError("PERMANENT_FAILURE");
          throw new Error("TRANSIENT_PROVIDER_OR_STORAGE_FAILURE");
        }
      },
      { connection, ...config },
    );
    worker.on("error", onError);
    return worker;
  });
  await reconcile();
  return async () => {
    await Promise.all(workers.map((w) => w.close()));
    connection.disconnect();
    await closeQueues();
  };
}
