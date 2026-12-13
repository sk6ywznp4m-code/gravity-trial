import { CONSENT_TYPES, consentInputSchema, onboardingSchema, preferencesSchema, profileUpdateSchema } from "@form/shared";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { deleteProgramsOnHealthRevoke } from "../services/workouts.js";
import { AppError } from "../lib/errors.js";
import { getTargetForDate, recalculateTargets } from "../services/nutrition-targets.js";
import { getProfile, saveProfile } from "../services/profile.js";
import { todayFor } from "../services/time.js";
import { getMe } from "../services/users.js";

export const profileRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("preHandler", app.authenticate);

  app.get("/me", { schema: { tags: ["profile"], summary: "Текущий пользователь" } }, async (req) => getMe(app.db, req.userId));

  app.patch(
    "/me/preferences",
    { schema: { tags: ["profile"], summary: "Настройки интерфейса", body: preferencesSchema } },
    async (req) => {
      await app.db.userPreferences.upsert({
        where: { userId: req.userId },
        create: { userId: req.userId, ...req.body },
        update: req.body,
      });
      return getMe(app.db, req.userId);
    },
  );

  app.get("/consents", { schema: { tags: ["profile"], summary: "История согласий" } }, async (req) => {
    const rows = await app.db.consent.findMany({ where: { userId: req.userId }, orderBy: { createdAt: "desc" }, take: 200 });
    return rows.map((r) => ({ type: r.type, granted: r.granted, version: r.version, at: r.createdAt.toISOString() }));
  });

  app.post(
    "/consents",
    {
      schema: {
        tags: ["profile"],
        summary: "Выдать или отозвать согласия (каждое изменение сохраняется в журнале)",
        body: z.object({ consents: z.array(consentInputSchema).min(1).max(CONSENT_TYPES.length) }),
      },
    },
    async (req) => {
      const { userId } = req;
      await app.db.$transaction(async (tx) => {
        for (const c of req.body.consents) {
          await tx.consent.create({ data: { userId, type: c.type, granted: c.granted, version: c.version } });
          // Отзыв согласия на данные о здоровье — удаляем сами данные.
          if (c.type === "health_data" && !c.granted) {
            await tx.healthConstraint.deleteMany({ where: { userId } });
            // Программа тренировок построена с учётом ограничений здоровья — удаляем, она пересоздастся без них.
            await deleteProgramsOnHealthRevoke(tx, userId);
          }
        }
        await tx.auditLog.create({
          data: { userId, actorType: "user", action: "consents.updated", meta: req.body.consents.map((c) => ({ type: c.type, granted: c.granted })) },
        });
      });
      // При отзыве согласия норма пересчитывается без медицинских флагов.
      if (req.body.consents.some((c) => c.type === "health_data" && !c.granted)) {
        const user = await app.db.user.findUniqueOrThrow({ where: { id: userId } });
        const today = todayFor(user.timeZone);
        const t = await getTargetForDate(app.db, userId, today);
        if (t && !t.isManual) await recalculateTargets(app.db, userId, today).catch(() => undefined);
      }
      return getMe(app.db, userId);
    },
  );

  app.get("/profile", { schema: { tags: ["profile"], summary: "Анкета пользователя" } }, async (req) => getProfile(app.db, req.userId));

  app.post(
    "/profile/onboarding",
    { schema: { tags: ["profile"], summary: "Завершить анкету: сохраняет профиль, цель, замеры и рассчитывает норму", body: onboardingSchema } },
    async (req) => {
      const res = await saveProfile(app.db, req.userId, req.body, { complete: true });
      return { ...res, profile: await getProfile(app.db, req.userId), me: await getMe(app.db, req.userId) };
    },
  );

  app.patch(
    "/profile",
    { schema: { tags: ["profile"], summary: "Изменить анкету (частично)", body: profileUpdateSchema } },
    async (req) => {
      if (Object.keys(req.body).length === 0) throw new AppError(400, "empty_update", "Nothing to update");
      const res = await saveProfile(app.db, req.userId, req.body, { complete: false });
      return { ...res, profile: await getProfile(app.db, req.userId) };
    },
  );
};
