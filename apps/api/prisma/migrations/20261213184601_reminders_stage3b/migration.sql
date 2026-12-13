-- CreateEnum
CREATE TYPE "ReminderType" AS ENUM ('motivation', 'workout', 'nutrition', 'weigh_in');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('claimed', 'sent', 'skipped', 'failed');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "bot_blocked_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "reminder_settings" (
    "user_id" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "quiet_start" INTEGER NOT NULL,
    "quiet_end" INTEGER NOT NULL,
    "motivation_enabled" BOOLEAN NOT NULL,
    "motivation_time" INTEGER NOT NULL,
    "workout_enabled" BOOLEAN NOT NULL,
    "workout_time" INTEGER NOT NULL,
    "nutrition_enabled" BOOLEAN NOT NULL,
    "nutrition_time" INTEGER NOT NULL,
    "weigh_in_enabled" BOOLEAN NOT NULL,
    "weigh_in_time" INTEGER NOT NULL,
    "weigh_in_day" TEXT NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reminder_settings_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "notification_deliveries" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" "ReminderType" NOT NULL,
    "local_date" DATE NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'telegram',
    "status" "DeliveryStatus" NOT NULL DEFAULT 'claimed',
    "error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(3),

    CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notification_deliveries_created_at_idx" ON "notification_deliveries"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "notification_deliveries_user_id_type_local_date_channel_key" ON "notification_deliveries"("user_id", "type", "local_date", "channel");

-- AddForeignKey
ALTER TABLE "reminder_settings" ADD CONSTRAINT "reminder_settings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Ограничения целостности (этап 3б): время — минуты суток, день недели — из списка, ошибка — короткая.
ALTER TABLE "reminder_settings"
  ADD CONSTRAINT "reminder_settings_times_check" CHECK (
    "quiet_start" BETWEEN 0 AND 1439 AND "quiet_end" BETWEEN 0 AND 1439 AND
    "motivation_time" BETWEEN 0 AND 1439 AND "workout_time" BETWEEN 0 AND 1439 AND
    "nutrition_time" BETWEEN 0 AND 1439 AND "weigh_in_time" BETWEEN 0 AND 1439
  ),
  ADD CONSTRAINT "reminder_settings_weekday_check" CHECK ("weigh_in_day" IN ('mon','tue','wed','thu','fri','sat','sun'));

ALTER TABLE "notification_deliveries"
  ADD CONSTRAINT "notification_deliveries_channel_check" CHECK ("channel" IN ('telegram','apns','fcm')),
  ADD CONSTRAINT "notification_deliveries_error_check" CHECK ("error" IS NULL OR char_length("error") <= 300),
  ADD CONSTRAINT "notification_deliveries_sent_check" CHECK (("status" = 'sent') = ("sent_at" IS NOT NULL));
