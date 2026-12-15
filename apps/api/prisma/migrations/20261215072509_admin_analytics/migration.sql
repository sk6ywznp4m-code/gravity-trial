-- AlterTable
ALTER TABLE "user_preferences" ADD COLUMN     "analytics_enabled" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "blocked_at" TIMESTAMPTZ(3),
ADD COLUMN     "blocked_reason" TEXT;

-- CreateTable
CREATE TABLE "app_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "local_date" DATE NOT NULL,
    "platform" TEXT NOT NULL DEFAULT 'unknown',
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "active_sec" INTEGER NOT NULL DEFAULT 0,
    "screen_views" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "app_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "screen_stats" (
    "session_id" UUID NOT NULL,
    "screen" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "local_date" DATE NOT NULL,
    "seconds" INTEGER NOT NULL DEFAULT 0,
    "views" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "screen_stats_pkey" PRIMARY KEY ("session_id","screen")
);

-- CreateTable
CREATE TABLE "app_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "app_settings_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "app_sessions_local_date_idx" ON "app_sessions"("local_date");

-- CreateIndex
CREATE INDEX "app_sessions_user_id_local_date_idx" ON "app_sessions"("user_id", "local_date");

-- CreateIndex
CREATE INDEX "screen_stats_local_date_idx" ON "screen_stats"("local_date");

-- AddForeignKey
ALTER TABLE "app_sessions" ADD CONSTRAINT "app_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "screen_stats" ADD CONSTRAINT "screen_stats_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "app_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "screen_stats" ADD CONSTRAINT "screen_stats_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Защита от некорректных значений
ALTER TABLE "app_sessions" ADD CONSTRAINT "app_sessions_active_sec_check" CHECK ("active_sec" >= 0 AND "screen_views" >= 0);
ALTER TABLE "screen_stats" ADD CONSTRAINT "screen_stats_values_check" CHECK ("seconds" >= 0 AND "views" >= 0 AND char_length("screen") <= 40);
ALTER TABLE "app_sessions" ADD CONSTRAINT "app_sessions_platform_check" CHECK (char_length("platform") <= 20);
