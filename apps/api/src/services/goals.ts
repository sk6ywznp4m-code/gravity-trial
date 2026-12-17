/**
 * Цели со сроком и планом (этап 4б): предложение → согласование → план по этапам → сверка план/факт,
 * краткосрочные (дневные/недельные) цели и награды. Расчёты — в @form/shared/goals.
 */
import {
  addDays,
  buildGoalPlan,
  daysBetween,
  estimateOneRepMax,
  getExercise,
  goalPace,
  goalProgress,
  plannedProgress,
  proposeGoal,
  PROTEIN_DAY_SHARE,
  REWARD_XP,
  sevenDayAverage,
  shortTermGoals,
  validateGoalChoice,
  weekStart,
  weekdayOf,
  workingWeightFor,
  workoutsTarget,
  GOAL_PLAN_VERSION,
  type FitnessLevel,
  type GoalActuals,
  type GoalCreateInput,
  type GoalDto,
  type GoalHorizon,
  type GoalLiftSpec,
  type GoalMilestoneDto,
  type GoalProposal,
  type GoalSpec,
  type GoalStatus,
  type GoalsResponse,
  type GoalSummaryDto,
  type GoalType,
  type HealthFlag,
  type LiftBaseline,
  type PendingReward,
  type RewardClaimInput,
  type ShortGoal,
  type TrainingProgram,
} from "@form/shared";
import type { Db } from "../db.js";
import { AppError, badRequest, notFound } from "../lib/errors.js";
import { getActiveProgram } from "./workouts.js";
import { fromDbDate, toDbDate, todayFor } from "./time.js";
import { hasConsent } from "./users.js";

type PlanRow = NonNullable<Awaited<ReturnType<Db["goalPlan"]["findFirst"]>>>;

/** Сколько недель истории смотреть для текущего расчётного максимума. */
const BASELINE_WEEKS = 8;
const MAX_LIFTS = 3;

async function healthFlags(db: Db, userId: string): Promise<HealthFlag[]> {
  if (!(await hasConsent(db, userId, "health_data"))) return [];
  const h = await db.healthConstraint.findUnique({ where: { userId }, select: { flags: true } });
  return (h?.flags ?? []) as HealthFlag[];
}

/** Цели по весу и еде не ставятся при РПП в анамнезе; по весу — и при беременности. */
function safety(flags: HealthFlag[]) {
  const ed = flags.includes("eating_disorder_history");
  return { noWeightTargets: ed || flags.includes("pregnancy"), foodGoals: !ed };
}

/** Ключевые упражнения программы: по одному «ноги», «жим», «тяга» — с весом и многосуставные. */
function keyLifts(program: TrainingProgram | null): { exerciseId: string; reps: number }[] {
  if (!program) return [];
  const groups: Record<string, string[]> = { legs: ["squat", "lunge", "hinge"], push: ["h_push", "v_push"], pull: ["h_pull", "v_pull"] };
  const out: { exerciseId: string; reps: number }[] = [];
  for (const patterns of Object.values(groups)) {
    for (const day of program.days) {
      const pe = day.exercises.find((x) => {
        const ex = getExercise(x.exerciseId);
        return ex && ex.weighted && ex.compound && ex.mode === "reps" && patterns.includes(ex.pattern);
      });
      if (pe && !out.some((o) => o.exerciseId === pe.exerciseId)) {
        out.push({ exerciseId: pe.exerciseId, reps: pe.repsMin });
        break;
      }
    }
  }
  return out.slice(0, MAX_LIFTS);
}

/** Лучший расчётный максимум по подходам в интервале дат. */
async function bestE1rm(db: Db, userId: string, exerciseIds: string[], from: string, to: string): Promise<Map<string, { date: string; e1rm: number }[]>> {
  const sets = await db.workoutSet.findMany({
    where: {
      userId,
      exerciseId: { in: exerciseIds },
      completed: true,
      weightKg: { gt: 0 },
      session: { status: "completed", localDate: { gte: toDbDate(from), lte: toDbDate(to) } },
    },
    select: { exerciseId: true, weightKg: true, reps: true, session: { select: { localDate: true } } },
  });
  const out = new Map<string, { date: string; e1rm: number }[]>();
  for (const s of sets) {
    const v = estimateOneRepMax(s.weightKg ?? 0, s.reps ?? 0);
    if (v == null) continue;
    const list = out.get(s.exerciseId) ?? [];
    list.push({ date: fromDbDate(s.session.localDate), e1rm: Math.round(v * 10) / 10 });
    out.set(s.exerciseId, list);
  }
  return out;
}

