-- CreateTable
CREATE TABLE "news_items" (
    "id" UUID NOT NULL,
    "source_id" TEXT NOT NULL,
    "source_name" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'article',
    "title" TEXT NOT NULL,
    "summary" TEXT,
    "url" TEXT NOT NULL,
    "image_url" TEXT,
    "video_id" TEXT,
    "lang" TEXT NOT NULL DEFAULT 'ru',
    "published_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "news_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "news_items_url_key" ON "news_items"("url");

-- CreateIndex
CREATE INDEX "news_items_published_at_idx" ON "news_items"("published_at");

-- CreateIndex
CREATE INDEX "news_items_topic_published_at_idx" ON "news_items"("topic", "published_at");

-- Проверки значений (этап 4г)
ALTER TABLE "news_items" ADD CONSTRAINT "news_items_kind_check" CHECK ("kind" IN ('article','video'));
ALTER TABLE "news_items" ADD CONSTRAINT "news_items_lang_check" CHECK ("lang" IN ('ru','en'));
ALTER TABLE "news_items" ADD CONSTRAINT "news_items_topic_check" CHECK ("topic" IN ('football','hockey','tennis','combat','running','winter','fitness','science','other'));
ALTER TABLE "news_items" ADD CONSTRAINT "news_items_url_check" CHECK ("url" LIKE 'https://%');
