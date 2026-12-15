-- AlterTable
ALTER TABLE "user_preferences" ALTER COLUMN "water_tracking_enabled" SET DEFAULT true;

-- CreateTable
CREATE TABLE "water_entries" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "local_date" DATE NOT NULL,
    "amount_ml" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "water_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "water_entries_user_id_local_date_idx" ON "water_entries"("user_id", "local_date");

-- AddForeignKey
ALTER TABLE "water_entries" ADD CONSTRAINT "water_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Карточку воды показываем всем: раньше настройка нигде не отображалась и не могла быть выбрана пользователем.
UPDATE "user_preferences" SET "water_tracking_enabled" = true;

ALTER TABLE "water_entries" ADD CONSTRAINT "water_entries_amount_ml_check" CHECK ("amount_ml" BETWEEN 10 AND 2000);
