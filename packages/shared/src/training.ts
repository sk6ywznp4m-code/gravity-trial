/**
 * Тренировки (этап 3): правила безопасности, генерация программы, прогрессия нагрузки, рекорды, расход энергии.
 * Всё считается кодом детерминированно — одинаково на сервере, в Mini App и в будущих мобильных приложениях.
 */
import type { Equipment, FitnessLevel, GoalType, HealthFlag, Weekday } from "./enums.js";
import { WEEKDAYS } from "./enums.js";
import { EXERCISES, getExercise, hasEquipmentFor, type ExerciseDef, type ExerciseLevel, type MovementPattern } from "./exercises.js";

/** Версия генератора: меняется при изменении правил, сохраняется в программе. */
export const PROGRAM_GENERATOR_VERSION = "gen-2026.1";

// ───────────────────────────── Безопасность ─────────────────────────────

export type ExclusionReason = "lower_back" | "hernia" | "knee" | "shoulder" | "cardio" | "pregnancy";

/**
 * Причины, по которым упражнение не назначается автоматически при данных флагах здоровья.
 * Пустой массив — упражнение разрешено.
 */
export function exerciseExclusions(ex: ExerciseDef, flags: readonly HealthFlag[]): ExclusionReason[] {
  const out: ExclusionReason[] = [];
  const l = ex.load;
  // Дискомфорт в пояснице: без осевой нагрузки на позвоночник и без высокой нагрузки на поясницу.
  if (flags.includes("lower_back_discomfort") && (l.spinalAxial || l.lumbar === 2)) out.push("lower_back");
  if (flags.includes("hernia") && (l.spinalAxial || l.lumbar === 2 || l.highStrain)) out.push("hernia");
  if (flags.includes("knee_issues") && (l.knee === 2 || l.impact)) out.push("knee");
  if (flags.includes("shoulder_issues") && l.shoulder === 2) out.push("shoulder");
  if ((flags.includes("hypertension") || flags.includes("heart_condition")) && l.highStrain) out.push("cardio");
  if (flags.includes("pregnancy") && (l.highStrain || l.impact || l.spinalAxial || l.lumbar === 2)) out.push("pregnancy");
  return out;
}

export function isExerciseAllowed(ex: ExerciseDef, flags: readonly HealthFlag[]): boolean {
  return exerciseExclusions(ex, flags).length === 0;
}

/** Флаги, при которых нужен допуск врача и ограничение интенсивности. */
const DOCTOR_FLAGS: readonly HealthFlag[] = ["heart_condition", "hypertension", "pregnancy", "hernia", "kidney_condition", "diabetes"];

export function needsDoctorClearance(flags: readonly HealthFlag[]): boolean {
  return flags.some((f) => DOCTOR_FLAGS.includes(f));
}

/** Потолок субъективной тяжести (RPE) с учётом здоровья. */
export function maxRpeFor(flags: readonly HealthFlag[]): number {
  if (flags.includes("pregnancy") || flags.includes("heart_condition")) return 6;
  if (flags.includes("hypertension") || flags.includes("hernia")) return 7;
  return 9;
}

// ───────────────────────────── Программа ─────────────────────────────

export interface ProgramExercise {
  exerciseId: string;
  sets: number;
  /** Для упражнений на время — секунды. */
  repsMin: number;
  repsMax: number;
  restSec: number;
  /** Целевая тяжесть подхода по шкале RPE (10 — отказ). */
  rpe: number;
}

export interface ProgramDay {
  key: string;
  /** Ключ названия для интерфейса: full_a, upper_a, lower_b… */
  titleKey: string;
  exercises: ProgramExercise[];
}

export interface ProgramExclusion {
  exerciseId: string;
  reasons: ExclusionReason[];
}

export interface TrainingProgram {
  generatorVersion: string;
  split: "full_body" | "upper_lower";
  /** Дни недели тренировок. */
  schedule: Weekday[];
  days: ProgramDay[];
  /** Упражнения, подходящие по оборудованию, но исключённые правилами здоровья. */
  excluded: ProgramExclusion[];
  /** Нужен допуск врача (показывается предупреждение). */
  doctorClearance: boolean;
  maxRpe: number;
}

