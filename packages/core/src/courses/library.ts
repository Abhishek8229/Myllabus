import { z } from "zod";
import { getDatabase } from "@myllabus/db";
import {
  AccessError,
  accessUseCase,
  admit,
  courseId,
  readable,
} from "./access.ts";

export const sourceKinds = [
  "video",
  "article",
  "paper",
  "qa",
  "wiki",
  "repo",
] as const;
export type SourceKind = (typeof sourceKinds)[number];
interface BrowseRow {
  id: string;
  title: string;
  summary: string;
  estimatedMinutes: number;
  kind: "CANONICAL" | "FORK";
  level: "BEGINNER" | "INTERMEDIATE" | "ADVANCED";
  upvoteCount: number;
  forkCount: number;
  enrollmentCount: number;
  lessonCount: number;
  sourceMix: SourceKind[];
  viewerUpvoted: boolean;
  forkedFrom: { id: string; title: string; owner: string | null } | null;
}
const querySchema = z.strictObject({
  q: z.string().trim().max(160).default(""),
  sort: z.enum(["trending", "top", "new"]).default("trending"),
  level: z.enum(["BEGINNER", "INTERMEDIATE", "ADVANCED"]).optional(),
  // "readme" is the filter's earlier name for repositories; old links keep working.
  source: z
    .union([
      z.enum(sourceKinds),
      z.literal("readme").transform(() => "repo" as const),
    ])
    .optional(),
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});
// One mapping for the filter and the card badges: Video, Articles & Guides, Papers, Q&A, Wiki,
// Repos. The same CASE appears twice in the query below; keep them identical.
export const listCourses = accessUseCase(searchCourses);
/** The public library search behind `listCourses`, for use cases that compose it. */
export async function searchCourses(
  actor: string | null,
  ip: string,
  input: unknown,
) {
  const parsed = querySchema.safeParse(input);
  if (!parsed.success) throw new AccessError(422, "INVALID_FILTER");
  await admit("read", actor, ip);
  const { q, sort, level, source, cursor, limit } = parsed.data;
  const pattern = "%" + q.replace(/[\\%_]/g, "\\$&") + "%";
  const rows = await getDatabase().$queryRaw<BrowseRow[]>`
      WITH eligible AS (
        SELECT id,
          CASE ${sort}
            WHEN 'top' THEN upvote_count::double precision
            WHEN 'new' THEN extract(epoch FROM published_at)::double precision
            ELSE log(10, greatest(upvote_count, 1))::double precision +
              extract(epoch FROM published_at)::double precision / 45000
          END AS score
        FROM courses c
        WHERE status='PUBLISHED' AND visibility='PUBLIC' AND deleted_at IS NULL
          AND (${level ?? null}::course_level IS NULL OR level=${level ?? null}::course_level)
          AND (${q}='' OR title ILIKE ${pattern} OR topic ILIKE ${pattern} OR summary ILIKE ${pattern}
            OR EXISTS (SELECT 1 FROM unnest(tags) AS tag WHERE tag ILIKE ${pattern}))
          AND (${source ?? null}::text IS NULL OR EXISTS (
            SELECT 1 FROM lessons WHERE course_id=c.id AND CASE source_type
              WHEN 'YOUTUBE_VIDEO' THEN 'video' WHEN 'GITHUB_README' THEN 'repo'
              WHEN 'OPENALEX_ABSTRACT' THEN 'paper' WHEN 'ARXIV_ABSTRACT' THEN 'paper'
              WHEN 'STACKEXCHANGE_ANSWER' THEN 'qa' WHEN 'WIKIPEDIA_ARTICLE' THEN 'wiki'
              ELSE 'article' END = ${source ?? null}))
          -- Courses still being built (or paused) appear once their build is complete.
          AND NOT EXISTS (SELECT 1 FROM course_builds b WHERE b.course_id=c.id AND b.status<>'COMPLETE')
          AND NOT (
            EXISTS (SELECT 1 FROM course_requests r WHERE r.user_id=${actor} AND r.course_id=c.id AND r.min_reveal_at>now())
            AND NOT EXISTS (SELECT 1 FROM course_requests r WHERE r.user_id=${actor} AND r.course_id=c.id AND r.min_reveal_at<=now())
          )
      ), page AS (
        SELECT id, score FROM eligible
        WHERE ${cursor ?? null}::uuid IS NULL OR (score,id) < (
          SELECT score,id FROM eligible WHERE id=${cursor ?? null}::uuid)
        ORDER BY score DESC,id DESC LIMIT ${limit + 1}
      )
      SELECT c.id, c.title, c.summary, c.level::text, c.kind::text,
        c.estimated_minutes AS "estimatedMinutes", c.upvote_count AS "upvoteCount",
        c.fork_count AS "forkCount", c.enrollment_count AS "enrollmentCount",
        curriculum."lessonCount", curriculum."sourceMix",
        EXISTS (SELECT 1 FROM course_upvotes WHERE course_id=c.id AND user_id=${actor}) AS "viewerUpvoted",
        CASE WHEN parent.id IS NULL THEN NULL
          ELSE jsonb_build_object('id',parent.id,'title',parent.title,'owner',owner.name)
        END AS "forkedFrom"
      FROM page
      JOIN courses c ON c.id=page.id
      LEFT JOIN courses parent ON parent.id=c.parent_course_id AND parent.deleted_at IS NULL
        AND ((parent.status='PUBLISHED' AND parent.visibility='PUBLIC') OR parent.owner_id=${actor})
      LEFT JOIN users owner ON owner.id=parent.owner_id
      CROSS JOIN LATERAL (
        SELECT count(*)::int AS "lessonCount", coalesce(array_agg(DISTINCT CASE source_type
              WHEN 'YOUTUBE_VIDEO' THEN 'video' WHEN 'GITHUB_README' THEN 'repo'
              WHEN 'OPENALEX_ABSTRACT' THEN 'paper' WHEN 'ARXIV_ABSTRACT' THEN 'paper'
              WHEN 'STACKEXCHANGE_ANSWER' THEN 'qa' WHEN 'WIKIPEDIA_ARTICLE' THEN 'wiki'
              ELSE 'article' END), ARRAY[]::text[]) AS "sourceMix"
        FROM lessons WHERE course_id=c.id
      ) curriculum
      ORDER BY page.score DESC, page.id DESC
    `;
  const items = rows.slice(0, limit);
  return {
    items,
    nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null,
  };
}
export const changeUpvote = accessUseCase(
  async (actor: string, raw: string, ip: string, upvoted: boolean) => {
    const id = courseId(raw);
    await admit("edit", actor, ip);
    return getDatabase().$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM courses WHERE id=${id}::uuid FOR UPDATE`;
        const course = await tx.course.findFirst({
          where: { id, ...readable(actor) },
          select: { status: true, visibility: true },
        });
        if (!course) throw new AccessError(404, "NOT_FOUND");
        if (
          upvoted &&
          (course.status !== "PUBLISHED" || course.visibility === "PRIVATE")
        )
          throw new AccessError(403, "FORBIDDEN");
        const where = { courseId: id, userId: actor };
        if (upvoted)
          await tx.courseUpvote.createMany({
            data: [where],
            skipDuplicates: true,
          });
        else await tx.courseUpvote.deleteMany({ where });
        const result = await tx.course.findUniqueOrThrow({
          where: { id },
          select: { upvoteCount: true },
        });
        return { ...result, viewerUpvoted: upvoted };
      },
      { isolationLevel: "ReadCommitted" },
    );
  },
);
