import {
  addDays,
  customFoodSchema,
  dateRangeQuerySchema,
  foodSearchQuerySchema,
  isoDate,
  manualTargetsSchema,
  mealItemCreateSchema,
  mealItemUpdateSchema,
  repeatMealSchema,
  waterDayQuerySchema,
  waterEntryCreateSchema,
} from "@form/shared";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { badRequest } from "../lib/errors.js";
import { withIdempotency } from "../lib/idempotency.js";
import {
  createMealItem,
  deleteMealItem,
  getDiaryDay,
  nutritionStats,
  repeatMeal,
  updateMealItem,
} from "../services/diary.js";
import {
  createCustomFood,
  deleteCustomFood,
  getFood,
  foodToDto,
  listCustom,
  listFavorites,
  listRecent,
  searchFoods,
  setFavorite,
} from "../services/foods.js";
import {
  getTargetForDate,
  previewPlan,
  recalculateTargets,
  setManualTargets,
  targetToDto,
} from "../services/nutrition-targets.js";
import { todayFor } from "../services/time.js";
import { addWater, deleteWater, getWaterDay } from "../services/water.js";

const idParam = z.object({ id: z.string().uuid() });

export const nutritionRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("preHandler", app.authenticate);
  const today = async (userId: string) => {
    const u = await app.db.user.findUniqueOrThrow({ where: { id: userId }, select: { timeZone: true } });
    return todayFor(u.timeZone);
  };

  // ───── Вода ─────
  app.get(
    "/nutrition/water",
    { schema: { tags: ["nutrition"], summary: "Вода за день: выпито, норма (с учётом тренировок), записи", querystring: waterDayQuerySchema } },
    async (req) => getWaterDay(app.db, req.userId, req.query.date ?? (await today(req.userId))),
  );

  app.post(
    "/nutrition/water",
    { schema: { tags: ["nutrition"], summary: "Записать выпитую воду (мл)", body: waterEntryCreateSchema } },
    async (req, reply) => {
      const t = await today(req.userId);
      if (req.body.date > t) throw badRequest("future_date", "Нельзя записать воду в будущем");
      if (req.body.date < addDays(t, -400)) throw badRequest("too_old", "Слишком давняя дата");
      reply.code(201);
      return withIdempotency(app.db, req, reply, req.userId, 201, () => addWater(app.db, req.userId, req.body));
    },
  );

  app.delete(
    "/nutrition/water/:id",
    { schema: { tags: ["nutrition"], summary: "Удалить запись о воде", params: idParam } },
    async (req) => deleteWater(app.db, req.userId, req.params.id),
  );

  // ───── Нормы ─────
  app.get(
    "/nutrition/targets",
    { schema: { tags: ["nutrition"], summary: "Действующая дневная норма", querystring: z.object({ date: isoDate.optional() }) } },
    async (req) => {
      const t = await getTargetForDate(app.db, req.userId, req.query.date ?? (await today(req.userId)));
      return { target: t ? targetToDto(t) : null };
    },
  );

  app.get("/nutrition/targets/preview", { schema: { tags: ["nutrition"], summary: "Расчёт нормы по формуле без сохранения" } }, async (req) => {
    const { input, plan } = await previewPlan(app.db, req.userId);
    return { input: { ...input, healthFlags: input.healthFlags.length }, plan };
  });

  app.post(
    "/nutrition/targets/recalculate",
    { schema: { tags: ["nutrition"], summary: "Пересчитать норму по анкете (заменяет ручную — только по явному действию пользователя)" } },
    async (req) => ({ target: targetToDto(await recalculateTargets(app.db, req.userId, await today(req.userId))) }),
  );

  app.put(
    "/nutrition/targets",
    { schema: { tags: ["nutrition"], summary: "Задать норму вручную", body: manualTargetsSchema } },
    async (req) => {
      const { target, check } = await setManualTargets(app.db, req.userId, req.body, await today(req.userId));
      return { target: targetToDto(target), check };
    },
  );

  app.get(
    "/nutrition/stats",
    { schema: { tags: ["nutrition"], summary: "Статистика питания за период", querystring: dateRangeQuerySchema } },
    async (req) => {
      if (req.query.from > req.query.to) throw badRequest("bad_range", "from > to");
      return nutritionStats(app.db, req.userId, req.query.from, req.query.to);
    },
  );

  // ───── Дневник ─────
  app.get(
    "/meals/day",
    { schema: { tags: ["meals"], summary: "Дневник за день", querystring: z.object({ date: isoDate.optional() }) } },
    async (req) => getDiaryDay(app.db, req.userId, req.query.date ?? (await today(req.userId))),
  );

  app.post(
    "/meals/items",
    { schema: { tags: ["meals"], summary: "Добавить запись в дневник (поддерживает Idempotency-Key)", body: mealItemCreateSchema } },
    async (req, reply) => {
      const t = await today(req.userId);
      if (req.body.date > addDays(t, 1)) throw badRequest("future_date", "Нельзя записать питание в будущем");
      reply.code(201);
      return withIdempotency(app.db, req, reply, req.userId, 201, () => createMealItem(app.db, req.userId, req.body));
    },
  );

  app.patch(
    "/meals/items/:id",
    { schema: { tags: ["meals"], summary: "Изменить запись (КБЖУ пересчитывается автоматически)", params: idParam, body: mealItemUpdateSchema } },
    async (req) => updateMealItem(app.db, req.userId, req.params.id, req.body),
  );

  app.delete(
    "/meals/items/:id",
    { schema: { tags: ["meals"], summary: "Удалить запись", params: idParam } },
    async (req, reply) => {
      await deleteMealItem(app.db, req.userId, req.params.id);
      return reply.code(204).send();
    },
  );

  app.post(
    "/meals/repeat",
    { schema: { tags: ["meals"], summary: "Повторить приём пищи из другого дня", body: repeatMealSchema } },
    async (req, reply) => {
      reply.code(201);
      return withIdempotency(app.db, req, reply, req.userId, 201, async () => ({ items: await repeatMeal(app.db, req.userId, req.body) }));
    },
  );

  // ───── Продукты ─────
  app.get(
    "/foods/search",
    { schema: { tags: ["foods"], summary: "Поиск продуктов (название или штрихкод)", querystring: foodSearchQuerySchema } },
    async (req) => ({ items: await searchFoods(app.db, req.userId, req.query.q, req.query.limit) }),
  );
  app.get("/foods/recent", { schema: { tags: ["foods"], summary: "Недавние продукты" } }, async (req) => ({ items: await listRecent(app.db, req.userId) }));
  app.get("/foods/favorites", { schema: { tags: ["foods"], summary: "Избранные продукты" } }, async (req) => ({ items: await listFavorites(app.db, req.userId) }));
  app.get("/foods/custom", { schema: { tags: ["foods"], summary: "Мои продукты" } }, async (req) => ({ items: await listCustom(app.db, req.userId) }));

  app.get("/foods/:id", { schema: { tags: ["foods"], params: idParam } }, async (req) => {
    const f = await getFood(app.db, req.userId, req.params.id);
    const fav = await app.db.favoriteFood.findUnique({ where: { userId_foodId: { userId: req.userId, foodId: f.id } } });
    return foodToDto(f, new Set(fav ? [f.id] : []));
  });

  app.post(
    "/foods",
    { schema: { tags: ["foods"], summary: "Создать свой продукт (например, с упаковки)", body: customFoodSchema } },
    async (req, reply) => {
      reply.code(201);
      return withIdempotency(app.db, req, reply, req.userId, 201, () => createCustomFood(app.db, req.userId, req.body));
    },
  );

  app.delete("/foods/:id", { schema: { tags: ["foods"], summary: "Удалить свой продукт", params: idParam } }, async (req, reply) => {
    await deleteCustomFood(app.db, req.userId, req.params.id);
    return reply.code(204).send();
  });

  app.put("/foods/:id/favorite", { schema: { tags: ["foods"], params: idParam } }, async (req, reply) => {
    await setFavorite(app.db, req.userId, req.params.id, true);
    return reply.code(204).send();
  });
  app.delete("/foods/:id/favorite", { schema: { tags: ["foods"], params: idParam } }, async (req, reply) => {
    await setFavorite(app.db, req.userId, req.params.id, false);
    return reply.code(204).send();
  });
};
