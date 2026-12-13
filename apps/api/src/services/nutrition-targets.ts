import {
  calculateNutritionPlan,
  checkManualTargets,
  calculateBmr,
  type HealthFlag,
  type ManualTargetsInput,
  type NutritionTargetDto,
  type NutritionWarning,
} from "@form/shared";
import type { Db, Prisma } from "../db.js";
import { AppError } from "../lib/errors.js";
import { fromDbDate, toDbDate } from "./time.js";
import { hasConsent } from "./users.js";

type Tx = Db | Prisma.TransactionClient;

type TargetRow = Prisma.NutritionTargetGetPayload<object>;

export function targetToDto(t: TargetRow): NutritionTargetDto {
  return {
    id: t.id,
    kcal: t.kcal,
    proteinG: t.proteinG,
    fatG: t.fatG,
    carbsG: t.carbsG,
    waterMl: t.waterMl,
    isManual: t.isManual,
    bmr: t.bmr,
    tdee: t.tdee,
    activityFactor: t.activityFactor,
    trainingKcal: t.trainingKcal,
    goalAdjustmentKcal: t.goalAdjustmentKcal,
    formulaVersion: t.formulaVersion,
    warnings: t.warnings as NutritionWarning[],
    requiresMedicalReview: t.requiresMedicalReview,
    effectiveFrom: fromDbDate(t.effectiveFrom),
  };
}

/** Норма, действующая на дату (последняя версия с effectiveFrom ≤ date). */
export async function getTargetForDate(db: Tx, userId: string, date: string): Promise<TargetRow | null> {
  return db.nutritionTarget.findFirst({
    where: { userId, effectiveFrom: { lte: toDbDate(date) } },
    orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
  });
}

export function currentAge(ageYears: number, recordedAt: Date, now = new Date()): number {
  const years = (now.getTime() - recordedAt.getTime()) / (365.2425 * 86_400_000);
  return ageYears + Math.floor(years);
}

/** Собирает входные данные для расчёта. Медицинские флаги учитываются только при согласии. */
export async function buildPlanInput(db: Tx, userId: string) {
  // Последовательно: функция вызывается и внутри транзакции, где параллельные запросы недопустимы.
  const profile = await db.userProfile.findUnique({ where: { userId } });
  const goal = await db.userGoal.findFirst({ where: { userId, isActive: true }, orderBy: { startedAt: "desc" } });
  const health = await db.healthConstraint.findUnique({ where: { userId } });
  const weight = await db.bodyMeasurement.findFirst({
    where: { userId, weightKg: { not: null } },
    orderBy: [{ localDate: "desc" }, { measuredAt: "desc" }],
  });
  if (!profile || !goal || weight?.weightKg == null) {
    throw new AppError(409, "profile_incomplete", "Заполните анкету: пол, возраст, рост, вес и цель");
  }
  const healthAllowed = await hasConsent(db, userId, "health_data");
  return {
    sex: profile.sex,
    ageYears: currentAge(profile.ageYears, profile.ageRecordedAt),
    heightCm: profile.heightCm,
    weightKg: weight.weightKg,
    jobActivity: profile.jobActivity,
    avgSteps: profile.avgSteps,
    trainingSessionsPerWeek: profile.trainingDaysPerWeek,
    trainingMinutesPerSession: profile.sessionMinutes,
    goal: goal.type,
    fitnessLevel: profile.fitnessLevel,
    healthFlags: (healthAllowed ? (health?.flags ?? []) : []) as HealthFlag[],
  };
}

export async function recalculateTargets(tx: Tx, userId: string, effectiveFrom: string) {
  const input = await buildPlanInput(tx, userId);
  const plan = calculateNutritionPlan(input);
  return tx.nutritionTarget.create({
    data: {
      userId,
      kcal: plan.kcal,
      proteinG: plan.proteinG,
      fatG: plan.fatG,
      carbsG: plan.carbsG,
      waterMl: Math.round((input.weightKg * 30) / 50) * 50, // ориентир 30 мл/кг
      isManual: false,
      bmr: Math.round(plan.breakdown.bmr),
      tdee: Math.round(plan.breakdown.tdee),
      activityFactor: plan.breakdown.activityFactor,
      trainingKcal: Math.round(plan.breakdown.trainingKcal),
      goalAdjustmentKcal: plan.goalAdjustmentKcal,
      formulaVersion: plan.formulaVersion,
      warnings: plan.warnings,
      requiresMedicalReview: plan.requiresMedicalReview,
      effectiveFrom: toDbDate(effectiveFrom),
    },
  });
}

export async function setManualTargets(db: Db, userId: string, input: ManualTargetsInput, effectiveFrom: string) {
  const planInput = await buildPlanInput(db, userId).catch(() => null);
  const check = planInput
    ? checkManualTargets(input, { sex: planInput.sex, bmr: calculateBmr(planInput), weightKg: planInput.weightKg })
    : { ok: true, macroKcalDiff: 0, issues: [] };
  const target = await db.nutritionTarget.create({
    data: {
      userId,
      kcal: input.kcal,
      proteinG: input.proteinG,
      fatG: input.fatG,
      carbsG: input.carbsG,
      waterMl: input.waterMl ?? null,
      isManual: true,
      effectiveFrom: toDbDate(effectiveFrom),
    },
  });
  return { target, check };
}

/** Предварительный расчёт без сохранения (для экрана «как считается норма»). */
export async function previewPlan(db: Db, userId: string) {
  const input = await buildPlanInput(db, userId);
  return { input, plan: calculateNutritionPlan(input) };
}
