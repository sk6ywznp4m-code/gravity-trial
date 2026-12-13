import { timingSafeEqual } from "node:crypto";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { AppError } from "../lib/errors.js";
import { getHome } from "../services/home.js";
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
    if (!user.botStartedAt) await app.db.user.update({ where: { id: user.id }, data: { botStartedAt: new Date() } });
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
};
