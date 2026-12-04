-- CreateEnum
CREATE TYPE "course_build_status" AS ENUM ('BUILDING', 'PAUSED', 'COMPLETE');

-- CreateEnum
CREATE TYPE "build_topic_status" AS ENUM ('PENDING', 'BUILDING', 'READY', 'UNAVAILABLE');

-- CreateEnum
CREATE TYPE "build_pause_reason" AS ENUM ('SESSION_TIMEOUT', 'PROVIDER_EXHAUSTED', 'BUDGET_EXHAUSTED', 'BUILD_ERROR');

-- CreateEnum
CREATE TYPE "build_queue_status" AS ENUM ('WAITING', 'STARTED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "generation_job_status" ADD VALUE 'PAUSED';

-- AlterTable
ALTER TABLE "generation_jobs" ADD COLUMN     "limited_sources" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "course_builds" (
    "course_id" UUID NOT NULL,
    "generation_job_id" UUID NOT NULL,
    "status" "course_build_status" NOT NULL DEFAULT 'BUILDING',
    "session" INTEGER NOT NULL DEFAULT 1,
    "session_started_at" TIMESTAMPTZ(3) NOT NULL,
    "session_deadline_at" TIMESTAMPTZ(3) NOT NULL,
    "pause_reason" "build_pause_reason",
    "exhausted_provider" VARCHAR(40),
    "paused_at" TIMESTAMPTZ(3),
    "resume_available_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "plan" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "course_builds_pkey" PRIMARY KEY ("course_id")
);

-- CreateTable
CREATE TABLE "course_build_topics" (
    "id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "module_id" UUID NOT NULL,
    "module_index" INTEGER NOT NULL,
    "lesson_index" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "key" VARCHAR(50) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "objectives" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" "build_topic_status" NOT NULL DEFAULT 'PENDING',
    "lesson_id" UUID,
    "session" INTEGER,
    "built_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "course_build_topics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lesson_alternates" (
    "lesson_id" UUID NOT NULL,
    "rank" INTEGER NOT NULL,
    "url_cache_id" UUID,
    "source_type" "source_type" NOT NULL,
    "source_url" TEXT NOT NULL,
    "source_title" VARCHAR(300) NOT NULL,
    "source_author" VARCHAR(200),
    "source_license" VARCHAR(64),
    "content_completeness" "content_completeness" NOT NULL,
    "estimated_minutes" INTEGER NOT NULL,
    "youtube_video_id" VARCHAR(11),
    "source_verified_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lesson_alternates_pkey" PRIMARY KEY ("lesson_id","rank")
);

-- CreateTable
CREATE TABLE "build_queue_entries" (
    "id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "course_request_id" UUID NOT NULL,
    "status" "build_queue_status" NOT NULL DEFAULT 'WAITING',
    "priority" BOOLEAN NOT NULL DEFAULT false,
    "blocked_provider" VARCHAR(40),
    "started_request_id" UUID,
    "started_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "build_queue_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promo_redemptions" (
    "id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "code_hash" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promo_redemptions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "course_builds_generation_job_id_key" ON "course_builds"("generation_job_id");

-- CreateIndex
CREATE INDEX "course_builds_status_idx" ON "course_builds"("status");

-- CreateIndex
CREATE UNIQUE INDEX "course_build_topics_lesson_id_key" ON "course_build_topics"("lesson_id");

-- CreateIndex
CREATE UNIQUE INDEX "course_build_topics_course_id_key_key" ON "course_build_topics"("course_id", "key");

-- CreateIndex
CREATE UNIQUE INDEX "course_build_topics_course_id_position_key" ON "course_build_topics"("course_id", "position");

-- CreateIndex
CREATE INDEX "lesson_alternates_url_cache_id_idx" ON "lesson_alternates"("url_cache_id");

-- CreateIndex
CREATE UNIQUE INDEX "build_queue_entries_course_request_id_key" ON "build_queue_entries"("course_request_id");

-- CreateIndex
CREATE INDEX "build_queue_entries_status_priority_id_idx" ON "build_queue_entries"("status", "priority", "id");

-- CreateIndex
CREATE INDEX "build_queue_entries_user_id_idx" ON "build_queue_entries"("user_id");

-- CreateIndex
CREATE INDEX "promo_redemptions_code_hash_idx" ON "promo_redemptions"("code_hash");

-- CreateIndex
CREATE UNIQUE INDEX "promo_redemptions_user_id_code_hash_key" ON "promo_redemptions"("user_id", "code_hash");

-- AddForeignKey
ALTER TABLE "course_builds" ADD CONSTRAINT "course_builds_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_builds" ADD CONSTRAINT "course_builds_generation_job_id_fkey" FOREIGN KEY ("generation_job_id") REFERENCES "generation_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_build_topics" ADD CONSTRAINT "course_build_topics_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "course_builds"("course_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_build_topics" ADD CONSTRAINT "course_build_topics_course_id_module_id_fkey" FOREIGN KEY ("course_id", "module_id") REFERENCES "modules"("course_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_build_topics" ADD CONSTRAINT "course_build_topics_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_alternates" ADD CONSTRAINT "lesson_alternates_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_alternates" ADD CONSTRAINT "lesson_alternates_url_cache_id_fkey" FOREIGN KEY ("url_cache_id") REFERENCES "url_cache"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "build_queue_entries" ADD CONSTRAINT "build_queue_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "build_queue_entries" ADD CONSTRAINT "build_queue_entries_course_request_id_fkey" FOREIGN KEY ("course_request_id") REFERENCES "course_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_redemptions" ADD CONSTRAINT "promo_redemptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- -----------------------------------------------------------------------------
-- Hand-written invariants (x_ prefix, AGENTS.md section 8).
-- -----------------------------------------------------------------------------

-- A paused build always says why and when it can resume; a complete build says when it finished.
ALTER TABLE "course_builds"
  ADD CONSTRAINT "x_course_builds_shape_chk" CHECK (
    session >= 1
    AND session_deadline_at >= session_started_at
    AND (status = 'PAUSED') = (paused_at IS NOT NULL AND resume_available_at IS NOT NULL AND pause_reason IS NOT NULL)
    AND (resume_available_at IS NULL OR resume_available_at >= paused_at)
    AND (status = 'COMPLETE') = (completed_at IS NOT NULL)
    AND (exhausted_provider IS NULL OR pause_reason = 'PROVIDER_EXHAUSTED')
  );

-- A lesson row exists exactly for READY topics, so no lesson is ever stored without its source.
ALTER TABLE "course_build_topics"
  ADD CONSTRAINT "x_course_build_topics_shape_chk" CHECK (
    position >= 0 AND module_index >= 0 AND lesson_index >= 0
    AND (status = 'READY') = (lesson_id IS NOT NULL)
    AND (built_at IS NULL OR status IN ('READY', 'UNAVAILABLE'))
    AND length(btrim(title)) > 0
    AND key ~ '^[a-z0-9-]{1,50}$'
  );

-- Alternates follow the same "verified https link" shape as primary sources.
ALTER TABLE "lesson_alternates"
  ADD CONSTRAINT "x_lesson_alternates_shape_chk" CHECK (
    rank BETWEEN 1 AND 2
    AND source_url ~ '^https://[^\s]+$'
    AND estimated_minutes > 0
    AND (source_type = 'YOUTUBE_VIDEO') = (youtube_video_id IS NOT NULL)
    AND (youtube_video_id IS NULL OR youtube_video_id ~ '^[A-Za-z0-9_-]{11}$')
  );

ALTER TABLE "build_queue_entries"
  ADD CONSTRAINT "x_build_queue_entries_shape_chk" CHECK (
    (status = 'STARTED') = (started_at IS NOT NULL)
  );

ALTER TABLE "promo_redemptions"
  ADD CONSTRAINT "x_promo_redemptions_code_hash_chk" CHECK (code_hash ~ '^[0-9a-f]{64}$');