async function weightSeries(db: Db, userId: string, to: string) {
  const rows = await db.bodyMeasurement.findMany({
    where: { userId, weightKg: { not: null }, localDate: { lte: toDbDate(to) } },
    orderBy: [{ localDate: "asc" }, { measuredAt: "asc" }],
    select: { localDate: true, weightKg: true },
    take: 3000,
  });
  return rows.map((r) => ({ date: fromDbDate(r.localDate), value: r.weightKg as number }));
}

/** Вес на дату: среднее за 7 дней, иначе последний замер не старше 21 дня. */
function weightAt(series: { date: string; value: number }[], date: string): number | null {
  const avg = sevenDayAverage(series, date);
  if (avg != null) return Math.round(avg * 10) / 10;
  const last = [...series].reverse().find((p) => p.date <= date);
  return last && daysBetween(last.date, date) <= 21 ? last.value : null;
}

interface Context {
  today: string;
  goalType: GoalType;
  fitnessLevel: FitnessLevel;
  heightCm: number | null;
  flags: HealthFlag[];
  program: TrainingProgram | null;
  workoutsPlannedPerWeek: number;
}

async function context(db: Db, userId: string): Promise<Context> {
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { timeZone: true, profile: { select: { fitnessLevel: true, heightCm: true, trainingDaysPerWeek: true, onboardingCompletedAt: true } } },
  });
  if (!user.profile?.onboardingCompletedAt) throw new AppError(409, "profile_incomplete", "Сначала пройдите анкету");
  const today = todayFor(user.timeZone);
  const [goal, flags, prog] = await Promise.all([
    db.userGoal.findFirst({ where: { userId, isActive: true }, orderBy: { startedAt: "desc" }, select: { type: true } }),
    healthFlags(db, userId),
    getActiveProgram(db, userId, { today }),
  ]);
  return {
    today,
    goalType: (goal?.type ?? "general_fitness") as GoalType,
    fitnessLevel: user.profile.fitnessLevel as FitnessLevel,
    heightCm: user.profile.heightCm,
    flags,
    program: prog.program,
    workoutsPlannedPerWeek: prog.program?.schedule.length ?? user.profile.trainingDaysPerWeek,
  };
}

async function proposalFor(db: Db, userId: string, horizon: GoalHorizon, ctx: Context): Promise<GoalProposal> {
  const lifts = keyLifts(ctx.program);
  const history = await bestE1rm(db, userId, lifts.map((l) => l.exerciseId), addDays(ctx.today, -7 * BASELINE_WEEKS), ctx.today);
  const weights = await weightSeries(db, userId, ctx.today);
  const baselines: LiftBaseline[] = lifts.map((l) => {
    const best = history.get(l.exerciseId);
    return {
      exerciseId: l.exerciseId,
      reps: l.reps,
      incrementKg: getExercise(l.exerciseId)?.incrementKg ?? 2.5,
      e1rm: best?.length ? Math.max(...best.map((b) => b.e1rm)) : null,
    };
  });
  return proposeGoal({
    goal: ctx.goalType,
    fitnessLevel: ctx.fitnessLevel,
    horizon,
    startDate: ctx.today,
    weightKg: weightAt(weights, ctx.today),
    heightCm: ctx.heightCm,
    workoutsPerWeek: ctx.workoutsPlannedPerWeek,
    lifts: baselines,
    noWeightTargets: safety(ctx.flags).noWeightTargets,
  });
}

export async function getGoalProposal(db: Db, userId: string, horizon: GoalHorizon): Promise<GoalProposal> {
  return proposalFor(db, userId, horizon, await context(db, userId));
}

