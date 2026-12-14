import { Redis } from "ioredis";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createDb } from "./db.js";
import { geminiSelfTest } from "./lib/ai/gemini.js";
import { geminiFallbacks } from "./lib/ai/index.js";
import { refreshNews } from "./services/news.js";
import { NEWS_SOURCES } from "./services/news-sources.js";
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

// Лента новостей: первое обновление через 20 с после запуска, затем по расписанию. Итог по каждому источнику — в журнал.
if (config.newsFetchEnabled) {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const results = await refreshNews(db, { sources: NEWS_SOURCES, retentionDays: config.NEWS_RETENTION_DAYS, pruneUnknownSources: true });
      app.log.info({ sources: results, inserted: results.reduce((s, r) => s + r.inserted, 0) }, "news refresh");
    } catch (err) {
      app.log.warn({ err }, "news refresh failed");
    } finally {
      running = false;
    }
  };
  setTimeout(() => void run(), 20_000).unref();
  setInterval(() => void run(), config.NEWS_REFRESH_MINUTES * 60_000).unref();
}

// Самопроверка ИИ в фоне (не задерживает запуск): результат — в журнале, без ключа.
if (config.aiProvider === "gemini" && config.AI_SELF_TEST) {
  void (async () => {
    const r = await geminiSelfTest({
      apiKey: config.GEMINI_API_KEY,
      baseUrl: config.GEMINI_BASE_URL,
      model: config.GEMINI_MODEL,
      probeModels: [config.GEMINI_MODEL, ...geminiFallbacks(config)],
    });
    // Тот же путь, что у пользователя: разбор текста с JSON-схемой.
    const t0 = Date.now();
    try {
      const p = await app.ai!.parseFood({ text: "яблоко 200 г", locale: "ru" });
      r.parseFood = { ok: true, ms: Date.now() - t0, items: p.result.items.length, usage: p.usage };
    } catch (err) {
      r.parseFood = { ok: false, ms: Date.now() - t0, code: (err as { code?: string }).code, detail: (err as { internalDetail?: string }).internalDetail };
    }
    app.log.info({ selfTest: r }, "ai self-test");
  })().catch((err) => app.log.warn({ err }, "ai self-test failed"));
}
