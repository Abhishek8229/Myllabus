import { z } from "zod";
import { getDatabase } from "@myllabus/db";
import {
  AccessError,
  accessUseCase,
  admit,
  courseId,
  readable,
} from "./access.ts";
import { guardField, noticeOf } from "../guard/screen.ts";
import { libraryTopicKeys, topicPattern } from "./library-topics.ts";

export const sourceKinds = [
  "video",
  "article",
  "paper",
  "qa",
  "wiki",
  "repo",
  "other",
] as const;
export type SourceKind = (typeof sourceKinds)[number];
export const sourceFilters = sourceKinds;
/** Course tracks in library rank order. A course's track is its course type at intake. */
export const courseTracks = [
  "DEEP_MASTERY",
  "ESSENTIALS",
  "CRASH_COURSE",
] as const;
export type CourseTrack = (typeof courseTracks)[number];
/** Who built a course: the starter catalog (Powered by Myllabus), learners, or the viewer. */
export const builtByFilters = ["platform", "community", "mine"] as const;
interface BrowseRow {
  id: string;
  title: string;
  summary: string;
  estimatedMinutes: number;
  kind: "CANONICAL" | "FORK";
  level: "BEGINNER" | "INTERMEDIATE" | "ADVANCED";
  /** An official starter-catalog course (Ultimate, Powered by Myllabus). */
  platform: boolean;
  track: CourseTrack;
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
  by: z.enum(builtByFilters).optional(),
  category: z.enum(libraryTopicKeys).optional(),
  track: z.enum(courseTracks).optional(),
  level: z.enum(["BEGINNER", "INTERMEDIATE", "ADVANCED"]).optional(),
  // "readme" is the filter's earlier name for repositories; old links keep working.
  source: z
    .union([
      z.enum(sourceFilters),
      z.literal("readme").transform(() => "repo" as const),
    ])
    .optional(),
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});
export const listCourses = accessUseCase(
  (actor: string | null, ip: string, input: unknown) =>
    searchCourses(actor, ip, input),
);
/**
 * The public library search behind `listCourses`, for use cases that compose it.
 *
 * Library order is strict, highest first: (1) official starter-catalog courses before
 * community courses; (2) with Track unfiltered, Deep Mastery, Essentials, Crash Course;
 * (3) with Level unfiltered, Advanced, Intermediate, Beginner; (4) with Source unfiltered, more
 * distinct source kinds before fewer. The sort (trending, top, new) breaks the remaining ties.
 * `ranked: false` keeps the plain sort order, for the /new course match.
 */
