/**
 * Сидирование БД.
 *  - Справочник продуктов загружается всегда (идемпотентно).
 *  - Демо-пользователь создаётся ТОЛЬКО вне production (DEV-режим).
 */
import { config as loadEnv } from "dotenv";
import { createDb } from "../src/db.js";
import { ensureDemoUser } from "../src/services/demo.js";
import { seedReferenceFoods } from "../src/services/reference-foods.js";

loadEnv({ path: "../../.env", quiet: true });

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const db = createDb(url);

const n = await seedReferenceFoods(db);
console.warn(`Reference foods upserted: ${n}`);

if (process.env.NODE_ENV !== "production") {
  const demo = await ensureDemoUser(db);
  console.warn(`DEV demo user ready: ${demo.id}`);
} else {
  console.warn("Production: demo user skipped");
}
await db.$disconnect();