export interface ProgramInput {
  goal: GoalType;
  fitnessLevel: FitnessLevel;
  daysPerWeek: number;
  sessionMinutes: number;
  equipment: readonly Equipment[];
  healthFlags: readonly HealthFlag[];
  preferredDays?: readonly Weekday[];
}

const LEVEL_RANK: Record<ExerciseLevel, number> = { beginner: 0, intermediate: 1, advanced: 2 };

/** Уровень пользователя → максимальная сложность упражнений. Возвращающимся — как новичкам. */
function userLevelRank(level: FitnessLevel): number {
  return level === "advanced" ? 2 : level === "intermediate" ? 1 : 0;
}

const DEFAULT_SCHEDULE: Record<number, Weekday[]> = {
  1: ["wed"],
  2: ["mon", "thu"],
  3: ["mon", "wed", "fri"],
  4: ["mon", "tue", "thu", "fri"],
  5: ["mon", "tue", "wed", "fri", "sat"],
  6: ["mon", "tue", "wed", "thu", "fri", "sat"],
  7: [...WEEKDAYS],
};

export function buildSchedule(daysPerWeek: number, preferred: readonly Weekday[] = []): Weekday[] {
  const n = Math.max(0, Math.min(7, Math.round(daysPerWeek)));
  if (n === 0) return [];
  const chosen = new Set<Weekday>(preferred.slice(0, n));
  for (const d of DEFAULT_SCHEDULE[n]!) {
    if (chosen.size >= n) break;
    chosen.add(d);
  }
  for (const d of WEEKDAYS) {
    if (chosen.size >= n) break;
    chosen.add(d);
  }
  return WEEKDAYS.filter((d) => chosen.has(d));
}

/** Шаблоны дней: порядок слотов = приоритет (при коротком занятии берутся первые). */
const TEMPLATES: Record<string, MovementPattern[]> = {
  full_a: ["squat", "h_push", "h_pull", "hinge", "core", "v_push", "calves", "conditioning"],
  full_b: ["hinge", "v_pull", "h_push", "lunge", "core", "v_push", "biceps", "conditioning"],
  full_c: ["lunge", "h_pull", "v_push", "squat", "core", "triceps", "h_push", "conditioning"],
  upper_a: ["h_push", "h_pull", "v_push", "v_pull", "biceps", "triceps", "core", "conditioning"],
  upper_b: ["v_pull", "h_push", "h_pull", "v_push", "triceps", "biceps", "core", "conditioning"],
  lower_a: ["squat", "hinge", "lunge", "calves", "core", "conditioning", "core", "hinge"],
  lower_b: ["hinge", "lunge", "squat", "core", "calves", "conditioning", "hinge", "core"],
};

function dayTemplates(daysPerWeek: number): { split: TrainingProgram["split"]; keys: string[] } {
  if (daysPerWeek <= 1) return { split: "full_body", keys: ["full_a"] };
  if (daysPerWeek === 2) return { split: "full_body", keys: ["full_a", "full_b"] };
  if (daysPerWeek === 3) return { split: "full_body", keys: ["full_a", "full_b", "full_c"] };
  if (daysPerWeek === 4) return { split: "upper_lower", keys: ["upper_a", "lower_a", "upper_b", "lower_b"] };
  return { split: "upper_lower", keys: ["upper_a", "lower_a", "full_c", "upper_b", "lower_b"] };
}

/** Сколько упражнений помещается в занятие (разминка ~10 мин, ~8 мин на упражнение). */
export function exercisesPerSession(minutes: number): number {
  return Math.max(3, Math.min(8, Math.round((minutes - 10) / 8)));
}

interface Dose {
  sets: number;
  repsMin: number;
  repsMax: number;
  restSec: number;
}

const COMPOUND_DOSE: Record<GoalType, Dose> = {
  strength: { sets: 4, repsMin: 4, repsMax: 6, restSec: 150 },
  muscle_gain: { sets: 3, repsMin: 6, repsMax: 10, restSec: 120 },
  recomposition: { sets: 3, repsMin: 6, repsMax: 10, restSec: 105 },
  fat_loss: { sets: 3, repsMin: 8, repsMax: 12, restSec: 75 },
  maintenance: { sets: 3, repsMin: 8, repsMax: 12, restSec: 90 },
  general_fitness: { sets: 3, repsMin: 8, repsMax: 12, restSec: 90 },
};