export async function createGoal(db: Db, userId: string, input: GoalCreateInput): Promise<GoalDto> {
  const ctx = await context(db, userId);
  const proposal = await proposalFor(db, userId, input.horizon, ctx);
  const err = validateGoalChoice(proposal, input);
  if (err) throw badRequest(err, "Цель вне безопасных пределов — обновите предложение");
  const lifts: GoalLiftSpec[] = input.lifts.map((l) => {
    const base = proposal.lifts.find((x) => x.exerciseId === l.exerciseId)!;
    return { exerciseId: l.exerciseId, reps: base.reps, incrementKg: base.incrementKg, startE1rm: base.currentE1rm!, targetE1rm: l.targetE1rm };
  });
  const row = await db.$transaction(async (tx) => {
    await tx.goalPlan.updateMany({ where: { userId, status: "active" }, data: { status: "abandoned", endedAt: new Date() } });
    return tx.goalPlan.create({
      data: {
        userId,
        horizon: input.horizon,
        goalType: ctx.goalType,
        startDate: toDbDate(proposal.startDate),
        endDate: toDbDate(proposal.endDate),
        startWeightKg: input.targetWeightKg != null ? (proposal.weight?.current ?? null) : null,
        targetWeightKg: input.targetWeightKg,
        workoutsPerWeek: input.workoutsPerWeek,
        lifts: lifts as unknown as object,
        planVersion: GOAL_PLAN_VERSION,
      },
    });
  });
  return (await evaluate(db, userId, row, ctx.today)).dto;
}

export async function abandonGoal(db: Db, userId: string): Promise<void> {
  const r = await db.goalPlan.updateMany({ where: { userId, status: "active" }, data: { status: "abandoned", endedAt: new Date() } });
  if (r.count === 0) throw notFound("goal");
}

function specOf(row: PlanRow): GoalSpec {
  return {
    horizon: row.horizon as GoalHorizon,
    startDate: fromDbDate(row.startDate),
    endDate: fromDbDate(row.endDate),
    startWeightKg: row.startWeightKg,
    targetWeightKg: row.targetWeightKg,
    workoutsPerWeek: row.workoutsPerWeek,
    lifts: row.lifts as unknown as GoalLiftSpec[],
  };
}

/** План против факта; обновляет статус (выполнена / срок вышел). */
async function evaluate(db: Db, userId: string, row: PlanRow, today: string): Promise<{ dto: GoalDto; reachedMilestones: number[] }> {
  const spec = specOf(row);
  const until = today < spec.endDate ? today : spec.endDate;
  const [weights, sessions, liftHist] = await Promise.all([
    weightSeries(db, userId, until),
    db.workoutSession.findMany({
      where: { userId, status: "completed", localDate: { gte: toDbDate(spec.startDate), lte: toDbDate(until) } },
      select: { localDate: true },
    }),
    bestE1rm(db, userId, spec.lifts.map((l) => l.exerciseId), spec.startDate, until),
  ]);
  const sessionDates = sessions.map((s) => fromDbDate(s.localDate));

  const actualsAt = (date: string): GoalActuals => ({
    weightKg: spec.startWeightKg != null ? weightAt(weights, date) : null,
    workouts: sessionDates.filter((d) => d <= date).length,
    lifts: Object.fromEntries(
      spec.lifts.map((l) => {
        const vals = (liftHist.get(l.exerciseId) ?? []).filter((v) => v.date <= date).map((v) => v.e1rm);
        return [l.exerciseId, vals.length ? Math.max(...vals) : l.startE1rm];
      }),
    ),
  });

  const now = actualsAt(until);
  const progress = goalProgress(spec, now);
  const planned = plannedProgress(spec, until);
  const plan = buildGoalPlan(spec);
  const reachedMilestones: number[] = [];
  let shownCurrent = false;
  const milestones: GoalMilestoneDto[] = plan.map((m) => {
    const passed = m.date <= today;
    const asOf = passed ? m.date : until;
    const a = actualsAt(asOf);
    const reached = goalProgress(spec, a).overall >= plannedProgress(spec, m.date) - 0.02;
    if (reached) reachedMilestones.push(m.index);
    const showActual = passed || (!shownCurrent && (shownCurrent = true));
    return {
      ...m,
      passed,
      reached,
      actual: showActual ? { weightKg: a.weightKg, workouts: a.workouts, lifts: spec.lifts.map((l) => ({ exerciseId: l.exerciseId, e1rm: a.lifts[l.exerciseId] ?? null })) } : null,
    };
  });

  // Статус: выполнена — как только прогресс 100 %; срок вышел — после даты окончания.
  let status = row.status as GoalStatus;
  if (status === "active") {
    if (progress.overall >= 1) {
      status = "completed";
      await db.goalPlan.update({ where: { id: row.id }, data: { status, completedAt: new Date(), endedAt: new Date() } });
    } else if (today > spec.endDate) {
      status = "expired";
      await db.goalPlan.update({ where: { id: row.id }, data: { status, endedAt: new Date() } });
    }
  }

  const dto: GoalDto = {
    id: row.id,
    horizon: spec.horizon,
    goalType: row.goalType as GoalType,
    status,
    startDate: spec.startDate,
    endDate: spec.endDate,
    daysTotal: daysBetween(spec.startDate, spec.endDate),
    daysLeft: Math.max(0, daysBetween(today, spec.endDate)),
    startWeightKg: spec.startWeightKg,
    targetWeightKg: spec.targetWeightKg,
    currentWeightKg: now.weightKg,
    workoutsPerWeek: spec.workoutsPerWeek,
    workoutsTarget: workoutsTarget(spec),
    workoutsDone: now.workouts,
    lifts: spec.lifts.map((l) => {
      const cur = now.lifts[l.exerciseId] ?? null;
      return {
        ...l,
        currentE1rm: cur,
        currentWorkingKg: cur == null ? null : workingWeightFor(cur, l.reps, l.incrementKg),
        targetWorkingKg: workingWeightFor(l.targetE1rm, l.reps, l.incrementKg),
      };
    }),
    progress,
    plannedProgress: planned,
    pace: goalPace(progress.overall, planned),
    milestones,
    createdAt: row.createdAt.toISOString(),
  };
  return { dto, reachedMilestones };
}

