import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { AppError } from "../lib/errors.js";
import { TelegramAuthError, validateInitData } from "../lib/telegram-auth.js";
import { ensureDemoUser } from "../services/demo.js";
import { promoteEnvAdmin } from "../services/admin.js";
import { getMe, upsertTelegramUser } from "../services/users.js";

export const authRoutes: FastifyPluginAsyncZod = async (app) => {
  const issue = async (userId: string) => {
    const token = await app.jwt.sign({ sub: userId, v: 1 });
    const expiresAt = new Date(Date.now() + app.config.JWT_TTL_HOURS * 3_600_000).toISOString();
    return { token, expiresAt, user: await getMe(app.db, userId) };
  };

  app.post(
    "/auth/telegram",
    {
      schema: {
        tags: ["auth"],
        summary: "Вход через Telegram Mini App initData (подпись проверяется на сервере)",
        security: [],
        body: z.object({ initData: z.string().min(1).max(8192) }),
      },
      config: { rateLimit: { max: app.config.AUTH_RATE_LIMIT_PER_MINUTE, timeWindow: "1 minute" } },
    },
    async (req) => {
      let validated;
      try {
        validated = validateInitData(req.body.initData, app.config.TELEGRAM_BOT_TOKEN, {
          maxAgeSeconds: app.config.TELEGRAM_INIT_DATA_MAX_AGE,
        });
      } catch (e) {
        if (e instanceof TelegramAuthError) {
          req.log.warn({ reason: e.reason }, "telegram auth rejected");
          throw new AppError(401, `telegram_${e.reason}`, "Telegram authorization failed");
        }
        throw e;
      }
      const user = await upsertTelegramUser(app.db, validated.user);
      await promoteEnvAdmin(app.db, app.config, user.id, user.telegramId);
      return issue(user.id);
    },
  );

  /**
   * DEV-вход демо-пользователем. Доступен только вне production и при DEV_AUTH_ENABLED=true.
   * Демо-данные синтетические и живут в отдельном аккаунте с is_demo = true.
   */
  app.post(
    "/auth/dev",
    { schema: { tags: ["auth"], summary: "DEV: вход демо-пользователем", security: [] } },
    async () => {
      if (!app.config.devAuthAllowed) throw new AppError(404, "not_found", "Route not found");
      const user = await ensureDemoUser(app.db);
      return issue(user.id);
    },
  );
};
