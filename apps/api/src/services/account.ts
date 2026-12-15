import type { Db } from "../db.js";

/**
 * Экспорт всех данных пользователя (право на переносимость данных).
 * Возвращает JSON без внутренних служебных полей других пользователей.
 */
export async function exportUserData(db: Db, userId: string) {
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    include: {
      identities: { select: { provider: true, createdAt: true } },
      profile: true,
      preferences: true,
      healthConstraint: true,
      goals: true,
      consents: true,
      measurements: true,
      nutritionTargets: true,
      customFoods: { where: { deletedAt: null } },
      favoriteFoods: true,
      meals: { include: { items: true } },
      activityDays: true,
      waterEntries: true,
      appSessions: { include: { screens: true } },
      recognitions: true,
      aiMessages: true,
      aiUsage: true,
      trainingPrograms: true,
      workoutSessions: { include: { sets: true } },
      reminderSettings: true,
      notifications: true,
      goalPlans: true,
      goalRewards: true,
    },
  });
  return JSON.parse(
    JSON.stringify({ exportedAt: new Date().toISOString(), formatVersion: 1, user }, (_k, v) =>
      typeof v === "bigint" ? v.toString() : v,
    ),
  ) as unknown;
}

/**
 * Полное удаление аккаунта. Каскадно удаляет все пользовательские данные.
 * Аудит-лог сохраняется обезличенным (user_id → NULL), без содержимого записей.
 */
export async function deleteAccount(db: Db, userId: string): Promise<void> {
  await db.$transaction(async (tx) => {
    await tx.auditLog.create({ data: { userId: null, actorType: "user", action: "account.deleted", meta: { at: new Date().toISOString() } } });
    await tx.user.delete({ where: { id: userId } });
  });
}
