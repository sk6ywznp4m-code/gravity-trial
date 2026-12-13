-- CreateEnum
CREATE TYPE "PlanTier" AS ENUM ('free', 'pro');

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('user', 'support', 'content_admin', 'admin');

-- CreateEnum
CREATE TYPE "AuthProvider" AS ENUM ('telegram', 'apple', 'google', 'email', 'dev');

-- CreateEnum
CREATE TYPE "Sex" AS ENUM ('male', 'female');

-- CreateEnum
CREATE TYPE "FitnessLevel" AS ENUM ('beginner', 'returning', 'intermediate', 'advanced');

-- CreateEnum
CREATE TYPE "JobActivity" AS ENUM ('sedentary', 'mixed', 'standing', 'physical');

-- CreateEnum
CREATE TYPE "TrainingTime" AS ENUM ('morning', 'day', 'evening', 'flexible');

-- CreateEnum
CREATE TYPE "GoalType" AS ENUM ('muscle_gain', 'fat_loss', 'recomposition', 'maintenance', 'strength', 'general_fitness');

-- CreateEnum
CREATE TYPE "Locale" AS ENUM ('ru', 'en');

-- CreateEnum
CREATE TYPE "ThemePref" AS ENUM ('dark', 'light', 'system');

-- CreateEnum
CREATE TYPE "ConsentType" AS ENUM ('terms', 'privacy', 'health_data', 'body_photos', 'voice_retention', 'age_confirmation');

-- CreateEnum
CREATE TYPE "MeasurementSource" AS ENUM ('self_reported', 'smart_scale', 'dexa', 'caliper', 'professional', 'calculated');

-- CreateEnum
CREATE TYPE "WeightState" AS ENUM ('raw', 'cooked', 'as_sold');

-- CreateEnum
CREATE TYPE "NutritionSource" AS ENUM ('reference', 'usda', 'off', 'label', 'user', 'manual', 'ai_estimate');