/** Краткосрочные цели на сегодня и эту неделю. */
async function shortTerm(db: Db, userId: string, ctx: Context): Promise<{ daily: ShortGoal[]; weekly: ShortGoal[] }> {
  const ws = weekStart(ctx.today);
  const { foodGoals, noWeightTargets } = safety(ctx.flags);
  const [meals, target, workouts, weighIns] = await Promise.all([
    db.meal.findMany({
      where: { userId, localDate: { gte: toDbDate(ws), lte: toDbDate(ctx.today) } },
      select: { localDate: true, items: { select: { proteinG: true } } },
    }),
    db.nutritionTarget.findFirst({
      where: { userId, effectiveFrom: { lte: toDbDate(ctx.today) } },
      orderBy: { effectiveFrom: "desc" },
      select: { proteinG: true },
    }),
    db.workoutSession.findMany({ where: { userId, status: "completed", localDate: { gte: toDbDate(ws), lte: toDbDate(ctx.today) } }, select: { localDate: true } }),
    db.bodyMeasurement.count({ where: { userId, weightKg: { not: null }, localDate: { gte: toDbDate(ws), lte: toDbDate(ctx.today) } } }),
  ]);
  const proteinByDay = new Map<string, number>();
  const mealsToday = meals.filter((m) => fromDbDate(m.localDate) === ctx.today && m.items.length > 0).length;
  for (const m of meals) {
    const d = fromDbDate(m.localDate);
    proteinByDay.set(d, (proteinByDay.get(d) ?? 0) + m.items.reduce((s, i) => s + i.proteinG, 0));
  }
  const proteinTarget = target?.proteinG ?? null;
  const proteinDays = proteinTarget ? [...proteinByDay.values()].filter((p) => p >= proteinTarget * PROTEIN_DAY_SHARE).length : 0;
  const schedule = ctx.program?.schedule ?? [];
  return shortTermGoals({
    isTrainingDay: schedule.includes(weekdayOf(ctx.today)),
    workoutDoneToday: workouts.some((w) => fromDbDate(w.localDate) === ctx.today),
    mealsToday,
    proteinTodayG: proteinByDay.get(ctx.today) ?? 0,
    proteinTargetG: proteinTarget,
    workoutsThisWeek: workouts.length,
    workoutsPlannedThisWeek: schedule.length,
    weighInsThisWeek: weighIns,
    proteinDaysThisWeek: proteinDays,
    foodGoals,
    weightGoals: !noWeightTargets,
  });
}

