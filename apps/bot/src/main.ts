import { createServer } from "node:http";
import { GrammyError, webhookCallback } from "grammy";
import { Redis } from "ioredis";
import { createApiClient } from "./api-client.js";
import { COMMANDS, createBot } from "./bot.js";
import { loadBotConfig } from "./config.js";
import { MemoryDedupStore, RedisDedupStore, type DedupStore } from "./dedup.js";
import { createReminderTick, startReminderLoop } from "./reminders.js";
import { t } from "./texts.js";

const config = loadBotConfig();

let dedup: DedupStore = new MemoryDedupStore();
if (config.REDIS_URL) {
  const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 2 });
  dedup = new RedisDedupStore(redis);
} else if (config.NODE_ENV === "production") {
  console.warn("REDIS_URL is not set: update deduplication works per-process only");
}

const api = createApiClient(config.API_INTERNAL_URL, config.INTERNAL_API_TOKEN);
const bot = createBot({
  token: config.TELEGRAM_BOT_TOKEN,
  webAppUrl: config.WEB_APP_URL,
  api,
  dedup,
});

const descriptions: Record<(typeof COMMANDS)[number], [string, string]> = {
  start: ["Регистрация и запуск", "Sign up and start"],
  app: ["Открыть приложение", "Open the app"],
  food: ["Добавить питание", "Log food"],
  workout: ["Тренировка", "Workout"],
  reminders: ["Напоминания", "Reminders"],
  progress: ["Мой прогресс", "My progress"],
  coach: ["ИИ-тренер", "AI coach"],
  settings: ["Настройки", "Settings"],
  help: ["Помощь", "Help"],
};
// Хостинг (Railway) задаёт PORT и может проверять /health — отвечаем и в режиме polling.
if (config.BOT_MODE === "polling" && process.env.PORT) {
  createServer((req, res) => res.writeHead(req.url === "/health" ? 200 : 404).end()).listen(config.PORT);
}

// Диагностика при запуске (без секретов): видно в логах хостинга, настроена ли связь с API.
console.warn(`bot config: API_INTERNAL_URL=${config.API_INTERNAL_URL}, WEB_APP_URL=${config.WEB_APP_URL || "(не задан)"}, mode=${config.BOT_MODE}`);
if (!config.WEB_APP_URL.startsWith("https://")) console.warn("WEB_APP_URL не https — кнопка Mini App не будет показана");
void fetch(new URL("/v1/health", config.API_INTERNAL_URL), { signal: AbortSignal.timeout(10_000) })
  .then((r) => console.warn(`API health check: HTTP ${r.status}`))
  .catch((err: Error) => console.error(`API health check failed: ${err.message} — проверьте API_INTERNAL_URL`));

// Проверка токена: при ошибке — понятное сообщение в логах вместо длинного стека.
try {
  const me = await bot.api.getMe();
  console.warn(`Telegram token OK: @${me.username}`);
} catch (err) {
  if (err instanceof GrammyError && (err.error_code === 401 || err.error_code === 404)) {
    console.error(
      `Telegram отклонил TELEGRAM_BOT_TOKEN (${err.error_code} ${err.description}). ` +
        "Скопируйте токен заново из @BotFather (/mybots → бот → API Token) и вставьте без пробелов и кавычек.",
    );
  } else {
    console.error("Не удалось связаться с Telegram:", err instanceof Error ? err.message : String(err));
  }
  process.exit(1);
}

// Команды и кнопка меню — оформление; сбой Telegram API здесь не должен останавливать бота.
try {
  await bot.api.setMyCommands(COMMANDS.map((c) => ({ command: c, description: descriptions[c][0] })), { language_code: "ru" });
  await bot.api.setMyCommands(COMMANDS.map((c) => ({ command: c, description: descriptions[c][1] })));
  if (config.WEB_APP_URL.startsWith("https://")) {
    await bot.api.setChatMenuButton({ menu_button: { type: "web_app", text: t("ru", "openApp"), web_app: { url: config.WEB_APP_URL } } });
  }
} catch (err) {
  console.error("bot setup (commands/menu button) failed:", (err as Error).message);
}

if (config.BOT_MODE === "webhook") {
  const handle = webhookCallback(bot, "http", { secretToken: config.BOT_WEBHOOK_SECRET });
  createServer((req, res) => {
    if (req.method === "POST" && req.url === "/telegram/webhook") return void handle(req, res);
    res.writeHead(req.url === "/health" ? 200 : 404).end();
  }).listen(config.PORT, () => console.warn(`bot webhook server on :${config.PORT}`));
  await bot.api.setWebhook(`${config.BOT_WEBHOOK_URL!.replace(/\/$/, "")}/telegram/webhook`, {
    secret_token: config.BOT_WEBHOOK_SECRET,
    allowed_updates: ["message", "callback_query"],
  });
} else {
  await bot.api.deleteWebhook();
  void bot.start({ allowed_updates: ["message", "callback_query"], onStart: (i) => console.warn(`bot @${i.username} polling`) });
}

// Напоминания: раз в минуту спрашиваем у API, что пора отправить.
let stopReminders = () => undefined as void;
if (config.REMINDERS_ENABLED) {
  const tick = createReminderTick({
    api,
    webAppUrl: config.WEB_APP_URL,
    send: (chatId, text, keyboard) => bot.api.sendMessage(chatId, text, { parse_mode: "HTML", reply_markup: keyboard }),
  });
  stopReminders = startReminderLoop(tick);
  console.warn("reminders: loop started (every 60s)");
} else {
  console.warn("reminders: disabled (REMINDERS_ENABLED=false)");
}

const stop = () => {
  stopReminders();
  void bot.stop().finally(() => process.exit(0));
};
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