-- CreateEnum
CREATE TYPE "MealType" AS ENUM ('breakfast', 'lunch', 'dinner', 'snack', 'drink');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "telegram_id" BIGINT,
    "telegram_username" TEXT,
    "first_name" TEXT,
    "last_name" TEXT,
    "language_code" TEXT,
    "is_demo" BOOLEAN NOT NULL DEFAULT false,
    "role" "UserRole" NOT NULL DEFAULT 'user',
    "plan" "PlanTier" NOT NULL DEFAULT 'free',
    "time_zone" TEXT NOT NULL DEFAULT 'Europe/Moscow',
    "xp" INTEGER NOT NULL DEFAULT 0,
    "bot_started_at" TIMESTAMPTZ(3),
    "last_seen_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_identities" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" "AuthProvider" NOT NULL,
    "provider_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMPTZ(3),

    CONSTRAINT "auth_identities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_profiles" (
    "user_id" UUID NOT NULL,
    "display_name" TEXT NOT NULL,
    "birth_year" INTEGER,
    "age_years" INTEGER NOT NULL,
    "age_recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sex" "Sex" NOT NULL,
    "height_cm" DOUBLE PRECISION NOT NULL,
    "fitness_level" "FitnessLevel" NOT NULL,
    "sports_background" TEXT,
    "training_experience_months" INTEGER,
    "avg_steps" INTEGER,
    "job_activity" "JobActivity" NOT NULL,
    "sleep_hours" DOUBLE PRECISION,
    "training_days_per_week" INTEGER NOT NULL,
    "preferred_days" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "training_time" "TrainingTime" NOT NULL DEFAULT 'flexible',
    "equipment" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "session_minutes" INTEGER NOT NULL DEFAULT 60,
    "food_preferences" TEXT,
    "allergies" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "intolerances" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "onboarding_completed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "user_profiles_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "user_goals" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" "GoalType" NOT NULL,
    "target_weight_kg" DOUBLE PRECISION,
    "target_body_fat_pct" DOUBLE PRECISION,
    "start_weight_kg" DOUBLE PRECISION,
    "start_waist_cm" DOUBLE PRECISION,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMPTZ(3),

    CONSTRAINT "user_goals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_preferences" (
    "user_id" UUID NOT NULL,
    "locale" "Locale" NOT NULL DEFAULT 'ru',
    "theme" "ThemePref" NOT NULL DEFAULT 'dark',
    "animations_enabled" BOOLEAN NOT NULL DEFAULT true,
    "haptics_enabled" BOOLEAN NOT NULL DEFAULT true,
    "water_tracking_enabled" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "user_preferences_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "health_constraints" (
    "user_id" UUID NOT NULL,
    "flags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "injuries_notes" TEXT,
    "discomfort_exercises" TEXT,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "health_constraints_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "consents" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" "ConsentType" NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "version" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "body_measurements" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "local_date" DATE NOT NULL,
    "measured_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "weight_kg" DOUBLE PRECISION,
    "waist_cm" DOUBLE PRECISION,
    "chest_cm" DOUBLE PRECISION,
    "arm_cm" DOUBLE PRECISION,
    "hips_cm" DOUBLE PRECISION,
    "body_fat_pct" DOUBLE PRECISION,
    "body_fat_source" "MeasurementSource",
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "body_measurements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "nutrition_targets" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kcal" INTEGER NOT NULL,
    "protein_g" INTEGER NOT NULL,
    "fat_g" INTEGER NOT NULL,
    "carbs_g" INTEGER NOT NULL,
    "water_ml" INTEGER,
    "is_manual" BOOLEAN NOT NULL DEFAULT false,
    "bmr" DOUBLE PRECISION,
    "tdee" DOUBLE PRECISION,
    "activity_factor" DOUBLE PRECISION,
    "training_kcal" DOUBLE PRECISION,
    "goal_adjustment_kcal" INTEGER,
    "formula_version" TEXT,
    "warnings" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "requires_medical_review" BOOLEAN NOT NULL DEFAULT false,
    "effective_from" DATE NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nutrition_targets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "food_products" (
    "id" UUID NOT NULL,
    "owner_id" UUID,
    "external_key" TEXT,
    "name_ru" TEXT NOT NULL,
    "name_en" TEXT,
    "brand" TEXT,
    "barcode" TEXT,
    "kcal_100" DOUBLE PRECISION NOT NULL,
    "protein_100" DOUBLE PRECISION NOT NULL,
    "fat_100" DOUBLE PRECISION NOT NULL,
    "carbs_100" DOUBLE PRECISION NOT NULL,
    "state" "WeightState" NOT NULL DEFAULT 'as_sold',
    "cooked_yield" DOUBLE PRECISION,
    "source" "NutritionSource" NOT NULL,
    "is_verified" BOOLEAN NOT NULL DEFAULT false,
    "search_text" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "food_products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "favorite_foods" (
    "user_id" UUID NOT NULL,
    "food_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "favorite_foods_pkey" PRIMARY KEY ("user_id","food_id")
);

-- CreateTable
CREATE TABLE "meals" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "local_date" DATE NOT NULL,
    "type" "MealType" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "meals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meal_items" (
    "id" UUID NOT NULL,
    "meal_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "food_id" UUID,
    "name" TEXT NOT NULL,
    "grams" DOUBLE PRECISION NOT NULL,
    "weight_state" "WeightState" NOT NULL DEFAULT 'as_sold',
    "kcal" DOUBLE PRECISION NOT NULL,
    "protein_g" DOUBLE PRECISION NOT NULL,
    "fat_g" DOUBLE PRECISION NOT NULL,
    "carbs_g" DOUBLE PRECISION NOT NULL,
    "kcal_100" DOUBLE PRECISION,
    "protein_100" DOUBLE PRECISION,
    "fat_100" DOUBLE PRECISION,
    "carbs_100" DOUBLE PRECISION,
    "product_state" "WeightState",
    "cooked_yield" DOUBLE PRECISION,
    "source" "NutritionSource" NOT NULL,
    "is_approximate" BOOLEAN NOT NULL DEFAULT false,
    "photo_key" TEXT,
    "note" TEXT,
    "eaten_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "meal_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity_days" (
    "user_id" UUID NOT NULL,
    "local_date" DATE NOT NULL,
    "meals_logged" INTEGER NOT NULL DEFAULT 0,
    "measurements" INTEGER NOT NULL DEFAULT 0,
    "workouts" INTEGER NOT NULL DEFAULT 0,
    "xp_earned" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "activity_days_pkey" PRIMARY KEY ("user_id","local_date")
);

-- CreateTable
CREATE TABLE "idempotency_keys" (
    "user_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "route" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "status_code" INTEGER NOT NULL,
    "response_body" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("user_id","key")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "actor_type" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entity" TEXT,
    "entity_id" TEXT,
    "meta" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_telegram_id_key" ON "users"("telegram_id");

-- CreateIndex
CREATE INDEX "auth_identities_user_id_idx" ON "auth_identities"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "auth_identities_provider_provider_user_id_key" ON "auth_identities"("provider", "provider_user_id");

-- CreateIndex
CREATE INDEX "user_goals_user_id_is_active_idx" ON "user_goals"("user_id", "is_active");

-- CreateIndex
CREATE INDEX "consents_user_id_type_created_at_idx" ON "consents"("user_id", "type", "created_at");

-- CreateIndex
CREATE INDEX "body_measurements_user_id_local_date_idx" ON "body_measurements"("user_id", "local_date");

-- CreateIndex
CREATE INDEX "nutrition_targets_user_id_effective_from_created_at_idx" ON "nutrition_targets"("user_id", "effective_from", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "food_products_external_key_key" ON "food_products"("external_key");

-- CreateIndex
CREATE INDEX "food_products_owner_id_idx" ON "food_products"("owner_id");

-- CreateIndex
CREATE INDEX "food_products_barcode_idx" ON "food_products"("barcode");

-- CreateIndex
CREATE INDEX "food_products_search_text_idx" ON "food_products"("search_text");

-- CreateIndex
CREATE UNIQUE INDEX "meals_user_id_local_date_type_key" ON "meals"("user_id", "local_date", "type");

-- CreateIndex
CREATE INDEX "meal_items_user_id_eaten_at_idx" ON "meal_items"("user_id", "eaten_at");

-- CreateIndex
CREATE INDEX "meal_items_meal_id_idx" ON "meal_items"("meal_id");

-- CreateIndex
CREATE INDEX "meal_items_user_id_food_id_idx" ON "meal_items"("user_id", "food_id");

-- CreateIndex
CREATE INDEX "idempotency_keys_created_at_idx" ON "idempotency_keys"("created_at");

-- CreateIndex
CREATE INDEX "audit_logs_user_id_created_at_idx" ON "audit_logs"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_action_created_at_idx" ON "audit_logs"("action", "created_at");

-- AddForeignKey
ALTER TABLE "auth_identities" ADD CONSTRAINT "auth_identities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_profiles" ADD CONSTRAINT "user_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_goals" ADD CONSTRAINT "user_goals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_constraints" ADD CONSTRAINT "health_constraints_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consents" ADD CONSTRAINT "consents_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "body_measurements" ADD CONSTRAINT "body_measurements_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nutrition_targets" ADD CONSTRAINT "nutrition_targets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "food_products" ADD CONSTRAINT "food_products_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "favorite_foods" ADD CONSTRAINT "favorite_foods_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "favorite_foods" ADD CONSTRAINT "favorite_foods_food_id_fkey" FOREIGN KEY ("food_id") REFERENCES "food_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meals" ADD CONSTRAINT "meals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meal_items" ADD CONSTRAINT "meal_items_meal_id_fkey" FOREIGN KEY ("meal_id") REFERENCES "meals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meal_items" ADD CONSTRAINT "meal_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meal_items" ADD CONSTRAINT "meal_items_food_id_fkey" FOREIGN KEY ("food_id") REFERENCES "food_products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_days" ADD CONSTRAINT "activity_days_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
