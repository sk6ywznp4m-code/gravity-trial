import {
  addDays,
  bodyComposition,
  currentStreak,
  journeyLevel,
  remainingAgainstTarget,
  sevenDayAverage,
  type GoalType,
  type HomeDto,
  type MeasurementSource,
  type MetricCard,
} from "@form/shared";
import type { Db } from "../db.js";
import { getDiaryDay } from "./diary.js";
import { getActiveProgram } from "./workouts.js";
import { targetToDto } from "./nutrition-targets.js";
import { fromDbDate, toDbDate, todayFor } from "./time.js";

const emptyCard: MetricCard = { value: null, change: null, date: null, source: null, isCalculated: false };

const r1 = (v: number) => Math.round(v * 10) / 10;

export async function getHome(db: Db, userId: string): Promise<HomeDto> {
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    include: { profile: { select: { displayName: true, onboardingCompletedAt: true } } },
  });
  const today = todayFor(user.timeZone);

  const [measurements, activity, goal, diary] = await Promise.all([
    db.bodyMeasurement.findMany({ where: { userId }, orderBy: [{ localDate: "asc" }, { measuredAt: "asc" }], take: 2000 }),
    db.activityDay.findMany({
      where: { userId, localDate: { gte: toDbDate(addDays(today, -400)) } },
      select: { localDate: true, workouts: true },
    }),
    db.userGoal.findFirst({ where: { userId, isActive: true }, orderBy: { startedAt: "desc" } }),
    getDiaryDay(db, userId, today),
  ]);

  const series = (key: "weightKg" | "waistCm" | "bodyFatPct") =>
    measurements.filter((m) => m[key] != null).map((m) => ({ date: fromDbDate(m.localDate), value: m[key] as number, source: m.bodyFatSource }));

  const card = (pts: ReturnType<typeof series>, source: MeasurementSource | null = "self_reported"): MetricCard => {
    if (pts.length === 0) return emptyCard;
    const first = pts[0]!;
    const last = pts[pts.length - 1]!;
    return {
      value: last.value,
      change: pts.length > 1 ? r1(last.value - first.value) : null,
      date: last.date,
      source: (source ?? last.source ?? "self_reported") as MeasurementSource,
      isCalculated: false,
    };
  };

  const weights = series("weightKg");
  const fats = series("bodyFatPct");
  const weight = card(weights);
  const bodyFat = fats.length ? { ...card(fats, null), source: (fats[fats.length - 1]!.source ?? "self_reported") as MeasurementSource } : emptyCard;

  // Расчётная жировая и безжировая масса: последний % жира × вес на ближайшую дату.
  let fatMass: MetricCard = emptyCard;
  let leanMass: MetricCard = emptyCard;
  if (bodyFat.value != null && weight.value != null) {
    const lastFat = fats[fats.length - 1]!;
    const weightAtFat = [...weights].reverse().find((w) => w.date <= lastFat.date) ?? weights[weights.length - 1]!;
    const comp = bodyComposition(weightAtFat.value, lastFat.value, (lastFat.source ?? "self_reported") as MeasurementSource);
    let fatChange: number | null = null;
    let leanChange: number | null = null;
    if (fats.length > 1) {
      const firstFat = fats[0]!;
      const wFirst = weights.find((w) => w.date >= firstFat.date) ?? weights[0]!;
      const c0 = bodyComposition(wFirst.value, firstFat.value, "self_reported");
      fatChange = r1(comp.fatMassKg - c0.fatMassKg);
      leanChange = r1(comp.leanMassKg - c0.leanMassKg);
    }
    fatMass = { value: comp.fatMassKg, change: fatChange, date: lastFat.date, source: "calculated", isCalculated: true };
    leanMass = { value: comp.leanMassKg, change: leanChange, date: lastFat.date, source: "calculated", isCalculated: true };
  }

  const activeDates = activity.map((a) => fromDbDate(a.localDate));
  const workoutsCompleted = activity.reduce((s, a) => s + a.workouts, 0);
  const journey = journeyLevel(user.xp);
  const workouts = user.profile?.onboardingCompletedAt ? (await getActiveProgram(db, userId)).program : null;

  return {
    today,
    greetingName: user.profile?.displayName ?? user.firstName ?? "",
    streakDays: currentStreak(activeDates, today),
    goal: (goal?.type as GoalType) ?? null,
    journey: { xp: user.xp, ...journey },
    metrics: {
      weight,
      weight7dAvg: sevenDayAverage(weights, today),
      waist: card(series("waistCm")),
      bodyFat,
      fatMass,
      leanMass,
      workoutsCompleted,
    },
    nutrition: {
      eaten: diary.totals,
      target: diary.target,
      remaining: diary.target ? remainingAgainstTarget(diary.totals, diary.target) : null,
    },
    nextWorkout: workouts?.next ?? null,
    workoutWeek: workouts?.week ?? null,
    unreadNotifications: 0,
  };
}

export { targetToDto };
