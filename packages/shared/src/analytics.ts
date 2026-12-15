/**
 * Статистика использования и админ-панель (по просьбе владельца, 2026-12-15).
 * Собственная статистика (без сторонних счётчиков): сессии, активное время, экраны.
 * Пользователь может отключить сбор в Настройках.
 */
import { z } from "zod";
import { addDays, dateRange } from "./dates.js";
import { AI_USAGE_KINDS, type AiUsageKind } from "./enums.js";

/** Как часто приложение сообщает об активности, пока экран открыт. */
export const HEARTBEAT_SEC = 30;
/** Больше этого за один сигнал не засчитывается (защита от «зависших» вкладок). */
export const HEARTBEAT_MAX_SEC = 90;
export const ANALYTICS_PLATFORMS = ["ios", "android", "tdesktop", "macos", "web", "weba", "webk", "unknown"] as const;
export type AnalyticsPlatform = (typeof ANALYTICS_PLATFORMS)[number];

export const heartbeatSchema = z.object({
  sessionId: z.string().uuid(),
  screen: z.string().regex(/^[a-z][a-z0-9/-]{0,39}$/),
  /** Активные секунды на этом экране с прошлого сигнала. */
  seconds: z.number().int().min(0).max(3600),
  /** Новый просмотр экрана. */
  view: z.boolean().default(false),
  platform: z.string().max(20).optional(),
});
export type HeartbeatInput = z.infer<typeof heartbeatSchema>;

export function normalizePlatform(p: string | null | undefined): AnalyticsPlatform {
  return (ANALYTICS_PLATFORMS as readonly string[]).includes(p ?? "") ? (p as AnalyticsPlatform) : "unknown";
}

/** Сколько секунд засчитать за сигнал. */
export const creditedSeconds = (s: number) => Math.max(0, Math.min(HEARTBEAT_MAX_SEC, Math.round(s)));

// ───── Админ-панель: запросы ─────

export const ADMIN_PERIODS = [7, 30, 90] as const;
export const adminOverviewQuerySchema = z.object({ days: z.coerce.number().int().refine((d) => (ADMIN_PERIODS as readonly number[]).includes(d)).default(30) });

export const ADMIN_USER_SORTS = ["last_seen", "created", "time"] as const;
export const adminUsersQuerySchema = z.object({
  q: z.string().trim().max(60).optional(),
  sort: z.enum(ADMIN_USER_SORTS).default("last_seen"),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

export const adminBlockSchema = z.object({ blocked: z.boolean(), reason: z.string().trim().max(200).nullish() });
export const adminRoleSchema = z.object({ role: z.enum(["user", "admin"]) });

/** Дневные лимиты ИИ, которые администратор может поменять без перезапуска. null — как в переменных окружения. */
export const adminAiLimitsSchema = z.object(
  Object.fromEntries(AI_USAGE_KINDS.map((k) => [k, z.number().int().min(0).max(1000).nullable()])) as Record<AiUsageKind, z.ZodNullable<z.ZodNumber>>,
);
export type AdminAiLimitsInput = z.infer<typeof adminAiLimitsSchema>;

// ───── Расчёты (чистые функции, проверяются тестами) ─────

export interface DayActivity {
  userId: string;
  date: string;
}

/**
 * Удержание: доля пользователей, вернувшихся через N дней после первого дня.
 * Учитываются только когорты, у которых N-й день уже наступил.
 */
export function retention(firstDays: Map<string, string>, activity: DayActivity[], offsets: readonly number[], today: string): Record<number, { eligible: number; returned: number; rate: number | null }> {
  const active = new Set(activity.map((a) => `${a.userId}|${a.date}`));
  const out: Record<number, { eligible: number; returned: number; rate: number | null }> = {};
  for (const n of offsets) {
    let eligible = 0;
    let returned = 0;
    for (const [userId, first] of firstDays) {
      const target = addDays(first, n);
      if (target > today) continue;
      eligible++;
      if (active.has(`${userId}|${target}`)) returned++;
    }
    out[n] = { eligible, returned, rate: eligible ? Math.round((returned / eligible) * 1000) / 10 : null };
  }
  return out;
}

/** Ряд по дням без пропусков (пустые дни — нули). */
export function fillDays<T extends { date: string }>(rows: T[], from: string, to: string, empty: (date: string) => T): T[] {
  const by = new Map(rows.map((r) => [r.date, r]));
  return dateRange(from, to).map((d) => by.get(d) ?? empty(d));
}

/** Сколько уникальных пользователей активно в окне [to-days+1, to]. */
export function activeInWindow(activity: DayActivity[], to: string, days: number): number {
  const from = addDays(to, -(days - 1));
  return new Set(activity.filter((a) => a.date >= from && a.date <= to).map((a) => a.userId)).size;
}

// ───── Ответы API ─────

export interface AdminDayPoint {
  date: string;
  activeUsers: number;
  newUsers: number;
  sessions: number;
  activeMinutes: number;
}

export interface AdminOverviewDto {
  from: string;
  to: string;
  totals: {
    users: number;
    newUsers: number;
    onboarded: number;
    blocked: number;
    dau: number;
    wau: number;
    mau: number;
    sessions: number;
    activeMinutes: number;
    /** Среднее активное время сессии, секунды. */
    avgSessionSec: number | null;
    /** Среднее время в приложении за день на активного пользователя, минуты. */
    avgMinutesPerActiveDay: number | null;
  };
  days: AdminDayPoint[];
  screens: { screen: string; views: number; minutes: number }[];
  platforms: { platform: string; sessions: number }[];
  features: { key: string; count: number }[];
  ai: { kind: AiUsageKind; requests: number; inputTokens: number; outputTokens: number }[];
  retention: Record<"d1" | "d7" | "d30", { eligible: number; returned: number; rate: number | null }>;
}

export interface AdminUserRow {
  id: string;
  name: string;
  username: string | null;
  telegramId: string | null;
  language: string | null;
  createdAt: string;
  lastSeenAt: string | null;
  onboarded: boolean;
  isDemo: boolean;
  isAdmin: boolean;
  blocked: boolean;
  sessions: number;
  activeMinutes: number;
  activeDays: number;
}

export interface AdminUsersDto {
  items: AdminUserRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AdminUserDetailDto {
  user: AdminUserRow & { blockedReason: string | null; timeZone: string; goal: string | null; plan: string; adminByEnv: boolean };
  days: { date: string; minutes: number; sessions: number }[];
  screens: { screen: string; views: number; minutes: number }[];
  features: { key: string; count: number }[];
  ai: { kind: AiUsageKind; requests: number }[];
  consents: { type: string; granted: boolean; at: string }[];
}

export interface AdminSettingsDto {
  aiLimits: Record<AiUsageKind, { effective: number; override: number | null; env: number }>;
}
