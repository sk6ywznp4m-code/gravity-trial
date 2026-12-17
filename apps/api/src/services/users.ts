import { REST_TIMER_DEFAULT_SEC, resolveExerciseFigure, type ConsentType, type ExerciseFigure, type MeDto, type Sex } from "@form/shared";
import type { Db, Prisma } from "../db.js";
import type { TelegramUser } from "../lib/telegram-auth.js";

/** Стабильный идентификатор демо-пользователя DEV-режима (provider = dev). */
export const DEMO_IDENTITY = "demo-recomposition-34m";

/**
 * Вход через Telegram. Пользователь находится по AuthIdentity (provider=telegram),
 * так что тот же аккаунт позже можно привязать к входу из iOS/Android-приложения.
 */
export async function upsertTelegramUser(db: Db, tg: TelegramUser) {
  const providerUserId = String(tg.id);
  const tgFields = {
    telegramId: BigInt(tg.id),
    telegramUsername: tg.username ?? null,
    firstName: tg.first_name ?? null,
    lastName: tg.last_name ?? null,
    languageCode: tg.language_code ?? null,
    lastSeenAt: new Date(),
  };
  const attempt = () => db.$transaction(async (tx) => {
    const identity = await tx.authIdentity.findUnique({
      where: { provider_providerUserId: { provider: "telegram", providerUserId } },
    });
    if (identity) {
      await tx.authIdentity.update({ where: { id: identity.id }, data: { lastUsedAt: new Date() } });
      return tx.user.update({ where: { id: identity.userId }, data: tgFields });
    }
    return tx.user.create({
      data: {
        ...tgFields,
        identities: { create: { provider: "telegram", providerUserId, lastUsedAt: new Date() } },
        preferences: { create: { locale: !tg.language_code || tg.language_code.startsWith("ru") ? "ru" : "en" } },
      },
    });
  });
  try {
    return await attempt();
  } catch (e) {
    // Два одновременных первых входа: второй упирается в уникальность — пользователь уже создан, входим им.
    if ((e as { code?: string }).code === "P2002") return attempt();
    throw e;
  }
}

export async function findUserByTelegramId(db: Db, telegramId: number) {
  const identity = await db.authIdentity.findUnique({
    where: { provider_providerUserId: { provider: "telegram", providerUserId: String(telegramId) } },
    include: { user: true },
  });
  return identity?.user ?? null;
}

export async function getMe(db: Db, userId: string): Promise<MeDto> {
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    include: {
      profile: { select: { displayName: true, onboardingCompletedAt: true, sex: true } },
      preferences: true,
      consents: { orderBy: { createdAt: "desc" } },
    },
  });
  const consents: MeDto["consents"] = {};
  for (const c of user.consents) {
    const t = c.type as ConsentType;
    if (!consents[t]) consents[t] = { granted: c.granted, version: c.version, at: c.createdAt.toISOString() };
  }
  const p = user.preferences;
  return {
    id: user.id,
    firstName: user.firstName,
    displayName: user.profile?.displayName ?? null,
    telegramUsername: user.telegramUsername,
    isDemo: user.isDemo,
    onboardingCompleted: Boolean(user.profile?.onboardingCompletedAt),
    timeZone: user.timeZone,
    preferences: {
      locale: p?.locale ?? "ru",
      theme: p?.theme ?? "dark",
      animationsEnabled: p?.animationsEnabled ?? true,
      hapticsEnabled: p?.hapticsEnabled ?? true,
      waterTrackingEnabled: p?.waterTrackingEnabled ?? true,
      analyticsEnabled: p?.analyticsEnabled ?? true,
      exerciseFigure: (p?.exerciseFigure ?? "auto") as ExerciseFigure,
      tourDone: p ? p.tourDone : Boolean(user.profile?.onboardingCompletedAt),
      seenRelease: p?.seenRelease ?? null,
      restTimerSec: p?.restTimerSec ?? REST_TIMER_DEFAULT_SEC,
    },
    exerciseFigure: resolveExerciseFigure(p?.exerciseFigure as ExerciseFigure | undefined, (user.profile?.sex as Sex | null | undefined) ?? null),
    consents,
    plan: user.plan,
    isAdmin: user.role === "admin",
  };
}

/** Актуальное состояние согласия: последняя запись по типу. */
export async function hasConsent(db: Db | Prisma.TransactionClient, userId: string, type: ConsentType): Promise<boolean> {
  const last = await db.consent.findFirst({ where: { userId, type }, orderBy: { createdAt: "desc" } });
  return Boolean(last?.granted);
}