const ACCESSORY_DOSE: Record<GoalType, Dose> = {
  strength: { sets: 3, repsMin: 8, repsMax: 12, restSec: 75 },
  muscle_gain: { sets: 3, repsMin: 10, repsMax: 15, restSec: 60 },
  recomposition: { sets: 3, repsMin: 10, repsMax: 15, restSec: 60 },
  fat_loss: { sets: 2, repsMin: 12, repsMax: 15, restSec: 45 },
  maintenance: { sets: 2, repsMin: 10, repsMax: 15, restSec: 60 },
  general_fitness: { sets: 2, repsMin: 10, repsMax: 15, restSec: 60 },
};

function doseFor(ex: ExerciseDef, input: ProgramInput, maxRpe: number): ProgramExercise {
  const beginner = userLevelRank(input.fitnessLevel) === 0;
  let dose: Dose;
  if (ex.mode === "time") {
    dose = ex.pattern === "conditioning" ? { sets: 3, repsMin: 30, repsMax: 45, restSec: 45 } : { sets: 3, repsMin: 20, repsMax: 40, restSec: 45 };
  } else if (ex.compound && ex.weighted) {
    dose = { ...COMPOUND_DOSE[input.goal] };
  } else if (ex.compound) {
    // Многосуставные с собственным весом: повторы выше, чем со штангой.
    dose = { ...COMPOUND_DOSE[input.goal], repsMin: Math.max(COMPOUND_DOSE[input.goal].repsMin, 6), repsMax: Math.max(COMPOUND_DOSE[input.goal].repsMax, 12) };
  } else {
    dose = { ...ACCESSORY_DOSE[input.goal] };
  }
  if (beginner) dose.sets = Math.min(dose.sets, ex.compound ? 3 : 2);
  const baseRpe = beginner ? 7 : 8;
  return { exerciseId: ex.id, sets: dose.sets, repsMin: dose.repsMin, repsMax: dose.repsMax, restSec: dose.restSec, rpe: Math.min(baseRpe, maxRpe) };
}

/** Подходящие упражнения для паттерна, лучшие — первыми. */
export function candidatesFor(pattern: MovementPattern, input: Pick<ProgramInput, "equipment" | "healthFlags" | "fitnessLevel">): ExerciseDef[] {
  const maxLevel = userLevelRank(input.fitnessLevel);
  return EXERCISES.filter(
    (e) => e.pattern === pattern && hasEquipmentFor(e, input.equipment) && isExerciseAllowed(e, input.healthFlags) && LEVEL_RANK[e.level] <= maxLevel,
  ).sort((a, b) => {
    // Предпочтение: упражнения с весом (если есть оборудование) — нагрузку проще прогрессировать; затем порядок каталога.
    if (a.weighted !== b.weighted) return a.weighted ? -1 : 1;
    return EXERCISES.indexOf(a) - EXERCISES.indexOf(b);
  });
}

/**
 * Генерация программы по цели, расписанию, оборудованию и ограничениям здоровья.
 * Рискованные при данных флагах упражнения не назначаются; список исключённых возвращается для интерфейса.
 */
