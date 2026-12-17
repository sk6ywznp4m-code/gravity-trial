import { goalCreateSchema, goalProposalRequestSchema, rewardClaimSchema } from "@form/shared";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { abandonGoal, claimReward, createGoal, getGoalProposal, getGoals } from "../services/goals.js";

/** Цели со сроком и планом (этап 4б). */
export const goalRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("preHandler", app.authenticate);

  app.get("/goals", { schema: { tags: ["goals"], summary: "Активная цель с планом и фактом, краткосрочные цели, награды" } }, async (req) =>
    getGoals(app.db, req.userId),
  );

  app.post(
    "/goals/proposal",
    { schema: { tags: ["goals"], summary: "Предложение цели на срок по плану пользователя (с безопасными пределами)", body: goalProposalRequestSchema } },
    async (req) => getGoalProposal(app.db, req.userId, req.body.horizon),
  );

  app.post(
    "/goals",
    { schema: { tags: ["goals"], summary: "Согласовать цель (заменяет активную)", body: goalCreateSchema } },
    async (req, reply) => reply.code(201).send(await createGoal(app.db, req.userId, req.body)),
  );

  app.delete("/goals/active", { schema: { tags: ["goals"], summary: "Отказаться от активной цели" } }, async (req, reply) => {
    await abandonGoal(app.db, req.userId);
    return reply.code(204).send();
  });

  app.post(
    "/goals/rewards/claim",
    { schema: { tags: ["goals"], summary: "Получить награду (праздник + XP, один раз)", body: rewardClaimSchema } },
    async (req) => claimReward(app.db, req.userId, req.body),
  );
};
