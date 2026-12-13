import { Redis } from "ioredis";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createDb } from "./db.js";
import { seedReferenceFoods } from "./services/reference-foods.js";

const config = loadConfig();
const db = createDb(config.DATABASE_URL);

let redis: Redis | null = null;
if (config.REDIS_URL) {
  redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 1, enableOfflineQueue: false, lazyConnect: true });
  try {
    await redis.connect();
  } catch (err) {
    console.warn("Redis unavailable, rate limiting falls back to memory:", (err as Error).message);
    redis.disconnect();
    redis = null;
  }
}

const app = await buildApp({ config, db, redis });

// Справочник продуктов — идемпотентный upsert; так новая база сразу готова к работе.
if (config.SEED_REFERENCE_FOODS) {
  try {
    const n = await seedReferenceFoods(db);
    app.log.info({ count: n }, "reference foods ensured");
  } catch (err) {
    app.log.error({ err }, "reference foods seeding failed");
  }
}

const shutdown = async (signal: string) => {
  app.log.info({ signal }, "shutting down");
  await app.close();
  await db.$disconnect();
  redis?.disconnect();
  process.exit(0);
};
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

await app.listen({ port: config.PORT, host: config.HOST });
