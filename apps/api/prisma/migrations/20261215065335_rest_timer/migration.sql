-- AlterTable
ALTER TABLE "user_preferences" ADD COLUMN     "rest_timer_sec" INTEGER NOT NULL DEFAULT 150;

ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_rest_timer_range" CHECK ("rest_timer_sec" BETWEEN 0 AND 600);
