import type { MeasurementCreateInput, MeasurementDto, MeasurementSource } from "@form/shared";
import type { Db, Prisma } from "../db.js";
import { notFound } from "../lib/errors.js";
import { recordActivity } from "./activity.js";
import { getTargetForDate, recalculateTargets } from "./nutrition-targets.js";
import { fromDbDate, toDbDate, todayFor } from "./time.js";

type Row = Prisma.BodyMeasurementGetPayload<object>;

export function measurementToDto(m: Row): MeasurementDto {
  return {
    id: m.id,
    date: fromDbDate(m.localDate),
    weightKg: m.weightKg,
    waistCm: m.waistCm,
    chestCm: m.chestCm,
    armCm: m.armCm,
    hipsCm: m.hipsCm,
    bodyFatPct: m.bodyFatPct,
    bodyFatSource: m.bodyFatSource as MeasurementSource | null,
    note: m.note,
    createdAt: m.createdAt.toISOString(),
  };
}

export async function createMeasurement(db: Db, userId: string, input: MeasurementCreateInput) {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { timeZone: true } });
  const today = todayFor(user.timeZone);
  const prevWeight = await db.bodyMeasurement.findFirst({
    where: { userId, weightKg: { not: null } },
    orderBy: [{ localDate: "desc" }, { measuredAt: "desc" }],
  });

  const dto = await db.$transaction(async (tx) => {
    const m = await tx.bodyMeasurement.create({
      data: {
        userId,
        localDate: toDbDate(input.date),
        weightKg: input.weightKg ?? null,
        waistCm: input.waistCm ?? null,
        chestCm: input.chestCm ?? null,
        armCm: input.armCm ?? null,
        hipsCm: input.hipsCm ?? null,
        bodyFatPct: input.bodyFatPct ?? null,
        bodyFatSource: input.bodyFatPct != null ? (input.bodyFatSource ?? "self_reported") : null,
        note: input.note ?? null,
      },
    });
    await recordActivity(tx, userId, input.date, "measurement");
    return measurementToDto(m);
  });

  // Новый вес не меняет норму молча: ручная норма сохраняется,
  // автоматическая пересчитывается только при существенном изменении веса (≥ 2 кг).
  let targetRecalculated = false;
  if (input.weightKg != null && input.date === today && prevWeight?.weightKg != null) {
    const target = await getTargetForDate(db, userId, today);
    if (target && !target.isManual && Math.abs(prevWeight.weightKg - input.weightKg) >= 2) {
      await recalculateTargets(db, userId, today);
      targetRecalculated = true;
    }
  }
  return { measurement: dto, targetRecalculated };
}

export async function listMeasurements(db: Db, userId: string, from?: string, to?: string): Promise<MeasurementDto[]> {
  const rows = await db.bodyMeasurement.findMany({
    where: {
      userId,
      ...(from || to ? { localDate: { ...(from && { gte: toDbDate(from) }), ...(to && { lte: toDbDate(to) }) } } : {}),
    },
    orderBy: [{ localDate: "asc" }, { measuredAt: "asc" }],
    take: 2000,
  });
  return rows.map(measurementToDto);
}

export async function deleteMeasurement(db: Db, userId: string, id: string): Promise<void> {
  const res = await db.bodyMeasurement.deleteMany({ where: { id, userId } });
  if (res.count === 0) throw notFound("measurement");
}
