import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  TELEGRAM_BOT_TOKEN: z.string().min(10, "TELEGRAM_BOT_TOKEN is required"),
  /** Адрес API, по которому бот обращается к внутренним endpoint-ам. */
  API_INTERNAL_URL: z.string().url().default("http://localhost:3000"),
  INTERNAL_API_TOKEN: z.string().min(16, "INTERNAL_API_TOKEN must be at least 16 chars"),
  /** Публичный HTTPS-адрес Mini App. Без https Telegram не откроет WebApp-кнопку. */
  WEB_APP_URL: z.string().default(""),
  REDIS_URL: z.string().optional(),
  BOT_MODE: z.enum(["polling", "webhook"]).default("polling"),
  BOT_WEBHOOK_URL: z.string().optional(),
  BOT_WEBHOOK_SECRET: z.string().optional(),
  PORT: z.coerce.number().int().default(8081),
});

export type BotConfig = z.infer<typeof schema>;

export function loadBotConfig(env: NodeJS.ProcessEnv = process.env): BotConfig {
  const r = schema.safeParse(env);
  if (!r.success) throw new Error(`Invalid bot config: ${r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  if (r.data.BOT_MODE === "webhook" && (!r.data.BOT_WEBHOOK_URL || !r.data.BOT_WEBHOOK_SECRET)) {
    throw new Error("BOT_WEBHOOK_URL and BOT_WEBHOOK_SECRET are required in webhook mode");
  }
  return r.data;
}
