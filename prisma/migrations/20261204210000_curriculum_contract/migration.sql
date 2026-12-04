-- AlterTable
ALTER TABLE "course_build_topics" ADD COLUMN     "alternate_shortfall" INTEGER;

-- AlterTable
ALTER TABLE "courses" ADD COLUMN     "compatibility_key" CHAR(64),
ADD COLUMN     "family_key" CHAR(64),
ADD COLUMN     "valid_until" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "generation_jobs" ADD COLUMN     "compatibility_key" CHAR(64),
ADD COLUMN     "family_key" CHAR(64),
ADD COLUMN     "planning_brief" JSONB;

-- CreateIndex
CREATE INDEX "courses_family_key_valid_until_idx" ON "courses"("family_key", "valid_until");

-- A deferred INSERT trigger runs at publication commit, after all syllabus writes and locks.
-- Preserve the configured duration. Resume updates have their own window.
CREATE FUNCTION x_start_published_build() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE published timestamptz(3) := clock_timestamp();
BEGIN
  UPDATE course_builds SET session_started_at = published,
    session_deadline_at = published + (NEW.session_deadline_at - NEW.session_started_at)
    WHERE course_id = NEW.course_id AND session = 1;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER x_build_publication_clock AFTER INSERT ON course_builds
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION x_start_published_build();
