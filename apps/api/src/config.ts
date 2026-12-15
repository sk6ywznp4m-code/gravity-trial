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
  AUTH_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(5).default(20),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  CONSENT_VERSION: z.string().default("2026-12"),
  /** Каталог собранного Mini App (apps/web/dist). Если задан — API раздаёт его на том же домене. */
  WEB_DIST_DIR: z.string().optional().default(""),
  /** Загружать справочник продуктов при старте (идемпотентно). */
  SEED_REFERENCE_FOODS: bool.default(true),

  // ── ИИ (этап 2) ──
  /**
   * gemini | anthropic | openai — настоящий ИИ; dev — тестовый адаптер (только вне production);
   * none — выключен; пусто — авто: первый поставщик, для которого задан ключ (Gemini → Anthropic → OpenAI).
   */
  AI_PROVIDER: z.enum(["gemini", "anthropic", "openai", "dev", "none", ""]).default(""),
  /** Расшифровка голоса: gemini | groq | openai | none; пусто — авто (тот же поставщик, для Claude — Groq или OpenAI). */
  AI_TRANSCRIBE_PROVIDER: z.enum(["gemini", "groq", "openai", "none", ""]).default(""),
  GEMINI_API_KEY: z.string().optional().default(""),
  GEMINI_BASE_URL: z.string().url().default("https://generativelanguage.googleapis.com/v1beta"),
  GEMINI_MODEL: z.string().min(1).default("gemini-3.5-flash-lite"),
  /** Запасные модели через запятую: если основная не отвечает или исчерпан её бесплатный лимит. Пусто — без запасных. */
  GEMINI_FALLBACK_MODELS: z.string().default("gemini-flash-lite-latest,gemini-3.5-flash"),
  /** Модель для расшифровки голоса; пусто — та же, что GEMINI_MODEL. */
  GEMINI_TRANSCRIBE_MODEL: z.string().optional().default(""),
  /**
   * true — у проекта Google включена оплата (платный тариф). На бесплатном тарифе Google может
   * использовать присланные данные для улучшения своих продуктов — это показывается в согласии.
   */
  GEMINI_PAID_TIER: bool,
  ANTHROPIC_API_KEY: z.string().optional().default(""),
  ANTHROPIC_MODEL: z.string().min(1).default("claude-haiku-5-5"),
  GROQ_API_KEY: z.string().optional().default(""),
  GROQ_BASE_URL: z.string().url().default("https://api.groq.com/openai/v1"),
  GROQ_TRANSCRIBE_MODEL: z.string().min(1).default("whisper-large-v3-turbo"),
  OPENAI_API_KEY: z.string().optional().default(""),
  OPENAI_BASE_URL: z.string().url().default("https://api.openai.com/v1"),
  /** Модель для чата и разбора текста. */
  OPENAI_MODEL: z.string().default("gpt-4.1-mini"),
  /** Модель с поддержкой изображений (распознавание фото). */
  OPENAI_VISION_MODEL: z.string().default("gpt-4.1-mini"),
  OPENAI_TRANSCRIBE_MODEL: z.string().default("whisper-1"),
  /** Самопроверка ИИ при запуске (один короткий запрос, результат — в журнал). */
  AI_SELF_TEST: bool.default(true),
  AI_TIMEOUT_MS: z.coerce.number().int().min(5000).max(120000).default(45000),
  /** Дневные лимиты на пользователя (защита от расходов). */
  AI_DAILY_LIMIT_COACH: z.coerce.number().int().min(0).default(30),
  AI_DAILY_LIMIT_RECOGNITION: z.coerce.number().int().min(0).default(20),
  AI_DAILY_LIMIT_TRANSCRIPTION: z.coerce.number().int().min(0).default(20),
  AI_DAILY_LIMIT_BODY: z.coerce.number().int().min(0).default(3),

  // ── Лента новостей (этап 4г) ──
  /** Читать открытые новостные ленты. Пусто — включено только в production (в тестах и DEV сеть не трогаем). */
  NEWS_FETCH_ENABLED: z.enum(["true", "false", "1", "0", ""]).optional(),
  NEWS_REFRESH_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),
  /** Сколько дней хранить новости. */
  NEWS_RETENTION_DAYS: z.coerce.number().int().min(1).max(90).default(14),

  // ── Админ-панель ──
  /** Telegram ID администраторов через запятую. При входе им выдаются права администратора. */
  ADMIN_TELEGRAM_IDS: z.string().optional().default(""),
});

