BEGIN;

ALTER TABLE "courses" ADD COLUMN "prerequisites" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- Match the curated prerequisites in prisma/seed/courses.ts for existing starter courses.
UPDATE "courses" AS course
SET "prerequisites" = starter.prerequisites, "updated_at" = now()
FROM (VALUES
  ('seed-postgresql-query-performance', ARRAY['Basic SQL', 'PostgreSQL basics']),
  ('seed-rust-ownership-and-borrowing', ARRAY['Basic Rust syntax']),
  ('seed-web-accessibility', ARRAY['Basic HTML', 'Basic CSS', 'Basic JavaScript']),
  ('seed-machine-learning-foundations', ARRAY['Basic Python', 'Basic algebra'])
) AS starter(slug, prerequisites)
WHERE course.slug = starter.slug AND course.kind = 'CANONICAL';

COMMIT;
