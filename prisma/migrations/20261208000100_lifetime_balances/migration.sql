ALTER TABLE "course_requests" ADD COLUMN "charged_course_credit" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "promo_redemptions" ADD COLUMN "pack" VARCHAR(16);

ALTER TABLE "users" ADD COLUMN "course_credits" INTEGER NOT NULL DEFAULT 2,
ADD COLUMN "tutor_messages" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN "unlimited" BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX "promo_redemptions_user_id_pack_key" ON "promo_redemptions"("user_id", "pack");

ALTER TABLE "users" ADD CONSTRAINT "x_users_balances_nonnegative_chk"
  CHECK ("course_credits" >= 0 AND "tutor_messages" >= 0);
