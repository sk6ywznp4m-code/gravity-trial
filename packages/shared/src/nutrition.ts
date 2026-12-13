/**
 * Расчёт энергетических потребностей и БЖУ.
 *
 * Все вычисления — детерминированный код. Языковая модель здесь не участвует.
 *
 * Ключевые решения (см. ARCHITECTURE.md → «Расчёт калорий»):
 *  1. BMR — формула Миффлина — Сан Жеора.
 *  2. Повседневная активность (работа + шаги) оценивается ОДНИМ коэффициентом:
 *     берётся максимум из оценки по шагам и оценки по характеру работы, а не сумма —
 *     шаги на работе уже входят в дневные шаги, поэтому их нельзя учитывать дважды.
 *  3. Тренировки добавляются отдельным слагаемым в ккал (по MET нетто, т.е. сверх покоя),
 *     и шаги в этом слагаемом НЕ учитываются.
 *  4. Целевая калорийность имеет «безопасный пол» — не ниже BMR и не ниже 1500/1200 ккал.
 */
import type { FitnessLevel, GoalType, HealthFlag, JobActivity, Sex } from "./enums.js";

export const KCAL_PER_GRAM = { protein: 4, carbs: 4, fat: 9 } as const;

export interface BmrInput {
  sex: Sex;
  weightKg: number;
  heightCm: number;
  ageYears: number;
}

function assertRange(name: string, value: number, min: number, max: number): void {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new RangeError(`${name} out of range: ${value} (expected ${min}..${max})`);
  }
}

/** Миффлин — Сан Жеор. Вес в кг, рост в см, возраст в годах. */
export function calculateBmr({ sex, weightKg, heightCm, ageYears }: BmrInput): number {
  assertRange("weightKg", weightKg, 30, 350);
  assertRange("heightCm", heightCm, 120, 250);
  assertRange("ageYears", ageYears, 18, 100);
  const base = 10 * weightKg + 6.25 * heightCm - 5 * ageYears;
  return sex === "male" ? base + 5 : base - 161;
}

/** Коэффициент повседневной активности по среднему числу шагов в день. */
export function activityFactorFromSteps(steps: number): number {
  if (steps < 5000) return 1.2;
  if (steps < 7500) return 1.3;
  if (steps < 10000) return 1.4;
  if (steps < 12500) return 1.5;
  return 1.6;
}

/** Коэффициент повседневной активности по характеру работы. */
export const JOB_ACTIVITY_FACTOR: Record<JobActivity, number> = {
  sedentary: 1.2,
  mixed: 1.3,
  standing: 1.4,
  physical: 1.55,
};

/**
 * Единый коэффициент повседневной активности (NEAT).
 * Берётся максимум, а не сумма: шаги и работа описывают одну и ту же активность.
 */
export function dailyActivityFactor(job: JobActivity, avgSteps?: number | null): number {
  const jobFactor = JOB_ACTIVITY_FACTOR[job];
  if (avgSteps == null || !Number.isFinite(avgSteps) || avgSteps < 0) return jobFactor;
  return Math.max(jobFactor, activityFactorFromSteps(avgSteps));
}

/** MET нетто для силовой тренировки умеренной интенсивности (≈5 MET брутто − 1 MET покоя). */
export const RESISTANCE_TRAINING_NET_MET = 4;

/** Среднесуточный расход на тренировки, ккал/день. 1 MET ≈ 1 ккал/кг/ч. */
export function trainingKcalPerDay(
  weightKg: number,
  sessionsPerWeek: number,
  minutesPerSession: number,
  netMet: number = RESISTANCE_TRAINING_NET_MET,
): number {
  if (sessionsPerWeek <= 0 || minutesPerSession <= 0) return 0;
  const sessions = Math.min(sessionsPerWeek, 14);
  const minutes = Math.min(minutesPerSession, 180);
  return (netMet * weightKg * (minutes / 60) * sessions) / 7;
}

export interface TdeeInput extends BmrInput {
  jobActivity: JobActivity;
  avgSteps?: number | null;
  trainingSessionsPerWeek: number;
  trainingMinutesPerSession: number;
}

export interface TdeeBreakdown {
  bmr: number;
  activityFactor: number;
  /** BMR × коэффициент повседневной активности. */
  dailyActivityKcal: number;
  /** Среднесуточный вклад тренировок. */
  trainingKcal: number;
  tdee: number;
}

/** Максимальный итоговый PAL — защита от завышения при экстремальных вводах. */
export const MAX_PAL = 2.2;

