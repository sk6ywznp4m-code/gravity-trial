/**
 * Схемы и типы ИИ-функций (этап 2).
 * Принцип: ИИ только распознаёт, ЧТО съедено и СКОЛЬКО граммов. Калории и БЖУ всегда
 * считаются кодом — по справочнику, а при отсутствии продукта — по оценке на 100 г,
 * которая проверяется на правдоподобие и помечается как приблизительная.
 */
import { z } from "zod";
import { MEAL_TYPES, RECOGNITION_KINDS, RECOGNITION_STATUSES, WEIGHT_STATES, type AiUsageKind } from "./enums.js";
import { isoDate } from "./schemas.js";
import type { Nutrients } from "./portions.js";

/** Ответ модели при разборе еды (фото / текст / расшифровка голоса). */
/** Ингредиент составного блюда: по ним код считает ценность блюда из справочника. */
export const aiFoodComponentSchema = z.object({
  name: z.string().trim().min(1).max(120),
  nameEn: z.string().trim().max(120).nullish(),
  grams: z.number().positive().max(3000),
  weightState: z.enum(WEIGHT_STATES).default("cooked"),
});
export type AiFoodComponent = z.infer<typeof aiFoodComponentSchema>;

export const aiFoodItemSchema = z.object({
  /** Название по-русски или на языке пользователя, без бренда, как в справочнике («гречка варёная»). */
  name: z.string().trim().min(1).max(120),
  /** Короткое английское название — помогает найти продукт в справочнике. */
  nameEn: z.string().trim().max(120).nullish(),
  grams: z.number().positive().max(3000),
  /** Указал ли пользователь вес явно («200 г»). На фото — всегда false. */
  gramsExplicit: z.boolean().default(false),
  weightState: z.enum(WEIGHT_STATES).default("as_sold"),
  confidence: z.number().min(0).max(1).default(0.5),
  /** Оценка ценности на 100 г — используется, только если продукта нет в справочнике. */
  per100g: z
    .object({ kcal: z.number().min(0).max(950), proteinG: z.number().min(0).max(100), fatG: z.number().min(0).max(100), carbsG: z.number().min(0).max(100) })
    .nullish(),
  /** Для составного блюда (паста карбонара, плов, бургер) — основные ингредиенты с граммами в этой порции. */
  components: z.array(aiFoodComponentSchema).max(12).nullish(),
});
export type AiFoodItem = z.infer<typeof aiFoodItemSchema>;

export const aiFoodParseSchema = z.object({
  items: z.array(aiFoodItemSchema).max(15),
  /** Причина, если еду распознать не удалось («на фото нет еды»). */
  note: z.string().max(300).nullish(),
});
export type AiFoodParse = z.infer<typeof aiFoodParseSchema>;

// ───── Запросы ─────

export const recognizeTextSchema = z.object({ text: z.string().trim().min(2).max(600) });
export type RecognizeTextInput = z.infer<typeof recognizeTextSchema>;

/** Фото: data URL (JPEG/PNG/WebP), сжатое на клиенте. ~6 МБ base64 максимум. */
export const recognizePhotoSchema = z.object({
  image: z
    .string()
    .max(8_000_000)
    .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/, "Ожидается изображение JPEG, PNG или WebP"),
  /** Подсказка пользователя к фото («это обед, порция большая»). */
  hint: z.string().trim().max(300).nullish(),
});
export type RecognizePhotoInput = z.infer<typeof recognizePhotoSchema>;

export const AUDIO_MIME_TYPES = ["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav", "audio/x-m4a", "audio/aac"] as const;
/** Голос: base64 без префикса, до ~2 минут. */
export const recognizeVoiceSchema = z.object({
  audio: z.string().max(8_000_000).regex(/^[A-Za-z0-9+/=]+$/),
  mimeType: z.string().refine((m) => AUDIO_MIME_TYPES.some((t) => m.startsWith(t)), "Неподдерживаемый формат аудио"),
});
export type RecognizeVoiceInput = z.infer<typeof recognizeVoiceSchema>;

export const recognitionConfirmSchema = z.object({
  date: isoDate,
  mealType: z.enum(MEAL_TYPES),
  time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
  items: z
    .array(
      z.object({
        index: z.number().int().min(0).max(14),
        include: z.boolean().default(true),
        grams: z.number().positive().max(3000),
        weightState: z.enum(WEIGHT_STATES).optional(),
      }),
    )
    .min(1)
    .max(15),
});
export type RecognitionConfirmInput = z.infer<typeof recognitionConfirmSchema>;

export const coachMessageSchema = z.object({ text: z.string().trim().min(1).max(2000) });
export type CoachMessageInput = z.infer<typeof coachMessageSchema>;

// ───── Ответы ─────

export interface RecognitionItemDto {
  index: number;
  name: string;
  grams: number;
  weightState: (typeof WEIGHT_STATES)[number];
  confidence: number;
  /** Найденный продукт справочника (или собственный продукт пользователя). */
  match: { foodId: string; name: string; source: string } | null;
  /**
   * Откуда ценность: food — продукт справочника, components — посчитано кодом по ингредиентам из справочника,
   * ai_estimate — оценка ИИ (продукта нет в справочнике), null — данных нет.
   */
  basis: "food" | "components" | "ai_estimate" | null;
  /** Ингредиенты, по которым посчитано блюдо (basis = components). */
  components: { name: string; grams: number }[] | null;
  per100g: Nutrients | null;
  /** Посчитано кодом для текущей граммовки. null — нет данных, нужен ручной ввод. */
  nutrients: Nutrients | null;
  isApproximate: boolean;
}

export interface RecognitionDto {
  id: string;
  kind: (typeof RECOGNITION_KINDS)[number];
  status: (typeof RECOGNITION_STATUSES)[number];
  /** Текст запроса или расшифровка голоса. */
  inputText: string | null;
  note: string | null;
  items: RecognitionItemDto[];
  totals: Nutrients;
  /** true — ответ тестового DEV-адаптера, а не настоящего ИИ. */
  isDevStub: boolean;
  createdAt: string;
}

export interface AiStatusDto {
  enabled: boolean;
  provider: "gemini" | "anthropic" | "openai" | "dev" | null;
  /** Голосовой ввод доступен (есть поставщик расшифровки). */
  voiceEnabled: boolean;
  /** Кому передаются данные (названия компаний для текста согласия). Пусто для тестового ИИ. */
  processors: string[];
  /** Поставщик может использовать данные для улучшения своих продуктов (бесплатный тариф Gemini). */
  dataUsedForTraining: boolean;
  /** Версия согласия, которую нужно отправить при согласии (зависит от поставщика). */
  consentVersion: string | null;
  /** Согласие дано именно для текущего поставщика. */
  consentGiven: boolean;
  limits: Record<AiUsageKind, { used: number; limit: number }>;
}

export interface CoachMessageDto {
  id: string;
  role: "user" | "assistant";
  text: string;
  createdAt: string;
}

/**
 * Проверка правдоподобия оценки ИИ на 100 г: калории должны примерно сходиться с БЖУ
 * (4/9/4 ккал на грамм, допуск ±25% и ±20 ккал), сумма БЖУ — не больше 100 г.
 */
export function isPlausiblePer100(p: Nutrients): boolean {
  if (p.proteinG + p.fatG + p.carbsG > 100.5) return false;
  const fromMacros = p.proteinG * 4 + p.fatG * 9 + p.carbsG * 4;
  return Math.abs(fromMacros - p.kcal) <= Math.max(20, p.kcal * 0.25);
}
