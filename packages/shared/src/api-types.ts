import type { NextWorkoutDto, WorkoutWeekDto } from "./workouts.js";
import type { ExerciseFigure } from "./exercise-media.js";
/**
 * Типы ответов API (DTO). Сервер обязан возвращать именно эти формы.
 */
import type {
  Sex,
  ConsentType,
  GoalType,
  Locale,
  MealType,
  MeasurementSource,
  NutritionSource,
  Theme,
  WeightState,
} from "./enums.js";
import type { OnboardingInput } from "./schemas.js";
import type { Nutrients } from "./portions.js";
import type { NutritionWarning } from "./nutrition.js";

export interface AuthResponse {
  token: string;
  expiresAt: string;
  user: MeDto;
}

export interface MeDto {
  id: string;
  firstName: string | null;
  displayName: string | null;
  telegramUsername: string | null;
  isDemo: boolean;
  onboardingCompleted: boolean;
  timeZone: string;
  preferences: {
    locale: Locale;
    theme: Theme;
    animationsEnabled: boolean;
    hapticsEnabled: boolean;
    waterTrackingEnabled: boolean;
    analyticsEnabled: boolean;
    exerciseFigure: ExerciseFigure;
    tourDone: boolean;
    seenRelease: string | null;
    restTimerSec: number;
  };
  /** Фигура для иллюстраций упражнений с учётом пола из профиля. */
  exerciseFigure: Sex;
  consents: Partial<Record<ConsentType, { granted: boolean; version: string; at: string }>>;
  plan: "free" | "pro";
  /** Доступна админ-панель. */
  isAdmin: boolean;
}

export interface ProfileDto extends Partial<OnboardingInput> {
  onboardingCompleted: boolean;
}

export interface NutritionTargetDto extends Nutrients {
  id: string;
  waterMl: number | null;
  isManual: boolean;
  bmr: number | null;
  tdee: number | null;
  activityFactor: number | null;
  trainingKcal: number | null;
  goalAdjustmentKcal: number | null;
  formulaVersion: string | null;
  warnings: NutritionWarning[];
  requiresMedicalReview: boolean;
  effectiveFrom: string;
}

export interface FoodDto {
  id: string;
  nameRu: string;
  nameEn: string | null;
  brand: string | null;
  barcode: string | null;
  per100g: Nutrients;
  state: WeightState;
  cookedYield: number | null;
  source: NutritionSource;
  isCustom: boolean;
  isFavorite: boolean;
}

export interface MealItemDto extends Nutrients {
  id: string;
  mealType: MealType;
  name: string;
  foodId: string | null;
  grams: number;
  weightState: WeightState;
  eatenAt: string;
  localTime: string;
  source: NutritionSource;
  isApproximate: boolean;
  photoUrl: string | null;
  note: string | null;
}

export interface DiaryDayDto {
  date: string;
  items: MealItemDto[];
  totalsByMeal: Record<MealType, Nutrients>;
  totals: Nutrients;
  target: NutritionTargetDto | null;
  remaining: (Nutrients & { kcalProgress: number }) | null;
}

export interface NutritionStatsDto {
  from: string;
  to: string;
  days: { date: string; totals: Nutrients }[];
  average: Nutrients & { loggedDays: number };
  target: Nutrients | null;
}

export interface MeasurementDto {
  id: string;
  date: string;
  weightKg: number | null;
  waistCm: number | null;
  chestCm: number | null;
  armCm: number | null;
  hipsCm: number | null;
  bodyFatPct: number | null;
  bodyFatSource: MeasurementSource | null;
  note: string | null;
  createdAt: string;
}

export interface MetricCard {
  value: number | null;
  /** Изменение от первого измерения. */
  change: number | null;
  date: string | null;
  source: MeasurementSource | null;
  isCalculated: boolean;
}

export interface HomeDto {
  today: string;
  greetingName: string;
  streakDays: number;
  goal: GoalType | null;
  journey: { xp: number; level: number; levelXp: number; nextLevelXp: number; progress: number };
  metrics: {
    weight: MetricCard;
    weight7dAvg: number | null;
    waist: MetricCard;
    bodyFat: MetricCard;
    fatMass: MetricCard;
    leanMass: MetricCard;
    workoutsCompleted: number;
  };
  nutrition: {
    eaten: Nutrients;
    target: NutritionTargetDto | null;
    remaining: (Nutrients & { kcalProgress: number }) | null;
  };
  /** Следующая тренировка по программе (этап 3) и выполнение плана недели. */
  nextWorkout: NextWorkoutDto | null;
  workoutWeek: WorkoutWeekDto | null;
  unreadNotifications: number;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}