export function calculateTdee(input: TdeeInput): TdeeBreakdown {
  const bmr = calculateBmr(input);
  const activityFactor = dailyActivityFactor(input.jobActivity, input.avgSteps);
  const dailyActivityKcal = bmr * activityFactor;
  const trainingKcal = trainingKcalPerDay(
    input.weightKg,
    input.trainingSessionsPerWeek,
    input.trainingMinutesPerSession,
  );
  const tdee = Math.min(dailyActivityKcal + trainingKcal, bmr * MAX_PAL);
  return { bmr, activityFactor, dailyActivityKcal, trainingKcal, tdee };
}

/** Корректировка калорийности под цель: доля от TDEE и рамки в ккал. */
export interface GoalStrategy {
  /** Положительное — профицит, отрицательное — дефицит. */
  fraction: number;
  minAdjust: number;
  maxAdjust: number;
  /** Белок, г на кг «референсного» веса. */
  proteinPerKg: number;
}

export const GOAL_STRATEGIES: Record<GoalType, GoalStrategy> = {
  // Умеренный профицит ~10 %, но не более +400 ккал.
  muscle_gain: { fraction: 0.1, minAdjust: 200, maxAdjust: 400, proteinPerKg: 1.8 },
  // Умеренный дефицит ~18 %, в пределах 300–700 ккал.
  fat_loss: { fraction: -0.18, minAdjust: -700, maxAdjust: -300, proteinPerKg: 2.0 },
  // Поддержание или небольшой дефицит ~5 %, не более 250 ккал.
  recomposition: { fraction: -0.05, minAdjust: -250, maxAdjust: 0, proteinPerKg: 2.0 },
  maintenance: { fraction: 0, minAdjust: 0, maxAdjust: 0, proteinPerKg: 1.6 },
  // Сила — небольшой профицит ~5 %.
  strength: { fraction: 0.05, minAdjust: 0, maxAdjust: 250, proteinPerKg: 1.8 },
  general_fitness: { fraction: 0, minAdjust: 0, maxAdjust: 0, proteinPerKg: 1.6 },
};

export const MIN_KCAL_BY_SEX: Record<Sex, number> = { male: 1500, female: 1200 };

/** Жиры: г/кг референсного веса и минимальная доля калорийности. */
export const FAT_PER_KG = 0.8;
export const FAT_MIN_PER_KG = 0.6;
export const FAT_MIN_SHARE = 0.25;
/** Минимум углеводов, ниже которого сначала уменьшаются жиры (до FAT_MIN_PER_KG). */
export const CARBS_SOFT_MIN_G = 100;

/** Белок при заболеваниях почек — консервативно, с обязательной рекомендацией врача. */
export const KIDNEY_PROTEIN_PER_KG = 0.8;

export function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), max);
}

export function roundTo(value: number, step: number): number {
  return Math.round(value / step) * step;
}

/**
 * Референсный вес для расчёта белка и жиров.
 * При ИМТ > 30 используется вес, соответствующий ИМТ 27,
 * чтобы не завышать белок для людей с большим запасом жировой массы.
 */
export function referenceWeightKg(weightKg: number, heightCm: number): number {
  const h = heightCm / 100;
  const bmi = weightKg / (h * h);
  if (bmi <= 30) return weightKg;
  return 27 * h * h;
}

export interface MacroTargets {
  kcal: number;
  proteinG: number;
  fatG: number;
  carbsG: number;
}

export interface NutritionPlanInput extends TdeeInput {
  goal: GoalType;
  healthFlags?: readonly HealthFlag[];
  fitnessLevel?: FitnessLevel;
}

export interface NutritionPlan extends MacroTargets {
  breakdown: TdeeBreakdown;
  goalAdjustmentKcal: number;
  referenceWeightKg: number;
  /** Сработал безопасный нижний порог калорийности. */
  floorApplied: boolean;
  /** Пользователю нужно обсудить питание со специалистом — лечебных диет не генерируем. */
  requiresMedicalReview: boolean;
  warnings: NutritionWarning[];
  formulaVersion: string;
}

export type NutritionWarning =
  | "kidney_protein_limited"
  | "medical_review_recommended"
  | "calorie_floor_applied"
  | "pregnancy_not_supported"
  | "eating_disorder_caution";

export const FORMULA_VERSION = "msj-2025.1";

const MEDICAL_REVIEW_FLAGS: readonly HealthFlag[] = [
  "kidney_condition",
  "diabetes",
  "heart_condition",
  "pregnancy",
  "eating_disorder_history",
];

