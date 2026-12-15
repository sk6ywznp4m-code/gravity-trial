import {
  AI_USAGE_KINDS,
  activeInWindow,
  addDays,
  fillDays,
  localDateInTz,
  retention,
  zonedTimeToUtc,
  type AdminAiLimitsInput,
  type AdminDayPoint,
  type AdminOverviewDto,
  type AdminSettingsDto,
  type AdminUserDetailDto,
  type AdminUserRow,
  type AdminUsersDto,
  type AiUsageKind,
  type DayActivity,
} from "@form/shared";
import type { AppConfig } from "../config.js";
import type { Db, Prisma } from "../db.js";
import { AppError, notFound } from "../lib/errors.js";
import { aiLimitOverrides, envAiLimit, saveAiLimits } from "./app-settings.js";
import { fromDbDate, todayFor, toDbDate } from "./time.js";

/**
 * Админ-панель: статистика использования, пользователи, управление.
 * Администратор видит только служебные сведения: имя, активность, время в приложении, использование функций.
 * Дневник питания, замеры, данные о здоровье и переписка с ИИ-тренером в панели не показываются.
 */

const PAGE_SIZE = 30;
const minutes = (sec: number | null | undefined) => Math.round(((sec ?? 0) / 60) * 10) / 10;

/** Права администратора для Telegram ID из ADMIN_TELEGRAM_IDS выдаются при входе. */
export async function promoteEnvAdmin(db: Db, config: AppConfig, userId: string, telegramId: bigint | null): Promise<void> {
  if (telegramId == null || !config.adminTelegramIds.has(telegramId.toString())) return;
  const u = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { role: true } });
  if (u.role === "admin") return;
  await db.user.update({ where: { id: userId }, data: { role: "admin" } });
  await db.auditLog.create({ data: { userId, actorType: "system", action: "admin.granted_by_env", entity: "user", entityId: userId } });
}

export async function requireAdmin(db: Db, userId: string): Promise<void> {
  const u = await db.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (u?.role !== "admin") throw new AppError(403, "admin_only", "Доступно только администратору");
}

async function adminToday(db: Db, adminId: string): Promise<{ tz: string; today: string }> {
  const u = await db.user.findUniqueOrThrow({ where: { id: adminId }, select: { timeZone: true } });
  return { tz: u.timeZone, today: todayFor(u.timeZone) };
}

// ───── Обзор ─────

