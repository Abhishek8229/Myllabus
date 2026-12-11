import { snapshotSchema } from "@myllabus/ai";
import { planEdges } from "../skill-tree/plan.ts";
import { generationConfig } from "@myllabus/config";
import { getDatabase } from "@myllabus/db";
import { enqueueGeneration, generationJobId } from "@myllabus/queue";
import {
  AccessError,
  accessUseCase,
  admit,
  courseId,
  hasUnlimitedAccess,
  readable,
} from "../courses/access.ts";
import { resumeState, sessionWindow } from "./session.ts";

export const buildSelect = {
  plan: true,
  status: true,
  session: true,
  sessionDeadlineAt: true,
  pauseReason: true,
  exhaustedProvider: true,
  pausedAt: true,
  resumeAvailableAt: true,
  completedAt: true,
  topics: {
    orderBy: { position: "asc" },
    select: {
      key: true,
      title: true,
      objectives: true,
      moduleId: true,
      position: true,
      status: true,
      lessonId: true,
      alternateShortfall: true,
    },
  },
} as const;

interface BuildRow {
  plan: unknown;
  status: "BUILDING" | "PAUSED" | "COMPLETE";
  session: number;
  sessionDeadlineAt: Date;
  pauseReason:
    | "SESSION_TIMEOUT"
    | "PROVIDER_EXHAUSTED"
    | "BUDGET_EXHAUSTED"
    | "BUILD_ERROR"
    | null;
  exhaustedProvider: string | null;
  pausedAt: Date | null;
  resumeAvailableAt: Date | null;
  completedAt: Date | null;
  topics: {
    key: string;
    title: string;
    objectives: string[];
    moduleId: string;
    position: number;
    status: "PENDING" | "BUILDING" | "READY" | "UNAVAILABLE";
    lessonId: string | null;
    alternateShortfall: number | null;
  }[];
}

/** The learner-facing build state. Dates cross the boundary as ISO strings. */
export function buildView(
  build: BuildRow,
  now = new Date(),
  unlimited = false,
) {
  const snapshot = snapshotSchema.parse(build.plan);
  const edges =
    "schemaVersion" in snapshot
      ? snapshot.reducedHardEdges
      : planEdges(snapshot);
  const resume = resumeState(build, now, unlimited);
  const count = (status: BuildRow["topics"][number]["status"]) =>
    build.topics.filter((t) => t.status === status).length;
  return {
    status: build.status,
    session: build.session,
    total: build.topics.length,
    outcomes:
      "schemaVersion" in snapshot
        ? snapshot.courseOutcomes.map((o) => o.performance)
        : [],
    readyCount: count("READY"),
    pendingCount: count("PENDING") + count("BUILDING"),
    unavailableCount: count("UNAVAILABLE"),
    sessionEndsAt: build.sessionDeadlineAt.toISOString(),
    pauseReason: build.pauseReason,
    exhaustedProvider: build.exhaustedProvider,
    pausedAt: build.pausedAt?.toISOString() ?? null,
    resumeAvailableAt: build.resumeAvailableAt?.toISOString() ?? null,
    completedAt: build.completedAt?.toISOString() ?? null,
    canResume: resume.canResume,
    resumeInSeconds: resume.retryAfterSeconds,
    topics: build.topics.map((t) => ({
      key: t.key,
      prerequisiteKeys: edges.filter((e) => e.to === t.key).map((e) => e.from),
      title: t.title,
      objectives: t.objectives,
      moduleId: t.moduleId,
      position: t.position,
      status: t.status,
      lessonId: t.lessonId,
      alternateShortfall: t.alternateShortfall,
    })),
  };
}
export type BuildView = ReturnType<typeof buildView>;

export const readCourseBuild = accessUseCase(
  async (actor: string | null, raw: string, ip: string) => {
    await admit("read", actor, ip);
    const course = await getDatabase().course.findFirst({
      where: { id: courseId(raw), ...readable(actor) },
      select: { build: { select: buildSelect } },
    });
    if (!course) throw new AccessError(404, "NOT_FOUND");
    return course.build
      ? buildView(course.build, new Date(), await hasUnlimitedAccess(actor))
      : null;
  },
);

/**
 * "Resume Course Build": any enrolled learner can start the next session once
 * BUILD_RESUME_DELAY_MS has passed since the pause. The job returns to the queue under a new
 * BullMQ ID, and the per-job LLM budget applies to the new session.
 */
export const resumeCourseBuild = accessUseCase(
  async (actor: string, raw: string, ip: string) => {
    const id = courseId(raw);
    await admit("edit", actor, ip);
    const unlimited = await hasUnlimitedAccess(actor);
    const c = generationConfig();
    const db = getDatabase();
    const resumed = await db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT course_id FROM course_builds WHERE course_id=${id}::uuid FOR UPDATE`;
        const build = await tx.courseBuild.findUnique({
          where: { courseId: id },
          select: {
            status: true,
            session: true,
            resumeAvailableAt: true,
            generationJobId: true,
          },
        });
        if (!build) throw new AccessError(404, "NOT_FOUND");
        const enrolled = await tx.enrollment.findUnique({
          where: { userId_courseId: { userId: actor, courseId: id } },
          select: { userId: true },
        });
        if (!enrolled) throw new AccessError(403, "NOT_ENROLLED");
        if (build.status !== "PAUSED")
          throw new AccessError(409, "BUILD_NOT_PAUSED");
        const now = new Date();
        if (!resumeState(build, now, unlimited).canResume)
          throw new AccessError(409, "RESUME_LOCKED");
        const session = build.session + 1;
        await tx.courseBuild.update({
          where: { courseId: id },
          data: {
            status: "BUILDING",
            session,
            ...sessionWindow(now, c.GENERATION_SESSION_MS),
            pauseReason: null,
            exhaustedProvider: null,
            pausedAt: null,
            resumeAvailableAt: null,
          },
        });
        const changed = await tx.generationJob.updateMany({
          where: { id: build.generationJobId, status: "PAUSED" },
          data: {
            status: "QUEUED",
            bullmqJobId: generationJobId(build.generationJobId, session),
            costMicroUsd: 0,
            errorCode: null,
            errorMessage: null,
          },
        });
        if (!changed.count) throw new AccessError(409, "BUILD_NOT_PAUSED");
        return { generationId: build.generationJobId, session };
      },
      { isolationLevel: "ReadCommitted" },
    );
    // Maintenance re-dispatches a committed QUEUED job if this enqueue is lost.
    await enqueueGeneration(resumed.generationId, resumed.session).catch(
      () => undefined,
    );
    const build = await db.courseBuild.findUniqueOrThrow({
      where: { courseId: id },
      select: buildSelect,
    });
    return buildView(build);
  },
);