export type AppConfig = z.infer<typeof envSchema> & {
  devAuthAllowed: boolean;
  /** Какой ИИ реально используется: настоящий поставщик, тестовый dev или null — ИИ выключен. */
  aiProvider: "gemini" | "anthropic" | "openai" | "dev" | null;
  /** Кто расшифровывает голос; null — голосовой ввод выключен. */
  aiTranscriber: "gemini" | "groq" | "openai" | "dev" | null;
  /** Обновлять ленту новостей в этом процессе. */
  newsFetchEnabled: boolean;
  /** Telegram ID администраторов из ADMIN_TELEGRAM_IDS. */
  adminTelegramIds: Set<string>;
};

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
  const aiProvider = resolveAiProvider(cfg);
  return {
    ...cfg,
    devAuthAllowed: cfg.DEV_AUTH_ENABLED && cfg.NODE_ENV !== "production",
    aiProvider,
    aiTranscriber: resolveAiTranscriber(cfg, aiProvider),
    adminTelegramIds: new Set(
      cfg.ADMIN_TELEGRAM_IDS.split(",")
        .map((s) => s.trim())
        .filter((s) => /^\d{1,20}$/.test(s)),
    ),
    newsFetchEnabled: cfg.NEWS_FETCH_ENABLED ? ["true", "1"].includes(cfg.NEWS_FETCH_ENABLED) : cfg.NODE_ENV === "production",
  };
}

type Env = z.infer<typeof envSchema>;
const keyOf = (cfg: Env, p: "gemini" | "anthropic" | "openai" | "groq"): string =>
  ({ gemini: cfg.GEMINI_API_KEY, anthropic: cfg.ANTHROPIC_API_KEY, openai: cfg.OPENAI_API_KEY, groq: cfg.GROQ_API_KEY })[p];
const KEY_NAMES = { gemini: "GEMINI_API_KEY", anthropic: "ANTHROPIC_API_KEY", openai: "OPENAI_API_KEY", groq: "GROQ_API_KEY" } as const;

/**
 * Выбор ИИ: явно заданный AI_PROVIDER или первый поставщик с ключом (Gemini → Anthropic → OpenAI).
 * Без ключей вне production — тестовый адаптер (ответы помечены DEV); в production без ключа ИИ выключен,
 * и интерфейс честно показывает «не подключён».
 */
function resolveAiProvider(cfg: Env): AppConfig["aiProvider"] {
  const prod = cfg.NODE_ENV === "production";
  const p = cfg.AI_PROVIDER;
  if (p === "none") return null;
  if (p === "dev") {
    if (prod) throw new Error("AI_PROVIDER=dev is not allowed in production");
    return "dev";
  }
  if (p) {
    if (!keyOf(cfg, p)) throw new Error(`AI_PROVIDER=${p} requires ${KEY_NAMES[p]}`);
    return p;
  }
  for (const c of ["gemini", "anthropic", "openai"] as const) if (keyOf(cfg, c)) return c;
  return prod ? null : "dev";
}

/** Расшифровка голоса: явно заданная или тот же поставщик; у Claude её нет — тогда Groq, OpenAI или Gemini (что есть). */
function resolveAiTranscriber(cfg: Env, provider: AppConfig["aiProvider"]): AppConfig["aiTranscriber"] {
  if (!provider) return null;
  const t = cfg.AI_TRANSCRIBE_PROVIDER;
  if (t === "none") return null;
  if (t) {
    if (!keyOf(cfg, t)) throw new Error(`AI_TRANSCRIBE_PROVIDER=${t} requires ${KEY_NAMES[t]}`);
    return t;
  }
  if (provider !== "anthropic") return provider;
  for (const c of ["groq", "openai", "gemini"] as const) if (keyOf(cfg, c)) return c;
  return null;
}