export async function searchCourses(
  actor: string | null,
  ip: string,
  input: unknown,
  { ranked = true }: { ranked?: boolean } = {},
) {
  const parsed = querySchema.safeParse(input);
  if (!parsed.success) throw new AccessError(422, "INVALID_FILTER");
  await admit("read", actor, ip);
  const { q, sort, by, category, track, level, source, cursor, limit } =
    parsed.data;
  // Keystroke-driven reads get the rules only and never raise the abuse flag; the explicit
  // submit goes through POST /api/guard. A too-broad query still searches, with advice.
  const screened = q
    ? await guardField(
        "search",
        q,
        { actor, ip },
        { classifier: false, submitted: false },
      )
    : null;
  const guard = screened ? noticeOf(screened) : null;
  const pattern = "%" + q.replace(/[\\%_]/g, "\\$&") + "%";
  // Topic families match whole keywords in the title, topic and tags; "other" is the rest.
  const topicRegex = category ? topicPattern(category) : null;
  const otherTopic = category === "other";
  const rows = await getDatabase().$queryRaw<(BrowseRow & { total: number })[]>`
      WITH eligible AS (
        SELECT c.id, c.level::text AS level_key, shape.platform, shape.track,
          mix."lessonCount",
          CASE WHEN mix.interactive THEN mix.kinds ELSE array_remove(mix.kinds, 'other') END AS "sourceMix",
          CASE ${sort}
            WHEN 'top' THEN c.upvote_count::double precision
            WHEN 'new' THEN extract(epoch FROM c.published_at)::double precision
            ELSE log(10, greatest(c.upvote_count, 1))::double precision +
              extract(epoch FROM c.published_at)::double precision / 45000
          END AS score
        FROM courses c
        -- Starter-catalog courses (pnpm db:seed) are the platform's own; a fork of one is not.
        -- The track is the course type of the generation behind the course (or its fork root);
        -- a brief without a study budget, or no generation at all, is Deep Mastery.
        CROSS JOIN LATERAL (
          SELECT c.kind='CANONICAL' AND c.slug LIKE 'seed-%' AS platform,
            coalesce((
              SELECT CASE j.planning_brief->'studyBudget'->>'courseType'
                WHEN 'CRASH_COURSE' THEN 'CRASH_COURSE' WHEN 'ESSENTIALS' THEN 'ESSENTIALS' END
              FROM generation_jobs j WHERE j.course_id=coalesce(c.root_course_id, c.id)
            ), 'DEEP_MASTERY') AS track
        ) shape
        -- Supplementary resources count toward the mix without inflating the lesson count.
        CROSS JOIN LATERAL (
          SELECT count(*) FILTER (WHERE primary_source)::int AS "lessonCount",
            bool_or(source_type = 'INTERACTIVE_RESOURCE') AS interactive,
            coalesce(array_agg(DISTINCT CASE source_type
                WHEN 'YOUTUBE_VIDEO' THEN 'video' WHEN 'GITHUB_README' THEN 'repo'
                WHEN 'WEB_ARTICLE' THEN 'article' WHEN 'DEV_ARTICLE' THEN 'article'
                WHEN 'OPENALEX_ABSTRACT' THEN 'paper' WHEN 'ARXIV_ABSTRACT' THEN 'paper'
                WHEN 'STACKEXCHANGE_ANSWER' THEN 'qa' WHEN 'WIKIPEDIA_ARTICLE' THEN 'wiki'
                ELSE 'other' END), ARRAY[]::text[]) AS kinds
          FROM (
            SELECT source_type, true AS primary_source FROM lessons WHERE course_id=c.id
            UNION ALL
            SELECT a.source_type, false FROM lesson_alternates a
            JOIN lessons l ON l.id=a.lesson_id WHERE l.course_id=c.id
          ) sources
        ) mix
        WHERE c.status='PUBLISHED' AND c.visibility='PUBLIC' AND c.deleted_at IS NULL
          AND (${level ?? null}::course_level IS NULL OR c.level=${level ?? null}::course_level)
          AND (${track ?? null}::text IS NULL OR shape.track=${track ?? null}::text)
          AND (${q}='' OR c.title ILIKE ${pattern} OR c.topic ILIKE ${pattern} OR c.summary ILIKE ${pattern}
            OR EXISTS (SELECT 1 FROM unnest(c.tags) AS tag WHERE tag ILIKE ${pattern}))
          AND (${source ?? null}::text IS NULL OR ${source ?? null}::text = ANY(mix.kinds))
          AND (${topicRegex}::text IS NULL OR (
            translate(c.title || ' ' || c.topic || ' ' || array_to_string(c.tags, ' '), '-_', '  ')
              ~* ${topicRegex}::text) <> ${otherTopic}::boolean)
          AND CASE ${by ?? null}::text
            WHEN 'platform' THEN shape.platform
            WHEN 'community' THEN NOT shape.platform
            -- The viewer's forks, and canonical courses their own intake generated.
            WHEN 'mine' THEN c.owner_id=${actor} OR EXISTS (
              SELECT 1 FROM course_requests r WHERE r.user_id=${actor} AND r.course_id=c.id
                AND r.resolution IN ('GENERATED', 'JOINED_IN_FLIGHT'))
            ELSE true END
          -- Courses still being built (or paused) appear once their build is complete.
          AND NOT EXISTS (SELECT 1 FROM course_builds b WHERE b.course_id=c.id AND b.status<>'COMPLETE')
          AND NOT (
            EXISTS (SELECT 1 FROM course_requests r WHERE r.user_id=${actor} AND r.course_id=c.id AND r.min_reveal_at>now())
            AND NOT EXISTS (SELECT 1 FROM course_requests r WHERE r.user_id=${actor} AND r.course_id=c.id AND r.min_reveal_at<=now())
          )
      ), ranked AS (
        -- A filtered criterion ranks every row the same, so it drops out of the order.
        SELECT id, score, platform, track, "lessonCount", "sourceMix",
          CASE WHEN ${ranked}::boolean AND platform THEN 1 ELSE 0 END AS by_rank,
          CASE WHEN ${ranked}::boolean AND ${track ?? null}::text IS NULL THEN
            CASE track WHEN 'DEEP_MASTERY' THEN 3 WHEN 'ESSENTIALS' THEN 2 ELSE 1 END
            ELSE 0 END AS track_rank,
          CASE WHEN ${ranked}::boolean AND ${level ?? null}::text IS NULL THEN
            CASE level_key WHEN 'ADVANCED' THEN 3 WHEN 'INTERMEDIATE' THEN 2 ELSE 1 END
            ELSE 0 END AS level_rank,
          CASE WHEN ${ranked}::boolean AND ${source ?? null}::text IS NULL
            THEN cardinality("sourceMix") ELSE 0 END AS source_rank,
          count(*) OVER ()::int AS total
        FROM eligible
      ), page AS (
        SELECT * FROM ranked
        WHERE ${cursor ?? null}::uuid IS NULL
          OR (by_rank, track_rank, level_rank, source_rank, score, id) < (
            SELECT by_rank, track_rank, level_rank, source_rank, score, id
            FROM ranked WHERE id=${cursor ?? null}::uuid)
        ORDER BY by_rank DESC, track_rank DESC, level_rank DESC, source_rank DESC,
          score DESC, id DESC
        LIMIT ${limit + 1}
      )
      SELECT c.id, c.title, c.summary, c.level::text, c.kind::text,
        page.platform, page.track,
        c.estimated_minutes AS "estimatedMinutes", c.upvote_count AS "upvoteCount",
        c.fork_count AS "forkCount", c.enrollment_count AS "enrollmentCount",
        page."lessonCount", page."sourceMix", page.total,
        EXISTS (SELECT 1 FROM course_upvotes WHERE course_id=c.id AND user_id=${actor}) AS "viewerUpvoted",
        CASE WHEN parent.id IS NULL THEN NULL
          ELSE jsonb_build_object('id',parent.id,'title',parent.title,'owner',owner.name)
        END AS "forkedFrom"
      FROM page
      JOIN courses c ON c.id=page.id
      LEFT JOIN courses parent ON parent.id=c.parent_course_id AND parent.deleted_at IS NULL
        AND ((parent.status='PUBLISHED' AND parent.visibility='PUBLIC') OR parent.owner_id=${actor})
      LEFT JOIN users owner ON owner.id=parent.owner_id
      ORDER BY page.by_rank DESC, page.track_rank DESC, page.level_rank DESC,
        page.source_rank DESC, page.score DESC, page.id DESC
    `;
  // `total` rides on every row; the response carries it once.
  const items: BrowseRow[] = rows
    .slice(0, limit)
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped from each item
    .map(({ total, ...item }) => item);
  return {
    items,
    nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null,
    // Every course the filters match, across all pages. An empty page has none to count.
    total: rows[0]?.total ?? 0,
    ...(guard ? { guard } : {}),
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
