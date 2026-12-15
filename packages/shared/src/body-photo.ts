/**
 * Оценка телосложения по фото (по просьбе владельца, 2026-12-15).
 * ИИ возвращает только визуальную оценку (диапазон % жира, наблюдения, группы мышц);
 * категории, массу жира и предупреждения считает код. Фото не сохраняется.
 * Это приблизительная оценка, а не измерение и не медицинское заключение.
 */
import { z } from "zod";
import type { Sex } from "./enums.js";
import { extractAiJson } from "./ai.js";

export const BODY_FOCUS_AREAS = ["legs", "chest", "back", "shoulders", "arms", "core"] as const;
export type BodyFocusArea = (typeof BODY_FOCUS_AREAS)[number];

export const BODY_FAT_CATEGORIES = ["essential", "athletic", "fitness", "average", "high"] as const;
export type BodyFatCategory = (typeof BODY_FAT_CATEGORIES)[number];

/** Нижние границы категорий (% жира) по таблице ACE; для категории «high» — от значения и выше. */
const CATEGORY_FLOORS: Record<Sex, [BodyFatCategory, number][]> = {
  male: [["high", 25], ["average", 18], ["fitness", 14], ["athletic", 6], ["essential", 0]],
  female: [["high", 32], ["average", 25], ["fitness", 21], ["athletic", 14], ["essential", 0]],
};

export function bodyFatCategory(sex: Sex, pct: number): BodyFatCategory {
  for (const [cat, floor] of CATEGORY_FLOORS[sex]) if (pct >= floor) return cat;
  return "essential";
}

/** Ниже этого % жира стоит обсудить состояние с врачом (близко к «необходимому» жиру). */
export const VERY_LOW_FAT_PCT: Record<Sex, number> = { male: 8, female: 15 };

export const BODY_VIEWS = ["front", "side", "back"] as const;
export type BodyView = (typeof BODY_VIEWS)[number];

export const bodyPhotoSchema = z.object({
  image: z
    .string()
    .max(8_000_000)
    .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/, "Ожидается изображение JPEG, PNG или WebP"),
  view: z.enum(BODY_VIEWS).default("front"),
});
export type BodyPhotoInput = z.infer<typeof bodyPhotoSchema>;

