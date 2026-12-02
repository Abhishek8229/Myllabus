-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "vector";

-- CreateEnum
CREATE TYPE "user_role" AS ENUM ('USER', 'ADMIN');

-- CreateEnum
CREATE TYPE "course_kind" AS ENUM ('CANONICAL', 'FORK');

-- CreateEnum
CREATE TYPE "course_status" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "course_visibility" AS ENUM ('PUBLIC', 'UNLISTED', 'PRIVATE');

-- CreateEnum
CREATE TYPE "course_level" AS ENUM ('BEGINNER', 'INTERMEDIATE', 'ADVANCED');

-- CreateEnum
CREATE TYPE "source_type" AS ENUM ('YOUTUBE_VIDEO', 'WEB_ARTICLE', 'GITHUB_README');

-- CreateEnum
CREATE TYPE "content_fetcher" AS ENUM ('YOUTUBE_DATA_API', 'FIRECRAWL', 'JINA_READER', 'GITHUB_REST');

-- CreateEnum
CREATE TYPE "url_cache_status" AS ENUM ('OK', 'FAILED', 'BLOCKED');

-- CreateEnum
CREATE TYPE "content_completeness" AS ENUM ('FULL_TEXT', 'METADATA_ONLY');

-- CreateEnum
CREATE TYPE "search_provider" AS ENUM ('YOUTUBE_SEARCH', 'GITHUB_SEARCH', 'FIRECRAWL_SEARCH');

-- CreateEnum
CREATE TYPE "course_request_resolution" AS ENUM ('EXACT_CACHE_HIT', 'SEMANTIC_CACHE_HIT', 'JOINED_IN_FLIGHT', 'GENERATED', 'FAILED');

-- CreateEnum
CREATE TYPE "generation_job_status" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "generation_stage" AS ENUM ('PLANNING', 'VALIDATING_DAG', 'DISCOVERING', 'INGESTING', 'RANKING', 'ASSEMBLING', 'EMBEDDING');

-- CreateEnum
CREATE TYPE "lesson_progress_status" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'COMPLETED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "skip_reason" AS ENUM ('USER_MARKED_KNOWN', 'PRIOR_KNOWLEDGE_MATCH');

-- CreateEnum
CREATE TYPE "practice_provider" AS ENUM ('EXERCISM', 'LEETCODE', 'HACKERRANK', 'CODEWARS', 'FREECODECAMP', 'KAGGLE', 'GITHUB', 'OTHER');

-- CreateEnum
CREATE TYPE "tutor_message_role" AS ENUM ('USER', 'ASSISTANT');

