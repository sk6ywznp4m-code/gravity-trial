/**
 * Состав тела, тренды веса, серии активности, корректировки калорийности.
 * Расчётные показатели всегда помечены как расчётные.
 */
import type { GoalType, MeasurementSource } from "./enums.js";
import { addDays, daysBetween } from "./dates.js";

export interface BodyComposition {
  fatMassKg: number;
  leanMassKg: number;
  /** Это расчёт на основе введённого процента жира, а не измерение. */
  source: "calculated";
  basedOnBodyFatPct: number;
  basedOnBodyFatSource: MeasurementSource;
}

export function bodyComposition(
  weightKg: number,
  bodyFatPct: number,
  bodyFatSource: MeasurementSource,
): BodyComposition {
  if (bodyFatPct <= 0 || bodyFatPct >= 70) throw new RangeError(`bodyFatPct out of range: ${bodyFatPct}`);
  const fat = (weightKg * bodyFatPct) / 100;
  return {
    fatMassKg: Math.round(fat * 10) / 10,
    leanMassKg: Math.round((weightKg - fat) * 10) / 10,
    source: "calculated",
    basedOnBodyFatPct: bodyFatPct,
    basedOnBodyFatSource: bodyFatSource,
  };
}

export interface DatedValue {
  date: string; // YYYY-MM-DD (локальная дата пользователя)
  value: number;
}

/** Минимум измерений за 7 дней для расчёта среднего. */
export const MIN_POINTS_FOR_7D_AVG = 4;

/**
 * Среднее за 7 дней, заканчивающихся `endDate` включительно.
 * Если в один день несколько измерений — берётся их среднее.
 * Возвращает null, если измерений недостаточно.
 */
export function sevenDayAverage(points: readonly DatedValue[], endDate: string): number | null {
  const start = addDays(endDate, -6);
  const byDay = new Map<string, number[]>();
  for (const p of points) {
    if (p.date < start || p.date > endDate) continue;
    const arr = byDay.get(p.date) ?? [];
    arr.push(p.value);
    byDay.set(p.date, arr);
  }
  if (byDay.size < MIN_POINTS_FOR_7D_AVG) return null;
  const dayMeans = [...byDay.values()].map((a) => a.reduce((s, v) => s + v, 0) / a.length);
  const mean = dayMeans.reduce((s, v) => s + v, 0) / dayMeans.length;
  return Math.round(mean * 100) / 100;
}

/**
 * Текущая серия дней подряд с активностью (запись питания, тренировка, замер).
 * Если сегодня ещё ничего не сделано, серия не обнуляется — считаем от вчера.
 * Пропуски не «наказываются» потерей очков, серия просто начинается заново.
 */
export function currentStreak(activeDates: Iterable<string>, today: string): number {
  const set = new Set(activeDates);
  let cursor = set.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (set.has(cursor)) {
    streak++;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

export interface AdjustmentInput {
  goal: GoalType;
  currentTargetKcal: number;
  /** Взвешивания за последние 14–28 дней. */
  weights: readonly DatedValue[];
  /** Доля дней с записями питания за период 0..1. */
  loggingAdherence: number;
  today: string;
}

export interface AdjustmentSuggestion {
  status: "insufficient_data" | "on_track" | "suggest_change";
  weeklyChangePct: number | null;
  suggestedDeltaKcal: number;
  reason:
    | "not_enough_weigh_ins"
    | "low_logging_adherence"
    | "period_too_short"
    | "on_track"
    | "losing_too_fast"
    | "losing_too_slow"
    | "gaining_too_fast"
    | "gaining_too_slow";
}

/** Целевой темп изменения веса, % массы тела в неделю [min, max]. */
export const TARGET_WEEKLY_RATE: Record<GoalType, [number, number]> = {
  fat_loss: [-1.0, -0.4],
  recomposition: [-0.35, 0.1],
  muscle_gain: [0.1, 0.4],
  strength: [-0.1, 0.3],
  maintenance: [-0.2, 0.2],
  general_fitness: [-0.25, 0.25],
};

/**
 * Анализ динамики за 14–21+ день. Только предлагает изменение — применяет его пользователь.
 * Шаг корректировки ограничен ±150 ккал за раз.
 */
export function suggestCalorieAdjustment(input: AdjustmentInput): AdjustmentSuggestion {
  const pts = [...input.weights].sort((a, b) => a.date.localeCompare(b.date));
  if (pts.length < 6) {
    return { status: "insufficient_data", weeklyChangePct: null, suggestedDeltaKcal: 0, reason: "not_enough_weigh_ins" };
  }
  const span = daysBetween(pts[0]!.date, pts[pts.length - 1]!.date);
  if (span < 14) {
    return { status: "insufficient_data", weeklyChangePct: null, suggestedDeltaKcal: 0, reason: "period_too_short" };
  }
  if (input.loggingAdherence < 0.6) {
    return { status: "insufficient_data", weeklyChangePct: null, suggestedDeltaKcal: 0, reason: "low_logging_adherence" };
  }
  // Линейная регрессия: наклон кг/день.
  const xs = pts.map((p) => daysBetween(pts[0]!.date, p.date));
  const ys = pts.map((p) => p.value);
  const n = xs.length;
  const mx = xs.reduce((s, v) => s + v, 0) / n;
  const my = ys.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i]! - mx) * (ys[i]! - my);
    den += (xs[i]! - mx) ** 2;
  }
  const slopePerDay = den === 0 ? 0 : num / den;
  const weeklyChangePct = Math.round(((slopePerDay * 7) / my) * 100 * 100) / 100;
  const [min, max] = TARGET_WEEKLY_RATE[input.goal];

  if (weeklyChangePct >= min && weeklyChangePct <= max) {
    return { status: "on_track", weeklyChangePct, suggestedDeltaKcal: 0, reason: "on_track" };
  }
  // ~7700 ккал на кг массы тела — грубая оценка, поэтому шаг ограничен.
  const target = weeklyChangePct < min ? min : max;
  const kgPerWeekGap = ((target - weeklyChangePct) / 100) * my;
  const raw = (kgPerWeekGap * 7700) / 7;
  const delta = Math.round(Math.max(-150, Math.min(150, raw)) / 10) * 10;
  let reason: AdjustmentSuggestion["reason"];
  if (weeklyChangePct < min) reason = weeklyChangePct < 0 ? "losing_too_fast" : "gaining_too_slow";
  else reason = weeklyChangePct > 0 ? "gaining_too_fast" : "losing_too_slow";
  return { status: "suggest_change", weeklyChangePct, suggestedDeltaKcal: delta, reason };
}

/**
 * Игровой прогресс по пути к цели. Это НЕ физиологический показатель:
 * он отражает регулярность полезных действий, а не сожжённый жир.
 */
export function journeyLevel(xp: number): { level: number; levelXp: number; nextLevelXp: number; progress: number } {
  let level = 1;
  let need = 100;
  let rest = Math.max(0, Math.floor(xp));
  while (rest >= need) {
    rest -= need;
    level++;
    need = Math.round(need * 1.25);
  }
  return { level, levelXp: rest, nextLevelXp: need, progress: rest / need };
}

/** Начисление XP за полезные привычки. Не зависит от величины дефицита калорий. */
export const XP_RULES = {
  mealLogged: 5, // за запись приёма пищи (максимум 5 записей в день учитываются)
  maxMealXpPerDay: 25,
  measurement: 15,
  workoutCompleted: 50,
  onboardingCompleted: 50,
} as const;
