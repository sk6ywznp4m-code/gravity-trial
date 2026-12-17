import type { OnboardingInput, ProfileDto, ProfileUpdateInput } from "@form/shared";
import type { Db } from "../db.js";
import { AppError } from "../lib/errors.js";
import { recordActivity } from "./activity.js";
import { currentAge, getTargetForDate, recalculateTargets } from "./nutrition-targets.js";
import { toDbDate, todayFor } from "./time.js";
import { hasConsent } from "./users.js";

function hasHealthPayload(i: ProfileUpdateInput): boolean {
  return Boolean(
    (i.healthFlags && i.healthFlags.length > 0) || i.injuriesNotes || i.discomfortExercises,
  );
}

/**
 * Сохранение анкеты (первичное или повторное). Все изменения — одной транзакцией:
 * профиль, цель, ограничения, стартовые замеры, пересчёт нормы, XP.
 */
export async function saveProfile(db: Db, userId: string, input: ProfileUpdateInput, opts: { complete: boolean }) {
  const [user, existing] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: userId } }),
    db.userProfile.findUnique({ where: { userId } }),
  ]);

  const healthConsent = await hasConsent(db, userId, "health_data");
  if (hasHealthPayload(input) && !healthConsent) {
    throw new AppError(403, "consent_required", "Для сохранения медицинских ограничений нужно согласие на обработку данных о здоровье");
  }

  if (opts.complete) {
    for (const c of ["terms", "privacy", "age_confirmation"] as const) {
      if (!(await hasConsent(db, userId, c))) {
        throw new AppError(403, "consent_required", `Required consent missing: ${c}`);
      }
    }
  }

  const tz = input.timeZone ?? user.timeZone;
  const today = todayFor(tz);

  if (!existing && !opts.complete) throw new AppError(409, "profile_incomplete", "Сначала пройдите анкету");

  return db.$transaction(async (tx) => {
    if (input.timeZone && input.timeZone !== user.timeZone) {
      await tx.user.update({ where: { id: userId }, data: { timeZone: input.timeZone } });
    }

    const full = input as OnboardingInput; // при complete=true вход провалидирован onboardingSchema
    const profileData = {
      ...(input.displayName !== undefined && { displayName: input.displayName }),
      ...(input.ageYears !== undefined && { ageYears: input.ageYears, ageRecordedAt: new Date() }),
      ...(input.sex !== undefined && { sex: input.sex }),
      ...(input.heightCm !== undefined && { heightCm: input.heightCm }),
      ...(input.fitnessLevel !== undefined && { fitnessLevel: input.fitnessLevel }),
      ...(input.sportsBackground !== undefined && { sportsBackground: input.sportsBackground ?? null }),
      ...(input.trainingExperienceMonths !== undefined && { trainingExperienceMonths: input.trainingExperienceMonths ?? null }),
      ...(input.avgSteps !== undefined && { avgSteps: input.avgSteps ?? null }),
      ...(input.jobActivity !== undefined && { jobActivity: input.jobActivity }),
      ...(input.sleepHours !== undefined && { sleepHours: input.sleepHours ?? null }),
      ...(input.trainingDaysPerWeek !== undefined && { trainingDaysPerWeek: input.trainingDaysPerWeek }),
      ...(input.preferredDays !== undefined && { preferredDays: input.preferredDays }),
      ...(input.trainingTime !== undefined && { trainingTime: input.trainingTime }),
      ...(input.equipment !== undefined && { equipment: input.equipment }),
      ...(input.sessionMinutes !== undefined && { sessionMinutes: input.sessionMinutes }),
      ...(input.foodPreferences !== undefined && { foodPreferences: input.foodPreferences ?? null }),
      ...(input.allergies !== undefined && { allergies: input.allergies }),
      ...(input.intolerances !== undefined && { intolerances: input.intolerances }),
    };

    if (existing) {
      await tx.userProfile.update({
        where: { userId },
        data: { ...profileData, ...(opts.complete && !existing.onboardingCompletedAt && { onboardingCompletedAt: new Date() }) },
      });
    } else {
      await tx.userProfile.create({
        data: {
          userId,
          displayName: full.displayName,
          ageYears: full.ageYears,
          sex: full.sex,
          heightCm: full.heightCm,
          fitnessLevel: full.fitnessLevel,
          jobActivity: full.jobActivity,
          trainingDaysPerWeek: full.trainingDaysPerWeek,
          ...profileData,
          onboardingCompletedAt: new Date(),
        },
      });
    }

    // Данные о здоровье сохраняются только при действующем согласии.
    if (healthConsent && (input.healthFlags !== undefined || input.injuriesNotes !== undefined || input.discomfortExercises !== undefined)) {
      const data = {
        ...(input.healthFlags !== undefined && { flags: input.healthFlags }),
        ...(input.injuriesNotes !== undefined && { injuriesNotes: input.injuriesNotes ?? null }),
        ...(input.discomfortExercises !== undefined && { discomfortExercises: input.discomfortExercises ?? null }),
      };
      await tx.healthConstraint.upsert({ where: { userId }, create: { userId, ...data }, update: data });
    }

    // Цель: при смене типа старая закрывается, создаётся новая (история целей сохраняется).
    const activeGoal = await tx.userGoal.findFirst({ where: { userId, isActive: true }, orderBy: { startedAt: "desc" } });
    if (input.goal && (!activeGoal || activeGoal.type !== input.goal)) {
      if (activeGoal) await tx.userGoal.update({ where: { id: activeGoal.id }, data: { isActive: false, endedAt: new Date() } });
      await tx.userGoal.create({
        data: {
          userId,
          type: input.goal,
          targetWeightKg: input.targetWeightKg ?? null,
          targetBodyFatPct: input.targetBodyFatPct ?? null,
          startWeightKg: input.weightKg ?? null,
          startWaistCm: input.waistCm ?? null,
        },
      });
    } else if (activeGoal && (input.targetWeightKg !== undefined || input.targetBodyFatPct !== undefined)) {
      await tx.userGoal.update({
        where: { id: activeGoal.id },
        data: {
          ...(input.targetWeightKg !== undefined && { targetWeightKg: input.targetWeightKg ?? null }),
          ...(input.targetBodyFatPct !== undefined && { targetBodyFatPct: input.targetBodyFatPct ?? null }),
        },
      });
    }

    // Новые замеры из анкеты сохраняются как измерение сегодняшнего дня.
    const m = {
      weightKg: input.weightKg ?? null,
      waistCm: input.waistCm ?? null,
      chestCm: input.chestCm ?? null,
      armCm: input.armCm ?? null,
      hipsCm: input.hipsCm ?? null,
      bodyFatPct: input.bodyFatPct ?? null,
    };
    if (Object.values(m).some((v) => v != null)) {
      await tx.bodyMeasurement.create({
        data: { userId, localDate: toDbDate(today), ...m, bodyFatSource: m.bodyFatPct != null ? "self_reported" : null, note: "Анкета" },
      });
    }

    // Пересчёт нормы, если она не задана вручную (ручную норму не трогаем без подтверждения).
    const currentTarget = await getTargetForDate(tx, userId, today);
    let targetRecalculated = false;
    if (!currentTarget || !currentTarget.isManual) {
      await recalculateTargets(tx, userId, today);
      targetRecalculated = true;
    }

    if (opts.complete && !existing?.onboardingCompletedAt) await recordActivity(tx, userId, today, "onboarding");

    return { targetRecalculated, manualTargetKept: Boolean(currentTarget?.isManual) };
  });
}

