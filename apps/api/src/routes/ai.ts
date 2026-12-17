import {
  bodyPhotoSchema,
  coachMessageSchema,
  recognitionConfirmSchema,
  recognizePhotoSchema,
  recognizeTextSchema,
  recognizeVoiceSchema,
} from "@form/shared";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { Locale } from "../lib/ai/provider.js";
import { aiStatus, recordUsage, requireAi } from "../services/ai-usage.js";
import { assessBodyPhoto } from "../services/body-assessment.js";
import { clearCoachMessages, listCoachMessages, sendCoachMessage } from "../services/coach.js";
import {
  confirmRecognition,
  createRecognition,
  discardRecognition,
  getRecognition,
  transcribeAndRecognize,
} from "../services/recognition.js";

const idParam = z.object({ id: z.string().uuid() });

/** Фото и голос в base64 — до ~8 МБ строки; общий лимит тела API — 1 МБ. */
export const AI_MEDIA_BODY_LIMIT = 10 * 1024 * 1024;

export const aiRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("preHandler", app.authenticate);

  const localeOf = async (userId: string): Promise<Locale> => {
    const u = await app.db.user.findUniqueOrThrow({ where: { id: userId }, select: { languageCode: true } });
    return u.languageCode?.startsWith("en") ? "en" : "ru";
  };

  app.get("/ai/status", { schema: { tags: ["ai"], summary: "Подключён ли ИИ, согласие и дневные лимиты" } }, async (req) =>
    aiStatus(app.db, app.config, app.ai, req.userId),
  );

  // ───── Распознавание еды ─────
  app.post(
    "/recognitions/text",
    { schema: { tags: ["ai"], summary: "Распознать еду по описанию (черновик, в дневник не пишется)", body: recognizeTextSchema } },
    async (req) => {
      const ai = await requireAi(app.db, app.config, app.ai, req.userId, "recognition");
      const { recognition, usage } = await createRecognition(app.db, ai, req.userId, {
        kind: "text",
        text: req.body.text,
        locale: await localeOf(req.userId),
      });
      await recordUsage(app.db, req.userId, "recognition", ai.name, usage);
      return { recognition };
    },
  );

  app.post(
    "/recognitions/photo",
    {
      bodyLimit: AI_MEDIA_BODY_LIMIT,
      schema: { tags: ["ai"], summary: "Распознать еду по фото (фото не сохраняется)", body: recognizePhotoSchema },
    },
    async (req) => {
      const ai = await requireAi(app.db, app.config, app.ai, req.userId, "recognition");
      const { recognition, usage } = await createRecognition(app.db, ai, req.userId, {
        kind: "photo",
        text: req.body.hint ?? null,
        imageDataUrl: req.body.image,
        locale: await localeOf(req.userId),
      });
      await recordUsage(app.db, req.userId, "recognition", ai.name, usage);
      return { recognition };
    },
  );

  app.post(
    "/recognitions/voice",
    {
      bodyLimit: AI_MEDIA_BODY_LIMIT,
      schema: { tags: ["ai"], summary: "Распознать еду по голосу (аудио не сохраняется)", body: recognizeVoiceSchema },
    },
    async (req) => {
      const ai = await requireAi(app.db, app.config, app.ai, req.userId, "transcription");
      await requireAi(app.db, app.config, app.ai, req.userId, "recognition");
      const recognition = await transcribeAndRecognize(app.db, ai, req.userId, {
        audio: Buffer.from(req.body.audio, "base64"),
        mimeType: req.body.mimeType,
        locale: await localeOf(req.userId),
      });
      return { recognition };
    },
  );

  app.get("/recognitions/:id", { schema: { tags: ["ai"], summary: "Черновик распознавания", params: idParam } }, async (req) => ({
    recognition: await getRecognition(app.db, req.userId, req.params.id),
  }));

  app.post(
    "/recognitions/:id/confirm",
    {
      schema: {
        tags: ["ai"],
        summary: "Подтвердить черновик: выбранные позиции с проверенными граммами записываются в дневник",
        params: idParam,
        body: recognitionConfirmSchema,
      },
    },
    async (req) => confirmRecognition(app.db, req.userId, req.params.id, req.body),
  );

  app.post("/recognitions/:id/discard", { schema: { tags: ["ai"], summary: "Отменить черновик", params: idParam } }, async (req, reply) => {
    await discardRecognition(app.db, req.userId, req.params.id);
    return reply.code(204).send();
  });

  // ───── Оценка телосложения по фото ─────
  app.post(
    "/body/assess",
    {
      bodyLimit: AI_MEDIA_BODY_LIMIT,
      schema: {
        tags: ["ai"],
        summary: "Приблизительная оценка телосложения по фото (фото не сохраняется; нужны согласия ai_processing и body_photos)",
        body: bodyPhotoSchema,
      },
    },
    async (req) => {
      const ai = await requireAi(app.db, app.config, app.ai, req.userId, "body");
      const { assessment, usage } = await assessBodyPhoto(app.db, ai, req.userId, req.body, await localeOf(req.userId));
      await recordUsage(app.db, req.userId, "body", ai.name, usage);
      return { assessment };
    },
  );

  // ───── ИИ-тренер ─────
  app.get("/coach/messages", { schema: { tags: ["ai"], summary: "История чата с ИИ-тренером" } }, async (req) => ({
    messages: await listCoachMessages(app.db, req.userId),
  }));

  app.post(
    "/coach/messages",
    { schema: { tags: ["ai"], summary: "Сообщение ИИ-тренеру", body: coachMessageSchema } },
    async (req) => {
      const ai = await requireAi(app.db, app.config, app.ai, req.userId, "coach");
      const { messages, usage } = await sendCoachMessage(app.db, ai, req.userId, req.body.text);
      await recordUsage(app.db, req.userId, "coach", ai.name, usage);
      return { messages };
    },
  );

  app.delete("/coach/messages", { schema: { tags: ["ai"], summary: "Очистить историю чата" } }, async (req, reply) => {
    await clearCoachMessages(app.db, req.userId);
    return reply.code(204).send();
  });
};
