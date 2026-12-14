import { newsQuerySchema } from "@form/shared";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { listNews } from "../services/news.js";

/** Лента новостей спорта и науки о теле (этап 4г). */
export const newsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("preHandler", app.authenticate);

  app.get(
    "/news",
    { schema: { tags: ["news"], summary: "Новости спорта и науки о теле: заголовок, анонс, картинка и ссылка на источник", querystring: newsQuerySchema } },
    async (req) => listNews(app.db, req.userId, req.query),
  );
};