export async function getProfile(db: Db, userId: string): Promise<ProfileDto> {
  const [user, profile, goal, health, lastWeight, lastWaist, lastFat, healthAllowed] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: userId } }),
    db.userProfile.findUnique({ where: { userId } }),
    db.userGoal.findFirst({ where: { userId, isActive: true }, orderBy: { startedAt: "desc" } }),
    db.healthConstraint.findUnique({ where: { userId } }),
    db.bodyMeasurement.findFirst({ where: { userId, weightKg: { not: null } }, orderBy: [{ localDate: "desc" }, { measuredAt: "desc" }] }),
    db.bodyMeasurement.findFirst({ where: { userId, waistCm: { not: null } }, orderBy: [{ localDate: "desc" }, { measuredAt: "desc" }] }),
    db.bodyMeasurement.findFirst({ where: { userId, bodyFatPct: { not: null } }, orderBy: [{ localDate: "desc" }, { measuredAt: "desc" }] }),
    hasConsent(db, userId, "health_data"),
  ]);
  if (!profile) return { onboardingCompleted: false, timeZone: user.timeZone };
  return {
    onboardingCompleted: Boolean(profile.onboardingCompletedAt),
    displayName: profile.displayName,
    ageYears: currentAge(profile.ageYears, profile.ageRecordedAt),
    sex: profile.sex,
    heightCm: profile.heightCm,
    weightKg: lastWeight?.weightKg ?? undefined,
    waistCm: lastWaist?.waistCm ?? null,
    bodyFatPct: lastFat?.bodyFatPct ?? null,
    goal: goal?.type,
    targetWeightKg: goal?.targetWeightKg ?? null,
    targetBodyFatPct: goal?.targetBodyFatPct ?? null,
    fitnessLevel: profile.fitnessLevel,
    sportsBackground: profile.sportsBackground,
    trainingExperienceMonths: profile.trainingExperienceMonths,
    avgSteps: profile.avgSteps,
    jobActivity: profile.jobActivity,
    sleepHours: profile.sleepHours,
    trainingDaysPerWeek: profile.trainingDaysPerWeek,
    preferredDays: profile.preferredDays as OnboardingInput["preferredDays"],
    trainingTime: profile.trainingTime,
    equipment: profile.equipment as OnboardingInput["equipment"],
    sessionMinutes: profile.sessionMinutes,
    foodPreferences: profile.foodPreferences,
    allergies: profile.allergies,
    intolerances: profile.intolerances,
    healthFlags: healthAllowed ? ((health?.flags ?? []) as OnboardingInput["healthFlags"]) : [],
    injuriesNotes: healthAllowed ? (health?.injuriesNotes ?? null) : null,
    discomfortExercises: healthAllowed ? (health?.discomfortExercises ?? null) : null,
    timeZone: user.timeZone,
  };
}
