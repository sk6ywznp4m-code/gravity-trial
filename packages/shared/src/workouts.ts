/**
 * Схемы запросов и формы ответов API тренировок (этап 3).
 */
import { z } from "zod";
import type { ExerciseDef } from "./exercises.js";
import type { ExclusionReason, LoggedSet, ProgramDay, ProgramExercise, RecordKind, SetSuggestion, TrainingProgram } from "./training.js";
import { WEEKDAYS, type Weekday } from "./enums.js";
import type { WarmupStep } from "./workout-extras.js";

const exerciseId = z.string().trim().min(1).max(60).regex(/^[a-z0-9_]+$/);
const dayKey = z.string().trim().min(1).max(4).regex(/^[A-Z]$/);

export const workoutStartSchema = z.object({ dayKey: dayKey.optional() });
export type WorkoutStartInput = z.infer<typeof workoutStartSchema>;

export const workoutSetUpdateSchema = z
  .object({
    weightKg: z.number().min(0).max(1000).nullable().optional(),
    reps: z.number().int().min(0).max(1000).nullable().optional(),
    durationSec: z.number().int().min(0).max(36000).nullable().optional(),
    rpe: z.number().min(1).max(10).nullable().optional(),
    completed: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Пустое изменение");
export type WorkoutSetUpdateInput = z.infer<typeof workoutSetUpdateSchema>;

export const workoutSetCreateSchema = z.object({ exerciseIndex: z.number().int().min(0).max(49) });
export type WorkoutSetCreateInput = z.infer<typeof workoutSetCreateSchema>;

export const workoutFinishSchema = z.object({
  rpe: z.number().int().min(1).max(10).nullish(),
  notes: z.string().trim().max(1000).nullish(),
});
export type WorkoutFinishInput = z.infer<typeof workoutFinishSchema>;

export const programReplaceSchema = z.object({ dayKey, index: z.number().int().min(0).max(49), exerciseId });
export type ProgramReplaceInput = z.infer<typeof programReplaceSchema>;

/** Дни тренировок, выбранные пользователем (1–7 разных дней). */
export const workoutScheduleSchema = z.object({
  days: z
    .array(z.enum(WEEKDAYS))
    .min(1)
    .max(7)
    .refine((d) => new Set(d).size === d.length, "duplicate_days"),
});
export type WorkoutScheduleInput = z.infer<typeof workoutScheduleSchema>;

export const alternativesQuerySchema = z.object({ exerciseId });

/** Своя программа: день целиком (порядок, упражнения, подходы, повторы/секунды, отдых). Границы проверяет normalizeProgramDay. */
export const programDayUpdateSchema = z.object({
  exercises: z
    .array(
      z.object({
        exerciseId,
        sets: z.number().int().min(1).max(10),
        repsMin: z.number().int().min(1).max(600),
        repsMax: z.number().int().min(1).max(600),
        restSec: z.number().int().min(15).max(600),
      }),
    )
    .min(1)
    .max(12),
});
export type ProgramDayUpdateInput = z.infer<typeof programDayUpdateSchema>;
export const programDayParamsSchema = z.object({ dayKey });

// ───── Ответы ─────

export type ExerciseDto = ExerciseDef;

export interface NextWorkoutDto {
  dayKey: string;
  titleKey: string;
  /** Дата по расписанию (локальная). */
  date: string;
  isToday: boolean;
  exerciseCount: number;
  /** Незавершённая тренировка, если начата. */
  inProgressSessionId: string | null;
}

export interface WorkoutWeekDto {
  done: number;
  planned: number;
}

export interface WorkoutProgramDto extends TrainingProgram {
  id: string;
  createdAt: string;
  /** Анкета изменилась после генерации, а программа менялась вручную — предложить обновить. */
  outdated: boolean;
  customized: boolean;
  /** Ограничения здоровья учтены (есть согласие health_data). */
  healthAware: boolean;
  next: NextWorkoutDto | null;
  week: WorkoutWeekDto;
}

export interface WorkoutProgramResponse {
  program: WorkoutProgramDto | null;
  /** Почему программы нет. */
  reason: "onboarding_required" | "no_training_days" | null;
}

export interface WorkoutSetDto {
  id: string;
  setIndex: number;
  weightKg: number | null;
  reps: number | null;
  durationSec: number | null;
  rpe: number | null;
  completed: boolean;
}

export interface WorkoutExerciseDto {
  index: number;
  exerciseId: string;
  plan: ProgramExercise;
  suggestion: SetSuggestion | null;
  /** Прошлый раз: дата и выполненные подходы. */
  last: { date: string; sets: LoggedSet[] } | null;
  sets: WorkoutSetDto[];
}

export interface WorkoutRecordDto {
  exerciseId: string;
  kind: RecordKind;
  value: number;
  previous: number;
}

export interface WorkoutSessionDto {
  id: string;
  status: "in_progress" | "completed" | "discarded";
  dayKey: string | null;
  titleKey: string | null;
  localDate: string;
  startedAt: string;
  finishedAt: string | null;
  durationMin: number | null;
  rpe: number | null;
  notes: string | null;
  /** Оценка расхода (source: calculated), ккал. */
  kcalEstimate: number | null;
  /** Плановые тренировки уже учтены в норме калорий; true — тренировка сверх плана недели. */
  beyondPlan: boolean;
  volumeKg: number | null;
  exercises: WorkoutExerciseDto[];
  /** Разминка перед тренировкой (только у незавершённой): по упражнениям дня и ограничениям здоровья. */
  warmup: WarmupStep[] | null;
  /** Новые рекорды — только в ответе на завершение. */
  records?: WorkoutRecordDto[];
  xpEarned?: number;
}

export interface WorkoutHistoryItemDto {
  id: string;
  localDate: string;
  titleKey: string | null;
  durationMin: number | null;
  volumeKg: number | null;
  kcalEstimate: number | null;
  exerciseCount: number;
  setsDone: number;
}

export interface WorkoutHistoryDto {
  items: WorkoutHistoryItemDto[];
  week: WorkoutWeekDto;
}

export interface ExerciseAlternativesDto {
  exerciseId: string;
  /** Вся группа мышц: сначала тот же тип движения, потом остальные. */
  alternatives: string[];
}

/** Упражнения, которые пользователь может поставить в свою программу (оборудование + здоровье). */
export interface AllowedExercisesDto {
  items: string[];
}

export type { ExclusionReason, ProgramDay, Weekday };
