/**
 * Перечисления домена Fit AI. Значения совпадают с enum-ами Prisma,
 * чтобы backend, бот и клиент говорили на одном языке.
 */

export const SEXES = ["male", "female"] as const;
export type Sex = (typeof SEXES)[number];

export const GOAL_TYPES = [
  "muscle_gain",
  "fat_loss",
  "recomposition",
  "maintenance",
  "strength",
  "general_fitness",
] as const;
export type GoalType = (typeof GOAL_TYPES)[number];

export const FITNESS_LEVELS = ["beginner", "returning", "intermediate", "advanced"] as const;
export type FitnessLevel = (typeof FITNESS_LEVELS)[number];

/** Характер работы / повседневной активности (без учёта тренировок). */
export const JOB_ACTIVITY = ["sedentary", "mixed", "standing", "physical"] as const;
export type JobActivity = (typeof JOB_ACTIVITY)[number];

export const EQUIPMENT = [
  "none",
  "dumbbells",
  "kettlebell",
  "barbell",
  "pullup_bar",
  "resistance_bands",
  "bench",
  "machines",
  "full_gym",
] as const;
export type Equipment = (typeof EQUIPMENT)[number];

export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export const TRAINING_TIMES = ["morning", "day", "evening", "flexible"] as const;
export type TrainingTime = (typeof TRAINING_TIMES)[number];

export const MEAL_TYPES = ["breakfast", "lunch", "dinner", "snack", "drink"] as const;
export type MealType = (typeof MEAL_TYPES)[number];

/** Откуда взялась пищевая ценность записи. */
export const NUTRITION_SOURCES = [
  "reference", // встроенный справочник Fit AI
  "usda", // USDA FoodData Central
  "off", // Open Food Facts
  "label", // введено пользователем с упаковки
  "user", // пользовательский продукт
  "manual", // разовая ручная запись
  "ai_estimate", // оценка ИИ (всегда приблизительная)
] as const;
export type NutritionSource = (typeof NUTRITION_SOURCES)[number];

export const WEIGHT_STATES = ["raw", "cooked", "as_sold"] as const;
export type WeightState = (typeof WEIGHT_STATES)[number];

export const MEASUREMENT_SOURCES = [
  "self_reported", // пользователь ввёл сам (весы, лента)
  "smart_scale", // умные весы (биоимпеданс)
  "dexa",
  "caliper",
  "professional", // замер специалиста
  "calculated", // расчёт приложением, а не измерение
  "ai_photo", // приблизительная оценка ИИ по фото (не измерение)
] as const;
export type MeasurementSource = (typeof MEASUREMENT_SOURCES)[number];

export const CONSENT_TYPES = [
  "terms", // условия использования
  "privacy", // политика конфиденциальности
  "health_data", // обработка данных о здоровье (травмы, ограничения)
  "body_photos", // фотографии тела
  "voice_retention", // хранение голосовых записей дольше обработки
  "age_confirmation", // подтверждение совершеннолетия
  "ai_processing", // передача фото/текста/голоса поставщику ИИ для обработки
] as const;
export type ConsentType = (typeof CONSENT_TYPES)[number];

/** Заранее определённые медицинские флаги — используются правилами безопасности, а не ИИ. */
export const HEALTH_FLAGS = [
  "lower_back_discomfort",
  "knee_issues",
  "shoulder_issues",
  "hernia",
  "hypertension",
  "heart_condition",
  "diabetes",
  "kidney_condition",
  "pregnancy",
  "eating_disorder_history",
  "other",
] as const;
export type HealthFlag = (typeof HEALTH_FLAGS)[number];

export const LOCALES = ["ru", "en"] as const;
export type Locale = (typeof LOCALES)[number];

export const THEMES = ["dark", "light", "system"] as const;
export type Theme = (typeof THEMES)[number];

/** Способ ввода при распознавании еды. */
export const RECOGNITION_KINDS = ["photo", "text", "voice"] as const;
export type RecognitionKind = (typeof RECOGNITION_KINDS)[number];

export const RECOGNITION_STATUSES = ["pending", "confirmed", "discarded"] as const;
export type RecognitionStatus = (typeof RECOGNITION_STATUSES)[number];

/** Виды обращений к ИИ — для дневных лимитов и учёта расходов. */
export const AI_USAGE_KINDS = ["coach", "recognition", "transcription", "body"] as const;
export type AiUsageKind = (typeof AI_USAGE_KINDS)[number];
