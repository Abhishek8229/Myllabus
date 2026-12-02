-- =============================================================================
-- Myllabus: database-owned invariants that Prisma schema syntax cannot express.
--
-- Every object here is prefixed `x_`. Prisma Migrate may propose DROP statements
-- for x_ indexes it cannot model (HNSW). AGENTS.md requires deleting any such
-- DROP from generated migrations; CI rejects migrations that drop `x_` objects.
-- CHECK constraints and triggers are not diffed by Prisma, so they never drift.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. CHECK constraints
-- -----------------------------------------------------------------------------

-- users
ALTER TABLE "users"
  ADD CONSTRAINT "x_users_username_format_chk"
    CHECK (username IS NULL OR username ~ '^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$');

-- courses: CANONICAL = system-owned, public, cache-keyed, no lineage.
--          FORK      = user-owned, never cache-keyed.
ALTER TABLE "courses"
  ADD CONSTRAINT "x_courses_kind_shape_chk" CHECK (
    (kind = 'CANONICAL'
      AND owner_id IS NULL
      AND parent_course_id IS NULL
      AND root_course_id IS NULL
      AND cache_key IS NOT NULL
      AND visibility = 'PUBLIC')
    OR
    (kind = 'FORK'
      AND owner_id IS NOT NULL
      AND cache_key IS NULL
      AND forked_at IS NOT NULL)
  ),
  ADD CONSTRAINT "x_courses_not_self_lineage_chk"
    CHECK (parent_course_id IS DISTINCT FROM id AND root_course_id IS DISTINCT FROM id),
  ADD CONSTRAINT "x_courses_counters_chk"
    CHECK (upvote_count >= 0 AND fork_count >= 0 AND enrollment_count >= 0
           AND estimated_minutes >= 0 AND version >= 1),
  ADD CONSTRAINT "x_courses_published_at_chk"
    CHECK (status <> 'PUBLISHED' OR published_at IS NOT NULL),
  ADD CONSTRAINT "x_courses_slug_format_chk"
    CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  ADD CONSTRAINT "x_courses_cache_key_format_chk"
    CHECK (cache_key IS NULL OR cache_key ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "x_courses_embedding_model_chk"
    CHECK (topic_embedding IS NULL OR embedding_model IS NOT NULL);

-- modules
ALTER TABLE "modules"
  ADD CONSTRAINT "x_modules_position_chk" CHECK (position >= 0);

-- lessons: "zero hallucinated links" is enforced upstream; the DB enforces shape.
ALTER TABLE "lessons"
  ADD CONSTRAINT "x_lessons_source_url_https_chk"
    CHECK (source_url ~ '^https://[^\s]+$'),
  ADD CONSTRAINT "x_lessons_youtube_shape_chk"
    CHECK ((source_type = 'YOUTUBE_VIDEO') = (youtube_video_id IS NOT NULL)
           AND (youtube_video_id IS NULL OR youtube_video_id ~ '^[A-Za-z0-9_-]{11}$')),
  ADD CONSTRAINT "x_lessons_github_shape_chk"
    CHECK ((source_type = 'GITHUB_README') = (github_repo_full_name IS NOT NULL)
           AND (github_repo_full_name IS NULL
                OR github_repo_full_name ~ '^[A-Za-z0-9-]+/[A-Za-z0-9._-]+$')),
  ADD CONSTRAINT "x_lessons_video_range_chk"
    CHECK ((source_type = 'YOUTUBE_VIDEO' OR (video_start_seconds IS NULL AND video_end_seconds IS NULL))
           AND (video_start_seconds IS NULL OR video_start_seconds >= 0)
           AND (video_end_seconds IS NULL OR video_start_seconds IS NULL
                OR video_end_seconds > video_start_seconds)),
  ADD CONSTRAINT "x_lessons_numbers_chk"
    CHECK (estimated_minutes > 0 AND position >= 0 AND content_token_count >= 0),
  ADD CONSTRAINT "x_lessons_content_hash_format_chk"
    CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "x_lessons_notes_shape_chk"
    CHECK ((ai_notes_markdown IS NULL) = (ai_notes_generated_at IS NULL)
           AND (ai_notes_markdown IS NULL) = (ai_notes_model IS NULL)),
  ADD CONSTRAINT "x_lessons_quiz_shape_chk"
    CHECK ((cached_quiz_json IS NULL) = (quiz_schema_version IS NULL)
           AND (cached_quiz_json IS NULL) = (quiz_generated_at IS NULL)
           AND (cached_quiz_json IS NULL) = (quiz_model IS NULL)),
  ADD CONSTRAINT "x_lessons_embedding_model_chk"
    CHECK (embedding IS NULL OR embedding_model IS NOT NULL);

-- skill_tree_edges
ALTER TABLE "skill_tree_edges"
  ADD CONSTRAINT "x_skill_tree_edges_no_self_loop_chk"
    CHECK (from_lesson_id <> to_lesson_id);

-- practice_links
ALTER TABLE "practice_links"
  ADD CONSTRAINT "x_practice_links_url_https_chk" CHECK (url ~ '^https://[^\s]+$'),
  ADD CONSTRAINT "x_practice_links_position_chk" CHECK (position >= 0);

-- lesson_chunks
ALTER TABLE "lesson_chunks"
  ADD CONSTRAINT "x_lesson_chunks_numbers_chk"
    CHECK (ordinal >= 0 AND token_count > 0
           AND (start_seconds IS NULL OR start_seconds >= 0)
           AND (end_seconds IS NULL OR start_seconds IS NULL OR end_seconds >= start_seconds)),
  ADD CONSTRAINT "x_lesson_chunks_embedding_model_chk"
    CHECK (embedding IS NULL OR embedding_model IS NOT NULL);

-- url_cache
ALTER TABLE "url_cache"
  ADD CONSTRAINT "x_url_cache_url_format_chk"
    CHECK (normalized_url ~ '^https?://[^\s]+$' AND url_hash ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "x_url_cache_ok_shape_chk"
    CHECK (status <> 'OK'
           OR (content_hash IS NOT NULL AND fetched_at IS NOT NULL AND content_completeness IS NOT NULL)),
  ADD CONSTRAINT "x_url_cache_not_self_duplicate_chk"
    CHECK (duplicate_of_id IS DISTINCT FROM id),
  ADD CONSTRAINT "x_url_cache_numbers_chk"
    CHECK (attempt_count >= 0 AND hit_count >= 0
           AND (content_token_count IS NULL OR content_token_count >= 0)),
  ADD CONSTRAINT "x_url_cache_embedding_model_chk"
    CHECK (embedding IS NULL OR embedding_model IS NOT NULL);

-- search_cache
ALTER TABLE "search_cache"
  ADD CONSTRAINT "x_search_cache_numbers_chk"
    CHECK (result_count >= 0 AND quota_cost >= 0 AND query_hash ~ '^[0-9a-f]{64}$');

-- course_requests: the intake form contract.
--   "Start from Beginner" checked   -> prior_knowledge must be NULL.
--   "Start from Beginner" unchecked -> "What Have You Learned So Far?" is required.
ALTER TABLE "course_requests"
  ADD CONSTRAINT "x_course_requests_intake_shape_chk"
    CHECK (start_from_beginner = (prior_knowledge IS NULL)
           AND (prior_knowledge IS NULL OR length(btrim(prior_knowledge)) > 0)
           AND (steer_direction IS NULL OR length(btrim(steer_direction)) > 0)
           AND length(btrim(topic_raw)) > 0),
  ADD CONSTRAINT "x_course_requests_resolution_shape_chk"
    CHECK ((resolution IS NULL) = (resolved_at IS NULL)
           AND COALESCE(resolution = 'SEMANTIC_CACHE_HIT', false) = (semantic_distance IS NOT NULL)
           AND (semantic_distance IS NULL OR semantic_distance >= 0)),
  ADD CONSTRAINT "x_course_requests_theater_chk"
    CHECK (min_reveal_at >= created_at),
  ADD CONSTRAINT "x_course_requests_cache_key_format_chk"
    CHECK (cache_key ~ '^[0-9a-f]{64}$');

-- generation_jobs
ALTER TABLE "generation_jobs"
  ADD CONSTRAINT "x_generation_jobs_numbers_chk"
    CHECK (progress_pct BETWEEN 0 AND 100 AND attempt >= 0 AND cost_micro_usd >= 0),
  ADD CONSTRAINT "x_generation_jobs_terminal_shape_chk"
    CHECK ((status IN ('SUCCEEDED', 'FAILED', 'CANCELLED')) = (finished_at IS NOT NULL)
           AND (course_id IS NULL OR status = 'SUCCEEDED')),
  ADD CONSTRAINT "x_generation_jobs_cache_key_format_chk"
    CHECK (cache_key ~ '^[0-9a-f]{64}$');

-- enrollments: calendar export preferences
ALTER TABLE "enrollments"
  ADD CONSTRAINT "x_enrollments_schedule_chk"
    CHECK (daily_minutes BETWEEN 5 AND 480
           AND cardinality(study_days) BETWEEN 1 AND 7
           AND study_days <@ ARRAY[0, 1, 2, 3, 4, 5, 6]
           AND study_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

-- lesson_progress
ALTER TABLE "lesson_progress"
  ADD CONSTRAINT "x_lesson_progress_skip_shape_chk"
    CHECK ((status = 'SKIPPED') = (skip_reason IS NOT NULL)),
  ADD CONSTRAINT "x_lesson_progress_completed_shape_chk"
    CHECK ((status = 'COMPLETED') = (completed_at IS NOT NULL)),
  ADD CONSTRAINT "x_lesson_progress_numbers_chk"
    CHECK ((best_quiz_score IS NULL OR best_quiz_score BETWEEN 0 AND 100)
           AND (video_position_seconds IS NULL OR video_position_seconds >= 0));

-- quiz_attempts
ALTER TABLE "quiz_attempts"
  ADD CONSTRAINT "x_quiz_attempts_numbers_chk"
    CHECK (total_count > 0 AND correct_count BETWEEN 0 AND total_count
           AND score BETWEEN 0 AND 100);

-- user_streaks / user_activity_days
ALTER TABLE "user_streaks"
  ADD CONSTRAINT "x_user_streaks_numbers_chk"
    CHECK (current_days >= 0 AND longest_days >= current_days);

ALTER TABLE "user_activity_days"
  ADD CONSTRAINT "x_user_activity_days_numbers_chk"
    CHECK (lessons_completed >= 0 AND quizzes_taken >= 0 AND minutes_studied >= 0);

-- tutor_messages
ALTER TABLE "tutor_messages"
  ADD CONSTRAINT "x_tutor_messages_shape_chk"
    CHECK (length(content) > 0
           AND (input_tokens IS NULL OR input_tokens >= 0)
           AND (output_tokens IS NULL OR output_tokens >= 0)
           AND (role = 'ASSISTANT' OR cardinality(cited_chunk_ids) = 0));

-- llm_usage
ALTER TABLE "llm_usage"
  ADD CONSTRAINT "x_llm_usage_numbers_chk"
    CHECK (input_tokens >= 0 AND output_tokens >= 0 AND cost_micro_usd >= 0 AND latency_ms >= 0);

-- -----------------------------------------------------------------------------
-- 2. pgvector HNSW indexes (cosine distance, operator <=>)
--    Only tables queried by global ANN get an index. lessons and lesson_chunks
--    are always filtered by course_id / lesson_id first, so an exact scan over
--    tens to hundreds of rows beats an ANN index there.
-- -----------------------------------------------------------------------------

-- Semantic cache lookup: "is there already a published canonical course for this intake?"
CREATE INDEX "x_courses_topic_embedding_hnsw"
  ON "courses" USING hnsw (topic_embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64)
  WHERE kind = 'CANONICAL' AND status = 'PUBLISHED' AND deleted_at IS NULL;

-- Semantic source dedup: "is this article a mirror of content we already have?"
CREATE INDEX "x_url_cache_embedding_hnsw"
  ON "url_cache" USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64)
  WHERE status = 'OK' AND duplicate_of_id IS NULL;

-- -----------------------------------------------------------------------------
-- 3. Skill-tree DAG: reject any edge that would create a cycle.
--    The per-course advisory lock serializes concurrent edge writers so two
--    transactions cannot each add half of a cycle. Row-level BEFORE triggers
--    see rows inserted earlier in the same statement, so bulk inserts are safe.
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION x_skill_tree_edges_prevent_cycle() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('skill_tree:' || NEW.course_id::text, 0));

  IF EXISTS (
    WITH RECURSIVE reachable(lesson_id) AS (
      SELECT e.to_lesson_id
        FROM skill_tree_edges e
       WHERE e.from_lesson_id = NEW.to_lesson_id
      UNION
      SELECT e.to_lesson_id
        FROM skill_tree_edges e
        JOIN reachable r ON e.from_lesson_id = r.lesson_id
    )
    SELECT 1 FROM reachable WHERE lesson_id = NEW.from_lesson_id
  ) THEN
    RAISE EXCEPTION 'skill_tree_edges: % -> % would create a cycle',
      NEW.from_lesson_id, NEW.to_lesson_id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'x_skill_tree_edges_acyclic';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER x_skill_tree_edges_prevent_cycle
  BEFORE INSERT OR UPDATE OF from_lesson_id, to_lesson_id ON "skill_tree_edges"
  FOR EACH ROW EXECUTE FUNCTION x_skill_tree_edges_prevent_cycle();

-- -----------------------------------------------------------------------------
-- 4. Denormalized counters on courses. App code never writes these columns.
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION x_courses_upvote_count() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE courses SET upvote_count = upvote_count + 1 WHERE id = NEW.course_id;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE courses SET upvote_count = upvote_count - 1 WHERE id = OLD.course_id;
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER x_course_upvotes_count
  AFTER INSERT OR DELETE ON "course_upvotes"
  FOR EACH ROW EXECUTE FUNCTION x_courses_upvote_count();

CREATE OR REPLACE FUNCTION x_courses_enrollment_count() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE courses SET enrollment_count = enrollment_count + 1 WHERE id = NEW.course_id;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE courses SET enrollment_count = enrollment_count - 1 WHERE id = OLD.course_id;
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER x_enrollments_count
  AFTER INSERT OR DELETE ON "enrollments"
  FOR EACH ROW EXECUTE FUNCTION x_courses_enrollment_count();

CREATE OR REPLACE FUNCTION x_courses_fork_count() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.parent_course_id IS NOT NULL THEN
    UPDATE courses SET fork_count = fork_count - 1 WHERE id = OLD.parent_course_id;
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.parent_course_id IS NOT NULL THEN
    UPDATE courses SET fork_count = fork_count + 1 WHERE id = NEW.parent_course_id;
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER x_courses_fork_count_ins_del
  AFTER INSERT OR DELETE ON "courses"
  FOR EACH ROW EXECUTE FUNCTION x_courses_fork_count();

CREATE TRIGGER x_courses_fork_count_upd
  AFTER UPDATE OF parent_course_id ON "courses"
  FOR EACH ROW
  WHEN (OLD.parent_course_id IS DISTINCT FROM NEW.parent_course_id)
  EXECUTE FUNCTION x_courses_fork_count();
