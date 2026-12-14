-- AlterTable
ALTER TABLE "user_preferences" ADD COLUMN     "seen_release" TEXT,
ADD COLUMN     "tour_done" BOOLEAN NOT NULL DEFAULT false;

-- Кто уже прошёл анкету до этого обновления, обучение не показываем (им покажем «Что нового»).
UPDATE "user_preferences" SET "tour_done" = true
WHERE "user_id" IN (SELECT "user_id" FROM "user_profiles" WHERE "onboarding_completed_at" IS NOT NULL);

ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_seen_release_len" CHECK ("seen_release" IS NULL OR char_length("seen_release") <= 40);
