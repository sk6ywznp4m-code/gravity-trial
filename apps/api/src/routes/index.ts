import type { FastifyPluginAsync } from "fastify";
import { adminRoutes, analyticsRoutes } from "./admin.js";
import { aiRoutes } from "./ai.js";
import { authRoutes } from "./auth.js";
import { internalRoutes } from "./internal.js";
import { miscRoutes } from "./misc.js";
import { newsRoutes } from "./news.js";
import { nutritionRoutes } from "./nutrition.js";
import { profileRoutes } from "./profile.js";
import { goalRoutes } from "./goals.js";
import { reminderRoutes } from "./reminders.js";
import { workoutRoutes } from "./workouts.js";

export const registerRoutes: FastifyPluginAsync = async (app) => {
  app.get("/health", { schema: { tags: ["system"], security: [] } }, async () => {
    await app.db.$queryRaw`SELECT 1`;
    return { ok: true, version: process.env.APP_VERSION ?? "dev" };
  });
  await app.register(authRoutes);
  await app.register(profileRoutes);
  await app.register(nutritionRoutes);
  await app.register(aiRoutes);
  await app.register(workoutRoutes);
  await app.register(reminderRoutes);
  await app.register(goalRoutes);
  await app.register(newsRoutes);
  await app.register(miscRoutes);
  await app.register(analyticsRoutes);
  await app.register(adminRoutes);
  await app.register(internalRoutes);
};
