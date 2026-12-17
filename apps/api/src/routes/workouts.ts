import {
  EXERCISES,
  alternativesQuerySchema,
  programDayParamsSchema,
  programDayUpdateSchema,
  programReplaceSchema,
  workoutFinishSchema,
  workoutSetCreateSchema,
  workoutSetUpdateSchema,
  workoutScheduleSchema,
  workoutStartSchema,
} from "@form/shared";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  addSet,
  allowedExerciseIds,
  updateProgramDay,
  currentSession,
  deleteSet,
  discardSession,
  exerciseAlternatives,
  finishSession,
  getActiveProgram,
  setTrainingSchedule,
  getSession,
  replaceProgramExercise,
  startSession,
  updateSet,
  workoutHistory,
} from "../services/workouts.js";

const idParam = z.object({ id: z.string().uuid() });
const setParams = z.object({ id: z.string().uuid(), setId: z.string().uuid() });

/** Тренировки (этап 3): каталог, программа, тренировка с подходами, история. */
export const workoutRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("preHandler", app.authenticate);

  app.get("/exercises", { schema: { tags: ["workouts"], summary: "Каталог упражнений с метаданными нагрузки" } }, async () => ({ items: EXERCISES }));

  // ───── Программа ─────
  app.get("/workouts/program", { schema: { tags: ["workouts"], summary: "Активная программа, следующая тренировка и план недели" } }, async (req) =>
    getActiveProgram(app.db, req.userId),
  );

  app.post("/workouts/program/regenerate", { schema: { tags: ["workouts"], summary: "Пересоздать программу по текущей анкете" } }, async (req) =>
    getActiveProgram(app.db, req.userId, { regenerate: true }),
  );

  app.put(
    "/workouts/schedule",
    { schema: { tags: ["workouts"], summary: "Дни тренировок: то же число дней — меняется расписание, другое — программа заново", body: workoutScheduleSchema } },
    async (req) => setTrainingSchedule(app.db, req.userId, req.body.days),
  );

  app.get(
    "/workouts/alternatives",
    { schema: { tags: ["workouts"], summary: "Безопасные замены упражнения (тот же тип, оборудование, здоровье)", querystring: alternativesQuerySchema } },
    async (req) => ({ exerciseId: req.query.exerciseId, alternatives: await exerciseAlternatives(app.db, req.userId, req.query.exerciseId) }),
  );

  app.post(
    "/workouts/program/replace",
    { schema: { tags: ["workouts"], summary: "Заменить упражнение в программе на безопасную альтернативу", body: programReplaceSchema } },
    async (req) => replaceProgramExercise(app.db, req.userId, req.body),
  );

  app.get("/workouts/allowed-exercises", { schema: { tags: ["workouts"], summary: "Упражнения для своей программы (оборудование и ограничения здоровья)" } }, async (req) => ({
    items: await allowedExerciseIds(app.db, req.userId),
  }));

  app.put(
    "/workouts/program/days/:dayKey",
    {
      schema: {
        tags: ["workouts"],
        summary: "Своя программа: сохранить день целиком (упражнения, порядок, подходы, повторы, отдых)",
        params: programDayParamsSchema,
        body: programDayUpdateSchema,
      },
    },
    async (req) => updateProgramDay(app.db, req.userId, req.params.dayKey, req.body),
  );

  // ───── Тренировка ─────
  app.get("/workouts/current", { schema: { tags: ["workouts"], summary: "Незавершённая тренировка (или null)" } }, async (req) => ({
    session: await currentSession(app.db, req.userId),
  }));

  app.post(
    "/workouts/sessions",
    { schema: { tags: ["workouts"], summary: "Начать тренировку (если уже начата — вернуть её)", body: workoutStartSchema } },
    async (req) => startSession(app.db, req.userId, req.body.dayKey),
  );

  app.get("/workouts/sessions/:id", { schema: { tags: ["workouts"], summary: "Тренировка с подходами", params: idParam } }, async (req) =>
    getSession(app.db, req.userId, req.params.id),
  );

  app.patch(
    "/workouts/sessions/:id/sets/:setId",
    { schema: { tags: ["workouts"], summary: "Изменить подход (вес, повторы, время, RPE, выполнен)", params: setParams, body: workoutSetUpdateSchema } },
    async (req) => updateSet(app.db, req.userId, req.params.id, req.params.setId, req.body),
  );

  app.post(
    "/workouts/sessions/:id/sets",
    { schema: { tags: ["workouts"], summary: "Добавить подход к упражнению", params: idParam, body: workoutSetCreateSchema } },
    async (req) => addSet(app.db, req.userId, req.params.id, req.body.exerciseIndex),
  );

  app.delete("/workouts/sessions/:id/sets/:setId", { schema: { tags: ["workouts"], summary: "Удалить подход", params: setParams } }, async (req, reply) => {
    await deleteSet(app.db, req.userId, req.params.id, req.params.setId);
    return reply.code(204).send();
  });

  app.post(
    "/workouts/sessions/:id/finish",
    { schema: { tags: ["workouts"], summary: "Завершить тренировку: длительность, объём, расход (оценка), рекорды", params: idParam, body: workoutFinishSchema } },
    async (req) => finishSession(app.db, req.userId, req.params.id, req.body),
  );

  app.post("/workouts/sessions/:id/discard", { schema: { tags: ["workouts"], summary: "Отменить незавершённую тренировку", params: idParam } }, async (req, reply) => {
    await discardSession(app.db, req.userId, req.params.id);
    return reply.code(204).send();
  });

  app.get(
    "/workouts/history",
    { schema: { tags: ["workouts"], summary: "Завершённые тренировки и выполнение плана недели", querystring: z.object({ limit: z.coerce.number().int().min(1).max(100).default(20) }) } },
    async (req) => workoutHistory(app.db, req.userId, req.query.limit),
  );
};
