/** Сброс ТЕСТОВОЙ базы перед e2e-тестами Playwright (вызывается из apps/web/e2e/global-setup.ts). */
import { createDb } from "../src/db.js";
import { seedReferenceFoods } from "../src/services/reference-foods.js";
import { resetDb, testDatabaseUrl } from "./helpers.js";

const db = createDb(testDatabaseUrl());
await resetDb(db);
await seedReferenceFoods(db);
await db.$disconnect();
console.warn("e2e test database reset");
