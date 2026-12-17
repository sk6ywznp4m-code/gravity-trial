/**
 * Воркер фоновых задач (BullMQ + Redis).
 *
 * Этап 1: служебная очередь обслуживания — очистка устаревших ключей идемпотентности.
 * Напоминания (этап 3б) отправляет бот: он раз в минуту спрашивает API, кому пора написать
 * (см. apps/bot/src/reminders.ts и ARCHITECTURE.md «Напоминания»), воркер в этом не участвует.
 * Этап 2: очереди ИИ (распознавание фото, транскрипция).
 */
import { createServer } from "node:http";
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import pg from "pg";
import { z } from "zod";

const env = z
  .object({
    REDIS_URL: z.string().min(1, "REDIS_URL is required for the worker"),
    DATABASE_URL: z.string().url(),
    IDEMPOTENCY_TTL_HOURS: z.coerce.number().int().min(1).default(48),
  })
  .parse(process.env);

// Хостинг (Railway) задаёт PORT и может проверять /health.
if (process.env.PORT) {
  createServer((req, res) => res.writeHead(req.url === "/health" ? 200 : 404).end()).listen(Number(process.env.PORT));
}

const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 2 });

export const MAINTENANCE_QUEUE = "maintenance";

const queue = new Queue(MAINTENANCE_QUEUE, { connection });
// Повторяющаяся задача; scheduler id гарантирует одну задачу даже при нескольких воркерах.
await queue.upsertJobScheduler("cleanup-idempotency", { every: 60 * 60 * 1000 }, { name: "cleanup-idempotency" });

const worker = new Worker(
  MAINTENANCE_QUEUE,
  async (job) => {
    if (job.name === "cleanup-idempotency") {
      const res = await pool.query(`DELETE FROM idempotency_keys WHERE created_at < now() - make_interval(hours => $1)`, [
        env.IDEMPOTENCY_TTL_HOURS,
      ]);
      return { deleted: res.rowCount ?? 0 };
    }
    throw new Error(`Unknown job: ${job.name}`);
  },
  { connection, concurrency: 1 },
);

worker.on("completed", (job, result) => console.warn(`[worker] ${job.name} done`, result));
worker.on("failed", (job, err) => console.error(`[worker] ${job?.name} failed: ${err.message}`));
console.warn("[worker] started");


const shutdown = async () => {
  await worker.close();
  await queue.close();
  await pool.end();
  connection.disconnect();
  process.exit(0);
};
process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());
