import { Bot, InlineKeyboard, type Context } from "grammy";
import type { FormApi, RecognizeMedia } from "./api-client.js";
import type { DedupStore } from "./dedup.js";
import { t, type BotLocale } from "./texts.js";

export interface CreateBotOptions {
  token: string;
  webAppUrl: string;
  api: FormApi;
  dedup: DedupStore;
  botInfo?: NonNullable<ConstructorParameters<typeof Bot>[1]>["botInfo"];
  /** Скачивание файла из Telegram (подменяется в тестах). */
  downloadFile?: (fileId: string) => Promise<Buffer>;
}

/** Ограничения на файлы: фото до 5 МБ, голос до 2 минут. */
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_VOICE_SECONDS = 120;

type PhotoSize = { file_id: string; width: number; height: number; file_size?: number };

/** Фото достаточного для распознавания размера: самое большое со стороной до 1600 px. */
export function pickPhoto(sizes: PhotoSize[]): PhotoSize | undefined {
  const sorted = [...sizes].sort((a, b) => a.width * a.height - b.width * b.height);
  return [...sorted].reverse().find((p) => Math.max(p.width, p.height) <= 1600) ?? sorted[0];
}

export const COMMANDS = ["start", "app", "food", "workout", "reminders", "progress", "coach", "settings", "help"] as const;

const locale = (ctx: Context): BotLocale => (ctx.from?.language_code?.startsWith("ru") || !ctx.from?.language_code ? "ru" : "en");

/** Кнопка открытия Mini App. Telegram принимает только https-адреса. */
function appKeyboard(webAppUrl: string, label: string, route = ""): InlineKeyboard | undefined {
  if (!webAppUrl.startsWith("https://")) return undefined;
  const url = route ? `${webAppUrl.replace(/\/$/, "")}/#/${route}` : webAppUrl;
  return new InlineKeyboard().webApp(label, url);
}

export function createBot(opts: CreateBotOptions): Bot {
  const bot = new Bot(opts.token, opts.botInfo ? { botInfo: opts.botInfo } : undefined);
  const download =
    opts.downloadFile ??
    (async (fileId: string) => {
      const file = await bot.api.getFile(fileId);
      if (!file.file_path) throw new Error("no file_path");
      const res = await fetch(`https://api.telegram.org/file/bot${opts.token}/${file.file_path}`, { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`download failed: ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    });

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
  bot.command("reminders", (ctx) => ctx.reply(t(locale(ctx), "reminders"), { reply_markup: open(ctx, "settings/reminders") }));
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

  /** Ссылка на черновик в Mini App: пользователь проверяет граммы и сохраняет. */
  const reviewKeyboard = (ctx: Context, id: string) => {
    if (!opts.webAppUrl.startsWith("https://")) return undefined;
    const base = opts.webAppUrl.replace(/\/$/, "");
    return new InlineKeyboard().webApp(t(locale(ctx), "reviewButton"), `${base}/?recognition=${id}#/nutrition`);
  };

  /** Отправляет фото/голос в API и отвечает черновиком. Содержимое файлов не логируется и не хранится. */
  const recognizeAndReply = async (ctx: Context, fileId: string, toMedia: (b: Buffer) => RecognizeMedia) => {
    const l = locale(ctx);
    if (!ctx.from) return;
    let result: Awaited<ReturnType<FormApi["recognize"]>>;
    try {
      result = await opts.api.recognize(ctx.from.id, toMedia(await download(fileId)));
    } catch (err) {
      console.error("recognize failed:", err instanceof Error ? err.message : String(err));
      await ctx.reply(t(l, "aiFailed"), { reply_markup: open(ctx, "nutrition") });
      return;
    }
    if (result.ok) {
      await ctx.reply(t(l, "recognized", { r: result.recognition }), {
        reply_markup: result.recognition.items.length ? reviewKeyboard(ctx, result.recognition.id) : open(ctx, "nutrition"),
      });
      return;
    }
    const key =
      result.code === "ai_consent_required"
        ? "aiConsentNeeded"
        : result.code === "ai_not_configured"
          ? "aiNotConfigured"
          : result.code === "ai_voice_unavailable"
            ? "voiceUnavailable"
            : result.code === "ai_limit_reached"
              ? "aiLimit"
              : result.code === "user_not_found"
                ? "needStart"
                : "aiFailed";
    if (key === "aiFailed") console.error("recognize error code:", result.code);
    await ctx.reply(t(l, key), { reply_markup: key === "aiLimit" || key === "needStart" ? undefined : open(ctx, "nutrition") });
  };

  // Фото: сначала уточняем назначение — фото тела никогда не отправляются в ИИ.
  bot.on("message:photo", (ctx) =>
    ctx.reply(t(locale(ctx), "photoPurpose"), {
      reply_parameters: { message_id: ctx.message.message_id, allow_sending_without_reply: true },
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
    const l = locale(ctx);
    await ctx.answerCallbackQuery();
    if (kind !== "food") {
      const key = kind === "body" ? "photoBodyPrivate" : "photoOtherReply";
      await ctx.editMessageText(t(l, key), { reply_markup: kind === "body" ? open(ctx, "progress") : undefined });
      return;
    }
    const original = (ctx.callbackQuery.message as { reply_to_message?: { photo?: PhotoSize[]; caption?: string } } | undefined)?.reply_to_message;
    const photo = original?.photo ? pickPhoto(original.photo) : undefined;
    if (!photo) {
      await ctx.editMessageText(t(l, "aiFailed"), { reply_markup: open(ctx, "nutrition") });
      return;
    }
    if ((photo.file_size ?? 0) > MAX_FILE_BYTES) {
      await ctx.editMessageText(t(l, "fileTooBig"));
      return;
    }
    await ctx.editMessageText(t(l, "recognizing"));
    await recognizeAndReply(ctx, photo.file_id, (b) => ({
      photo: { image: `data:image/jpeg;base64,${b.toString("base64")}`, hint: original?.caption?.slice(0, 300) || null },
    }));
  });

  bot.on(["message:voice", "message:audio"], async (ctx) => {
    const l = locale(ctx);
    const media = ctx.message.voice ?? ctx.message.audio;
    if (!media) return;
    if ((media.file_size ?? 0) > MAX_FILE_BYTES || media.duration > MAX_VOICE_SECONDS) {
      await ctx.reply(t(l, "fileTooBig"));
      return;
    }
    const mimeType = media.mime_type ?? "audio/ogg";
    await ctx.reply(t(l, "recognizing"));
    await recognizeAndReply(ctx, media.file_id, (b) => ({ voice: { audio: b.toString("base64"), mimeType } }));
  });

  bot.on("message:text", (ctx) => ctx.reply(t(locale(ctx), "textFallback"), { reply_markup: open(ctx) }));

  bot.catch((err) => {
    // Не логируем содержимое сообщений пользователя.
    console.error("bot error", { updateId: err.ctx.update.update_id, error: err.error instanceof Error ? err.error.message : String(err.error) });
  });

  return bot;
}
