/**
 * Цели со сроком (неделя / месяц / полгода / год) и план на этот срок (этап 4б).
 *
 * Приложение ПРЕДЛАГАЕТ цель по плану пользователя (цель анкеты, уровень, программа, текущие веса
 * и рабочие веса), пользователь меняет значения в безопасных пределах и согласовывает её.
 * План — этапы с датами: ожидаемый вес, расчётный максимум и рабочие веса в ключевых упражнениях,
 * число тренировок. Всё считает код; ИИ не участвует.
 *
 * Безопасность: темп изменения веса — в пределах TARGET_WEEKLY_RATE (как в автокоррекции нормы),
 * вес не ниже ИМТ 18,5; при РПП в анамнезе или беременности целей по весу нет — только сила и регулярность.
 */
import { z } from "zod";
import { TARGET_WEEKLY_RATE } from "./body.js";
import { addDays, daysBetween } from "./dates.js";
import type { FitnessLevel, GoalType } from "./enums.js";

export const GOAL_HORIZONS = ["week", "month", "half_year", "year"] as const;
export type GoalHorizon = (typeof GOAL_HORIZONS)[number];

export const HORIZON_DAYS: Record<GoalHorizon, number> = { week: 7, month: 30, half_year: 182, year: 365 };
/** Сколько этапов в плане. */
const MILESTONES: Record<GoalHorizon, number> = { week: 7, month: 4, half_year: 6, year: 12 };

export const GOAL_PLAN_VERSION = "goals-2026.1";

/** Минимальный ИМТ для целевого веса. */
export const MIN_TARGET_BMI = 18.5;

/** Ожидаемый рост силы (расчётного максимума) в месяц на старте, по уровню. С течением времени замедляется. */
const MONTHLY_STRENGTH_GAIN: Record<FitnessLevel, number> = { beginner: 0.08, returning: 0.06, intermediate: 0.025, advanced: 0.012 };

/** Темп веса по умолчанию, % массы в неделю (внутри TARGET_WEEKLY_RATE). */
const DEFAULT_WEEKLY_RATE: Record<GoalType, number> = {
  fat_loss: -0.6,
  muscle_gain: 0.25,
  recomposition: -0.15,
  maintenance: 0,
  strength: 0.1,
  general_fitness: 0,
};

const r1 = (v: number) => Math.round(v * 10) / 10;
const r05 = (v: number) => Math.round(v * 2) / 2;

/** Убывающая отдача: «эффективные месяцы» тренировок. */
const strengthCurve = (months: number) => months / (1 + months / 6);

/** Рабочий вес на заданное число повторов по расчётному максимуму (обратная формула Эпли), с шагом снаряда вниз. */
export function workingWeightFor(e1rm: number, reps: number, incrementKg: number): number {
  const raw = e1rm / (1 + reps / 30);
  const step = incrementKg > 0 ? incrementKg : 0.5;
  return Math.max(0, Math.floor(raw / step + 1e-9) * step);
}

// ── Предложение цели ─────────────────────────────────────────────────────────

export interface LiftBaseline {
  exerciseId: string;
  /** Текущий расчётный максимум; null — ещё нет данных (нет выполненных подходов с весом). */
  e1rm: number | null;
  /** Повторы в программе (нижняя граница) — для пересчёта в рабочий вес. */
  reps: number;
  incrementKg: number;
}

export interface GoalPlanInput {
  goal: GoalType;
  fitnessLevel: FitnessLevel;
  horizon: GoalHorizon;
  startDate: string;
  weightKg: number | null;
  heightCm: number | null;
  workoutsPerWeek: number;
  lifts: readonly LiftBaseline[];
  /** РПП в анамнезе или беременность (только при согласии на данные о здоровье): без целей по весу. */
  noWeightTargets: boolean;
}

export interface GoalRange {
  value: number;
  min: number;
  max: number;
  step: number;
}

export type GoalNote = "no_weight_targets" | "no_weight_data" | "short_horizon_weight" | "lifts_need_history" | "no_program" | "bmi_floor";

export interface GoalProposal {
  horizon: GoalHorizon;
  startDate: string;
  endDate: string;
  weight: { current: number; target: GoalRange; weeklyRatePct: number } | null;
  workoutsPerWeek: GoalRange;
  lifts: {
    exerciseId: string;
    reps: number;
    incrementKg: number;
    currentE1rm: number | null;
    currentWorkingKg: number | null;
    target: GoalRange | null;
  }[];
  notes: GoalNote[];
}

