-- CreateEnum
CREATE TYPE "GoalHorizon" AS ENUM ('week', 'month', 'half_year', 'year');

-- CreateEnum
CREATE TYPE "GoalPlanStatus" AS ENUM ('active', 'completed', 'expired', 'abandoned');

-- CreateEnum
CREATE TYPE "RewardKind" AS ENUM ('day', 'week', 'milestone', 'goal');

-- CreateTable
CREATE TABLE "goal_plans" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "horizon" "GoalHorizon" NOT NULL,
    "goal_type" "GoalType" NOT NULL,
    "status" "GoalPlanStatus" NOT NULL DEFAULT 'active',
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "start_weight_kg" DOUBLE PRECISION,
    "target_weight_kg" DOUBLE PRECISION,
    "workouts_per_week" INTEGER NOT NULL,
    "lifts" JSONB NOT NULL,
    "plan_version" TEXT NOT NULL,
    "completed_at" TIMESTAMPTZ(3),
    "ended_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "goal_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goal_rewards" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" "RewardKind" NOT NULL,
    "key" TEXT NOT NULL,
    "xp" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "goal_rewards_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "goal_plans_user_id_status_idx" ON "goal_plans"("user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "goal_rewards_user_id_kind_key_key" ON "goal_rewards"("user_id", "kind", "key");

-- AddForeignKey
ALTER TABLE "goal_plans" ADD CONSTRAINT "goal_plans_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goal_rewards" ADD CONSTRAINT "goal_rewards_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Одна активная цель на пользователя.
CREATE UNIQUE INDEX "goal_plans_one_active_per_user" ON "goal_plans"("user_id") WHERE "status" = 'active';

-- Проверки данных.
ALTER TABLE "goal_plans" ADD CONSTRAINT "goal_plans_dates_check" CHECK ("end_date" > "start_date");
ALTER TABLE "goal_plans" ADD CONSTRAINT "goal_plans_workouts_check" CHECK ("workouts_per_week" BETWEEN 1 AND 7);
ALTER TABLE "goal_plans" ADD CONSTRAINT "goal_plans_weight_check" CHECK (
  ("start_weight_kg" IS NULL OR "start_weight_kg" BETWEEN 30 AND 300) AND
  ("target_weight_kg" IS NULL OR "target_weight_kg" BETWEEN 30 AND 300)
);
ALTER TABLE "goal_rewards" ADD CONSTRAINT "goal_rewards_xp_check" CHECK ("xp" BETWEEN 0 AND 1000);
ALTER TABLE "goal_rewards" ADD CONSTRAINT "goal_rewards_key_check" CHECK (char_length("key") BETWEEN 1 AND 80);
