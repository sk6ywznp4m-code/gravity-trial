import { adminAiLimitsSchema, adminBlockSchema, adminOverviewQuerySchema, adminRoleSchema, adminUsersQuerySchema, heartbeatSchema } from "@form/shared";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  adminOverview,
  adminSaveSettings,
  adminSetBlocked,
  adminSetRole,
  adminSettings,
  adminUserDetail,
  adminUsers,
  requireAdmin,
} from "../services/admin.js";
import { recordHeartbeat } from "../services/analytics.js";

const idParam = z.object({ id: z.string().uuid() });

/** Сигнал активности приложения (статистика использования). */
export const analyticsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("preHandler", app.authenticate);
  app.post(
    "/analytics/heartbeat",
    { schema: { tags: ["analytics"], summary: "Активность в приложении: сессия, экран, активные секунды", body: heartbeatSchema } },
    async (req, reply) => {
      await recordHeartbeat(app.db, req.userId, req.body);
      return reply.code(204).send();
    },
  );
};

/** Админ-панель. Доступ — только пользователям с ролью admin (ADMIN_TELEGRAM_IDS или выдача в панели). */
export const adminRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("preHandler", app.authenticate);
  app.addHook("preHandler", async (req) => requireAdmin(app.db, req.userId));

  app.get(
    "/admin/overview",
    { schema: { tags: ["admin"], summary: "Обзор: пользователи, активность, время в приложении, экраны, функции, ИИ, удержание", querystring: adminOverviewQuerySchema } },
    async (req) => adminOverview(app.db, req.userId, req.query.days),
  );

  app.get(
    "/admin/users",
    { schema: { tags: ["admin"], summary: "Пользователи: поиск, сортировка, время в приложении", querystring: adminUsersQuerySchema } },
    async (req) => adminUsers(app.db, req.query),
  );

  app.get(
    "/admin/users/:id",
    { schema: { tags: ["admin"], summary: "Пользователь: активность за 30 дней, экраны, использование функций, согласия", params: idParam } },
    async (req) => adminUserDetail(app.db, app.config, req.userId, req.params.id),
  );

  app.post(
    "/admin/users/:id/block",
    { schema: { tags: ["admin"], summary: "Заблокировать или разблокировать пользователя", params: idParam, body: adminBlockSchema } },
    async (req) => {
      await adminSetBlocked(app.db, app.config, req.userId, req.params.id, req.body.blocked, req.body.reason ?? null);
      return adminUserDetail(app.db, app.config, req.userId, req.params.id);
    },
  );

  app.post(
    "/admin/users/:id/role",
    { schema: { tags: ["admin"], summary: "Выдать или снять права администратора", params: idParam, body: adminRoleSchema } },
    async (req) => {
      await adminSetRole(app.db, app.config, req.userId, req.params.id, req.body.role);
      return adminUserDetail(app.db, app.config, req.userId, req.params.id);
    },
  );

  app.get("/admin/settings", { schema: { tags: ["admin"], summary: "Настройки приложения (лимиты ИИ)" } }, async () => adminSettings(app.db, app.config));

  app.put(
    "/admin/settings/ai-limits",
    { schema: { tags: ["admin"], summary: "Дневные лимиты ИИ на пользователя (null — как в переменных окружения)", body: adminAiLimitsSchema } },
    async (req) => adminSaveSettings(app.db, app.config, req.userId, req.body),
  );
};