-- CreateEnum
CREATE TYPE "llm_operation" AS ENUM ('INTAKE_NORMALIZE', 'COURSE_PLAN', 'SOURCE_RANK', 'LESSON_NOTES', 'LESSON_QUIZ', 'TUTOR_REPLY', 'EMBEDDING');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "email_verified" BOOLEAN NOT NULL DEFAULT false,
    "image" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "username" VARCHAR(39),
    "role" "user_role" NOT NULL DEFAULT 'USER',
    "timezone" VARCHAR(64) NOT NULL DEFAULT 'UTC',

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounts" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "provider_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "access_token" TEXT,
    "refresh_token" TEXT,
    "id_token" TEXT,
    "access_token_expires_at" TIMESTAMPTZ(3),
    "refresh_token_expires_at" TIMESTAMPTZ(3),
    "scope" TEXT,
    "password" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verifications" (
    "id" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "courses" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "kind" "course_kind" NOT NULL,
    "status" "course_status" NOT NULL DEFAULT 'DRAFT',
    "visibility" "course_visibility" NOT NULL DEFAULT 'PUBLIC',
    "title" VARCHAR(200) NOT NULL,
    "summary" TEXT NOT NULL,
    "topic" VARCHAR(200) NOT NULL,
    "level" "course_level" NOT NULL,
    "steer_direction" VARCHAR(500),
    "language" VARCHAR(10) NOT NULL DEFAULT 'en',
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "estimated_minutes" INTEGER NOT NULL DEFAULT 0,
    "cache_key" CHAR(64),
    "topic_embedding" vector(1024),
    "embedding_model" VARCHAR(100),
    "owner_id" TEXT,
    "parent_course_id" UUID,
    "root_course_id" UUID,
    "forked_at" TIMESTAMPTZ(3),
    "upvote_count" INTEGER NOT NULL DEFAULT 0,
    "fork_count" INTEGER NOT NULL DEFAULT 0,
    "enrollment_count" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "published_at" TIMESTAMPTZ(3),
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "courses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "modules" (
    "id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "summary" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "modules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lessons" (
    "id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "module_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "summary" TEXT NOT NULL,
    "objectives" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "estimated_minutes" INTEGER NOT NULL,
    "source_type" "source_type" NOT NULL,
    "source_url" TEXT NOT NULL,
    "source_title" VARCHAR(300) NOT NULL,
    "source_author" VARCHAR(200),
    "source_published_at" TIMESTAMPTZ(3),
    "source_license" VARCHAR(64),
    "source_verified_at" TIMESTAMPTZ(3) NOT NULL,
    "youtube_video_id" VARCHAR(11),
    "video_start_seconds" INTEGER,
    "video_end_seconds" INTEGER,
    "github_repo_full_name" VARCHAR(140),
    "url_cache_id" UUID,
    "transcript_or_markdown" TEXT NOT NULL,
    "content_completeness" "content_completeness" NOT NULL,
    "content_hash" CHAR(64) NOT NULL,
    "content_token_count" INTEGER NOT NULL,
    "ai_notes_markdown" TEXT,
    "ai_notes_model" VARCHAR(100),
    "ai_notes_generated_at" TIMESTAMPTZ(3),
    "cached_quiz_json" JSONB,
    "quiz_schema_version" INTEGER,
    "quiz_model" VARCHAR(100),
    "quiz_generated_at" TIMESTAMPTZ(3),
    "embedding" vector(1024),
    "embedding_model" VARCHAR(100),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lessons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "skill_tree_edges" (
    "course_id" UUID NOT NULL,
    "from_lesson_id" UUID NOT NULL,
    "to_lesson_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "skill_tree_edges_pkey" PRIMARY KEY ("from_lesson_id","to_lesson_id")
);