export function generateProgram(input: ProgramInput): TrainingProgram {
  const flags = input.healthFlags;
  const maxRpe = maxRpeFor(flags);
  const schedule = buildSchedule(input.daysPerWeek, input.preferredDays);
  const equipment: Equipment[] = input.equipment.length ? [...input.equipment] : ["none"];
  const { split, keys } = dayTemplates(schedule.length);
  const perSession = exercisesPerSession(input.sessionMinutes);
  // Кардио-«финишер» — для снижения веса и общей формы; при силовой цели место отдаётся основным упражнениям.
  const wantsConditioning = input.goal === "fat_loss" || input.goal === "general_fitness" || input.goal === "recomposition";

  const days: ProgramDay[] =
    schedule.length === 0
      ? []
      : keys.map((titleKey, dayIndex) => {
          const used = new Set<string>();
          const exercises: ProgramExercise[] = [];
          const pickFor = (pattern: MovementPattern) => {
            const options = candidatesFor(pattern, { ...input, equipment }).filter((e) => !used.has(e.id));
            if (!options.length) return;
            // Разнообразие между днями: чередуем два лучших равноценных варианта (не меняем гантели на собственный вес).
            const best = options[0]!;
            const peers = options.filter((e) => e.weighted === best.weighted && e.compound === best.compound);
            const pick = peers[dayIndex % Math.min(2, peers.length)]!;
            used.add(pick.id);
            exercises.push(doseFor(pick, input, maxRpe));
          };
          // Последнее место — под «финишер», если он нужен и занятие не слишком короткое.
          const finisher = wantsConditioning && perSession >= 4;
          const strengthSlots = perSession - (finisher ? 1 : 0);
          for (const pattern of TEMPLATES[titleKey]!) {
            if (exercises.length >= strengthSlots) break;
            if (pattern !== "conditioning") pickFor(pattern);
          }
          if (finisher) pickFor("conditioning");
          return { key: String.fromCharCode(65 + dayIndex), titleKey, exercises };
        });

  const excluded: ProgramExclusion[] = EXERCISES.filter((e) => hasEquipmentFor(e, equipment))
    .map((e) => ({ exerciseId: e.id, reasons: exerciseExclusions(e, flags) }))
    .filter((x) => x.reasons.length > 0);

  return { generatorVersion: PROGRAM_GENERATOR_VERSION, split, schedule, days, excluded, doctorClearance: needsDoctorClearance(flags), maxRpe };
}

/** Безопасные замены упражнения: тот же паттерн, есть оборудование, разрешено здоровьем. */
export function alternativesFor(exerciseId: string, input: Pick<ProgramInput, "equipment" | "healthFlags" | "fitnessLevel">): ExerciseDef[] {
  const ex = getExercise(exerciseId);
  if (!ex) return [];
  const equipment: Equipment[] = input.equipment.length ? [...input.equipment] : ["none"];
  return candidatesFor(ex.pattern, { ...input, equipment }).filter((e) => e.id !== exerciseId);
}

// ───────────────────────────── Расписание ─────────────────────────────

