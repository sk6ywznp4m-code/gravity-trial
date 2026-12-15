/**
 * Zod-схемы контрактов API. Используются и сервером (валидация входа),
 * и клиентом (формы, типы ответов).
 */
import { z } from "zod";
import { EXERCISE_FIGURES } from "./exercise-media.js";
import { RELEASE_IDS } from "./releases.js";
import {
  CONSENT_TYPES,
  EQUIPMENT,
  FITNESS_LEVELS,
  GOAL_TYPES,
  HEALTH_FLAGS,
  JOB_ACTIVITY,
  LOCALES,
  MEAL_TYPES,
  MEASUREMENT_SOURCES,
  NUTRITION_SOURCES,
  SEXES,
  THEMES,
  TRAINING_TIMES,
  WEEKDAYS,
  WEIGHT_STATES,
} from "./enums.js";
import { isIsoDate, isValidTimeZone } from "./dates.js";

export const isoDate = z.string().refine(isIsoDate, { message: "Expected date YYYY-MM-DD" });
export const timeZone = z.string().min(1).max(64).refine(isValidTimeZone, { message: "Unknown IANA time zone" });
export const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:MM");
const shortText = z.string().trim().max(500);
const nameText = z.string().trim().min(1).max(120);

/** Анкета. Необязательные поля можно пропустить и заполнить позже. */
export const onboardingSchema = z.object({
  displayName: z.string().trim().min(1).max(60),
  ageYears: z.number().int().min(18).max(100),
  sex: z.enum(SEXES),
  heightCm: z.number().min(120).max(250),
  weightKg: z.number().min(30).max(350),
  bodyFatPct: z.number().min(3).max(60).nullish(),
  waistCm: z.number().min(40).max(250).nullish(),
  chestCm: z.number().min(50).max(250).nullish(),
  armCm: z.number().min(15).max(80).nullish(),
  hipsCm: z.number().min(50).max(250).nullish(),

  goal: z.enum(GOAL_TYPES),
  targetWeightKg: z.number().min(30).max(350).nullish(),
  targetBodyFatPct: z.number().min(6).max(50).nullish(),

  fitnessLevel: z.enum(FITNESS_LEVELS),
  sportsBackground: shortText.nullish(),
  trainingExperienceMonths: z.number().int().min(0).max(1200).nullish(),
  avgSteps: z.number().int().min(0).max(60000).nullish(),
  jobActivity: z.enum(JOB_ACTIVITY),
  sleepHours: z.number().min(3).max(14).nullish(),

  trainingDaysPerWeek: z.number().int().min(0).max(7),
  preferredDays: z.array(z.enum(WEEKDAYS)).max(7).default([]),
  trainingTime: z.enum(TRAINING_TIMES).default("flexible"),
  equipment: z.array(z.enum(EQUIPMENT)).max(EQUIPMENT.length).default([]),
  sessionMinutes: z.number().int().min(15).max(180).default(60),

  foodPreferences: shortText.nullish(),
  allergies: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  intolerances: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  healthFlags: z.array(z.enum(HEALTH_FLAGS)).max(HEALTH_FLAGS.length).default([]),
  injuriesNotes: shortText.nullish(),
  discomfortExercises: shortText.nullish(),
  timeZone,
});
export type OnboardingInput = z.infer<typeof onboardingSchema>;

export const profileUpdateSchema = onboardingSchema.partial();
export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;

export const consentInputSchema = z.object({
  type: z.enum(CONSENT_TYPES),
  granted: z.boolean(),
  version: z.string().min(1).max(20),
});
export type ConsentInput = z.infer<typeof consentInputSchema>;

export const preferencesSchema = z.object({
  locale: z.enum(LOCALES).optional(),
  theme: z.enum(THEMES).optional(),
  animationsEnabled: z.boolean().optional(),
  hapticsEnabled: z.boolean().optional(),
  waterTrackingEnabled: z.boolean().optional(),
  /** Собирать статистику использования (время в приложении, экраны). */
  analyticsEnabled: z.boolean().optional(),
  exerciseFigure: z.enum(EXERCISE_FIGURES).optional(),
  /** Обучение по кнопкам пройдено или пропущено. */
  tourDone: z.boolean().optional(),
  /** Последнее просмотренное обновление в «Что нового». */
  seenRelease: z.enum(RELEASE_IDS).optional(),
  /** Таймер отдыха между подходами, секунды; 0 — как в программе. */
  restTimerSec: z.number().int().min(0).max(600).optional(),
});
export type PreferencesInput = z.infer<typeof preferencesSchema>;

