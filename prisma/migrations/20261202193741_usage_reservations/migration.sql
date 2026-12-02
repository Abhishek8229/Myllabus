-- CreateTable
CREATE TABLE "usage_reservations" (
    "id" UUID NOT NULL,
    "operation" "llm_operation" NOT NULL,
    "provider" VARCHAR(40) NOT NULL,
    "model" VARCHAR(100) NOT NULL,
    "prompt_version" VARCHAR(40),
    "user_id" TEXT,
    "generation_job_id" UUID,
    "cost_micro_usd" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usage_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "usage_reservations_created_at_idx" ON "usage_reservations"("created_at");