export function goalEndDate(startDate: string, horizon: GoalHorizon): string {
  return addDays(startDate, HORIZON_DAYS[horizon]);
}

/** Множитель расчётного максимума к концу срока по умолчанию и максимально допустимый. */
function strengthFactors(level: FitnessLevel, goal: GoalType, days: number): { def: number; max: number } {
  const months = days / 30.4;
  // В дефиците калорий сила растёт медленнее — цель скромнее.
  const k = goal === "fat_loss" ? 0.5 : goal === "strength" ? 1.2 : 1;
  const gain = MONTHLY_STRENGTH_GAIN[level] * strengthCurve(months) * k;
  return { def: 1 + gain, max: 1 + gain * 1.6 + 0.02 };
}

export function proposeGoal(input: GoalPlanInput): GoalProposal {
  const days = HORIZON_DAYS[input.horizon];
  const weeks = days / 7;
  const notes: GoalNote[] = [];
  let weight: GoalProposal["weight"] = null;

  if (input.noWeightTargets) notes.push("no_weight_targets");
  else if (input.weightKg == null) notes.push("no_weight_data");
  else {
    const w = input.weightKg;
    const [minRate, maxRate] = TARGET_WEEKLY_RATE[input.goal];
    const at = (rate: number) => w * (1 + rate / 100) ** weeks;
    let min = at(minRate);
    let max = at(maxRate);
    let value = at(DEFAULT_WEEKLY_RATE[input.goal]);
    if (input.heightCm) {
      const floor = MIN_TARGET_BMI * (input.heightCm / 100) ** 2;
      // Ниже ИМТ 18,5 цель не опускается; если вес уже ниже — снижение не предлагается.
      const lowest = Math.min(w, floor);
      if (min < lowest) {
        min = lowest;
        notes.push("bmi_floor");
      }
      if (value < min) value = min;
      if (max < min) max = min;
    }
    weight = {
      current: r1(w),
      target: { value: r1(value), min: r1(min), max: r1(max), step: 0.1 },
      weeklyRatePct: DEFAULT_WEEKLY_RATE[input.goal],
    };
    if (input.horizon === "week" && Math.abs(value - w) < 1) notes.push("short_horizon_weight");
  }

  const f = strengthFactors(input.fitnessLevel, input.goal, days);
  if (!input.lifts.length) notes.push("no_program");
  else if (input.lifts.some((l) => l.e1rm == null)) notes.push("lifts_need_history");

  return {
    horizon: input.horizon,
    startDate: input.startDate,
    endDate: goalEndDate(input.startDate, input.horizon),
    weight,
    workoutsPerWeek: { value: Math.min(7, Math.max(1, input.workoutsPerWeek || 3)), min: 1, max: 7, step: 1 },
    lifts: input.lifts.map((l) => ({
      exerciseId: l.exerciseId,
      reps: l.reps,
      incrementKg: l.incrementKg,
      currentE1rm: l.e1rm,
      currentWorkingKg: l.e1rm == null ? null : workingWeightFor(l.e1rm, l.reps, l.incrementKg),
      target:
        l.e1rm == null
          ? null
          : { value: r05(l.e1rm * f.def), min: r05(l.e1rm), max: r05(l.e1rm * f.max), step: 0.5 },
    })),
    notes,
  };
}

/**
 * Шаг цели по силе «по рабочему весу»: следующий/предыдущий рабочий вес (с шагом снаряда) → расчётный максимум.
 * null — дальше нельзя (выход за безопасные пределы). Используется в интерфейсе выбора цели.
 */
export function stepLiftTarget(e1rm: number, range: GoalRange, reps: number, incrementKg: number, dir: 1 | -1): number | null {
  const inc = incrementKg > 0 ? incrementKg : 0.5;
  const w = workingWeightFor(e1rm, reps, inc);
  if (dir < 0 && w <= workingWeightFor(range.min, reps, inc)) return null;
  const next = w + dir * inc;
  // Округляем вверх до 0,5 кг, чтобы рабочий вес из максимума получался ровно `next`.
  const e = Math.ceil(next * (1 + reps / 30) * 2 - 1e-9) / 2;
  if (dir > 0) return e > range.max + 0.25 ? null : Math.max(e, range.min);
  return Math.max(e, range.min);
}

