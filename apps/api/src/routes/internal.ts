import { timingSafeEqual } from "node:crypto";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { recognizePhotoSchema, recognizeVoiceSchema } from "@form/shared";
import { AppError } from "../lib/errors.js";
import { recordUsage, requireAi } from "../services/ai-usage.js";
import { createRecognition, transcribeAndRecognize } from "../services/recognition.js";
import { AI_MEDIA_BODY_LIMIT } from "./ai.js";
import { getHome } from "../services/home.js";
import { collectDueReminders, reportDelivery } from "../services/reminders.js";
import { findUserByTelegramId, upsertTelegramUser } from "../services/users.js";

function tokenMatches(given: string | undefined, expected: string): boolean {
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Внутренние endpoint-ы для бота и воркера. Защищены INTERNAL_API_TOKEN,
 * в OpenAPI не публикуются. Telegram user id здесь приходит от доверенного бота,
 * который получил его из update Telegram, а не от клиента.
 */
export const internalRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("onRequest", async (req) => {
    const token = req.headers["x-internal-token"];
    if (!tokenMatches(typeof token === "string" ? token : undefined, app.config.INTERNAL_API_TOKEN)) {
      throw new AppError(404, "not_found", "Route not found");
    }
  });

  const tgUser = z.object({
    id: z.number().int().positive(),
    first_name: z.string().max(256).optional(),
    last_name: z.string().max(256).optional(),
    username: z.string().max(64).optional(),
    language_code: z.string().max(16).optional(),
  });

  app.post("/internal/bot/users", { schema: { hide: true, body: z.object({ user: tgUser }) } }, async (req) => {
    const user = await upsertTelegramUser(app.db, req.body.user);
    // /start снова разрешает напоминания, если раньше пользователь блокировал бота.
    if (!user.botStartedAt || user.botBlockedAt) {
      await app.db.user.update({ where: { id: user.id }, data: { botStartedAt: user.botStartedAt ?? new Date(), botBlockedAt: null } });
    }
    return { id: user.id };
  });

  app.get(
    "/internal/bot/users/:telegramId/summary",
    { schema: { hide: true, params: z.object({ telegramId: z.coerce.number().int().positive() }) } },
    async (req) => {
      const user = await findUserByTelegramId(app.db, req.params.telegramId);
      if (!user) throw new AppError(404, "not_found", "User not found");
      const home = await getHome(app.db, user.id);
      return {
        streakDays: home.streakDays,
        nutrition: home.nutrition,
        weight: home.metrics.weight,
        onboardingCompleted: Boolean(await app.db.userProfile.findFirst({ where: { userId: user.id, onboardingCompletedAt: { not: null } } })),
      };
    },
  );

  /**
   * Фото или голос, присланные боту: бот скачивает файл у Telegram и передаёт сюда.
   * Создаётся только черновик — подтверждение пользователь делает в Mini App.
   */
  app.post(
    "/internal/bot/recognitions",
    {
      bodyLimit: AI_MEDIA_BODY_LIMIT,
      schema: {
        hide: true,
        body: z.object({
          telegramId: z.number().int().positive(),
          photo: recognizePhotoSchema.optional(),
          voice: recognizeVoiceSchema.optional(),
        }),
      },
    },
    async (req) => {
      const { telegramId, photo, voice } = req.body;
      if (!photo === !voice) throw new AppError(400, "bad_request", "Нужно либо фото, либо голос");
      const user = await findUserByTelegramId(app.db, telegramId);
      if (!user) throw new AppError(404, "user_not_found", "Пользователь не найден");
      const locale = user.languageCode?.startsWith("en") ? "en" : "ru";
      if (photo) {
        const ai = await requireAi(app.db, app.config, app.ai, user.id, "recognition");
        const { recognition, usage } = await createRecognition(app.db, ai, user.id, {
          kind: "photo",
          text: photo.hint ?? null,
          imageDataUrl: photo.image,
          locale,
        });
        await recordUsage(app.db, user.id, "recognition", ai.name, usage);
        return { recognition };
      }
      const ai = await requireAi(app.db, app.config, app.ai, user.id, "transcription");
      await requireAi(app.db, app.config, app.ai, user.id, "recognition");
      const recognition = await transcribeAndRecognize(app.db, ai, user.id, {
        audio: Buffer.from(voice!.audio, "base64"),
        mimeType: voice!.mimeType,
        locale,
      });
      return { recognition };
    },
  );

  /**
   * Напоминания: бот спрашивает раз в минуту. Каждое напоминание выдаётся один раз в локальный день пользователя.
   */
  app.post("/internal/bot/reminders/due", { schema: { hide: true } }, async () => ({
    items: await collectDueReminders(app.db, new Date(), (msg, err) => app.log.error({ err }, msg)),
  }));

  app.post(
    "/internal/bot/reminders/:id/result",
    {
      schema: {
        hide: true,
        params: z.object({ id: z.string().uuid() }),
        body: z.object({ result: z.enum(["sent", "failed", "blocked"]), error: z.string().max(300).nullish() }),
      },
    },
    async (req, reply) => {
      if (!(await reportDelivery(app.db, req.params.id, req.body.result, req.body.error))) throw new AppError(404, "not_found", "Delivery not found");
      return reply.code(204).send();
    },
  );
};
