import { creditedSeconds, normalizePlatform, type HeartbeatInput } from "@form/shared";
import { Prisma, type Db } from "../db.js";
import { todayFor, toDbDate } from "./time.js";

/**
 * Сигнал активности из приложения: продлевает сессию и добавляет активное время к экрану.
 * Время считается только пока экран виден (это решает клиент), за один сигнал — не больше 90 с.
 * Если пользователь отключил статистику, сохраняется только «последний визит».
 */
export async function recordHeartbeat(db: Db, userId: string, input: HeartbeatInput): Promise<{ recorded: boolean }> {
  const now = new Date();
  const user = await db.user.update({
    where: { id: userId },
    data: { lastSeenAt: now },
    select: { timeZone: true, preferences: { select: { analyticsEnabled: true } } },
  });
  if (user.preferences && !user.preferences.analyticsEnabled) return { recorded: false };

  const sec = creditedSeconds(input.seconds);
  const views = input.view ? 1 : 0;
  const existing = await db.appSession.findUnique({ where: { id: input.sessionId }, select: { userId: true, localDate: true } });
  // Чужой идентификатор сессии — молча игнорируем (не раскрываем, что он существует).
  if (existing && existing.userId !== userId) return { recorded: false };
  const localDate = existing?.localDate ?? toDbDate(todayFor(user.timeZone));

  const write = () =>
    db.$transaction(async (tx) => {
      await tx.appSession.upsert({
        where: { id: input.sessionId },
        create: {
          id: input.sessionId,
          userId,
          localDate,
          platform: normalizePlatform(input.platform),
          startedAt: new Date(now.getTime() - sec * 1000),
          lastSeenAt: now,
          activeSec: sec,
          screenViews: views,
        },
        update: { lastSeenAt: now, activeSec: { increment: sec }, screenViews: { increment: views } },
      });
      await tx.screenStat.upsert({
        where: { sessionId_screen: { sessionId: input.sessionId, screen: input.screen } },
        create: { sessionId: input.sessionId, screen: input.screen, userId, localDate, seconds: sec, views },
        update: { seconds: { increment: sec }, views: { increment: views } },
      });
    });
  try {
    await write();
  } catch (e) {
    // Два первых сигнала одной сессии пришли одновременно — повторяем один раз.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") await write();
    else throw e;
  }
  return { recorded: true };
}
