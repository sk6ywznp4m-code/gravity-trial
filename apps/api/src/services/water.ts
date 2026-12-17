import {
  WATER_DAY_MAX_ML,
  canAddWater,
  waterBaseMl,
  waterProgress,
  waterTargetForDay,
  waterWorkoutBonusMl,
  type WaterDayDto,
  type WaterEntryCreateInput,
} from "@form/shared";
import type { Db } from "../db.js";
import { AppError, notFound } from "../lib/errors.js";
import { getTargetForDate } from "./nutrition-targets.js";
import { eatenAtUtc, fromDbDate, localTimeHHMM, toDbDate } from "./time.js";

async function userTz(db: Db, userId: string): Promise<string> {
  const u = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { timeZone: true } });
  return u.timeZone;
}

/** Базовая норма: из действующей нормы питания, иначе по последнему весу. */
async function baseFor(db: Db, userId: string, date: string): Promise<number | null> {
  const target = await getTargetForDate(db, userId, date);
  if (target?.waterMl) return target.waterMl;
  const weight = await db.bodyMeasurement.findFirst({
    where: { userId, weightKg: { not: null }, localDate: { lte: toDbDate(date) } },
    orderBy: [{ localDate: "desc" }, { measuredAt: "desc" }],
    select: { weightKg: true },
  });
  return weight?.weightKg != null ? waterBaseMl(weight.weightKg) : null;
}

export async function getWaterDay(db: Db, userId: string, date: string): Promise<WaterDayDto> {
  const tz = await userTz(db, userId);
  const entries = await db.waterEntry.findMany({
    where: { userId, localDate: toDbDate(date) },
    orderBy: { createdAt: "asc" },
  });
  const workouts = await db.workoutSession.findMany({
    where: { userId, localDate: toDbDate(date), status: "completed" },
    select: { durationMin: true },
  });
  const workoutMinutes = workouts.reduce((s, w) => s + (w.durationMin ?? 0), 0);
  const baseMl = await baseFor(db, userId, date);
  const totalMl = entries.reduce((s, e) => s + e.amountMl, 0);
  const targetMl = waterTargetForDay(baseMl, workoutMinutes);
  return {
    date,
    totalMl,
    targetMl,
    baseMl,
    workoutBonusMl: baseMl ? waterWorkoutBonusMl(workoutMinutes) : 0,
    progress: waterProgress(totalMl, targetMl),
    entries: entries.map((e) => ({ id: e.id, amountMl: e.amountMl, at: e.createdAt.toISOString(), localTime: localTimeHHMM(e.createdAt, tz) })),
    source: "calculated",
  };
}

export async function addWater(db: Db, userId: string, input: WaterEntryCreateInput): Promise<WaterDayDto> {
  const tz = await userTz(db, userId);
  await db.$transaction(async (tx) => {
    const sum = await tx.waterEntry.aggregate({ where: { userId, localDate: toDbDate(input.date) }, _sum: { amountMl: true } });
    if (!canAddWater(sum._sum.amountMl ?? 0, input.amountMl)) {
      throw new AppError(400, "water_day_limit", `За день можно записать не больше ${WATER_DAY_MAX_ML / 1000} л`);
    }
    await tx.waterEntry.create({
      data: { userId, localDate: toDbDate(input.date), amountMl: input.amountMl, createdAt: eatenAtUtc(input.date, undefined, tz) },
    });
  });
  return getWaterDay(db, userId, input.date);
}

export async function deleteWater(db: Db, userId: string, id: string): Promise<WaterDayDto> {
  const row = await db.waterEntry.findFirst({ where: { id, userId } });
  if (!row) throw notFound("water_entry");
  await db.waterEntry.delete({ where: { id: row.id } });
  return getWaterDay(db, userId, fromDbDate(row.localDate));
}