// ── Выбор пользователя и проверка ────────────────────────────────────────────

export const goalProposalRequestSchema = z.object({ horizon: z.enum(GOAL_HORIZONS) });
export type GoalProposalRequest = z.infer<typeof goalProposalRequestSchema>;

export const goalCreateSchema = z.object({
  horizon: z.enum(GOAL_HORIZONS),
  targetWeightKg: z.number().min(30).max(300).nullable(),
  workoutsPerWeek: z.number().int().min(1).max(7),
  lifts: z
    .array(z.object({ exerciseId: z.string().min(1).max(60), targetE1rm: z.number().positive().max(600) }))
    .max(4),
});
export type GoalCreateInput = z.infer<typeof goalCreateSchema>;

export type GoalChoiceError = "weight_out_of_range" | "weight_not_allowed" | "lift_out_of_range" | "unknown_lift";

/** Проверка выбора пользователя против свежего предложения: всё в безопасных пределах. */
export function validateGoalChoice(p: GoalProposal, c: GoalCreateInput): GoalChoiceError | null {
  if (c.targetWeightKg != null) {
    if (!p.weight) return "weight_not_allowed";
    if (c.targetWeightKg < p.weight.target.min - 0.05 || c.targetWeightKg > p.weight.target.max + 0.05) return "weight_out_of_range";
  }
  for (const l of c.lifts) {
    const base = p.lifts.find((x) => x.exerciseId === l.exerciseId);
    if (!base) return "unknown_lift";
    if (!base.target) return "lift_out_of_range";
    if (l.targetE1rm < base.target.min - 0.25 || l.targetE1rm > base.target.max + 0.25) return "lift_out_of_range";
  }
  return null;
}

// ── План по этапам ───────────────────────────────────────────────────────────

export interface GoalLiftSpec {
  exerciseId: string;
  reps: number;
  incrementKg: number;
  startE1rm: number;
  targetE1rm: number;
}

export interface GoalSpec {
  horizon: GoalHorizon;
  startDate: string;
  endDate: string;
  startWeightKg: number | null;
  targetWeightKg: number | null;
  workoutsPerWeek: number;
  lifts: readonly GoalLiftSpec[];
}

export interface GoalMilestonePlan {
  index: number;
  date: string;
  weightKg: number | null;
  workouts: number;
  lifts: { exerciseId: string; e1rm: number; workingKg: number }[];
}

/** Доля пути (0…1) по времени t (дни от старта) для веса и силы. */
function planFractions(spec: Pick<GoalSpec, "startDate" | "endDate">, t: number) {
  const total = Math.max(1, daysBetween(spec.startDate, spec.endDate));
  const x = Math.min(Math.max(t / total, 0), 1);
  const sTotal = strengthCurve(total / 30.4);
  return { time: x, strength: sTotal > 0 ? strengthCurve((x * total) / 30.4) / sTotal : x };
}

export function plannedAt(spec: GoalSpec, date: string): Omit<GoalMilestonePlan, "index" | "date"> {
  const t = daysBetween(spec.startDate, date);
  const f = planFractions(spec, t);
  let weightKg: number | null = null;
  if (spec.startWeightKg != null && spec.targetWeightKg != null) {
    // Экспоненциально — одинаковый % в неделю.
    weightKg = r1(spec.startWeightKg * (spec.targetWeightKg / spec.startWeightKg) ** f.time);
  }
  const workouts = Math.round((spec.workoutsPerWeek * Math.min(Math.max(t, 0), daysBetween(spec.startDate, spec.endDate))) / 7);
  return {
    weightKg,
    workouts,
    lifts: spec.lifts.map((l) => {
      const e1rm = r05(l.startE1rm + (l.targetE1rm - l.startE1rm) * f.strength);
      return { exerciseId: l.exerciseId, e1rm, workingKg: workingWeightFor(e1rm, l.reps, l.incrementKg) };
    }),
  };
}

export function buildGoalPlan(spec: GoalSpec): GoalMilestonePlan[] {
  const n = MILESTONES[spec.horizon];
  const total = daysBetween(spec.startDate, spec.endDate);
  return Array.from({ length: n }, (_, i) => {
    const date = addDays(spec.startDate, Math.round((total * (i + 1)) / n));
    return { index: i, date, ...plannedAt(spec, date) };
  });
}

