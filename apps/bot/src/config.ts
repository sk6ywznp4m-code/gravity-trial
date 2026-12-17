import { z } from "zod";

/**
 * Приводит адрес к виду https://host: убирает пробелы, кавычки, угловые скобки и «/» в конце,
 * добавляет https://, если схема не указана (частая ошибка при ручном вводе на хостинге).
 */
export function normalizeUrl(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  let v = raw.trim().replace(/^["'<\s]+|["'>\s]+$/g, "");
  if (!v) return undefined;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) v = `https://${v}`;
  return v.replace(/\/+$/, "");
}

/** Убирает пробелы, кавычки, угловые скобки и случайный префикс «bot» у токена из @BotFather. */
export function normalizeToken(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  return raw.replace(/\s+/g, "").replace(/^["'<]+|["'>]+$/g, "").replace(/^bot(?=\d+:)/i, "");
}

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  TELEGRAM_BOT_TOKEN: z.preprocess(
    normalizeToken,
    z
      .string({ error: "TELEGRAM_BOT_TOKEN is required" })
      .min(1, "TELEGRAM_BOT_TOKEN is required")
      .regex(/^\d+:[A-Za-z0-9_-]{20,}$/, "TELEGRAM_BOT_TOKEN выглядит неправильно: нужен вид 1234567890:AAH... из @BotFather"),
  ),
  /** Адрес API, по которому бот обращается к внутренним endpoint-ам. */
  API_INTERNAL_URL: z.preprocess(normalizeUrl, z.string().url().default("http://localhost:3000")),
  INTERNAL_API_TOKEN: z.string().min(16, "INTERNAL_API_TOKEN must be at least 16 chars"),
  /** Публичный HTTPS-адрес Mini App. Без https Telegram не откроет WebApp-кнопку. */
  WEB_APP_URL: z.preprocess(normalizeUrl, z.string().default("")),
  REDIS_URL: z.string().optional(),
  BOT_MODE: z.enum(["polling", "webhook"]).default("polling"),
  BOT_WEBHOOK_URL: z.string().optional(),
  BOT_WEBHOOK_SECRET: z.string().optional(),
  PORT: z.coerce.number().int().default(8081),
  /** Напоминания (утро, тренировка, вечер, взвешивание). "false" — выключить рассылку у всех. */
  REMINDERS_ENABLED: z.preprocess((v) => (typeof v === "string" ? v.trim().toLowerCase() !== "false" : v), z.boolean().default(true)),
});

export type BotConfig = z.infer<typeof schema>;

export function loadBotConfig(env: NodeJS.ProcessEnv = process.env): BotConfig {
  const r = schema.safeParse(env);
  if (!r.success) {
    // Значения адресов не секретны — показываем их, чтобы ошибку было легко найти в логах хостинга.
    const shown = new Set(["API_INTERNAL_URL", "WEB_APP_URL", "BOT_MODE", "BOT_WEBHOOK_URL", "PORT"]);
    const details = r.error.issues.map((i) => {
      const key = i.path.join(".");
      return shown.has(key) ? `${key}: ${i.message} (получено: "${env[key] ?? ""}")` : `${key}: ${i.message}`;
    });
    throw new Error(`Invalid bot config: ${details.join("; ")}`);
  }
  if (r.data.BOT_MODE === "webhook" && (!r.data.BOT_WEBHOOK_URL || !r.data.BOT_WEBHOOK_SECRET)) {
    throw new Error("BOT_WEBHOOK_URL and BOT_WEBHOOK_SECRET are required in webhook mode");
  }
  return r.data;
}