-- CreateTable
CREATE TABLE "practice_links" (
    "id" UUID NOT NULL,
    "lesson_id" UUID NOT NULL,
    "provider" "practice_provider" NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "url" TEXT NOT NULL,
    "difficulty" VARCHAR(32),
    "position" INTEGER NOT NULL,
    "verified_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "practice_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lesson_chunks" (
    "id" UUID NOT NULL,
    "lesson_id" UUID NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "token_count" INTEGER NOT NULL,
    "start_seconds" INTEGER,
    "end_seconds" INTEGER,
    "heading_path" VARCHAR(500),
    "embedding" vector(1024),
    "embedding_model" VARCHAR(100),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lesson_chunks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "url_cache" (
    "id" UUID NOT NULL,
    "url_hash" CHAR(64) NOT NULL,
    "normalized_url" TEXT NOT NULL,
    "final_url" TEXT,
    "source_type" "source_type" NOT NULL,
    "fetcher" "content_fetcher" NOT NULL,
    "status" "url_cache_status" NOT NULL,
    "http_status" INTEGER,
    "title" VARCHAR(300),
    "author" VARCHAR(200),
    "published_at" TIMESTAMPTZ(3),
    "language" VARCHAR(10),
    "content_markdown" TEXT,
    "content_completeness" "content_completeness",
    "content_hash" CHAR(64),
    "content_token_count" INTEGER,
    "metadata" JSONB,
    "duplicate_of_id" UUID,
    "embedding" vector(1024),
    "embedding_model" VARCHAR(100),
    "error_code" VARCHAR(64),
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "fetched_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "last_accessed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "hit_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "url_cache_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "search_cache" (
    "id" UUID NOT NULL,
    "provider" "search_provider" NOT NULL,
    "query_hash" CHAR(64) NOT NULL,
    "query" VARCHAR(500) NOT NULL,
    "results_json" JSONB NOT NULL,
    "result_count" INTEGER NOT NULL,
    "quota_cost" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "search_cache_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "course_requests" (
    "id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "topic_raw" VARCHAR(200) NOT NULL,
    "start_from_beginner" BOOLEAN NOT NULL DEFAULT true,
    "steer_direction" VARCHAR(500),
    "prior_knowledge" VARCHAR(2000),
    "cache_key" CHAR(64) NOT NULL,
    "intake_embedding" vector(1024),
    "resolution" "course_request_resolution",
    "semantic_distance" DOUBLE PRECISION,
    "course_id" UUID,
    "generation_job_id" UUID,
    "min_reveal_at" TIMESTAMPTZ(3) NOT NULL,
    "resolved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "course_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "generation_jobs" (
    "id" UUID NOT NULL,
    "cache_key" CHAR(64) NOT NULL,
    "topic" VARCHAR(200) NOT NULL,
    "level" "course_level" NOT NULL,
    "steer_direction" VARCHAR(500),
    "status" "generation_job_status" NOT NULL DEFAULT 'QUEUED',
    "stage" "generation_stage",
    "progress_pct" INTEGER NOT NULL DEFAULT 0,
    "bullmq_job_id" VARCHAR(200),
    "course_id" UUID,
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "error_code" VARCHAR(64),
    "error_message" TEXT,
    "cost_micro_usd" INTEGER NOT NULL DEFAULT 0,
    "started_at" TIMESTAMPTZ(3),
    "finished_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "generation_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enrollments" (
    "user_id" TEXT NOT NULL,
    "course_id" UUID NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),
    "study_days" INTEGER[] DEFAULT ARRAY[1, 2, 3, 4, 5]::INTEGER[],
    "daily_minutes" INTEGER NOT NULL DEFAULT 30,
    "study_time" VARCHAR(5) NOT NULL DEFAULT '19:00',
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "enrollments_pkey" PRIMARY KEY ("user_id","course_id")
);

-- CreateTable
CREATE TABLE "lesson_progress" (
    "user_id" TEXT NOT NULL,
    "course_id" UUID NOT NULL,
    "lesson_id" UUID NOT NULL,
    "status" "lesson_progress_status" NOT NULL DEFAULT 'NOT_STARTED',
    "skip_reason" "skip_reason",
    "video_position_seconds" INTEGER,
    "best_quiz_score" INTEGER,
    "started_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "last_viewed_at" TIMESTAMPTZ(3),
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lesson_progress_pkey" PRIMARY KEY ("user_id","lesson_id")
);

-- CreateTable
CREATE TABLE "quiz_attempts" (
    "id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "lesson_id" UUID NOT NULL,
    "quiz_schema_version" INTEGER NOT NULL,
    "answers" JSONB NOT NULL,
    "correct_count" INTEGER NOT NULL,
    "total_count" INTEGER NOT NULL,
    "score" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quiz_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_streaks" (
    "user_id" TEXT NOT NULL,
    "current_days" INTEGER NOT NULL DEFAULT 0,
    "longest_days" INTEGER NOT NULL DEFAULT 0,
    "last_active_date" DATE,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "user_streaks_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "user_activity_days" (
    "user_id" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "lessons_completed" INTEGER NOT NULL DEFAULT 0,
    "quizzes_taken" INTEGER NOT NULL DEFAULT 0,
    "minutes_studied" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "user_activity_days_pkey" PRIMARY KEY ("user_id","day")
);

-- CreateTable
CREATE TABLE "course_upvotes" (
    "user_id" TEXT NOT NULL,
    "course_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "course_upvotes_pkey" PRIMARY KEY ("user_id","course_id")
);

-- CreateTable
CREATE TABLE "tutor_threads" (
    "id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "lesson_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "tutor_threads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tutor_messages" (
    "id" UUID NOT NULL,
    "thread_id" UUID NOT NULL,
    "role" "tutor_message_role" NOT NULL,
    "content" TEXT NOT NULL,
    "cited_chunk_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tutor_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "llm_usage" (
    "id" UUID NOT NULL,
    "operation" "llm_operation" NOT NULL,
    "provider" VARCHAR(40) NOT NULL,
    "model" VARCHAR(100) NOT NULL,
    "prompt_version" VARCHAR(40),
    "input_tokens" INTEGER NOT NULL,
    "output_tokens" INTEGER NOT NULL,
    "cost_micro_usd" INTEGER NOT NULL,
    "latency_ms" INTEGER NOT NULL,
    "succeeded" BOOLEAN NOT NULL,
    "user_id" TEXT,
    "generation_job_id" UUID,
    "lesson_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "llm_usage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_token_key" ON "sessions"("token");

-- CreateIndex
CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");

-- CreateIndex
CREATE INDEX "accounts_user_id_idx" ON "accounts"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "accounts_provider_id_account_id_key" ON "accounts"("provider_id", "account_id");

-- CreateIndex
CREATE INDEX "verifications_identifier_idx" ON "verifications"("identifier");

-- CreateIndex
CREATE UNIQUE INDEX "courses_slug_key" ON "courses"("slug");

-- CreateIndex
CREATE INDEX "courses_browse_idx" ON "courses"("status", "visibility", "upvote_count" DESC);

-- CreateIndex
CREATE INDEX "courses_parent_course_id_idx" ON "courses"("parent_course_id");

-- CreateIndex
CREATE INDEX "courses_root_course_id_idx" ON "courses"("root_course_id");

-- CreateIndex
CREATE INDEX "courses_owner_id_idx" ON "courses"("owner_id");

-- CreateIndex
CREATE INDEX "courses_tags_idx" ON "courses" USING GIN ("tags");

-- CreateIndex
CREATE UNIQUE INDEX "courses_cache_key_live_key" ON "courses"("cache_key") WHERE (kind = 'CANONICAL' AND status <> 'ARCHIVED' AND deleted_at IS NULL);

-- CreateIndex
CREATE UNIQUE INDEX "modules_course_id_id_key" ON "modules"("course_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "modules_course_id_position_key" ON "modules"("course_id", "position");

-- CreateIndex
CREATE INDEX "lessons_url_cache_id_idx" ON "lessons"("url_cache_id");

-- CreateIndex
CREATE UNIQUE INDEX "lessons_course_id_id_key" ON "lessons"("course_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "lessons_course_id_slug_key" ON "lessons"("course_id", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "lessons_module_id_position_key" ON "lessons"("module_id", "position");

-- CreateIndex
CREATE INDEX "skill_tree_edges_course_id_idx" ON "skill_tree_edges"("course_id");

-- CreateIndex
CREATE INDEX "skill_tree_edges_to_lesson_id_idx" ON "skill_tree_edges"("to_lesson_id");

-- CreateIndex
CREATE UNIQUE INDEX "practice_links_lesson_id_url_key" ON "practice_links"("lesson_id", "url");

-- CreateIndex
CREATE UNIQUE INDEX "practice_links_lesson_id_position_key" ON "practice_links"("lesson_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "lesson_chunks_lesson_id_ordinal_key" ON "lesson_chunks"("lesson_id", "ordinal");

-- CreateIndex
CREATE UNIQUE INDEX "url_cache_url_hash_key" ON "url_cache"("url_hash");

-- CreateIndex
CREATE INDEX "url_cache_content_hash_idx" ON "url_cache"("content_hash");

-- CreateIndex
CREATE INDEX "url_cache_expires_at_idx" ON "url_cache"("expires_at");

-- CreateIndex
CREATE INDEX "url_cache_duplicate_of_id_idx" ON "url_cache"("duplicate_of_id");

-- CreateIndex
CREATE UNIQUE INDEX "search_cache_query_hash_key" ON "search_cache"("query_hash");

-- CreateIndex
CREATE INDEX "search_cache_expires_at_idx" ON "search_cache"("expires_at");

-- CreateIndex
CREATE INDEX "course_requests_user_id_created_at_idx" ON "course_requests"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "course_requests_cache_key_idx" ON "course_requests"("cache_key");

-- CreateIndex
CREATE INDEX "course_requests_generation_job_id_idx" ON "course_requests"("generation_job_id");

-- CreateIndex
CREATE INDEX "course_requests_course_id_idx" ON "course_requests"("course_id");

-- CreateIndex
CREATE UNIQUE INDEX "generation_jobs_bullmq_job_id_key" ON "generation_jobs"("bullmq_job_id");

-- CreateIndex
CREATE UNIQUE INDEX "generation_jobs_course_id_key" ON "generation_jobs"("course_id");

-- CreateIndex
CREATE INDEX "generation_jobs_status_created_at_idx" ON "generation_jobs"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "generation_jobs_cache_key_inflight_key" ON "generation_jobs"("cache_key") WHERE (status = ANY (ARRAY['QUEUED'::generation_job_status, 'RUNNING'::generation_job_status]));

-- CreateIndex
CREATE INDEX "enrollments_course_id_idx" ON "enrollments"("course_id");

-- CreateIndex
CREATE INDEX "lesson_progress_user_id_course_id_idx" ON "lesson_progress"("user_id", "course_id");

-- CreateIndex
CREATE INDEX "lesson_progress_lesson_id_idx" ON "lesson_progress"("lesson_id");

-- CreateIndex
CREATE INDEX "quiz_attempts_user_id_lesson_id_created_at_idx" ON "quiz_attempts"("user_id", "lesson_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "quiz_attempts_lesson_id_idx" ON "quiz_attempts"("lesson_id");

-- CreateIndex
CREATE INDEX "course_upvotes_course_id_idx" ON "course_upvotes"("course_id");

-- CreateIndex
CREATE INDEX "tutor_threads_lesson_id_idx" ON "tutor_threads"("lesson_id");

-- CreateIndex
CREATE UNIQUE INDEX "tutor_threads_user_id_lesson_id_key" ON "tutor_threads"("user_id", "lesson_id");

-- CreateIndex
CREATE INDEX "tutor_messages_thread_id_created_at_idx" ON "tutor_messages"("thread_id", "created_at");

-- CreateIndex
CREATE INDEX "llm_usage_created_at_idx" ON "llm_usage"("created_at");

-- CreateIndex
CREATE INDEX "llm_usage_user_id_created_at_idx" ON "llm_usage"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "llm_usage_operation_created_at_idx" ON "llm_usage"("operation", "created_at");

-- CreateIndex
CREATE INDEX "llm_usage_generation_job_id_idx" ON "llm_usage"("generation_job_id");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "courses" ADD CONSTRAINT "courses_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "courses" ADD CONSTRAINT "courses_parent_course_id_fkey" FOREIGN KEY ("parent_course_id") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "courses" ADD CONSTRAINT "courses_root_course_id_fkey" FOREIGN KEY ("root_course_id") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "modules" ADD CONSTRAINT "modules_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_course_id_module_id_fkey" FOREIGN KEY ("course_id", "module_id") REFERENCES "modules"("course_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_url_cache_id_fkey" FOREIGN KEY ("url_cache_id") REFERENCES "url_cache"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "skill_tree_edges" ADD CONSTRAINT "skill_tree_edges_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "skill_tree_edges" ADD CONSTRAINT "skill_tree_edges_course_id_from_lesson_id_fkey" FOREIGN KEY ("course_id", "from_lesson_id") REFERENCES "lessons"("course_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "skill_tree_edges" ADD CONSTRAINT "skill_tree_edges_course_id_to_lesson_id_fkey" FOREIGN KEY ("course_id", "to_lesson_id") REFERENCES "lessons"("course_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_links" ADD CONSTRAINT "practice_links_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_chunks" ADD CONSTRAINT "lesson_chunks_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "url_cache" ADD CONSTRAINT "url_cache_duplicate_of_id_fkey" FOREIGN KEY ("duplicate_of_id") REFERENCES "url_cache"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_requests" ADD CONSTRAINT "course_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_requests" ADD CONSTRAINT "course_requests_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_requests" ADD CONSTRAINT "course_requests_generation_job_id_fkey" FOREIGN KEY ("generation_job_id") REFERENCES "generation_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generation_jobs" ADD CONSTRAINT "generation_jobs_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_progress" ADD CONSTRAINT "lesson_progress_user_id_course_id_fkey" FOREIGN KEY ("user_id", "course_id") REFERENCES "enrollments"("user_id", "course_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_progress" ADD CONSTRAINT "lesson_progress_course_id_lesson_id_fkey" FOREIGN KEY ("course_id", "lesson_id") REFERENCES "lessons"("course_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_attempts" ADD CONSTRAINT "quiz_attempts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_attempts" ADD CONSTRAINT "quiz_attempts_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_streaks" ADD CONSTRAINT "user_streaks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_activity_days" ADD CONSTRAINT "user_activity_days_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_upvotes" ADD CONSTRAINT "course_upvotes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_upvotes" ADD CONSTRAINT "course_upvotes_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tutor_threads" ADD CONSTRAINT "tutor_threads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tutor_threads" ADD CONSTRAINT "tutor_threads_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tutor_messages" ADD CONSTRAINT "tutor_messages_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "tutor_threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "llm_usage" ADD CONSTRAINT "llm_usage_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "llm_usage" ADD CONSTRAINT "llm_usage_generation_job_id_fkey" FOREIGN KEY ("generation_job_id") REFERENCES "generation_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