export function workoutsTarget(spec: Pick<GoalSpec, "startDate" | "endDate" | "workoutsPerWeek">): number {
  return Math.max(1, Math.round((spec.workoutsPerWeek * daysBetween(spec.startDate, spec.endDate)) / 7));
}

// ── Прогресс ─────────────────────────────────────────────────────────────────

export interface GoalActuals {
  /** Текущий вес (среднее за 7 дней или последний замер). */
  weightKg: number | null;
  workouts: number;
  /** Лучший расчётный максимум за период цели по упражнениям. */
  lifts: Record<string, number | null>;
}

export interface GoalProgress {
  /** 0…1 — общий прогресс (среднее по компонентам). */
  overall: number;
  weight: number | null;
  workouts: number;
  lifts: Record<string, number | null>;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Изменение веса меньше этого порога считается «удержанием» и в общий прогресс не входит. */
const WEIGHT_HOLD_KG = 0.5;

export function goalProgress(spec: GoalSpec, a: GoalActuals): GoalProgress {
  const parts: number[] = [];
  let weight: number | null = null;
  if (spec.startWeightKg != null && spec.targetWeightKg != null && a.weightKg != null && Math.abs(spec.targetWeightKg - spec.startWeightKg) >= WEIGHT_HOLD_KG) {
    weight = clamp01((a.weightKg - spec.startWeightKg) / (spec.targetWeightKg - spec.startWeightKg));
    parts.push(weight);
  }
  const workouts = clamp01(a.workouts / workoutsTarget(spec));
  parts.push(workouts);
  const lifts: Record<string, number | null> = {};
  for (const l of spec.lifts) {
    const cur = a.lifts[l.exerciseId];
    if (cur == null || l.targetE1rm <= l.startE1rm) {
      lifts[l.exerciseId] = cur == null ? null : cur >= l.targetE1rm ? 1 : null;
      if (lifts[l.exerciseId] != null) parts.push(lifts[l.exerciseId]!);
      continue;
    }
    lifts[l.exerciseId] = clamp01((cur - l.startE1rm) / (l.targetE1rm - l.startE1rm));
    parts.push(lifts[l.exerciseId]!);
  }
  const overall = parts.length ? parts.reduce((s, v) => s + v, 0) / parts.length : 0;
  return { overall: Math.round(overall * 1000) / 1000, weight, workouts, lifts };
}

/** Плановый общий прогресс на дату — та же формула по плановым значениям. */
export function plannedProgress(spec: GoalSpec, date: string): number {
  const p = plannedAt(spec, date);
  return goalProgress(spec, {
    weightKg: p.weightKg,
    workouts: p.workouts,
    lifts: Object.fromEntries(p.lifts.map((l) => [l.exerciseId, l.e1rm])),
  }).overall;
}

export type GoalPace = "ahead" | "on_track" | "behind";

export function goalPace(actual: number, planned: number): GoalPace {
  if (actual >= planned + 0.08) return "ahead";
  if (actual < planned - 0.12) return "behind";
  return "on_track";
}

// ── Краткосрочные цели ───────────────────────────────────────────────────────

export type ShortGoalId = "log_food" | "protein" | "workout" | "weekly_workouts" | "weigh_in" | "protein_days";

export interface ShortGoal {
  id: ShortGoalId;
  period: "day" | "week";
  done: boolean;
  value: number;
  target: number;
}

export interface ShortGoalInput {
  isTrainingDay: boolean;
  workoutDoneToday: boolean;
  mealsToday: number;
  proteinTodayG: number;
  proteinTargetG: number | null;
  workoutsThisWeek: number;
  workoutsPlannedThisWeek: number;
  weighInsThisWeek: number;
  proteinDaysThisWeek: number;
  /** Цели по еде (нет при РПП в анамнезе). */
  foodGoals: boolean;
  /** Взвешивание (нет при РПП в анамнезе / беременности). */
  weightGoals: boolean;
}

/** Белок «добран», если съедено не меньше 90 % нормы. */
export const PROTEIN_DAY_SHARE = 0.9;
export const PROTEIN_DAYS_PER_WEEK = 5;
export const MEALS_PER_DAY_GOAL = 3;

export function shortTermGoals(i: ShortGoalInput): { daily: ShortGoal[]; weekly: ShortGoal[] } {
  const daily: ShortGoal[] = [];
  const weekly: ShortGoal[] = [];
  if (i.isTrainingDay) daily.push({ id: "workout", period: "day", done: i.workoutDoneToday, value: i.workoutDoneToday ? 1 : 0, target: 1 });
  if (i.foodGoals) {
    daily.push({ id: "log_food", period: "day", done: i.mealsToday >= MEALS_PER_DAY_GOAL, value: Math.min(i.mealsToday, MEALS_PER_DAY_GOAL), target: MEALS_PER_DAY_GOAL });
    if (i.proteinTargetG) {
      const target = Math.round(i.proteinTargetG * PROTEIN_DAY_SHARE);
      daily.push({ id: "protein", period: "day", done: i.proteinTodayG >= target, value: Math.round(i.proteinTodayG), target });
    }
  }
  if (i.workoutsPlannedThisWeek > 0)
    weekly.push({ id: "weekly_workouts", period: "week", done: i.workoutsThisWeek >= i.workoutsPlannedThisWeek, value: i.workoutsThisWeek, target: i.workoutsPlannedThisWeek });
  if (i.weightGoals) weekly.push({ id: "weigh_in", period: "week", done: i.weighInsThisWeek >= 1, value: Math.min(i.weighInsThisWeek, 1), target: 1 });
  if (i.foodGoals && i.proteinTargetG)
    weekly.push({ id: "protein_days", period: "week", done: i.proteinDaysThisWeek >= PROTEIN_DAYS_PER_WEEK, value: i.proteinDaysThisWeek, target: PROTEIN_DAYS_PER_WEEK });
  return { daily, weekly };
}

// ── Награды ──────────────────────────────────────────────────────────────────

export const REWARD_KINDS = ["day", "week", "milestone", "goal"] as const;
export type RewardKind = (typeof REWARD_KINDS)[number];

/** XP за награды — игровой слой, на нормы не влияет. */
export const REWARD_XP: Record<RewardKind, number> = { day: 15, week: 60, milestone: 120, goal: 400 };

export const rewardClaimSchema = z.object({ kind: z.enum(REWARD_KINDS), key: z.string().min(1).max(80) });
export type RewardClaimInput = z.infer<typeof rewardClaimSchema>;

// ── DTO ──────────────────────────────────────────────────────────────────────

export type GoalStatus = "active" | "completed" | "expired" | "abandoned";

export interface GoalMilestoneDto extends GoalMilestonePlan {
  /** Этап уже наступил (дата прошла). */
  passed: boolean;
  /** Плановые значения достигнуты (на дату этапа или раньше). */
  reached: boolean;
  /** Факт на дату этапа (для наступивших) или на сегодня (для текущего). */
  actual: { weightKg: number | null; workouts: number; lifts: { exerciseId: string; e1rm: number | null }[] } | null;
}

export interface GoalDto {
  id: string;
  horizon: GoalHorizon;
  goalType: GoalType;
  status: GoalStatus;
  startDate: string;
  endDate: string;
  daysTotal: number;
  daysLeft: number;
  startWeightKg: number | null;
  targetWeightKg: number | null;
  currentWeightKg: number | null;
  workoutsPerWeek: number;
  workoutsTarget: number;
  workoutsDone: number;
  lifts: (GoalLiftSpec & { currentE1rm: number | null; currentWorkingKg: number | null; targetWorkingKg: number })[];
  progress: GoalProgress;
  plannedProgress: number;
  pace: GoalPace;
  milestones: GoalMilestoneDto[];
  createdAt: string;
}

export interface PendingReward {
  kind: RewardKind;
  key: string;
  xp: number;
  /** Для этапа — его номер (с 1), для цели — срок. */
  label?: string;
}

export interface GoalsResponse {
  active: GoalDto | null;
  /** Последняя завершённая/истёкшая цель — чтобы показать итог и предложить новую. */
  last: GoalDto | null;
  shortTerm: { daily: ShortGoal[]; weekly: ShortGoal[] };
  rewards: PendingReward[];
}

export interface GoalSummaryDto {
  id: string;
  horizon: GoalHorizon;
  progress: number;
  plannedProgress: number;
  pace: GoalPace;
  daysLeft: number;
  endDate: string;
  nextMilestone: { index: number; date: string; total: number } | null;
  milestonesReached: number;
  milestonesTotal: number;
}