export const manualTargetsSchema = z.object({
  kcal: z.number().int().min(800).max(7000),
  proteinG: z.number().int().min(0).max(500),
  fatG: z.number().int().min(0).max(400),
  carbsG: z.number().int().min(0).max(1000),
  waterMl: z.number().int().min(0).max(8000).nullish(),
});
export type ManualTargetsInput = z.infer<typeof manualTargetsSchema>;

const nonNeg = (max: number) => z.number().min(0).max(max);

export const per100gSchema = z
  .object({
    kcal: nonNeg(950),
    proteinG: nonNeg(100),
    fatG: nonNeg(100),
    carbsG: nonNeg(100),
  })
  .refine((v) => v.proteinG + v.fatG + v.carbsG <= 100.5, {
    message: "Сумма БЖУ на 100 г не может превышать 100 г",
  });

export const customFoodSchema = z.object({
  nameRu: nameText,
  nameEn: z.string().trim().max(120).nullish(),
  brand: z.string().trim().max(80).nullish(),
  barcode: z.string().regex(/^\d{8,14}$/).nullish(),
  per100g: per100gSchema,
  state: z.enum(WEIGHT_STATES).default("as_sold"),
  cookedYield: z.number().min(0.2).max(5).nullish(),
  source: z.enum(["label", "user"]).default("user"),
});
export type CustomFoodInput = z.infer<typeof customFoodSchema>;

/**
 * Запись в дневник. Либо ссылка на продукт + вес, либо ручная запись с готовыми значениями.
 */
export const mealItemCreateSchema = z
  .object({
    date: isoDate,
    mealType: z.enum(MEAL_TYPES),
    /** Время приёма пищи по местному времени пользователя. */
    time: hhmm.optional(),
    foodId: z.string().uuid().optional(),
    grams: z.number().positive().max(5000),
    weightState: z.enum(WEIGHT_STATES).default("as_sold"),
    /** Для ручной записи без продукта. */
    manual: z
      .object({
        name: nameText,
        kcal: nonNeg(10000),
        proteinG: nonNeg(1000),
        fatG: nonNeg(1000),
        carbsG: nonNeg(2000),
        isApproximate: z.boolean().default(true),
      })
      .optional(),
    note: z.string().trim().max(300).nullish(),
  })
  .refine((v) => Boolean(v.foodId) !== Boolean(v.manual), {
    message: "Укажите либо foodId, либо manual",
  });
export type MealItemCreateInput = z.infer<typeof mealItemCreateSchema>;

export const mealItemUpdateSchema = z.object({
  grams: z.number().positive().max(5000).optional(),
  weightState: z.enum(WEIGHT_STATES).optional(),
  mealType: z.enum(MEAL_TYPES).optional(),
  time: hhmm.optional(),
  note: z.string().trim().max(300).nullish(),
  manual: z
    .object({
      name: nameText,
      kcal: nonNeg(10000),
      proteinG: nonNeg(1000),
      fatG: nonNeg(1000),
      carbsG: nonNeg(2000),
    })
    .partial()
    .optional(),
});
export type MealItemUpdateInput = z.infer<typeof mealItemUpdateSchema>;

export const repeatMealSchema = z.object({
  fromDate: isoDate,
  fromMealType: z.enum(MEAL_TYPES),
  toDate: isoDate,
  toMealType: z.enum(MEAL_TYPES).optional(),
});
export type RepeatMealInput = z.infer<typeof repeatMealSchema>;

export const measurementCreateSchema = z
  .object({
    date: isoDate,
    weightKg: z.number().min(30).max(350).nullish(),
    waistCm: z.number().min(40).max(250).nullish(),
    chestCm: z.number().min(50).max(250).nullish(),
    armCm: z.number().min(15).max(80).nullish(),
    hipsCm: z.number().min(50).max(250).nullish(),
    bodyFatPct: z.number().min(3).max(60).nullish(),
    bodyFatSource: z.enum(MEASUREMENT_SOURCES).exclude(["calculated"]).nullish(),
    note: z.string().trim().max(300).nullish(),
  })
  .refine((m) => m.weightKg != null || m.waistCm != null || m.bodyFatPct != null || m.chestCm != null || m.armCm != null || m.hipsCm != null, {
    message: "Нужно хотя бы одно значение",
  });
export type MeasurementCreateInput = z.infer<typeof measurementCreateSchema>;

export const dateRangeQuerySchema = z.object({ from: isoDate, to: isoDate });

export const foodSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(80),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const nutritionSourceSchema = z.enum(NUTRITION_SOURCES);
