import { createHash } from "node:crypto";
import {
  allowedExercises,
  bestOf,
  defaultDose,
  groupAlternatives,
  normalizeProgramDay,
  warmupPlan,
  type ProgramDayUpdateInput,
  generateProgram,
  getExercise,
  isExerciseAllowed,
  nextScheduledDate,
  suggestNext,
  weekStart,
  WEEKDAYS,
  workoutKcal,
  workoutVolumeKg,
  type Equipment,
  type FitnessLevel,
  type GoalType,
  type HealthFlag,
  type LoggedSet,
  type ProgramExercise,
  type ProgramInput,
  type TrainingProgram,
  type Weekday,
  type WorkoutExerciseDto,
  type WorkoutFinishInput,
  type WorkoutHistoryDto,
  type WorkoutProgramDto,
  type WorkoutProgramResponse,
  type WorkoutRecordDto,
  type WorkoutSessionDto,
  type WorkoutSetDto,
  type WorkoutSetUpdateInput,
  type WorkoutWeekDto,
  type NextWorkoutDto,
} from "@form/shared";
import type { Db, Prisma } from "../db.js";
import { AppError, notFound } from "../lib/errors.js";
import { recordActivity } from "./activity.js";
import { saveProfile } from "./profile.js";
import { fromDbDate, toDbDate, todayFor } from "./time.js";
import { hasConsent } from "./users.js";

type Tx = Db | Prisma.TransactionClient;

/** Данные анкеты для генерации; флаги здоровья — только при согласии health_data. */
async function programInputFor(db: Db, userId: string): Promise<{ input: ProgramInput; healthAware: boolean } | null> {
  const [profile, goal, health, healthAware] = await Promise.all([
    db.userProfile.findUnique({ where: { userId } }),
    db.userGoal.findFirst({ where: { userId, isActive: true }, orderBy: { startedAt: "desc" } }),
    db.healthConstraint.findUnique({ where: { userId } }),
    hasConsent(db, userId, "health_data"),
  ]);
  if (!profile?.onboardingCompletedAt || !goal) return null;
  return {
    healthAware,
    input: {
      goal: goal.type as GoalType,
      fitnessLevel: profile.fitnessLevel as FitnessLevel,
      daysPerWeek: profile.trainingDaysPerWeek,
      sessionMinutes: profile.sessionMinutes,
      equipment: profile.equipment as Equipment[],
      healthFlags: healthAware ? ((health?.flags ?? []) as HealthFlag[]) : [],
      preferredDays: profile.preferredDays as Weekday[],
    },
  };
}

/** Отпечаток входа: меняется анкета — меняется отпечаток (сами данные о здоровье не сохраняются). */
function inputKeyOf(input: ProgramInput, version: string): string {
  const norm = {
    v: version,
    g: input.goal,
    l: input.fitnessLevel,
    d: input.daysPerWeek,
    m: input.sessionMinutes,
    e: [...input.equipment].sort(),
    h: [...input.healthFlags].sort(),
    p: [...(input.preferredDays ?? [])].sort(),
  };
  return createHash("sha256").update(JSON.stringify(norm)).digest("hex").slice(0, 24);
}

async function createProgram(db: Db, userId: string, input: ProgramInput) {
  const program = generateProgram(input);
  return db.$transaction(async (tx) => {
    await tx.trainingProgram.updateMany({ where: { userId, active: true }, data: { active: false } });
    return tx.trainingProgram.create({
      data: {
        userId,
        generatorVersion: program.generatorVersion,
        inputKey: inputKeyOf(input, program.generatorVersion),
        program: program as unknown as Prisma.InputJsonValue,
      },
    });
  });
}

async function userToday(db: Tx, userId: string): Promise<string> {
  const u = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { timeZone: true } });
  return todayFor(u.timeZone);
}

export async function weekSummary(db: Tx, userId: string, today: string, planned: number): Promise<WorkoutWeekDto> {
  const done = await db.workoutSession.count({ where: { userId, status: "completed", localDate: { gte: toDbDate(weekStart(today)) } } });
  return { done, planned };
}

