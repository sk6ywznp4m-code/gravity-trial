import { isoDate, measurementCreateSchema } from "@form/shared";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { withIdempotency } from "../lib/idempotency.js";
import { deleteAccount, exportUserData } from "../services/account.js";
import { getHome } from "../services/home.js";
import { createMeasurement, deleteMeasurement, listMeasurements } from "../services/measurements.js";

export const miscRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("preHandler", app.authenticate);

  app.get("/home", { schema: { tags: ["home"], summary: "Данные главной страницы" } }, async (req) => getHome(app.db, req.userId));

  app.get(
    "/measurements",
    { schema: { tags: ["measurements"], summary: "Замеры тела", querystring: z.object({ from: isoDate.optional(), to: isoDate.optional() }) } },
    async (req) => ({ items: await listMeasurements(app.db, req.userId, req.query.from, req.query.to) }),
  );
  app.post(
    "/measurements",
    { schema: { tags: ["measurements"], summary: "Добавить замер", body: measurementCreateSchema } },
    async (req, reply) => {
      reply.code(201);
      return withIdempotency(app.db, req, reply, req.userId, 201, () => createMeasurement(app.db, req.userId, req.body));
    },
  );
  app.delete(
    "/measurements/:id",
    { schema: { tags: ["measurements"], params: z.object({ id: z.string().uuid() }) } },
    async (req, reply) => {
      await deleteMeasurement(app.db, req.userId, req.params.id);
      return reply.code(204).send();
    },
  );

  app.get(
    "/account/export",
    { schema: { tags: ["account"], summary: "Экспорт всех моих данных (JSON)" }, config: { rateLimit: { max: 5, timeWindow: "1 hour" } } },
    async (req, reply) => {
      reply.header("content-disposition", `attachment; filename="form-ai-export.json"`);
      return exportUserData(app.db, req.userId);
    },
  );

  app.delete(
    "/account",
    {
      schema: {
        tags: ["account"],
        summary: "Безвозвратно удалить аккаунт и все данные",
        body: z.object({ confirm: z.literal("DELETE") }),
      },
    },
    async (req, reply) => {
      await deleteAccount(app.db, req.userId);
      return reply.code(204).send();
    },
  );
};