/** Ответ модели (после проверки). */
export interface AiBodyAssessment {
  isBodyVisible: boolean;
  note: string | null;
  bodyFatLow: number;
  bodyFatHigh: number;
  confidence: number;
  observations: string[];
  focusAreas: BodyFocusArea[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const r1 = (v: number) => Math.round(v * 10) / 10;

/**
 * Проверка и нормализация ответа модели: диапазон 3–60 %, ширина 2–12 п.п., не больше 4 наблюдений,
 * только известные группы мышц. Если тело не видно — оценка не возвращается.
 */
export function normalizeAiBodyAssessment(json: unknown): { ok: true; data: AiBodyAssessment } | { ok: false; reason: string } {
  if (!isObj(json)) return { ok: false, reason: "root is not an object" };
  const note = typeof json.note === "string" && json.note.trim() ? json.note.trim().slice(0, 300) : null;
  const visible = json.isBodyVisible !== false;
  let lo = num(json.bodyFatLow);
  let hi = num(json.bodyFatHigh);
  if (!visible || lo == null || hi == null) {
    if (!visible) return { ok: true, data: { isBodyVisible: false, note, bodyFatLow: 0, bodyFatHigh: 0, confidence: 0, observations: [], focusAreas: [] } };
    return { ok: false, reason: "no body fat range" };
  }
  if (lo > hi) [lo, hi] = [hi, lo];
  lo = clamp(lo, 3, 60);
  hi = clamp(hi, 3, 60);
  if (hi - lo < 2) {
    const mid = (lo + hi) / 2;
    lo = clamp(mid - 1, 3, 58);
    hi = lo + 2;
  }
  if (hi - lo > 12) {
    const mid = (lo + hi) / 2;
    lo = mid - 6;
    hi = mid + 6;
  }
  const observations = (Array.isArray(json.observations) ? json.observations : [])
    .filter((o): o is string => typeof o === "string" && o.trim().length > 0)
    .map((o) => o.trim().slice(0, 200))
    .slice(0, 4);
  const focusAreas = [...new Set((Array.isArray(json.focusAreas) ? json.focusAreas : []).filter((a): a is BodyFocusArea => (BODY_FOCUS_AREAS as readonly unknown[]).includes(a)))].slice(0, 3);
  return {
    ok: true,
    data: { isBodyVisible: true, note, bodyFatLow: r1(lo), bodyFatHigh: r1(hi), confidence: clamp(num(json.confidence) ?? 0.5, 0, 1), observations, focusAreas },
  };
}

export function parseAiBodyAssessment(raw: string | null | undefined): { ok: true; data: AiBodyAssessment } | { ok: false; reason: string } {
  let parsed: unknown;
  try {
    parsed = extractAiJson(raw);
  } catch {
    return { ok: false, reason: `not parseable (length ${(raw ?? "").length})` };
  }
  return normalizeAiBodyAssessment(parsed);
}

export type BodyAssessmentWarning = "very_low_fat" | "low_bmi" | "low_confidence";

export interface BodyAssessmentDto {
  /** false — на фото не видно тела (тогда остальные поля пустые, причина в note). */
  isBodyVisible: boolean;
  note: string | null;
  bodyFatPct: { low: number; high: number; mid: number } | null;
  category: BodyFatCategory | null;
  confidence: number;
  observations: string[];
  focusAreas: BodyFocusArea[];
  /** Масса жира и «сухая» масса по последнему весу (расчёт кодом). */
  composition: { weightKg: number; fatMassKg: number; leanMassKg: number; source: "calculated" } | null;
  warnings: BodyAssessmentWarning[];
  source: "ai_estimate";
  isApproximate: true;
  /** Фото не сохраняется. */
  photoStored: false;
}

/** Итог для пользователя: категории, состав тела и предупреждения считает код. */
export function buildBodyAssessment(ai: AiBodyAssessment, ctx: { sex: Sex | null; weightKg: number | null; heightCm: number | null }): BodyAssessmentDto {
  const base = { note: ai.note, source: "ai_estimate" as const, isApproximate: true as const, photoStored: false as const };
  if (!ai.isBodyVisible) {
    return { ...base, isBodyVisible: false, bodyFatPct: null, category: null, confidence: 0, observations: [], focusAreas: [], composition: null, warnings: [] };
  }
  const mid = r1((ai.bodyFatLow + ai.bodyFatHigh) / 2);
  const warnings: BodyAssessmentWarning[] = [];
  if (ctx.sex && mid < VERY_LOW_FAT_PCT[ctx.sex]) warnings.push("very_low_fat");
  if (ctx.weightKg && ctx.heightCm) {
    const bmi = ctx.weightKg / (ctx.heightCm / 100) ** 2;
    if (bmi < 18.5) warnings.push("low_bmi");
  }
  if (ai.confidence < 0.4) warnings.push("low_confidence");
  const composition = ctx.weightKg
    ? { weightKg: ctx.weightKg, fatMassKg: r1((ctx.weightKg * mid) / 100), leanMassKg: r1(ctx.weightKg - (ctx.weightKg * mid) / 100), source: "calculated" as const }
    : null;
  return {
    ...base,
    isBodyVisible: true,
    bodyFatPct: { low: ai.bodyFatLow, high: ai.bodyFatHigh, mid },
    category: ctx.sex ? bodyFatCategory(ctx.sex, mid) : null,
    confidence: r1(ai.confidence),
    observations: ai.observations,
    focusAreas: ai.focusAreas,
    composition,
    warnings,
  };
}
