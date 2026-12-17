import { resetAppSettingsCache } from "../src/services/app-settings.js";
import { config as loadEnv } from "dotenv";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { createDb, type Db } from "../src/db.js";
import type { AiService } from "../src/lib/ai/index.js";
import { signInitDataForTest } from "../src/lib/telegram-auth.js";
import { seedReferenceFoods } from "../src/services/reference-foods.js";

loadEnv({ path: "../../.env", quiet: true });

export const BOT_TOKEN = "123456:TEST_TOKEN_for_unit_tests_only";
export const INTERNAL_TOKEN = "internal-test-token-0123456789";

export function testDatabaseUrl(): string {
  const url = process.env.DATABASE_URL_TEST;
  if (!url) throw new Error("DATABASE_URL_TEST is not set (см. .env.example)");
  // Защита от случайной очистки рабочей базы.
  if (!/test/i.test(new URL(url).pathname)) throw new Error("DATABASE_URL_TEST must point to a database with 'test' in its name");
  return url;
}

export interface TestCtx {
  app: FastifyInstance;
  db: Db;
}

export async function setup(overrides: Record<string, string> = {}, opts: { ai?: AiService | null } = {}): Promise<TestCtx> {
  const url = testDatabaseUrl();
  const config = loadConfig({
    NODE_ENV: "test",
    DATABASE_URL: url,
    JWT_SECRET: "test-secret-test-secret-test-secret-1234",
    TELEGRAM_BOT_TOKEN: BOT_TOKEN,
    DEV_AUTH_ENABLED: "true",
    INTERNAL_API_TOKEN: INTERNAL_TOKEN,
    RATE_LIMIT_PER_MINUTE: "1000",
    LOG_LEVEL: "silent",
    ...overrides,
  });
  const db = createDb(url);
  await resetDb(db);
  await seedReferenceFoods(db);
  const app = await buildApp({ config, db, logger: false, ai: opts.ai });
  await app.ready();
  return { app, db };
}

export async function teardown(ctx: TestCtx) {
  await ctx.app.close();
  await ctx.db.$disconnect();
}

/** Очистка ТЕСТОВОЙ базы между наборами тестов. */
export async function resetDb(db: Db) {
  await db.$executeRawUnsafe(
    `TRUNCATE TABLE news_items, goal_rewards, goal_plans, notification_deliveries, reminder_settings, workout_sets, workout_sessions, training_programs, ai_usage, ai_messages, food_recognitions, audit_logs, idempotency_keys, activity_days, meal_items, meals, favorite_foods, food_products,
     nutrition_targets, body_measurements, consents, health_constraints, user_preferences, user_goals, user_profiles,
     water_entries, screen_stats, app_sessions, app_settings,
     auth_identities, users RESTART IDENTITY CASCADE`,
  );
  resetAppSettingsCache();
}

export function initDataFor(userId: number, extra: Record<string, unknown> = {}, authDate = Math.floor(Date.now() / 1000)) {
  return signInitDataForTest(
    {
      query_id: "AAEtest",
      user: JSON.stringify({ id: userId, first_name: "Test", username: `u${userId}`, language_code: "ru", ...extra }),
      auth_date: String(authDate),
    },
    BOT_TOKEN,
  );
}

export async function loginTelegram(app: FastifyInstance, tgId: number): Promise<string> {
  const res = await app.inject({ method: "POST", url: "/v1/auth/telegram", payload: { initData: initDataFor(tgId) } });
  if (res.statusCode !== 200) throw new Error(`login failed: ${res.body}`);
  return res.json<{ token: string }>().token;
}

export const auth = (token: string) => ({ authorization: `Bearer ${token}` });

export const ALL_CONSENTS = [
  { type: "terms", granted: true, version: "2026-12" },
  { type: "privacy", granted: true, version: "2026-12" },
  { type: "age_confirmation", granted: true, version: "2026-12" },
] as const;

export const ONBOARDING = {
  displayName: "Тест",
  ageYears: 34,
  sex: "male",
  heightCm: 192,
  weightKg: 89,
  bodyFatPct: 18,
  waistCm: 92,
  goal: "recomposition",
  fitnessLevel: "returning",
  jobActivity: "sedentary",
  avgSteps: 8000,
  trainingDaysPerWeek: 3,
  sessionMinutes: 60,
  timeZone: "Europe/Moscow",
} as const;

export async function onboard(app: FastifyInstance, token: string, body: Record<string, unknown> = ONBOARDING) {
  await app.inject({ method: "POST", url: "/v1/consents", headers: auth(token), payload: { consents: ALL_CONSENTS } });
  const res = await app.inject({ method: "POST", url: "/v1/profile/onboarding", headers: auth(token), payload: body });
  if (res.statusCode !== 200) throw new Error(`onboarding failed: ${res.body}`);
  return res.json();
}