export async function adminOverview(db: Db, adminId: string, days: number): Promise<AdminOverviewDto> {
  const { tz, today } = await adminToday(db, adminId);
  const from = addDays(today, -(days - 1));
  const actFrom = days < 30 ? addDays(today, -29) : from; // для MAU нужно 30 дней
  const fromUtc = zonedTimeToUtc(from, "00:00", tz);
  const range = { gte: toDbDate(from), lte: toDbDate(today) };

  // Последовательно: на маленьком пуле соединений так надёжнее.
  const users = await db.user.count();
  const newUserRows = await db.user.findMany({ where: { createdAt: { gte: fromUtc } }, select: { createdAt: true } });
  const onboarded = await db.userProfile.count({ where: { onboardingCompletedAt: { not: null } } });
  const blocked = await db.user.count({ where: { blockedAt: { not: null } } });

  const pairs = await db.appSession.groupBy({ by: ["userId", "localDate"], where: { localDate: { gte: toDbDate(actFrom), lte: toDbDate(today) } } });
  const activity: DayActivity[] = pairs.map((p) => ({ userId: p.userId, date: fromDbDate(p.localDate) }));
  const perDay = await db.appSession.groupBy({ by: ["localDate"], where: { localDate: range }, _count: { _all: true }, _sum: { activeSec: true } });
  const screens = await db.screenStat.groupBy({ by: ["screen"], where: { localDate: range }, _sum: { seconds: true, views: true } });
  const platforms = await db.appSession.groupBy({ by: ["platform"], where: { localDate: range }, _count: { _all: true } });
  const firstSeen = await db.appSession.groupBy({ by: ["userId"], _min: { localDate: true } });
  const ai = await db.aiUsage.groupBy({ by: ["kind"], where: { localDate: range }, _count: { _all: true }, _sum: { inputTokens: true, outputTokens: true } });

  const since = { createdAt: { gte: fromUtc } };
  const features = [
    { key: "meals", count: await db.mealItem.count({ where: since }) },
    { key: "recognitions", count: await db.foodRecognition.count({ where: since }) },
    { key: "workouts", count: await db.workoutSession.count({ where: { status: "completed", localDate: range } }) },
    { key: "measurements", count: await db.bodyMeasurement.count({ where: since }) },
    { key: "water", count: await db.waterEntry.count({ where: since }) },
    { key: "goals", count: await db.goalPlan.count({ where: since }) },
    { key: "coach", count: await db.aiUsage.count({ where: { kind: "coach", localDate: range } }) },
    { key: "body", count: await db.aiUsage.count({ where: { kind: "body", localDate: range } }) },
  ];

  const newByDay = new Map<string, number>();
  for (const u of newUserRows) {
    const d = localDateInTz(u.createdAt, tz);
    newByDay.set(d, (newByDay.get(d) ?? 0) + 1);
  }
  const activeByDay = new Map<string, number>();
  for (const a of activity) activeByDay.set(a.date, (activeByDay.get(a.date) ?? 0) + 1);
  const series: AdminDayPoint[] = fillDays(
    perDay.map((d) => {
      const date = fromDbDate(d.localDate);
      return { date, activeUsers: activeByDay.get(date) ?? 0, newUsers: newByDay.get(date) ?? 0, sessions: d._count._all, activeMinutes: minutes(d._sum.activeSec) };
    }),
    from,
    today,
    (date) => ({ date, activeUsers: activeByDay.get(date) ?? 0, newUsers: newByDay.get(date) ?? 0, sessions: 0, activeMinutes: 0 }),
  );

  const sessions = series.reduce((s, d) => s + d.sessions, 0);
  const activeMinutes = Math.round(series.reduce((s, d) => s + d.activeMinutes, 0) * 10) / 10;
  const activeUserDays = activity.filter((a) => a.date >= from).length;
  const firstDays = new Map<string, string>();
  for (const f of firstSeen) {
    const d = f._min.localDate ? fromDbDate(f._min.localDate) : null;
    if (d && d >= from) firstDays.set(f.userId, d);
  }
  const ret = retention(firstDays, activity, [1, 7, 30], today);

  return {
    from,
    to: today,
    totals: {
      users,
      newUsers: newUserRows.length,
      onboarded,
      blocked,
      dau: activeInWindow(activity, today, 1),
      wau: activeInWindow(activity, today, 7),
      mau: activeInWindow(activity, today, 30),
      sessions,
      activeMinutes,
      avgSessionSec: sessions ? Math.round((activeMinutes * 60) / sessions) : null,
      avgMinutesPerActiveDay: activeUserDays ? Math.round((activeMinutes / activeUserDays) * 10) / 10 : null,
    },
    days: series,
    screens: screens
      .map((s) => ({ screen: s.screen, views: s._sum.views ?? 0, minutes: minutes(s._sum.seconds) }))
      .sort((a, b) => b.minutes - a.minutes || b.views - a.views),
    platforms: platforms.map((p) => ({ platform: p.platform, sessions: p._count._all })).sort((a, b) => b.sessions - a.sessions),
    features,
    ai: AI_USAGE_KINDS.map((kind) => {
      const r = ai.find((x) => x.kind === kind);
      return { kind, requests: r?._count._all ?? 0, inputTokens: r?._sum.inputTokens ?? 0, outputTokens: r?._sum.outputTokens ?? 0 };
    }),
    retention: { d1: ret[1]!, d7: ret[7]!, d30: ret[30]! },
  };
}

// ───── Пользователи ─────

type UserRowSource = Prisma.UserGetPayload<{ include: { profile: { select: { displayName: true; onboardingCompletedAt: true } } } }>;

function displayName(u: UserRowSource): string {
  return u.profile?.displayName || [u.firstName, u.lastName].filter(Boolean).join(" ") || (u.telegramUsername ? `@${u.telegramUsername}` : "—");
}

