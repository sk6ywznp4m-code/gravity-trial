/** Сброс ТЕСТОВОЙ базы перед e2e-тестами Playwright (вызывается из apps/web/e2e/global-setup.ts). */
import { createDb } from "../src/db.js";
import { seedReferenceFoods } from "../src/services/reference-foods.js";
import { resetDb, testDatabaseUrl } from "./helpers.js";

const db = createDb(testDatabaseUrl());
await resetDb(db);
await seedReferenceFoods(db);
// Синтетические новости — только для тестовой базы e2e (сеть в тестах не используется).
const h = (n: number) => new Date(Date.now() - n * 3_600_000);
await db.newsItem.createMany({
  data: [
    { sourceId: "e2e", sourceName: "Тест-Спорт", topic: "hockey", title: "Тестовая новость: хоккейный клуб выиграл матч", summary: "Синтетическая новость для автотеста.", url: "https://news.example.test/hockey-1", lang: "ru", publishedAt: h(1) },
    { sourceId: "e2e", sourceName: "Тест-Спорт", topic: "football", title: "Тестовая новость: футбольный матч перенесён", summary: null, url: "https://news.example.test/football-1", lang: "ru", publishedAt: h(2) },
    { sourceId: "e2e-video", sourceName: "Test Channel", topic: "fitness", kind: "video", title: "Test video: squat technique", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", videoId: "dQw4w9WgXcQ", lang: "en", publishedAt: h(3) },
    { sourceId: "e2e", sourceName: "Тест-Наука", topic: "science", title: "Тестовая новость: сон и восстановление мышц", summary: "Синтетическая новость для автотеста.", url: "https://news.example.test/science-1", lang: "ru", publishedAt: h(4) },
  ],
});
await db.$disconnect();
console.warn("e2e test database reset");
