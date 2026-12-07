import { Worker, WaitingChildrenError, UnrecoverableError } from "bullmq";
import { z } from "zod";
import { BudgetExceeded, settleAbandonedUsage } from "@myllabus/ai";
import {
  buildDiagnosticsSchema,
  generationConfig,
  infrastructureFailure,
  withDependency,
} from "@myllabus/config";
import { getDatabase } from "@myllabus/db";
import { dispatchBuildQueue, noteLlmBudgetExhausted } from "@myllabus/core";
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
import {
  classifyFailure,
  dependencyDiagnostic,
  outputIssues,
  readDependencyFailures,
  rememberDependencyFailure,
} from "./failure.ts";
import { logger } from "../logger.ts";

const terminalFailure = z.object({
  code: z.string().regex(/^[A-Z][A-Z0-9_]{1,63}$/),
  diagnostics: buildDiagnosticsSchema,
});

function savedFailure(reason: string) {
  try {
    return terminalFailure.safeParse(JSON.parse(reason)).data;
  } catch {
    return undefined;
  }
}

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
      } else if (await job.isFailed()) {
        const failure = savedFailure(job.failedReason);
        if (failure)
          await failCourse(row.id, failure.code, failure.diagnostics);
        else if (job.failedReason === "job stalled more than allowable limit")
          await failCourse(row.id, "JOB_FAILED", [
            { service: "queue", code: "JOB_STALLED" },
          ]);
        else await failCourse(row.id, "JOB_FAILED");
      }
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
    const isParent = name === queueNames.courseGenerate;
    // Parent builds log at info; the many child fetches and the 30 s maintenance tick at debug.
    const level = isParent ? "info" : "debug";
    const worker: Worker<unknown, unknown> = new Worker<
      unknown,
      unknown,
      string
    >(
      name,
      async (job, token) => {
        const generationId = z
          .object({ generationId: z.string() })
          .safeParse(job.data).data?.generationId;
        const meta = {
          queue: name,
          jobId: job.id,
          generationId,
          attempt: job.attemptsMade + 1,
          attempts: job.opts.attempts ?? 1,
        };
        const startedAt = Date.now();
        logger[level](meta, "Job picked up");
        try {
          if (name === queueNames.maintenance) {
            await reconcile();
            return;
          }
          if (isParent) {
            if (!token) throw new Error("MISSING_WORKER_LOCK");
            await processCourse(job, token, transport);
            logger.info(
              { ...meta, durationMs: Date.now() - startedAt },
              "Job finished",
            );
            return;
          }
          const value = await processChild(job, transport);
          logger.debug(
            { ...meta, durationMs: Date.now() - startedAt },
            "Job finished",
          );
          return value;
        } catch (error) {
          if (error instanceof WaitingChildrenError) {
            logger[level](meta, "Job waiting for child jobs");
            throw error;
          }
          if (error instanceof BudgetExceeded && error.scope === "daily")
            await noteLlmBudgetExhausted().catch(() => undefined);
          const outcome = classifyFailure(error, isParent);
          const diagnostic = dependencyDiagnostic(error);
          const errorName = error instanceof Error ? error.name : typeof error;
          const durationMs = Date.now() - startedAt;
          if (outcome.action === "skip") {
            logger.warn(
              { ...meta, reason: outcome.reason, durationMs },
              "Job skipped: provider daily cap reached",
            );
            if (generationId)
              await rememberDependencyFailure(generationId, diagnostic);
            await job.log("Provider daily cap reached").catch(() => undefined);
            throw new UnrecoverableError("PROVIDER_EXHAUSTED");
          }
          if (outcome.action === "rate-limit") {
            logger.warn(
              { ...meta, reason: outcome.reason, retryMs: outcome.retryMs },
              "Job rate limited",
            );
            await withDependency("queue", () =>
              queueFor(name).rateLimit(outcome.retryMs),
            );
            throw Worker.RateLimitError();
          }
          // The job log outlives the process log, so schema paths are kept there too.
          const issues = outputIssues(error);
          await job
            .log(
              issues ? outcome.reason + " " + issues.join(" ") : outcome.reason,
            )
            .catch(() => undefined);
          const lastAttempt =
            outcome.permanent ||
            job.attemptsMade + 1 >= (job.opts.attempts ?? 5);
          logger[lastAttempt ? "error" : "warn"](
            {
              ...meta,
              reason: outcome.reason,
              errorName,
              ...(issues ? { outputIssues: issues } : {}),
              permanent: outcome.permanent,
              willRetry: !lastAttempt,
              durationMs,
            },
            lastAttempt ? "Job failed" : "Job attempt failed, retrying",
          );
          if (isParent && lastAttempt) {
            const id = generationPayload.parse(job.data).generationId;
            const diagnostics = diagnostic
              ? [diagnostic]
              : outcome.courseCode === "SYLLABUS_NO_EVIDENCE"
                ? await readDependencyFailures(id)
                : [];
            logger.error(
              {
                ...meta,
                code: outcome.courseCode,
                reason: outcome.reason,
                diagnostics,
              },
              "Course generation failed",
            );
            try {
              await failCourse(id, outcome.courseCode, diagnostics);
            } catch (persistError) {
              const storage = infrastructureFailure(persistError);
              if (
                storage &&
                !diagnostics.some(({ service }) => service === storage.service)
              )
                diagnostics.push(storage);
              // Reconciliation replays the same safe details once storage is reachable again.
              const payload = JSON.stringify({
                code: outcome.courseCode,
                diagnostics,
              });
              if (outcome.permanent) throw new UnrecoverableError(payload);
              throw new Error(payload);
            }
          } else if (lastAttempt && generationId) {
            await rememberDependencyFailure(generationId, diagnostic);
          }
          if (outcome.permanent)
            throw new UnrecoverableError("PERMANENT_FAILURE");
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