async function rowsFor(db: Db, users: UserRowSource[]): Promise<AdminUserRow[]> {
  const ids = users.map((u) => u.id);
  const sums = ids.length ? await db.appSession.groupBy({ by: ["userId"], where: { userId: { in: ids } }, _count: { _all: true }, _sum: { activeSec: true } }) : [];
  const dayPairs = ids.length ? await db.appSession.groupBy({ by: ["userId", "localDate"], where: { userId: { in: ids } } }) : [];
  const daysBy = new Map<string, number>();
  for (const p of dayPairs) daysBy.set(p.userId, (daysBy.get(p.userId) ?? 0) + 1);
  return users.map((u) => {
    const s = sums.find((x) => x.userId === u.id);
    return {
      id: u.id,
      name: displayName(u),
      username: u.telegramUsername,
      telegramId: u.telegramId?.toString() ?? null,
      language: u.languageCode,
      createdAt: u.createdAt.toISOString(),
      lastSeenAt: u.lastSeenAt?.toISOString() ?? null,
      onboarded: Boolean(u.profile?.onboardingCompletedAt),
      isDemo: u.isDemo,
      isAdmin: u.role === "admin",
      blocked: u.blockedAt !== null,
      sessions: s?._count._all ?? 0,
      activeMinutes: minutes(s?._sum.activeSec),
      activeDays: daysBy.get(u.id) ?? 0,
    };
  });
}

function searchWhere(q: string | undefined): Prisma.UserWhereInput {
  if (!q) return {};
  const or: Prisma.UserWhereInput[] = [
    { firstName: { contains: q, mode: "insensitive" } },
    { lastName: { contains: q, mode: "insensitive" } },
    { telegramUsername: { contains: q.replace(/^@/, ""), mode: "insensitive" } },
    { profile: { displayName: { contains: q, mode: "insensitive" } } },
  ];
  if (/^\d{1,19}$/.test(q)) or.push({ telegramId: BigInt(q) });
  return { OR: or };
}

const withProfile = { profile: { select: { displayName: true, onboardingCompletedAt: true } } } as const;

export async function adminUsers(db: Db, q: { q?: string; sort: "last_seen" | "created" | "time"; page: number }): Promise<AdminUsersDto> {
  const where = searchWhere(q.q);
  const skip = (q.page - 1) * PAGE_SIZE;
  const total = await db.user.count({ where });
  let users: UserRowSource[];
  if (q.sort === "time") {
    // Сначала — по суммарному времени; пользователи без сессий — в конце.
    const matching = await db.user.findMany({ where, select: { id: true }, take: 5000 });
    const sums = await db.appSession.groupBy({
      by: ["userId"],
      where: { userId: { in: matching.map((m) => m.id) } },
      _sum: { activeSec: true },
    });
    const order = new Map(sums.map((s) => [s.userId, s._sum.activeSec ?? 0]));
    const pageIds = matching
      .map((m) => m.id)
      .sort((a, b) => (order.get(b) ?? -1) - (order.get(a) ?? -1))
      .slice(skip, skip + PAGE_SIZE);
    const found = await db.user.findMany({ where: { id: { in: pageIds } }, include: withProfile });
    users = pageIds.map((id) => found.find((u) => u.id === id)!).filter(Boolean);
  } else {
    users = await db.user.findMany({
      where,
      include: withProfile,
      orderBy: q.sort === "created" ? [{ createdAt: "desc" }] : [{ lastSeenAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      skip,
      take: PAGE_SIZE,
    });
  }
  return { items: await rowsFor(db, users), total, page: q.page, pageSize: PAGE_SIZE };
}

export async function adminUserDetail(db: Db, config: AppConfig, adminId: string, userId: string): Promise<AdminUserDetailDto> {
  const u = await db.user.findUnique({ where: { id: userId }, include: withProfile });
  if (!u) throw notFound("user");
  const { today } = await adminToday(db, adminId);
  const from = addDays(today, -29);
  const [row] = await rowsFor(db, [u]);
  const goal = await db.userGoal.findFirst({ where: { userId, isActive: true }, orderBy: { startedAt: "desc" }, select: { type: true } });
  const perDay = await db.appSession.groupBy({
    by: ["localDate"],
    where: { userId, localDate: { gte: toDbDate(from), lte: toDbDate(today) } },
    _count: { _all: true },
    _sum: { activeSec: true },
  });
  const screens = await db.screenStat.groupBy({ by: ["screen"], where: { userId }, _sum: { seconds: true, views: true } });
  const ai = await db.aiUsage.groupBy({ by: ["kind"], where: { userId }, _count: { _all: true } });
  const consents = await db.consent.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, select: { type: true, granted: true, createdAt: true } });
  const latest = new Map<string, { type: string; granted: boolean; at: string }>();
  for (const c of consents) if (!latest.has(c.type)) latest.set(c.type, { type: c.type, granted: c.granted, at: c.createdAt.toISOString() });

  return {
    user: {
      ...row!,
      blockedReason: u.blockedReason,
      timeZone: u.timeZone,
      goal: goal?.type ?? null,
      plan: u.plan,
      adminByEnv: u.telegramId != null && config.adminTelegramIds.has(u.telegramId.toString()),
    },
    days: fillDays(
      perDay.map((d) => ({ date: fromDbDate(d.localDate), minutes: minutes(d._sum.activeSec), sessions: d._count._all })),
      from,
      today,
      (date) => ({ date, minutes: 0, sessions: 0 }),
    ),
    screens: screens.map((s) => ({ screen: s.screen, views: s._sum.views ?? 0, minutes: minutes(s._sum.seconds) })).sort((a, b) => b.minutes - a.minutes),
    features: [
      { key: "meals", count: await db.mealItem.count({ where: { userId } }) },
      { key: "recognitions", count: await db.foodRecognition.count({ where: { userId } }) },
      { key: "workouts", count: await db.workoutSession.count({ where: { userId, status: "completed" } }) },
      { key: "measurements", count: await db.bodyMeasurement.count({ where: { userId } }) },
      { key: "water", count: await db.waterEntry.count({ where: { userId } }) },
      { key: "goals", count: await db.goalPlan.count({ where: { userId } }) },
    ],
    ai: AI_USAGE_KINDS.map((kind) => ({ kind, requests: ai.find((x) => x.kind === kind)?._count._all ?? 0 })),
    consents: [...latest.values()],
  };
}