/** Распределяет калории на БЖУ. Углеводы — остаток. */
export function distributeMacros(
  kcal: number,
  proteinG: number,
  refWeightKg: number,
): Omit<MacroTargets, "kcal"> {
  const proteinKcal = proteinG * KCAL_PER_GRAM.protein;
  let fatG = Math.max(FAT_PER_KG * refWeightKg, (FAT_MIN_SHARE * kcal) / KCAL_PER_GRAM.fat);
  let carbsG = (kcal - proteinKcal - fatG * KCAL_PER_GRAM.fat) / KCAL_PER_GRAM.carbs;

  if (carbsG < CARBS_SOFT_MIN_G) {
    const minFat = FAT_MIN_PER_KG * refWeightKg;
    const neededKcal = (CARBS_SOFT_MIN_G - carbsG) * KCAL_PER_GRAM.carbs;
    const fatReduction = Math.min(neededKcal / KCAL_PER_GRAM.fat, Math.max(0, fatG - minFat));
    fatG -= fatReduction;
    carbsG = (kcal - proteinKcal - fatG * KCAL_PER_GRAM.fat) / KCAL_PER_GRAM.carbs;
  }

  const p = Math.round(proteinG);
  const f = Math.round(fatG);
  // Углеводы пересчитываем от округлённых Б и Ж, чтобы сумма сходилась с kcal (±2 ккал).
  const c = Math.max(0, Math.round((kcal - p * KCAL_PER_GRAM.protein - f * KCAL_PER_GRAM.fat) / KCAL_PER_GRAM.carbs));
  return { proteinG: p, fatG: f, carbsG: c };
}

export function calculateNutritionPlan(input: NutritionPlanInput): NutritionPlan {
  const breakdown = calculateTdee(input);
  const strategy = GOAL_STRATEGIES[input.goal];
  const flags = input.healthFlags ?? [];
  const warnings: NutritionWarning[] = [];

  let adjust = clamp(breakdown.tdee * strategy.fraction, strategy.minAdjust, strategy.maxAdjust);

  // При беременности и РПП дефицит не применяем.
  if (flags.includes("pregnancy")) {
    warnings.push("pregnancy_not_supported");
    adjust = Math.max(0, adjust);
  }
  if (flags.includes("eating_disorder_history")) {
    warnings.push("eating_disorder_caution");
    adjust = Math.max(0, adjust);
  }

  let kcal = roundTo(breakdown.tdee + adjust, 10);
  const floor = Math.max(breakdown.bmr, MIN_KCAL_BY_SEX[input.sex]);
  let floorApplied = false;
  if (kcal < floor) {
    kcal = roundTo(Math.ceil(floor / 10) * 10, 10);
    floorApplied = true;
    warnings.push("calorie_floor_applied");
  }

  const refWeight = referenceWeightKg(input.weightKg, input.heightCm);
  let proteinPerKg = strategy.proteinPerKg;
  if (flags.includes("kidney_condition")) {
    proteinPerKg = KIDNEY_PROTEIN_PER_KG;
    warnings.push("kidney_protein_limited");
  }

  const requiresMedicalReview = flags.some((f) => MEDICAL_REVIEW_FLAGS.includes(f));
  if (requiresMedicalReview) warnings.push("medical_review_recommended");

  const macros = distributeMacros(kcal, proteinPerKg * refWeight, refWeight);

  return {
    kcal,
    ...macros,
    breakdown,
    goalAdjustmentKcal: kcal - roundTo(breakdown.tdee, 10),
    referenceWeightKg: Math.round(refWeight * 10) / 10,
    floorApplied,
    requiresMedicalReview,
    warnings,
    formulaVersion: FORMULA_VERSION,
  };
}

/** Калорийность, рассчитанная из БЖУ. */
export function kcalFromMacros(m: { proteinG: number; fatG: number; carbsG: number }): number {
  return m.proteinG * KCAL_PER_GRAM.protein + m.carbsG * KCAL_PER_GRAM.carbs + m.fatG * KCAL_PER_GRAM.fat;
}

export interface ManualTargetCheck {
  ok: boolean;
  /** Расхождение между указанной калорийностью и калорийностью из БЖУ, ккал. */
  macroKcalDiff: number;
  issues: ("below_floor" | "macro_mismatch" | "protein_too_low")[];
}

/**
 * Проверка ручной нормы. Пользователь вправе задать свою норму,
 * но мы предупреждаем о слишком низкой калорийности и рассогласовании с БЖУ.
 */
export function checkManualTargets(
  t: MacroTargets,
  ctx: { sex: Sex; bmr: number; weightKg: number },
): ManualTargetCheck {
  const issues: ManualTargetCheck["issues"] = [];
  const macroKcalDiff = Math.round(kcalFromMacros(t) - t.kcal);
  if (t.kcal < Math.max(MIN_KCAL_BY_SEX[ctx.sex], ctx.bmr * 0.9)) issues.push("below_floor");
  if (Math.abs(macroKcalDiff) > Math.max(50, t.kcal * 0.05)) issues.push("macro_mismatch");
  if (t.proteinG < 0.8 * ctx.weightKg) issues.push("protein_too_low");
  return { ok: issues.length === 0, macroKcalDiff, issues };
}
