import { z } from "zod";

const bool = z
  .enum(["true", "false", "1", "0", ""])
  .optional()
  .transform((v) => v === "true" || v === "1");

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().default(3000),
  HOST: z.string().default("0.0.0.0"),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().optional(),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  JWT_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(24),
  TELEGRAM_BOT_TOKEN: z.string().optional().default(""),
  /** Максимальный возраст initData Telegram, секунды. */
  TELEGRAM_INIT_DATA_MAX_AGE: z.coerce.number().int().min(60).default(86_400),
  /** Вход демо-пользователем без Telegram. Работает только вне production. */
  DEV_AUTH_ENABLED: bool,
  CORS_ORIGINS: z.string().default(""),
  WEB_APP_URL: z.string().optional().default(""),
  /** Токен для вызовов от бота/воркера к внутренним endpoint-ам. */
  INTERNAL_API_TOKEN: z.string().optional().default(""),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(10).default(120),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  CONSENT_VERSION: z.string().default("2026-12"),
  /** Каталог собранного Mini App (apps/web/dist). Если задан — API раздаёт его на том же домене. */
  WEB_DIST_DIR: z.string().optional().default(""),
  /** Загружать справочник продуктов при старте (идемпотентно). */
  SEED_REFERENCE_FOODS: bool.default(true),
});

export type AppConfig = z.infer<typeof envSchema> & { devAuthAllowed: boolean };

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  const cfg = parsed.data;
  if (cfg.NODE_ENV === "production") {
    if (!cfg.TELEGRAM_BOT_TOKEN) throw new Error("TELEGRAM_BOT_TOKEN is required in production");
    if (cfg.JWT_SECRET.includes("dev-only")) throw new Error("JWT_SECRET must be changed in production");
  }
  // Демо-вход категорически запрещён в production, даже если флаг включён по ошибке.
  return { ...cfg, devAuthAllowed: cfg.DEV_AUTH_ENABLED && cfg.NODE_ENV !== "production" };
}
