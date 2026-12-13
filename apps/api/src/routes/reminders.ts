import { reminderSettingsSchema } from "@form/shared";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { getReminderSettings, saveReminderSettings } from "../services/reminders.js";

/** Напоминания (этап 3б): пользователь сам выбирает, что и когда получать. */
export const reminderRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("preHandler", app.authenticate);

  app.get("/reminders/settings", { schema: { tags: ["reminders"], summary: "Настройки напоминаний (или значения по умолчанию)" } }, async (req) =>
    getReminderSettings(app.db, req.userId),
  );

  app.put(
    "/reminders/settings",
    { schema: { tags: ["reminders"], summary: "Сохранить настройки напоминаний: время, дни, тихие часы", body: reminderSettingsSchema } },
    async (req) => saveReminderSettings(app.db, req.userId, req.body),
  );
};
