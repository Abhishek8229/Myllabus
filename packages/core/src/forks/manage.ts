import { randomUUID } from "node:crypto";
import {
  courseLessonLimit,
  supportedCourseLessonLimit,
} from "@myllabus/config";
import { getDatabase, copyCurriculum } from "@myllabus/db";
import type { Prisma } from "@myllabus/db";
import { courseTypeSchema, reviseForkLesson } from "@myllabus/ai";
import type { CourseType } from "@myllabus/ai";
import { assertNoAbuseCooldown, guardField } from "../guard/screen.ts";
import {
  admit,
  AccessError,
  courseId,
  hasUnlimitedAccess,
  readable,
} from "../courses/access.ts";
import { buildSelect, buildView } from "../build/status.ts";
import { isShortDeepMastery } from "../build/session.ts";
import { curatedArtifactModel } from "../courses/curated.ts";
import { z } from "zod";
const title = z.string().trim().min(1).max(200),
  version = z.number().int().positive(),
  target = z.enum(["module", "lesson"]),
  uuid = z.uuid();
const command = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("update"),
    version,
    title: title.optional(),
    visibility: z.enum(["PUBLIC", "UNLISTED", "PRIVATE"]).optional(),
    status: z.enum(["DRAFT", "PUBLISHED"]).optional(),
  }),
  z.strictObject({
    action: z.literal("rename"),
    version,
    target,
    id: uuid,
    title,
  }),
  z.strictObject({ action: z.literal("remove"), version, target, id: uuid }),
  z.strictObject({
    action: z.literal("reorder"),
    version,
    target,
    ids: z.array(uuid).min(1).max(supportedCourseLessonLimit),
    moduleId: uuid.optional(),
  }),
  z.strictObject({ action: z.literal("delete"), version }),
  z.strictObject({
    action: z.literal("regenerate"),
    version,
    target,
    id: uuid,
  }),
]);
type Tx = Prisma.TransactionClient;
function assertNever(value: never): never {
  throw new Error("Unknown fork command: " + JSON.stringify(value));
}
async function lock(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM courses WHERE id=${courseId(id)}::uuid FOR UPDATE`;
}
async function editable(tx: Tx, actor: string, id: string) {
  const row = await tx.course.findFirst({
    where: { id: courseId(id), deletedAt: null },
    select: { kind: true, ownerId: true, version: true },
  });
  if (!row) throw new AccessError(404, "NOT_FOUND");
  if (row.kind !== "FORK" || row.ownerId !== actor)
    throw new AccessError(403, "FORBIDDEN");
  return row;
}
const trackBrief = z.object({
  studyBudget: z.object({ courseType: courseTypeSchema }).optional(),
});
/**
 * The course type of the generation behind a course (or its fork root), as in the public
 * library: a brief without a study budget, or no generation at all, is Deep Mastery.
 */
async function courseTrack(rootId: string): Promise<CourseType> {
  const job = await getDatabase().generationJob.findUnique({
    where: { courseId: rootId },
    select: { planningBrief: true },
  });
  return (
    trackBrief.safeParse(job?.planningBrief).data?.studyBudget?.courseType ??
    "DEEP_MASTERY"
  );
}
export async function readCourse(actor: string | null, id: string, ip: string) {
  await admit("read", actor, ip);
  const row = await getDatabase().course.findFirst({
    where: { id: courseId(id), ...readable(actor) },
    select: {
      id: true,
      title: true,
      summary: true,
      prerequisites: true,
      status: true,
      visibility: true,
      kind: true,
      ownerId: true,
      level: true,
      estimatedMinutes: true,
      upvoteCount: true,
      upvotes: {
        where: { userId: actor ?? "" },
        select: { userId: true },
        take: 1,
      },
      forkCount: true,
      enrollmentCount: true,
      parentCourseId: true,
      rootCourseId: true,
      version: true,
      skillTreeEdges: { select: { fromLessonId: true, toLessonId: true } },
      modules: {
        orderBy: { position: "asc" },
        select: {
          id: true,
          title: true,
          position: true,
          lessons: {
            orderBy: { position: "asc" },
            select: {
              id: true,
              title: true,
              position: true,
              summary: true,
              objectives: true,
              sourceUrl: true,
              sourceType: true,
              sourceTitle: true,
              sourceAuthor: true,
              sourceLicense: true,
              youtubeVideoId: true,
              videoStartSeconds: true,
              videoEndSeconds: true,
              contentCompleteness: true,
              quizModel: true,
              estimatedMinutes: true,
              alternates: {
                orderBy: { rank: "asc" },
                select: {
                  rank: true,
                  sourceType: true,
                  sourceUrl: true,
                  sourceTitle: true,
                  sourceAuthor: true,
                  sourceLicense: true,
                  contentCompleteness: true,
                  estimatedMinutes: true,
                },
              },
            },
          },
        },
      },
      build: { select: buildSelect },
    },
  });
  if (!row) throw new AccessError(404, "NOT_FOUND");
  // The owner's user ID stays server-side; readers only learn whether they own the course.
  const { ownerId, skillTreeEdges, upvotes, build, modules, ...course } = row;
  const view = build
    ? buildView(build, new Date(), await hasUnlimitedAccess(actor))
    : null;
  const track = await courseTrack(row.rootCourseId ?? row.id);
  return {
    ...course,
    modules: modules.map((module) => ({
      ...module,
      lessons: module.lessons.map(({ quizModel, ...lesson }) => ({
        ...lesson,
        ...(quizModel === curatedArtifactModel
          ? { curatedQuiz: true as const }
          : {}),
      })),
    })),
    track,
    // Only a finished build has its final length: minutes grow as lessons are verified.
    shortForTrack:
      (!view || view.status === "COMPLETE") &&
      isShortDeepMastery(track, row.estimatedMinutes),
    build: view,
    isOwner: actor !== null && ownerId === actor,
    viewerUpvoted: upvotes.length > 0,
    edges: skillTreeEdges.map((e) => ({
      from: e.fromLessonId,
      to: e.toLessonId,
    })),
  };
}
export async function forkCourse(actor: string, id: string, ip: string) {
  await admit("fork", actor, ip);
  return getDatabase().$transaction(
    async (tx) => {
      await lock(tx, id);
      const src = await tx.course.findFirst({
        where: { id, ...readable(actor) },
        include: { _count: { select: { lessons: true } } },
      });
      if (!src) throw new AccessError(404, "NOT_FOUND");
      if (src._count.lessons > courseLessonLimit())
        throw new AccessError(422, "FORK_LESSON_LIMIT");
      const {
        title,
        summary,
        prerequisites,
        topic,
        level,
        steerDirection,
        language,
        tags,
        estimatedMinutes,
      } = src;
      const fork = await tx.course.create({
        data: {
          title,
          summary,
          prerequisites,
          topic,
          level,
          steerDirection,
          language,
          tags,
          estimatedMinutes,
          slug: "fork-" + randomUUID(),
          kind: "FORK",
          visibility: "PRIVATE",
          status: "DRAFT",
          ownerId: actor,
          parentCourseId: id,
          rootCourseId: src.rootCourseId ?? id,
          forkedAt: new Date(),
        },
        select: { id: true, version: true },
      });
      await copyCurriculum(tx, id, fork.id);
      return fork;
    },
    { isolationLevel: "ReadCommitted", timeout: 30000 },
  );
}
export async function editCourse(
  actor: string,
  id: string,
  input: unknown,
  ip: string,
) {
  await admit("edit", actor, ip);
  const db = getDatabase(),
    owned = await editable(db, actor, id),
    parsed = command.safeParse(input);
  if (!parsed.success) throw new AccessError(422, "INVALID_EDIT");
  const edit = parsed.data;
  // Titles are public on published forks, and a lesson title travels to the model on
  // "regenerate", so explicit and injection text is refused before anything is written.
  const newTitle =
    edit.action === "update" || edit.action === "rename"
      ? edit.title
      : undefined;
  if (newTitle) {
    const who = { actor, ip };
    await assertNoAbuseCooldown(who);
    await guardField("title", newTitle, who, {
      classifier: false,
      submitted: true,
    });
  }
  if (owned.version !== edit.version)
    throw new AccessError(409, "STALE_VERSION");
  const regenerated: {
    id: string;
    artifact: Awaited<ReturnType<typeof reviseForkLesson>>;
  }[] = [];
  if (edit.action === "regenerate") {
    const rows = await db.lesson.findMany({
      where: {
        courseId: id,
        ...(edit.target === "lesson" ? { id: edit.id } : { moduleId: edit.id }),
      },
    });
    if (!rows.length) throw new AccessError(404, "NOT_FOUND");
    if (rows.length > courseLessonLimit())
      throw new AccessError(422, "TOO_MANY_LESSONS");
    for (const row of rows) {
      if (row.contentCompleteness !== "FULL_TEXT")
        throw new AccessError(422, "SOURCE_TEXT_REQUIRED");
      await admit("artifact", actor, ip);
      const chunk = await db.lessonChunk.findUnique({
        where: { lessonId_ordinal: { lessonId: row.id, ordinal: 0 } },
      });
      if (!chunk) throw new AccessError(422, "SOURCE_TEXT_REQUIRED");
      const artifact = await reviseForkLesson(row.title, chunk.text, {
        userId: actor,
      });
      regenerated.push({ id: row.id, artifact });
    }
  }
  return db.$transaction(
    async (tx) => {
      await lock(tx, id);
      const current = await editable(tx, actor, id);
      if (current.version !== edit.version)
        throw new AccessError(409, "STALE_VERSION");
      const data: Prisma.CourseUpdateInput = { version: { increment: 1 } };
      switch (edit.action) {
        case "update":
          if (edit.title) data.title = edit.title;
          if (edit.visibility) data.visibility = edit.visibility;
          if (edit.status) {
            data.status = edit.status;
            data.publishedAt = edit.status === "PUBLISHED" ? new Date() : null;
          }
          break;
        case "delete":
          data.deletedAt = new Date();
          break;
        case "remove":
        case "rename": {
          const where = { courseId: id, id: edit.id };
          const result =
            edit.action === "remove"
              ? edit.target === "module"
                ? await tx.module.deleteMany({ where })
                : await tx.lesson.deleteMany({ where })
              : edit.target === "module"
                ? await tx.module.updateMany({
                    where,
                    data: { title: edit.title },
                  })
                : await tx.lesson.updateMany({
                    where,
                    data: { title: edit.title },
                  });
          if (!result.count) throw new AccessError(404, "NOT_FOUND");
          if (edit.action === "remove")
            data.estimatedMinutes =
              (
                await tx.lesson.aggregate({
                  where: { courseId: id },
                  _sum: { estimatedMinutes: true },
                })
              )._sum.estimatedMinutes ?? 0;
          break;
        }
        case "reorder": {
          if ((edit.target === "lesson") !== Boolean(edit.moduleId))
            throw new AccessError(422, "INVALID_REORDER");
          const rows =
            edit.target === "module"
              ? await tx.module.findMany({ where: { courseId: id } })
              : await tx.lesson.findMany({
                  where: { courseId: id, moduleId: edit.moduleId ?? "" },
                });
          const ids = new Set(rows.map((r) => r.id));
          if (
            edit.ids.length !== ids.size ||
            !edit.ids.every((i) => ids.delete(i))
          )
            throw new AccessError(422, "INVALID_REORDER");
          const occupied = new Set(rows.map((r) => r.position));
          for (const [i] of edit.ids.entries()) occupied.add((i + 1) * 1024);
          const move = async (key: string, pos: number) => {
            const where = { courseId: id, id: key };
            if (edit.target === "module")
              await tx.module.updateMany({ where, data: { position: pos } });
            else await tx.lesson.updateMany({ where, data: { position: pos } });
          };
          let spare = 0;
          for (const key of edit.ids) {
            while (occupied.has(spare)) spare++;
            await move(key, spare++);
          }
          for (const [i, key] of edit.ids.entries())
            await move(key, (i + 1) * 1024);
          break;
        }
        case "regenerate": {
          // Revise the lesson description while preserving its pinned quiz and learner attempts.
          for (const { id: lessonId, artifact } of regenerated)
            await tx.lesson.update({
              where: { courseId_id: { id: lessonId, courseId: id } },
              data: {
                summary: artifact.summary,
              },
            });
          break;
        }
        default:
          return assertNever(edit);
      }
      return tx.course.update({
        where: { id, version: edit.version },
        data,
        select: { id: true, version: true },
      });
    },
    { isolationLevel: "ReadCommitted", timeout: 30000 },
  );
}