async function nextWorkout(db: Tx, userId: string, programId: string, program: TrainingProgram, today: string): Promise<NextWorkoutDto | null> {
  if (!program.days.length) return null;
  const [completed, inProgress, doneToday] = await Promise.all([
    db.workoutSession.count({ where: { userId, programId, status: "completed" } }),
    db.workoutSession.findFirst({ where: { userId, status: "in_progress" }, select: { id: true, dayKey: true } }),
    db.workoutSession.count({ where: { userId, status: "completed", localDate: toDbDate(today) } }),
  ]);
  const day = (inProgress && program.days.find((d) => d.key === inProgress.dayKey)) || program.days[completed % program.days.length]!;
  const from = doneToday > 0 ? addDaysIso(today, 1) : today;
  const date = nextScheduledDate(program.schedule, from) ?? today;
  return {
    dayKey: day.key,
    titleKey: day.titleKey,
    date,
    isToday: date === today,
    exerciseCount: day.exercises.length,
    inProgressSessionId: inProgress?.id ?? null,
  };
}

function addDaysIso(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/**
 * Активная программа. Если анкета изменилась: программа без ручных правок пересоздаётся автоматически,
 * с ручными правками — помечается «устаревшей» (пользователь решает сам).
 */
/** `today` — локальная дата, для которой считать «следующую тренировку» (по умолчанию — сегодня пользователя). */
export async function getActiveProgram(db: Db, userId: string, opts: { regenerate?: boolean; today?: string } = {}): Promise<WorkoutProgramResponse> {
  const src = await programInputFor(db, userId);
  if (!src) return { program: null, reason: "onboarding_required" };
  if (src.input.daysPerWeek <= 0) return { program: null, reason: "no_training_days" };
  const key = inputKeyOf(src.input, generateProgram(src.input).generatorVersion);
  let row = await db.trainingProgram.findFirst({ where: { userId, active: true } });
  if (!row || opts.regenerate || (row.inputKey !== key && !row.customized)) {
    row = await createProgram(db, userId, src.input);
  }
  const program = row.program as unknown as TrainingProgram;
  const today = opts.today ?? (await userToday(db, userId));
  const dto: WorkoutProgramDto = {
    ...program,
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    outdated: row.inputKey !== key,
    customized: row.customized,
    healthAware: src.healthAware,
    next: await nextWorkout(db, userId, row.id, program, today),
    week: await weekSummary(db, userId, today, program.schedule.length),
  };
  return { program: dto, reason: null };
}

/**
 * Смена дней тренировок. Число дней то же — у программы меняется только расписание (ручные замены упражнений сохраняются).
 * Число дней другое — программа составляется заново (другой сплит). Норма калорий пересчитывается, как при изменении анкеты.
 */
export async function setTrainingSchedule(db: Db, userId: string, days: Weekday[]): Promise<WorkoutProgramResponse> {
  const before = await programInputFor(db, userId);
  if (!before) throw new AppError(409, "profile_incomplete", "Сначала пройдите анкету");
  const sorted = WEEKDAYS.filter((d) => days.includes(d));
  await saveProfile(db, userId, { preferredDays: sorted, trainingDaysPerWeek: sorted.length }, { complete: false });

  const row = await db.trainingProgram.findFirst({ where: { userId, active: true } });
  const program = row?.program as unknown as TrainingProgram | undefined;
  if (!row || !program || program.schedule.length !== sorted.length) return getActiveProgram(db, userId, { regenerate: true });

  const after = (await programInputFor(db, userId))!;
  const version = program.generatorVersion;
  // Отпечаток обновляем, только если программа была актуальна (иначе «устарела» по другой причине — пусть решает пользователь).
  const wasCurrent = row.inputKey === inputKeyOf(before.input, version);
  await db.trainingProgram.update({
    where: { id: row.id },
    data: {
      program: { ...program, schedule: sorted } as unknown as Prisma.InputJsonValue,
      ...(wasCurrent && { inputKey: inputKeyOf(after.input, version) }),
    },
  });
  return getActiveProgram(db, userId);
}

/** Безопасные замены упражнения по текущей анкете: вся группа мышц (тот же тип движения — первым). */
export async function exerciseAlternatives(db: Db, userId: string, exerciseId: string): Promise<string[]> {
  const src = await programInputFor(db, userId);
  if (!src) throw new AppError(409, "profile_incomplete", "Сначала пройдите анкету");
  return groupAlternatives(exerciseId, src.input).map((e) => e.id);
}

/** Упражнения, которые можно поставить в свою программу (оборудование + ограничения здоровья). */
export async function allowedExerciseIds(db: Db, userId: string): Promise<string[]> {
  const src = await programInputFor(db, userId);
  if (!src) throw new AppError(409, "profile_incomplete", "Сначала пройдите анкету");
  return allowedExercises(src.input).map((e) => e.id);
}

async function activeProgramRow(db: Db, userId: string) {
  const row = await db.trainingProgram.findFirst({ where: { userId, active: true } });
  if (!row) throw notFound("program");
  return { row, program: row.program as unknown as TrainingProgram };
}

/** Ручная замена упражнения в программе — на безопасное упражнение той же группы мышц. */
export async function replaceProgramExercise(db: Db, userId: string, input: { dayKey: string; index: number; exerciseId: string }) {
  const src = await programInputFor(db, userId);
  if (!src) throw new AppError(409, "profile_incomplete", "Сначала пройдите анкету");
  const { row, program } = await activeProgramRow(db, userId);
  const day = program.days.find((d) => d.key === input.dayKey);
  const current = day?.exercises[input.index];
  if (!day || !current) throw notFound("exercise");
  const allowed = groupAlternatives(current.exerciseId, src.input).map((e) => e.id);
  if (!allowed.includes(input.exerciseId)) {
    throw new AppError(422, "exercise_not_allowed", "Это упражнение нельзя поставить сюда: другая группа мышц, нет оборудования или есть ограничение по здоровью");
  }
  if (day.exercises.some((e, i) => i !== input.index && e.exerciseId === input.exerciseId)) {
    throw new AppError(409, "exercise_duplicate", "Это упражнение уже есть в тренировке");
  }
  const next = getExercise(input.exerciseId)!;
  const prev = getExercise(current.exerciseId)!;
  // Дозировка сохраняется; если меняется тип (повторы ↔ время) или базовое ↔ изолирующее — дозировка по умолчанию.
  const dose: ProgramExercise =
    next.mode === prev.mode && next.compound === prev.compound ? { ...current, exerciseId: next.id } : { ...current, ...defaultDose(next) };
  day.exercises[input.index] = dose;
  await db.trainingProgram.update({ where: { id: row.id }, data: { program: program as unknown as Prisma.InputJsonValue, customized: true } });
  return getActiveProgram(db, userId);
}

const DAY_ERRORS: Record<string, [number, string]> = {
  unknown_exercise: [422, "Неизвестное упражнение"],
  exercise_not_allowed: [422, "Это упражнение нельзя поставить: нет оборудования или есть ограничение по здоровью"],
  exercise_duplicate: [409, "Упражнение повторяется в тренировке"],
  too_few: [422, "В тренировке должно остаться хотя бы одно упражнение"],
  too_many: [422, "Не больше 12 упражнений в тренировке"],
  bad_dose: [422, "Проверьте подходы, повторы и отдых"],
};

/** Своя программа: пользователь собирает день сам (порядок, упражнения, дозировка); правила здоровья проверяются. */
export async function updateProgramDay(db: Db, userId: string, dayKey: string, input: ProgramDayUpdateInput) {
  const src = await programInputFor(db, userId);
  if (!src) throw new AppError(409, "profile_incomplete", "Сначала пройдите анкету");
  const { row, program } = await activeProgramRow(db, userId);
  const day = program.days.find((d) => d.key === dayKey);
  if (!day) throw notFound("day");
  const r = normalizeProgramDay(input.exercises, src.input, day.exercises);
  if (!r.ok) {
    const [status, message] = DAY_ERRORS[r.error]!;
    throw new AppError(status, r.error, message);
  }
  day.exercises = r.exercises;
  await db.trainingProgram.update({ where: { id: row.id }, data: { program: program as unknown as Prisma.InputJsonValue, customized: true } });
  return getActiveProgram(db, userId);
}

/** Отзыв согласия health_data: программы содержат производные от данных о здоровье — удаляем. */
export async function deleteProgramsOnHealthRevoke(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  await tx.trainingProgram.deleteMany({ where: { userId } });
}

// ───────────────────────────── Тренировка ─────────────────────────────

type SessionRow = Prisma.WorkoutSessionGetPayload<{ include: { sets: true } }>;

const setToDto = (s: SessionRow["sets"][number]): WorkoutSetDto => ({
  id: s.id,
  setIndex: s.setIndex,
  weightKg: s.weightKg,
  reps: s.reps,
  durationSec: s.durationSec,
  rpe: s.rpe,
  completed: s.completed,
});

const toLogged = (s: { weightKg: number | null; reps: number | null; durationSec: number | null; completed: boolean }): LoggedSet => ({
  weightKg: s.weightKg,
  reps: s.reps,
  durationSec: s.durationSec,
  completed: s.completed,
});

/** Подходы упражнения из последних завершённых тренировок (не считая текущей), новые — первыми. */
async function history(db: Tx, userId: string, exerciseId: string, excludeSessionId: string | null, sessions = 2) {
  const rows = await db.workoutSet.findMany({
    where: { userId, exerciseId, completed: true, session: { status: "completed", ...(excludeSessionId ? { id: { not: excludeSessionId } } : {}) } },
    include: { session: { select: { id: true, localDate: true, finishedAt: true } } },
    orderBy: [{ session: { localDate: "desc" } }, { session: { finishedAt: "desc" } }, { setIndex: "asc" }],
    take: 60,
  });
  const out: { date: string; sets: LoggedSet[] }[] = [];
  let currentId: string | null = null;
  for (const r of rows) {
    if (r.session.id !== currentId) {
      if (out.length >= sessions) break;
      currentId = r.session.id;
      out.push({ date: fromDbDate(r.session.localDate), sets: [] });
    }
    out[out.length - 1]!.sets.push(toLogged(r));
  }
  return out;
}

async function sessionToDto(db: Tx, userId: string, row: SessionRow): Promise<WorkoutSessionDto> {
  const plan = row.plan as unknown as ProgramExercise[];
  const exercises: WorkoutExerciseDto[] = [];
  for (const [index, p] of plan.entries()) {
    const ex = getExercise(p.exerciseId);
    const h = row.status === "in_progress" ? await history(db, userId, p.exerciseId, row.id) : [];
    exercises.push({
      index,
      exerciseId: p.exerciseId,
      plan: p,
      suggestion: ex && row.status === "in_progress" ? suggestNext(ex, p, h[0]?.sets ?? [], h[1]?.sets ?? []) : null,
      last: h[0] ?? null,
      sets: row.sets.filter((s) => s.exerciseIndex === index).sort((a, b) => a.setIndex - b.setIndex).map(setToDto),
    });
  }
  const localDate = fromDbDate(row.localDate);
  let beyondPlan = false;
  if (row.status === "completed") {
    const profile = await db.userProfile.findUnique({ where: { userId }, select: { trainingDaysPerWeek: true } });
    const before = await db.workoutSession.count({
      where: { userId, status: "completed", localDate: { gte: toDbDate(weekStart(localDate)), lte: row.localDate }, finishedAt: { lt: row.finishedAt! } },
    });
    beyondPlan = before + 1 > (profile?.trainingDaysPerWeek ?? 0);
  }
  return {
    id: row.id,
    status: row.status,
    dayKey: row.dayKey,
    titleKey: row.titleKey,
    localDate,
    startedAt: row.startedAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
    durationMin: row.durationMin,
    rpe: row.rpe,
    notes: row.notes,
    kcalEstimate: row.kcalEstimate,
    beyondPlan,
    volumeKg: row.volumeKg,
    exercises,
    warmup: row.status === "in_progress" ? warmupPlan(plan.map((p) => p.exerciseId), await healthFlagsFor(db, userId)) : null,
  };
}

/** Флаги здоровья — только при согласии health_data (для разминки). */
async function healthFlagsFor(db: Tx, userId: string): Promise<HealthFlag[]> {
  if (!(await hasConsent(db, userId, "health_data"))) return [];
  const h = await db.healthConstraint.findUnique({ where: { userId }, select: { flags: true } });
  return (h?.flags ?? []) as HealthFlag[];
}

async function loadSession(db: Tx, userId: string, id: string): Promise<SessionRow> {
  const row = await db.workoutSession.findFirst({ where: { id, userId, status: { not: "discarded" } }, include: { sets: true } });
  if (!row) throw notFound("workout");
  return row;
}

function requireInProgress(row: SessionRow): void {
  if (row.status !== "in_progress") throw new AppError(409, "workout_finished", "Тренировка уже завершена");
}

export async function getSession(db: Db, userId: string, id: string): Promise<WorkoutSessionDto> {
  return sessionToDto(db, userId, await loadSession(db, userId, id));
}

export async function currentSession(db: Db, userId: string): Promise<WorkoutSessionDto | null> {
  const row = await db.workoutSession.findFirst({ where: { userId, status: "in_progress" }, include: { sets: true } });
  return row ? sessionToDto(db, userId, row) : null;
}

/**
 * Начать тренировку дня программы (по умолчанию — следующего по очереди). Подходы заранее заполняются
 * подсказкой (вес и цель), засчитываются только отмеченные выполненными. Незавершённая тренировка одна:
 * если она уже есть — возвращается она.
 */
export async function startSession(db: Db, userId: string, dayKey?: string): Promise<WorkoutSessionDto> {
  const existing = await currentSession(db, userId);
  if (existing) return existing;
  const { program } = await getActiveProgram(db, userId);
  if (!program) throw new AppError(409, "no_program", "Сначала укажите в анкете, сколько дней в неделю тренируетесь");
  const day = dayKey ? program.days.find((d) => d.key === dayKey) : program.days.find((d) => d.key === program.next?.dayKey);
  if (!day) throw notFound("program day");
  const today = await userToday(db, userId);

  // Повторная проверка безопасности: программа могла быть создана до изменения ограничений.
  const src = await programInputFor(db, userId);
  const flags = src?.input.healthFlags ?? [];
  const plan = day.exercises.filter((e) => {
    const ex = getExercise(e.exerciseId);
    return ex && isExerciseAllowed(ex, flags);
  });

  const prefills: { exerciseIndex: number; setIndex: number; exerciseId: string; weightKg: number | null; reps: number | null; durationSec: number | null }[] = [];
  for (const [exerciseIndex, p] of plan.entries()) {
    const ex = getExercise(p.exerciseId)!;
    const h = await history(db, userId, p.exerciseId, null);
    const s = suggestNext(ex, p, h[0]?.sets ?? [], h[1]?.sets ?? []);
    for (let setIndex = 0; setIndex < p.sets; setIndex++) {
      prefills.push({
        exerciseIndex,
        setIndex,
        exerciseId: p.exerciseId,
        weightKg: ex.weighted ? s.weightKg : null,
        reps: ex.mode === "reps" ? s.target : null,
        durationSec: ex.mode === "time" ? s.target : null,
      });
    }
  }

  try {
    const id = await db.$transaction(async (tx) => {
      const session = await tx.workoutSession.create({
        data: {
          userId,
          programId: program.id,
          dayKey: day.key,
          titleKey: day.titleKey,
          localDate: toDbDate(today),
          plan: plan as unknown as Prisma.InputJsonValue,
        },
      });
      await tx.workoutSet.createMany({ data: prefills.map((p) => ({ ...p, sessionId: session.id, userId })) });
      return session.id;
    });
    return getSession(db, userId, id);
  } catch (e) {
    // Гонка двух одновременных запросов: уникальный индекс не даст создать вторую незавершённую тренировку.
    if ((e as { code?: string }).code === "P2002") {
      const again = await currentSession(db, userId);
      if (again) return again;
    }
    throw e;
  }
}

export async function updateSet(db: Db, userId: string, sessionId: string, setId: string, input: WorkoutSetUpdateInput): Promise<WorkoutSetDto> {
  const row = await loadSession(db, userId, sessionId);
  requireInProgress(row);
  const set = row.sets.find((s) => s.id === setId);
  if (!set) throw notFound("set");
  const updated = await db.workoutSet.update({
    where: { id: set.id },
    data: {
      ...(input.weightKg !== undefined && { weightKg: input.weightKg }),
      ...(input.reps !== undefined && { reps: input.reps }),
      ...(input.durationSec !== undefined && { durationSec: input.durationSec }),
      ...(input.rpe !== undefined && { rpe: input.rpe }),
      ...(input.completed !== undefined && { completed: input.completed }),
    },
  });
  return setToDto(updated);
}

export async function addSet(db: Db, userId: string, sessionId: string, exerciseIndex: number): Promise<WorkoutSessionDto> {
  const row = await loadSession(db, userId, sessionId);
  requireInProgress(row);
  const plan = row.plan as unknown as ProgramExercise[];
  const p = plan[exerciseIndex];
  if (!p) throw notFound("exercise");
  const sets = row.sets.filter((s) => s.exerciseIndex === exerciseIndex).sort((a, b) => a.setIndex - b.setIndex);
  if (sets.length >= 30) throw new AppError(422, "too_many_sets", "Слишком много подходов");
  const last = sets[sets.length - 1];
  await db.workoutSet.create({
    data: {
      sessionId,
      userId,
      exerciseId: p.exerciseId,
      exerciseIndex,
      setIndex: (last?.setIndex ?? -1) + 1,
      weightKg: last?.weightKg ?? null,
      reps: last?.reps ?? null,
      durationSec: last?.durationSec ?? null,
    },
  });
  return getSession(db, userId, sessionId);
}

export async function deleteSet(db: Db, userId: string, sessionId: string, setId: string): Promise<void> {
  const row = await loadSession(db, userId, sessionId);
  requireInProgress(row);
  if (!row.sets.some((s) => s.id === setId)) throw notFound("set");
  await db.workoutSet.delete({ where: { id: setId } });
}

/** Отменить незавершённую тренировку: она и её подходы удаляются. */
export async function discardSession(db: Db, userId: string, sessionId: string): Promise<void> {
  const row = await loadSession(db, userId, sessionId);
  requireInProgress(row);
  await db.workoutSession.delete({ where: { id: row.id } });
}

/**
 * Завершить тренировку: длительность, объём, оценка расхода (source: calculated), рекорды, XP.
 * Нужен хотя бы один выполненный подход. Повторное завершение — 409.
 */
export async function finishSession(db: Db, userId: string, sessionId: string, input: WorkoutFinishInput): Promise<WorkoutSessionDto> {
  const row = await loadSession(db, userId, sessionId);
  requireInProgress(row);
  const done = row.sets.filter((s) => s.completed);
  if (!done.length) throw new AppError(422, "no_completed_sets", "Отметьте хотя бы один выполненный подход");

  const now = new Date();
  const durationMin = Math.max(1, Math.min(240, Math.round((now.getTime() - row.startedAt.getTime()) / 60000)));
  const lastWeight = await db.bodyMeasurement.findFirst({
    where: { userId, weightKg: { not: null } },
    orderBy: [{ localDate: "desc" }, { measuredAt: "desc" }],
    select: { weightKg: true },
  });
  const kcal = lastWeight?.weightKg ? workoutKcal(lastWeight.weightKg, durationMin) : null;

  // Рекорды: сравнение с лучшим результатом по всем прошлым завершённым тренировкам.
  const records: WorkoutRecordDto[] = [];
  for (const exerciseId of new Set(done.map((s) => s.exerciseId))) {
    const ex = getExercise(exerciseId);
    if (!ex) continue;
    const prevSets = await db.workoutSet.findMany({
      where: { userId, exerciseId, completed: true, session: { status: "completed" } },
      select: { weightKg: true, reps: true, durationSec: true, completed: true },
    });
    const current = bestOf(ex, done.filter((s) => s.exerciseId === exerciseId).map(toLogged));
    const previous = bestOf(ex, prevSets.map(toLogged));
    if (current && previous && current.kind === previous.kind && current.value > previous.value) {
      records.push({ exerciseId, kind: current.kind, value: current.value, previous: previous.value });
    }
  }

  const xpEarned = await db.$transaction(async (tx) => {
    // Атомарный переход in_progress → completed: параллельное повторное завершение не пройдёт.
    const claimed = await tx.workoutSession.updateMany({
      where: { id: row.id, userId, status: "in_progress" },
      data: {
        status: "completed",
        finishedAt: now,
        durationMin,
        rpe: input.rpe ?? null,
        notes: input.notes ?? null,
        kcalEstimate: kcal,
        volumeKg: workoutVolumeKg(done.map(toLogged)),
      },
    });
    if (claimed.count !== 1) throw new AppError(409, "workout_finished", "Тренировка уже завершена");
    // Незаполненные подходы не нужны в истории.
    await tx.workoutSet.deleteMany({ where: { sessionId: row.id, completed: false } });
    return recordActivity(tx, userId, fromDbDate(row.localDate), "workout");
  });

  const dto = await getSession(db, userId, row.id);
  return { ...dto, records, xpEarned };
}

export async function workoutHistory(db: Db, userId: string, limit: number): Promise<WorkoutHistoryDto> {
  const rows = await db.workoutSession.findMany({
    where: { userId, status: "completed" },
    orderBy: [{ localDate: "desc" }, { finishedAt: "desc" }],
    take: limit,
    include: { sets: { select: { exerciseIndex: true, completed: true } } },
  });
  const [today, profile] = await Promise.all([
    userToday(db, userId),
    db.userProfile.findUnique({ where: { userId }, select: { trainingDaysPerWeek: true } }),
  ]);
  return {
    items: rows.map((r) => ({
      id: r.id,
      localDate: fromDbDate(r.localDate),
      titleKey: r.titleKey,
      durationMin: r.durationMin,
      volumeKg: r.volumeKg,
      kcalEstimate: r.kcalEstimate,
      exerciseCount: new Set(r.sets.map((s) => s.exerciseIndex)).size,
      setsDone: r.sets.filter((s) => s.completed).length,
    })),
    week: await weekSummary(db, userId, today, profile?.trainingDaysPerWeek ?? 0),
  };
}
