/**
 * Дополнения к тренировкам (по просьбам владельца, 2026-12-15):
 * группы мышц и замены внутри группы, своя программа (проверка дня), разминка перед тренировкой,
 * разминочные подходы с лёгкими весами, таймер отдыха.
 * Правила здоровья те же, что у генератора программы: запрещённое по флагам упражнение не ставится ни при каких правках.
 */
import type { Equipment, HealthFlag } from "./enums.js";
import { EXERCISES, getExercise, hasEquipmentFor, type ExerciseDef, type MovementPattern } from "./exercises.js";
import { isExerciseAllowed, maxRpeFor, type ProgramExercise } from "./training.js";

// ───────────────────────────── Группы мышц ─────────────────────────────

export const EXERCISE_GROUPS = ["legs", "chest", "back", "shoulders", "arms", "core", "cardio"] as const;
export type ExerciseGroup = (typeof EXERCISE_GROUPS)[number];

const GROUP_BY_PATTERN: Record<MovementPattern, ExerciseGroup> = {
  squat: "legs",
  lunge: "legs",
  hinge: "legs",
  calves: "legs",
  h_push: "chest",
  v_push: "shoulders",
  h_pull: "back",
  v_pull: "back",
  biceps: "arms",
  triceps: "arms",
  core: "core",
  conditioning: "cardio",
};

export function exerciseGroup(ex: Pick<ExerciseDef, "pattern">): ExerciseGroup {
  return GROUP_BY_PATTERN[ex.pattern];
}

export interface UserTrainingLimits {
  equipment: readonly Equipment[];
  healthFlags: readonly HealthFlag[];
}

/**
 * Упражнения, которые пользователь может поставить сам: есть оборудование и нет запрета по здоровью.
 * Уровень сложности не ограничиваем — выбор за пользователем (генератор по-прежнему подбирает по уровню).
 */
export function allowedExercises(limits: UserTrainingLimits): ExerciseDef[] {
  const equipment: Equipment[] = limits.equipment.length ? [...limits.equipment] : ["none"];
  return EXERCISES.filter((e) => hasEquipmentFor(e, equipment) && isExerciseAllowed(e, limits.healthFlags));
}

/** Замены упражнения: вся его группа мышц; сначала тот же тип движения, потом остальные. */
export function groupAlternatives(exerciseId: string, limits: UserTrainingLimits): ExerciseDef[] {
  const ex = getExercise(exerciseId);
  if (!ex) return [];
  const group = exerciseGroup(ex);
  return allowedExercises(limits)
    .filter((e) => e.id !== ex.id && exerciseGroup(e) === group)
    .sort((a, b) => Number(b.pattern === ex.pattern) - Number(a.pattern === ex.pattern) || EXERCISES.indexOf(a) - EXERCISES.indexOf(b));
}

// ───────────────────────────── Своя программа ─────────────────────────────

export const PROGRAM_DAY_LIMITS = { minExercises: 1, maxExercises: 12, sets: [1, 10], reps: [1, 50], seconds: [5, 600], rest: [15, 600] } as const;

export interface ProgramDayEdit {
  exerciseId: string;
  sets: number;
  repsMin: number;
  repsMax: number;
  restSec: number;
}

export type ProgramDayError = "unknown_exercise" | "exercise_not_allowed" | "exercise_duplicate" | "too_few" | "too_many" | "bad_dose";

/**
 * Проверка и нормализация дня, который пользователь собрал сам.
 * RPE не редактируется: сохраняется для оставшихся упражнений, для новых — 8, и не выше предела по здоровью.
 */
export function normalizeProgramDay(
  edits: readonly ProgramDayEdit[],
  limits: UserTrainingLimits,
  previous: readonly ProgramExercise[] = [],
): { ok: true; exercises: ProgramExercise[] } | { ok: false; error: ProgramDayError; exerciseId?: string } {
  if (edits.length < PROGRAM_DAY_LIMITS.minExercises) return { ok: false, error: "too_few" };
  if (edits.length > PROGRAM_DAY_LIMITS.maxExercises) return { ok: false, error: "too_many" };
  const allowed = new Set(allowedExercises(limits).map((e) => e.id));
  const maxRpe = maxRpeFor(limits.healthFlags);
  const seen = new Set<string>();
  const out: ProgramExercise[] = [];
  for (const e of edits) {
    const def = getExercise(e.exerciseId);
    if (!def) return { ok: false, error: "unknown_exercise", exerciseId: e.exerciseId };
    if (!allowed.has(def.id)) return { ok: false, error: "exercise_not_allowed", exerciseId: def.id };
    if (seen.has(def.id)) return { ok: false, error: "exercise_duplicate", exerciseId: def.id };
    seen.add(def.id);
    const [lo, hi] = def.mode === "time" ? PROGRAM_DAY_LIMITS.seconds : PROGRAM_DAY_LIMITS.reps;
    const inRange = (n: number, [a, b]: readonly [number, number]) => Number.isInteger(n) && n >= a && n <= b;
    if (!inRange(e.sets, PROGRAM_DAY_LIMITS.sets) || !inRange(e.repsMin, [lo, hi]) || !inRange(e.repsMax, [lo, hi]) || e.repsMin > e.repsMax || !inRange(e.restSec, PROGRAM_DAY_LIMITS.rest)) {
      return { ok: false, error: "bad_dose", exerciseId: def.id };
    }
    const prevRpe = previous.find((p) => p.exerciseId === def.id)?.rpe;
    out.push({ exerciseId: def.id, sets: e.sets, repsMin: e.repsMin, repsMax: e.repsMax, restSec: e.restSec, rpe: Math.min(prevRpe ?? 8, maxRpe) });
  }
  return { ok: true, exercises: out };
}

