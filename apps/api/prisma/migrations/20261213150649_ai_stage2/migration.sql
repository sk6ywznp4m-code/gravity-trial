-- CreateEnum
CREATE TYPE "RecognitionKind" AS ENUM ('photo', 'text', 'voice');

-- CreateEnum
CREATE TYPE "RecognitionStatus" AS ENUM ('pending', 'confirmed', 'discarded');

-- CreateEnum
CREATE TYPE "AiRole" AS ENUM ('user', 'assistant');

-- CreateEnum
CREATE TYPE "AiUsageKind" AS ENUM ('coach', 'recognition', 'transcription');

-- AlterEnum
ALTER TYPE "ConsentType" ADD VALUE 'ai_processing';

-- CreateTable
CREATE TABLE "food_recognitions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" "RecognitionKind" NOT NULL,
    "status" "RecognitionStatus" NOT NULL DEFAULT 'pending',
    "input_text" TEXT,
    "note" TEXT,
    "items" JSONB NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ(3),

    CONSTRAINT "food_recognitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_messages" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "AiRole" NOT NULL,
    "content" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_usage" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" "AiUsageKind" NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "audio_seconds" DOUBLE PRECISION,
    "local_date" DATE NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "food_recognitions_user_id_created_at_idx" ON "food_recognitions"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_messages_user_id_created_at_idx" ON "ai_messages"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_usage_user_id_local_date_kind_idx" ON "ai_usage"("user_id", "local_date", "kind");

-- AddForeignKey
ALTER TABLE "food_recognitions" ADD CONSTRAINT "food_recognitions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_messages" ADD CONSTRAINT "ai_messages_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Целостность данных ИИ
ALTER TABLE "ai_messages" ADD CONSTRAINT "ai_messages_content_len" CHECK (char_length("content") BETWEEN 1 AND 8000);
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_tokens_nonneg" CHECK ("input_tokens" >= 0 AND "output_tokens" >= 0 AND ("audio_seconds" IS NULL OR "audio_seconds" >= 0));
ALTER TABLE "food_recognitions" ADD CONSTRAINT "food_recognitions_items_array" CHECK (jsonb_typeof("items") = 'array');
