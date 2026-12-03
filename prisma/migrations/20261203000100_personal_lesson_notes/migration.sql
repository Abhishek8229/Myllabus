-- Keep the locked Prisma models unchanged. Notes are private per learner and lesson.
CREATE TABLE "x_personal_lesson_notes" (
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "lesson_id" uuid NOT NULL REFERENCES "lessons"("id") ON DELETE CASCADE,
  "markdown" text NOT NULL CHECK (char_length("markdown") <= 20000),
  "updated_at" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("user_id", "lesson_id")
);
CREATE INDEX "x_personal_lesson_notes_lesson_idx" ON "x_personal_lesson_notes" ("lesson_id");