/** Дозировка по умолчанию для упражнения, добавленного вручную. */
export function defaultDose(ex: ExerciseDef): ProgramDayEdit {
  if (ex.mode === "time") return { exerciseId: ex.id, sets: 3, repsMin: 30, repsMax: 45, restSec: 60 };
  return ex.compound ? { exerciseId: ex.id, sets: 3, repsMin: 6, repsMax: 10, restSec: 150 } : { exerciseId: ex.id, sets: 3, repsMin: 10, repsMax: 15, restSec: 90 };
}

// ───────────────────────────── Таймер отдыха ─────────────────────────────

/** По просьбе владельца — 2,5 минуты по умолчанию. 0 — брать отдых из программы упражнения. */
export const REST_TIMER_DEFAULT_SEC = 150;
export const REST_TIMER_OPTIONS = [0, 60, 90, 120, 150, 180, 240] as const;

export function restFor(preferenceSec: number | null | undefined, planSec: number): number {
  const p = preferenceSec ?? REST_TIMER_DEFAULT_SEC;
  return p > 0 ? p : planSec;
}

// ───────────────────────────── Разминка ─────────────────────────────

export type WarmupStepKey =
  | "cardio"
  | "neck"
  | "shoulder_circles"
  | "arm_swings"
  | "cat_camel"
  | "hip_circles"
  | "leg_swings"
  | "bw_squat"
  | "glute_bridge"
  | "ankle_circles"
  | "wall_slides";

export interface WarmupStep {
  key: WarmupStepKey;
  /** Секунды (unit = "sec") или повторы на сторону/всего (unit = "reps"). */
  amount: number;
  unit: "sec" | "reps";
}

const LOWER: MovementPattern[] = ["squat", "lunge", "hinge", "calves"];
const UPPER: MovementPattern[] = ["h_push", "v_push", "h_pull", "v_pull", "biceps", "triceps"];

/**
 * Общая разминка 6–8 минут под упражнения дня: лёгкое кардио, суставы, динамическая растяжка.
 * Без прыжков и без веса. При проблемах с коленями приседания заменяются ягодичным мостом.
 */
export function warmupPlan(exerciseIds: readonly string[], flags: readonly HealthFlag[] = []): WarmupStep[] {
  const patterns = new Set(exerciseIds.map((id) => getExercise(id)?.pattern).filter(Boolean) as MovementPattern[]);
  const lower = LOWER.some((p) => patterns.has(p));
  const upper = UPPER.some((p) => patterns.has(p)) || !lower;
  const steps: WarmupStep[] = [
    { key: "cardio", amount: 180, unit: "sec" },
    { key: "neck", amount: 6, unit: "reps" },
    { key: "shoulder_circles", amount: 10, unit: "reps" },
  ];
  if (upper) steps.push({ key: "arm_swings", amount: 10, unit: "reps" }, { key: "wall_slides", amount: 8, unit: "reps" });
  steps.push({ key: "cat_camel", amount: 8, unit: "reps" }, { key: "hip_circles", amount: 8, unit: "reps" });
  if (lower) {
    steps.push({ key: "leg_swings", amount: 10, unit: "reps" }, { key: "ankle_circles", amount: 8, unit: "reps" });
    steps.push(flags.includes("knee_issues") ? { key: "glute_bridge", amount: 12, unit: "reps" } : { key: "bw_squat", amount: 10, unit: "reps" });
  }
  return steps;
}

/** Примерная длительность разминки, минуты (≈ 3 с на повтор, по обе стороны для махов). */
export function warmupMinutes(steps: readonly WarmupStep[]): number {
  const sec = steps.reduce((s, x) => s + (x.unit === "sec" ? x.amount : x.amount * 4), 0);
  return Math.max(1, Math.round(sec / 60));
}

// ───────────────────────────── Разминочные подходы ─────────────────────────────

export interface WarmupSet {
  weightKg: number;
  reps: number;
}

const BAR_KG = 20;

/**
 * Разминочные подходы перед рабочим весом: лёгкие веса, мало повторов, без утомления.
 * Базовые: (гриф) → 40 % × 8 → 60 % × 5 → 80 % × 3; изолирующие — 50 % × 10. Только веса заметно ниже рабочего.
 */
export function warmupSets(ex: ExerciseDef, workingKg: number | null | undefined): WarmupSet[] {
  if (!ex.weighted || ex.mode !== "reps" || !workingKg || workingKg < 10) return [];
  const barbell = ex.needs.length > 0 && ex.needs.every((v) => v.includes("barbell"));
  const step = barbell ? 2.5 : Math.max(0.5, ex.incrementKg);
  const round = (kg: number) => Math.round(kg / step) * step;
  const scheme: [number, number][] = ex.compound ? [[0.4, 8], [0.6, 5], [0.8, 3]] : [[0.5, 10]];
  const out: WarmupSet[] = [];
  if (barbell && workingKg >= 40) out.push({ weightKg: BAR_KG, reps: 10 });
  for (const [pct, reps] of scheme) {
    const kg = round(workingKg * pct);
    if (kg <= 0 || kg > workingKg * 0.85) continue;
    if (barbell && kg <= BAR_KG) continue;
    if (out.some((s) => s.weightKg === kg)) continue;
    out.push({ weightKg: kg, reps });
  }
  return out;
}
