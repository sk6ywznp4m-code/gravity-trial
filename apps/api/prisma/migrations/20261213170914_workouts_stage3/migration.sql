-- CreateEnum
CREATE TYPE "WorkoutStatus" AS ENUM ('in_progress', 'completed', 'discarded');

-- CreateTable
CREATE TABLE "training_programs" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "generator_version" TEXT NOT NULL,
    "input_key" TEXT NOT NULL,
    "program" JSONB NOT NULL,
    "customized" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "training_programs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workout_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "program_id" UUID,
    "day_key" TEXT,
    "title_key" TEXT,
    "status" "WorkoutStatus" NOT NULL DEFAULT 'in_progress',
    "local_date" DATE NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(3),
    "duration_min" INTEGER,
    "rpe" INTEGER,
    "notes" TEXT,
    "kcal_estimate" INTEGER,
    "volume_kg" INTEGER,
    "plan" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "workout_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workout_sets" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "exercise_id" TEXT NOT NULL,
    "exercise_index" INTEGER NOT NULL,
    "set_index" INTEGER NOT NULL,
    "weight_kg" DOUBLE PRECISION,
    "reps" INTEGER,
    "duration_sec" INTEGER,
    "rpe" DOUBLE PRECISION,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "workout_sets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "training_programs_user_id_active_idx" ON "training_programs"("user_id", "active");

-- CreateIndex
CREATE INDEX "workout_sessions_user_id_local_date_idx" ON "workout_sessions"("user_id", "local_date");

-- CreateIndex
CREATE INDEX "workout_sessions_user_id_status_idx" ON "workout_sessions"("user_id", "status");

-- CreateIndex
CREATE INDEX "workout_sets_user_id_exercise_id_idx" ON "workout_sets"("user_id", "exercise_id");

-- CreateIndex
CREATE UNIQUE INDEX "workout_sets_session_id_exercise_index_set_index_key" ON "workout_sets"("session_id", "exercise_index", "set_index");

-- AddForeignKey
ALTER TABLE "training_programs" ADD CONSTRAINT "training_programs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workout_sessions" ADD CONSTRAINT "workout_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workout_sessions" ADD CONSTRAINT "workout_sessions_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "training_programs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workout_sets" ADD CONSTRAINT "workout_sets_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "workout_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workout_sets" ADD CONSTRAINT "workout_sets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ── Целостность данных тренировок ──
-- Активная программа и незавершённая тренировка — не больше одной на пользователя.
CREATE UNIQUE INDEX "training_programs_one_active" ON "training_programs" ("user_id") WHERE "active";
CREATE UNIQUE INDEX "workout_sessions_one_in_progress" ON "workout_sessions" ("user_id") WHERE "status" = 'in_progress';

ALTER TABLE "training_programs" ADD CONSTRAINT "training_programs_program_object" CHECK (jsonb_typeof("program") = 'object');
ALTER TABLE "workout_sessions" ADD CONSTRAINT "workout_sessions_plan_array" CHECK (jsonb_typeof("plan") = 'array');
ALTER TABLE "workout_sessions" ADD CONSTRAINT "workout_sessions_rpe_range" CHECK ("rpe" IS NULL OR "rpe" BETWEEN 1 AND 10);
ALTER TABLE "workout_sessions" ADD CONSTRAINT "workout_sessions_duration_range" CHECK ("duration_min" IS NULL OR "duration_min" BETWEEN 0 AND 1440);
ALTER TABLE "workout_sessions" ADD CONSTRAINT "workout_sessions_kcal_nonneg" CHECK ("kcal_estimate" IS NULL OR "kcal_estimate" >= 0);
ALTER TABLE "workout_sessions" ADD CONSTRAINT "workout_sessions_volume_nonneg" CHECK ("volume_kg" IS NULL OR "volume_kg" >= 0);
ALTER TABLE "workout_sessions" ADD CONSTRAINT "workout_sessions_notes_len" CHECK ("notes" IS NULL OR char_length("notes") <= 1000);
ALTER TABLE "workout_sessions" ADD CONSTRAINT "workout_sessions_finished_consistent" CHECK (("status" = 'completed') = ("finished_at" IS NOT NULL));
ALTER TABLE "workout_sets" ADD CONSTRAINT "workout_sets_weight_range" CHECK ("weight_kg" IS NULL OR "weight_kg" BETWEEN 0 AND 1000);
ALTER TABLE "workout_sets" ADD CONSTRAINT "workout_sets_reps_range" CHECK ("reps" IS NULL OR "reps" BETWEEN 0 AND 1000);
ALTER TABLE "workout_sets" ADD CONSTRAINT "workout_sets_duration_range" CHECK ("duration_sec" IS NULL OR "duration_sec" BETWEEN 0 AND 36000);
ALTER TABLE "workout_sets" ADD CONSTRAINT "workout_sets_rpe_range" CHECK ("rpe" IS NULL OR "rpe" BETWEEN 1 AND 10);
ALTER TABLE "workout_sets" ADD CONSTRAINT "workout_sets_index_range" CHECK ("exercise_index" BETWEEN 0 AND 49 AND "set_index" BETWEEN 0 AND 29);
