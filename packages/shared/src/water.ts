import { z } from "zod";
import { isoDate } from "./schemas.js";

/**
 * Учёт воды (по просьбе владельца, 2026-12-15).
 * Норма — ориентир для здорового взрослого, не медицинская рекомендация:
 * базовая часть 30 мл на кг веса + ≈ 0,5 л на каждый час тренировки в этот день.
 * Если врач ограничил жидкость (болезни сердца, почек), действует рекомендация врача.
 */

/** Быстрые кнопки, мл. */
export const WATER_PORTIONS_ML = [150, 250, 330, 500] as const;
export const WATER_ENTRY_MIN_ML = 10;
export const WATER_ENTRY_MAX_ML = 2000;
/** Больше этого за сутки записать нельзя — защита от опечаток (10 л). */
export const WATER_DAY_MAX_ML = 10000;
/** Мл на кг веса в базовой норме. */
export const WATER_ML_PER_KG = 30;
/** Добавка за час тренировки, мл. */
export const WATER_ML_PER_TRAINING_HOUR = 500;

const round50 = (v: number) => Math.round(v / 50) * 50;

/** Базовая норма воды по весу (то же значение, что сохраняется в дневной норме питания). */
export function waterBaseMl(weightKg: number): number {
  return round50(weightKg * WATER_ML_PER_KG);
}

/** Добавка к норме за тренировки этого дня (минуты всех завершённых тренировок). */
export function waterWorkoutBonusMl(workoutMinutes: number): number {
  if (!Number.isFinite(workoutMinutes) || workoutMinutes <= 0) return 0;
  return round50((Math.min(workoutMinutes, 240) / 60) * WATER_ML_PER_TRAINING_HOUR);
}

/** Норма на день: базовая (из нормы питания или по весу) + тренировки. null — нормы нет. */
export function waterTargetForDay(baseMl: number | null | undefined, workoutMinutes: number): number | null {
  if (baseMl == null || baseMl <= 0) return null;
  return baseMl + waterWorkoutBonusMl(workoutMinutes);
}

export interface WaterProgress {
  /** Процент выполнения, 0–999. */
  pct: number;
  /** Сколько осталось выпить, мл (0, если норма выполнена). */
  leftMl: number;
  done: boolean;
}

export function waterProgress(totalMl: number, targetMl: number | null): WaterProgress | null {
  if (!targetMl || targetMl <= 0) return null;
  const pct = Math.min(999, Math.round((Math.max(0, totalMl) / targetMl) * 100));
  const leftMl = Math.max(0, targetMl - totalMl);
  return { pct, leftMl, done: leftMl === 0 };
}

/** Можно ли добавить порцию, не превысив дневной предел. */
export function canAddWater(totalMl: number, amountMl: number): boolean {
  return totalMl + amountMl <= WATER_DAY_MAX_ML;
}

export const waterEntryCreateSchema = z.object({
  date: isoDate,
  amountMl: z.number().int().min(WATER_ENTRY_MIN_ML).max(WATER_ENTRY_MAX_ML),
});
export type WaterEntryCreateInput = z.infer<typeof waterEntryCreateSchema>;

export const waterDayQuerySchema = z.object({ date: isoDate.optional() });

export interface WaterEntryDto {
  id: string;
  amountMl: number;
  /** Время записи, ISO (UTC). */
  at: string;
  /** Местное время пользователя, ЧЧ:ММ. */
  localTime: string;
}

export interface WaterDayDto {
  date: string;
  totalMl: number;
  /** Норма на день с учётом тренировок; null — норма питания ещё не рассчитана. */
  targetMl: number | null;
  baseMl: number | null;
  workoutBonusMl: number;
  progress: WaterProgress | null;
  entries: WaterEntryDto[];
  source: "calculated";
}