// ───── Управление ─────

async function targetFor(db: Db, config: AppConfig, adminId: string, userId: string) {
  if (adminId === userId) throw new AppError(400, "admin_self", "Нельзя изменить свой собственный аккаунт");
  const u = await db.user.findUnique({ where: { id: userId }, select: { id: true, telegramId: true, role: true } });
  if (!u) throw notFound("user");
  const byEnv = u.telegramId != null && config.adminTelegramIds.has(u.telegramId.toString());
  return { ...u, byEnv };
}

export async function adminSetBlocked(db: Db, config: AppConfig, adminId: string, userId: string, blocked: boolean, reason: string | null): Promise<void> {
  const t = await targetFor(db, config, adminId, userId);
  if (blocked && t.role === "admin") throw new AppError(400, "admin_protected", "Сначала снимите права администратора");
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: blocked ? { blockedAt: new Date(), blockedReason: reason } : { blockedAt: null, blockedReason: null } });
    await tx.auditLog.create({
      data: { userId: adminId, actorType: "admin", action: blocked ? "admin.user_blocked" : "admin.user_unblocked", entity: "user", entityId: userId, meta: reason ? { reason } : undefined },
    });
  });
}

export async function adminSetRole(db: Db, config: AppConfig, adminId: string, userId: string, role: "user" | "admin"): Promise<void> {
  const t = await targetFor(db, config, adminId, userId);
  if (role === "user" && t.byEnv) throw new AppError(400, "admin_by_env", "Права выданы через ADMIN_TELEGRAM_IDS — уберите ID из этой переменной");
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { role, ...(role === "admin" ? { blockedAt: null, blockedReason: null } : {}) } });
    await tx.auditLog.create({ data: { userId: adminId, actorType: "admin", action: `admin.role_${role}`, entity: "user", entityId: userId } });
  });
}

export async function adminSettings(db: Db, config: AppConfig): Promise<AdminSettingsDto> {
  const overrides = await aiLimitOverrides(db);
  const aiLimits = {} as AdminSettingsDto["aiLimits"];
  for (const k of AI_USAGE_KINDS) {
    const env = envAiLimit(config, k);
    aiLimits[k] = { env, override: overrides[k] ?? null, effective: overrides[k] ?? env };
  }
  return { aiLimits };
}

export async function adminSaveSettings(db: Db, config: AppConfig, adminId: string, limits: AdminAiLimitsInput): Promise<AdminSettingsDto> {
  await saveAiLimits(db, adminId, limits);
  await db.auditLog.create({
    data: { userId: adminId, actorType: "admin", action: "admin.ai_limits", meta: limits as Record<AiUsageKind, number | null> },
  });
  return adminSettings(db, config);
}
