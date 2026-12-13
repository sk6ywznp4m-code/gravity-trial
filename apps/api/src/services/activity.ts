import { XP_RULES } from "@form/shared";
import type { Db } from "../db.js";
import type { Prisma } from "../db.js";
import { toDbDate } from "./time.js";

type Tx = Db | Prisma.TransactionClient;

/**
 * Отмечает полезное действие за локальный день и начисляет XP.
 * XP зависит только от регулярности, а не от величины дефицита или нагрузки.
 */
export async function recordActivity(
  tx: Tx,
  userId: string,
  localDate: string,
  kind: "meal" | "measurement" | "workout" | "onboarding",
): Promise<number> {
  const date = toDbDate(localDate);
  const existing = await tx.activityDay.findUnique({ where: { userId_localDate: { userId, localDate: date } } });

  let xp: number;
  if (kind === "meal") {
    const mealXpSoFar = (existing?.mealsLogged ?? 0) * XP_RULES.mealLogged;
    xp = mealXpSoFar + XP_RULES.mealLogged <= XP_RULES.maxMealXpPerDay ? XP_RULES.mealLogged : 0;
  } else if (kind === "measurement") {
    xp = (existing?.measurements ?? 0) === 0 ? XP_RULES.measurement : 0;
  } else if (kind === "workout") {
    // XP за тренировку — один раз в день (вторая тренировка за день норму и игру не «накручивает»).
    xp = (existing?.workouts ?? 0) === 0 ? XP_RULES.workoutCompleted : 0;
  } else {
    xp = XP_RULES.onboardingCompleted;
  }

  await tx.activityDay.upsert({
    where: { userId_localDate: { userId, localDate: date } },
    create: {
      userId,
      localDate: date,
      mealsLogged: kind === "meal" ? 1 : 0,
      measurements: kind === "measurement" ? 1 : 0,
      workouts: kind === "workout" ? 1 : 0,
      xpEarned: xp,
    },
    update: {
      mealsLogged: { increment: kind === "meal" ? 1 : 0 },
      measurements: { increment: kind === "measurement" ? 1 : 0 },
      workouts: { increment: kind === "workout" ? 1 : 0 },
      xpEarned: { increment: xp },
    },
  });
  if (xp > 0) await tx.user.update({ where: { id: userId }, data: { xp: { increment: xp } } });
  return xp;
}