async function pendingRewards(
  db: Db,
  userId: string,
  today: string,
  st: { daily: ShortGoal[]; weekly: ShortGoal[] },
  goal: { dto: GoalDto; reachedMilestones: number[] } | null,
): Promise<PendingReward[]> {
  const candidates: PendingReward[] = [];
  if (st.daily.length && st.daily.every((g) => g.done)) candidates.push({ kind: "day", key: today, xp: REWARD_XP.day });
  if (st.weekly.length && st.weekly.every((g) => g.done)) candidates.push({ kind: "week", key: weekStart(today), xp: REWARD_XP.week });
  if (goal) {
    for (const i of goal.reachedMilestones)
      candidates.push({ kind: "milestone", key: `${goal.dto.id}:${i}`, xp: REWARD_XP.milestone, label: `${i + 1}/${goal.dto.milestones.length}` });
    if (goal.dto.progress.overall >= 1) candidates.push({ kind: "goal", key: goal.dto.id, xp: REWARD_XP.goal, label: goal.dto.horizon });
  }
  if (!candidates.length) return [];
  const claimed = await db.goalReward.findMany({ where: { userId, OR: candidates.map((c) => ({ kind: c.kind, key: c.key })) }, select: { kind: true, key: true } });
  return candidates.filter((c) => !claimed.some((x) => x.kind === c.kind && x.key === c.key));
}

export async function getGoals(db: Db, userId: string): Promise<GoalsResponse> {
  const ctx = await context(db, userId);
  const activeRow = await db.goalPlan.findFirst({ where: { userId, status: "active" } });
  const active = activeRow ? await evaluate(db, userId, activeRow, ctx.today) : null;
  // Только что выполненная цель остаётся видимой как «последняя» — с итогами и наградой.
  let last: GoalDto | null = null;
  if (!active || active.dto.status !== "active") {
    const lastRow = active
      ? activeRow
      : await db.goalPlan.findFirst({ where: { userId, status: { in: ["completed", "expired"] }, endedAt: { gte: new Date(Date.now() - 14 * 86400000) } }, orderBy: { endedAt: "desc" } });
    if (lastRow) last = active ? active.dto : (await evaluate(db, userId, lastRow, ctx.today)).dto;
  }
  const st = await shortTerm(db, userId, ctx);
  const rewardGoal = active ?? (last && last.status === "completed" ? { dto: last, reachedMilestones: last.milestones.filter((m) => m.reached).map((m) => m.index) } : null);
  return {
    active: active && active.dto.status === "active" ? active.dto : null,
    last,
    shortTerm: st,
    rewards: await pendingRewards(db, userId, ctx.today, st, rewardGoal),
  };
}

/** Короткая сводка для главного экрана. */
export function goalSummary(g: GoalDto): GoalSummaryDto {
  const next = g.milestones.find((m) => !m.passed);
  return {
    id: g.id,
    horizon: g.horizon,
    progress: g.progress.overall,
    plannedProgress: g.plannedProgress,
    pace: g.pace,
    daysLeft: g.daysLeft,
    endDate: g.endDate,
    nextMilestone: next ? { index: next.index, date: next.date, total: g.milestones.length } : null,
    milestonesReached: g.milestones.filter((m) => m.reached).length,
    milestonesTotal: g.milestones.length,
  };
}

/** Получить награду: условие проверяется на сервере, XP начисляется один раз. */
export async function claimReward(db: Db, userId: string, input: RewardClaimInput): Promise<{ xp: number; alreadyClaimed: boolean }> {
  const goals = await getGoals(db, userId);
  const pending = goals.rewards.find((r) => r.kind === input.kind && r.key === input.key);
  if (!pending) {
    const existing = await db.goalReward.findUnique({ where: { userId_kind_key: { userId, kind: input.kind, key: input.key } } });
    if (existing) return { xp: existing.xp, alreadyClaimed: true };
    throw new AppError(409, "reward_not_available", "Награда пока недоступна");
  }
  try {
    await db.$transaction(async (tx) => {
      await tx.goalReward.create({ data: { userId, kind: input.kind, key: input.key, xp: pending.xp } });
      await tx.user.update({ where: { id: userId }, data: { xp: { increment: pending.xp } } });
    });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return { xp: pending.xp, alreadyClaimed: true };
    throw e;
  }
  return { xp: pending.xp, alreadyClaimed: false };
}

