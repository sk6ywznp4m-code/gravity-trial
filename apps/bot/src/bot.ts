import { Bot, InlineKeyboard, type Context } from "grammy";
import type { FormApi } from "./api-client.js";
import type { DedupStore } from "./dedup.js";
import { t, type BotLocale } from "./texts.js";

export interface CreateBotOptions {
  token: string;
  webAppUrl: string;
  api: FormApi;
  dedup: DedupStore;
  botInfo?: NonNullable<ConstructorParameters<typeof Bot>[1]>["botInfo"];
}

export const COMMANDS = ["start", "app", "food", "workout", "progress", "coach", "settings", "help"] as const;

const locale = (ctx: Context): BotLocale => (ctx.from?.language_code?.startsWith("ru") || !ctx.from?.language_code ? "ru" : "en");

/** Кнопка открытия Mini App. Telegram принимает только https-адреса. */
function appKeyboard(webAppUrl: string, label: string, route = ""): InlineKeyboard | undefined {
  if (!webAppUrl.startsWith("https://")) return undefined;
  const url = route ? `${webAppUrl.replace(/\/$/, "")}/#/${route}` : webAppUrl;
  return new InlineKeyboard().webApp(label, url);
}

export function createBot(opts: CreateBotOptions): Bot {
  const bot = new Bot(opts.token, opts.botInfo ? { botInfo: opts.botInfo } : undefined);

  // 1. Защита от повторной обработки одного и того же update.
  bot.use(async (ctx, next) => {
    if (!(await opts.dedup.claim(ctx.update.update_id))) return;
    await next();
  });

  // 2. Работаем только в личных чатах — данные пользователя приватны.
  bot.use(async (ctx, next) => {
    if (ctx.chat && ctx.chat.type !== "private") return;
    await next();
  });

  const open = (ctx: Context, route = "") => appKeyboard(opts.webAppUrl, t(locale(ctx), "openApp"), route);

  bot.command("start", async (ctx) => {
    if (!ctx.from) return;
    const l = locale(ctx);
    // Регистрация в API не обязательна для ответа: аккаунт создастся и при первом входе в Mini App.
    try {
      await opts.api.registerUser({
        id: ctx.from.id,
        first_name: ctx.from.first_name,
        last_name: ctx.from.last_name,
        username: ctx.from.username,
        language_code: ctx.from.language_code,
      });
    } catch (err) {
      console.error("registerUser failed (check API_INTERNAL_URL / INTERNAL_API_TOKEN):", err instanceof Error ? err.message : String(err));
    }
    await ctx.reply(t(l, "welcome", { name: ctx.from.first_name }), { reply_markup: open(ctx), parse_mode: "HTML" });
    if (!opts.webAppUrl.startsWith("https://")) await ctx.reply(t(l, "noWebApp"));
  });

  bot.command("app", (ctx) => ctx.reply(t(locale(ctx), "app"), { reply_markup: open(ctx) }));
  bot.command("food", (ctx) => ctx.reply(t(locale(ctx), "food"), { reply_markup: open(ctx, "nutrition") }));
  bot.command("workout", (ctx) => ctx.reply(t(locale(ctx), "workout"), { reply_markup: open(ctx, "workouts") }));
  bot.command("coach", (ctx) => ctx.reply(t(locale(ctx), "coach"), { reply_markup: open(ctx, "coach") }));
  bot.command("settings", (ctx) => ctx.reply(t(locale(ctx), "settings"), { reply_markup: open(ctx, "settings") }));
  bot.command("help", (ctx) => ctx.reply(t(locale(ctx), "help"), { parse_mode: "HTML" }));

  bot.command("progress", async (ctx) => {
    if (!ctx.from) return;
    const l = locale(ctx);
    let s: Awaited<ReturnType<FormApi["summary"]>>;
    try {
      s = await opts.api.summary(ctx.from.id);
    } catch (err) {
      console.error("summary failed (check API_INTERNAL_URL / INTERNAL_API_TOKEN):", err instanceof Error ? err.message : String(err));
      await ctx.reply(t(l, "app"), { reply_markup: open(ctx, "progress") });
      return;
    }
    if (!s || !s.onboardingCompleted) {
      await ctx.reply(t(l, "needOnboarding"), { reply_markup: open(ctx) });
      return;
    }
    await ctx.reply(t(l, "progress", { s }), { parse_mode: "HTML", reply_markup: open(ctx, "progress") });
  });

  // Фото: назначение изображения уточняется. Фото тела — только в приватном сценарии приложения.
  bot.on("message:photo", (ctx) =>
    ctx.reply(t(locale(ctx), "photoPurpose"), {
      reply_markup: new InlineKeyboard()
        .text(t(locale(ctx), "photoFood"), "photo:food")
        .row()
        .text(t(locale(ctx), "photoBody"), "photo:body")
        .row()
        .text(t(locale(ctx), "photoOther"), "photo:other"),
    }),
  );
  bot.callbackQuery(/^photo:(food|body|other)$/, async (ctx) => {
    const kind = ctx.match[1] as "food" | "body" | "other";
    await ctx.answerCallbackQuery();
    const key = kind === "food" ? "photoFoodSoon" : kind === "body" ? "photoBodyPrivate" : "photoOtherReply";
    await ctx.editMessageText(t(locale(ctx), key), { reply_markup: kind === "other" ? undefined : open(ctx, kind === "food" ? "nutrition" : "progress") });
  });

  bot.on(["message:voice", "message:audio"], (ctx) => ctx.reply(t(locale(ctx), "voiceSoon"), { reply_markup: open(ctx, "nutrition") }));
  bot.on("message:text", (ctx) => ctx.reply(t(locale(ctx), "textFallback"), { reply_markup: open(ctx) }));

  bot.catch((err) => {
    // Не логируем содержимое сообщений пользователя.
    console.error("bot error", { updateId: err.ctx.update.update_id, error: err.error instanceof Error ? err.error.message : String(err.error) });
  });

  return bot;
}