const JS_DAY_TO_WEEKDAY: Weekday[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

export function weekdayOf(isoDate: string): Weekday {
  const [y, m, d] = isoDate.split("-").map(Number) as [number, number, number];
  return JS_DAY_TO_WEEKDAY[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]!;
}

function addDays(isoDate: string, n: number): string {
  const [y, m, d] = isoDate.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Ближайшая дата тренировки по расписанию начиная с `from` (включительно). */
export function nextScheduledDate(schedule: readonly Weekday[], from: string): string | null {
  if (!schedule.length) return null;
  for (let i = 0; i < 7; i++) {
    const d = addDays(from, i);
    if (schedule.includes(weekdayOf(d))) return d;
  }
  return null;
}

/** Понедельник недели, к которой относится дата. */
export function weekStart(isoDate: string): string {
  const idx = (WEEKDAYS as readonly string[]).indexOf(weekdayOf(isoDate));
  return addDays(isoDate, -idx);
}

// ───────────────────────────── Прогрессия и рекорды ─────────────────────────────

export interface LoggedSet {
  weightKg: number | null;
  reps: number | null;
  durationSec: number | null;
  completed: boolean;
}

export type SuggestionReason = "start" | "increase" | "repeat" | "add_reps" | "deload";

export interface SetSuggestion {
  weightKg: number | null;
  /** Цель на подход (повторы или секунды). */
  target: number;
  reason: SuggestionReason;
}

const round = (n: number, step: number) => Math.round(n / step) * step;

/**
 * Двойная прогрессия: сначала добираем повторы до верхней границы во всех подходах,
 * затем добавляем вес (шаг упражнения) и возвращаемся к нижней границе.
 * Если нижняя граница не выполнена две тренировки подряд — снижаем вес на шаг (разгрузка).
 */
export function suggestNext(ex: ExerciseDef, plan: Pick<ProgramExercise, "repsMin" | "repsMax">, last: readonly LoggedSet[], previous: readonly LoggedSet[] = []): SetSuggestion {
  const done = last.filter((s) => s.completed);
  if (!done.length) return { weightKg: null, target: plan.repsMin, reason: "start" };
  if (ex.mode === "time") {
    const best = Math.max(...done.map((s) => s.durationSec ?? 0));
    return best >= plan.repsMax ? { weightKg: null, target: plan.repsMax, reason: "repeat" } : { weightKg: null, target: Math.min(plan.repsMax, best + 5), reason: "add_reps" };
  }
  const reps = done.map((s) => s.reps ?? 0);
  const weight = Math.max(...done.map((s) => s.weightKg ?? 0));
  const weighted = ex.weighted && weight > 0;
  const allTop = reps.every((r) => r >= plan.repsMax) && done.length >= 1;
  const anyFail = reps.some((r) => r < plan.repsMin);
  if (!weighted) {
    const minReps = Math.min(...reps);
    return { weightKg: null, target: allTop ? plan.repsMax + 2 : Math.min(minReps + 1, plan.repsMax), reason: "add_reps" };
  }
  if (allTop) return { weightKg: round(weight + ex.incrementKg, 0.5), target: plan.repsMin, reason: "increase" };
  const prevFail = previous.filter((s) => s.completed).some((s) => (s.reps ?? 0) < plan.repsMin);
  if (anyFail && prevFail) return { weightKg: Math.max(0, round(weight - ex.incrementKg, 0.5)), target: plan.repsMin, reason: "deload" };
  return { weightKg: weight, target: Math.min(Math.min(...reps) + 1, plan.repsMax), reason: "repeat" };
}

/** Оценка одноповторного максимума (формула Эпли); надёжна до ~12 повторов. */
export function estimateOneRepMax(weightKg: number, reps: number): number | null {
  if (!(weightKg > 0) || !(reps >= 1) || reps > 12) return null;
  return reps === 1 ? weightKg : weightKg * (1 + reps / 30);
}

export type RecordKind = "e1rm" | "reps" | "duration";

export interface ExerciseBest {
  kind: RecordKind;
  value: number;
}

/** Лучший результат подходов упражнения: e1RM для упражнений с весом, повторы — без веса, время — на время. */
export function bestOf(ex: ExerciseDef, sets: readonly LoggedSet[]): ExerciseBest | null {
  const done = sets.filter((s) => s.completed);
  if (!done.length) return null;
  if (ex.mode === "time") {
    const v = Math.max(...done.map((s) => s.durationSec ?? 0));
    return v > 0 ? { kind: "duration", value: v } : null;
  }
  const e1 = done.map((s) => estimateOneRepMax(s.weightKg ?? 0, s.reps ?? 0)).filter((v): v is number => v !== null);
  if (ex.weighted && e1.length) return { kind: "e1rm", value: Math.round(Math.max(...e1) * 10) / 10 };
  const r = Math.max(...done.map((s) => s.reps ?? 0));
  return r > 0 ? { kind: "reps", value: r } : null;
}

/** Новый рекорд, если результат лучше прошлого того же вида (первая тренировка — не рекорд). */
export function isNewRecord(current: ExerciseBest | null, previous: ExerciseBest | null): boolean {
  return Boolean(current && previous && current.kind === previous.kind && current.value > previous.value);
}

/** Объём тренировки: сумма вес × повторы по выполненным подходам, кг. */
export function workoutVolumeKg(sets: readonly LoggedSet[]): number {
  return Math.round(sets.filter((s) => s.completed).reduce((sum, s) => sum + (s.weightKg ?? 0) * (s.reps ?? 0), 0));
}

/**
 * Расход энергии на тренировку (нетто, сверх покоя), ккал — оценка, source "calculated".
 * Та же модель, что в норме калорий (RESISTANCE_TRAINING_NET_MET), поэтому плановые тренировки
 * уже учтены в норме и повторно к ней не прибавляются.
 */
export function workoutKcal(weightKg: number, minutes: number, netMet = 4): number {
  if (!(weightKg > 0) || !(minutes > 0)) return 0;
  return Math.round(netMet * weightKg * (Math.min(minutes, 240) / 60));
}
