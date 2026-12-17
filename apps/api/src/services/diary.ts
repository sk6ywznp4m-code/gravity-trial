import {
  MEAL_TYPES,
  averageDailyIntake,
  dateRange,
  gramsInProductBasis,
  nutrientsForPortion,
  remainingAgainstTarget,
  sumNutrients,
  totalsByMeal,
  type DiaryDayDto,
  type MealItemCreateInput,
  type MealItemDto,
  type MealItemUpdateInput,
  type MealType,
  type NutritionSource,
  type NutritionStatsDto,
  type RepeatMealInput,
  type WeightState,
} from "@form/shared";
import type { Db, Prisma } from "../db.js";
import { AppError, badRequest, notFound } from "../lib/errors.js";
import { recordActivity } from "./activity.js";
import { getFood } from "./foods.js";
import { getTargetForDate, targetToDto } from "./nutrition-targets.js";
import { eatenAtUtc, fromDbDate, localTimeHHMM, toDbDate } from "./time.js";

type ItemRow = Prisma.MealItemGetPayload<object>;
type Tx = Db | Prisma.TransactionClient;

export function itemToDto(i: ItemRow, mealType: MealType, tz: string): MealItemDto {
  return {
    id: i.id,
    mealType,
    name: i.name,
    foodId: i.foodId,
    grams: i.grams,
    weightState: i.weightState as WeightState,
    kcal: i.kcal,
    proteinG: i.proteinG,
    fatG: i.fatG,
    carbsG: i.carbsG,
    eatenAt: i.eatenAt.toISOString(),
    localTime: localTimeHHMM(i.eatenAt, tz),
    source: i.source as NutritionSource,
    isApproximate: i.isApproximate,
    photoUrl: null, // фото еды — этап 2 (подписанные ссылки на приватное хранилище)
    note: i.note,
  };
}

export async function ensureMeal(tx: Tx, userId: string, date: string, type: MealType) {
  return tx.meal.upsert({
    where: { userId_localDate_type: { userId, localDate: toDbDate(date), type } },
    create: { userId, localDate: toDbDate(date), type },
    update: {},
  });
}

async function userTz(db: Tx, userId: string): Promise<string> {
  const u = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { timeZone: true } });
  return u.timeZone;
}

export async function createMealItem(db: Db, userId: string, input: MealItemCreateInput): Promise<MealItemDto> {
  const tz = await userTz(db, userId);
  const food = input.foodId ? await getFood(db, userId, input.foodId) : null;

  return db.$transaction(async (tx) => {
    const meal = await ensureMeal(tx, userId, input.date, input.mealType);
    const eatenAt = eatenAtUtc(input.date, input.time, tz);
    let data: Omit<Prisma.MealItemUncheckedCreateInput, "mealId" | "userId" | "eatenAt">;

    if (food) {
      const basisGrams = gramsInProductBasis(input.grams, input.weightState, food.state as WeightState, food.cookedYield);
      const n = nutrientsForPortion(
        { kcal: food.kcal100, proteinG: food.protein100, fatG: food.fat100, carbsG: food.carbs100 },
        basisGrams,
      );
      data = {
        foodId: food.id,
        name: food.brand ? `${food.nameRu} (${food.brand})` : food.nameRu,
        grams: input.grams,
        weightState: input.weightState,
        ...n,
        kcal100: food.kcal100,
        protein100: food.protein100,
        fat100: food.fat100,
        carbs100: food.carbs100,
        productState: food.state,
        cookedYield: food.cookedYield,
        source: food.source,
        isApproximate: false,
        note: input.note ?? null,
      };
    } else {
      const m = input.manual!;
      data = {
        name: m.name,
        grams: input.grams,
        weightState: input.weightState,
        kcal: m.kcal,
        proteinG: m.proteinG,
        fatG: m.fatG,
        carbsG: m.carbsG,
        source: "manual",
        isApproximate: m.isApproximate,
        note: input.note ?? null,
      };
    }

    const item = await tx.mealItem.create({ data: { ...data, mealId: meal.id, userId, eatenAt } });
    await recordActivity(tx, userId, input.date, "meal");
    return itemToDto(item, input.mealType, tz);
  });
}

async function getOwnedItem(db: Tx, userId: string, id: string) {
  const item = await db.mealItem.findFirst({ where: { id, userId }, include: { meal: true } });
  if (!item) throw notFound("meal item");
  return item;
}

export async function updateMealItem(db: Db, userId: string, id: string, input: MealItemUpdateInput): Promise<MealItemDto> {
  const tz = await userTz(db, userId);
  return db.$transaction(async (tx) => {
    const item = await getOwnedItem(tx, userId, id);
    const date = fromDbDate(item.meal.localDate);
    const grams = input.grams ?? item.grams;
    const weightState = (input.weightState ?? item.weightState) as WeightState;
    const update: Prisma.MealItemUncheckedUpdateInput = { grams, weightState };

    if (item.kcal100 != null && item.protein100 != null && item.fat100 != null && item.carbs100 != null) {
      // Пересчёт по снимку ценности на 100 г.
      const basis = gramsInProductBasis(grams, weightState, (item.productState ?? "as_sold") as WeightState, item.cookedYield);
      Object.assign(update, nutrientsForPortion({ kcal: item.kcal100, proteinG: item.protein100, fatG: item.fat100, carbsG: item.carbs100 }, basis));
      if (input.manual) throw badRequest("not_manual", "Значения продукта из базы меняются через граммовку");
    } else {
      // Ручная запись: если меняется только вес — пропорционально пересчитываем.
      if (input.manual) {
        Object.assign(update, {
          ...(input.manual.name !== undefined && { name: input.manual.name }),
          ...(input.manual.kcal !== undefined && { kcal: input.manual.kcal }),
          ...(input.manual.proteinG !== undefined && { proteinG: input.manual.proteinG }),
          ...(input.manual.fatG !== undefined && { fatG: input.manual.fatG }),
          ...(input.manual.carbsG !== undefined && { carbsG: input.manual.carbsG }),
        });
      } else if (input.grams !== undefined && item.grams > 0) {
        const k = grams / item.grams;
        const r1 = (v: number) => Math.round(v * k * 10) / 10;
        Object.assign(update, { kcal: r1(item.kcal), proteinG: r1(item.proteinG), fatG: r1(item.fatG), carbsG: r1(item.carbsG) });
      }
    }

    let mealType = item.meal.type as MealType;
    if (input.mealType && input.mealType !== mealType) {
      const meal = await ensureMeal(tx, userId, date, input.mealType);
      update.mealId = meal.id;
      mealType = input.mealType;
    }
    if (input.time) update.eatenAt = eatenAtUtc(date, input.time, tz);
    if (input.note !== undefined) update.note = input.note ?? null;

    const saved = await tx.mealItem.update({ where: { id: item.id }, data: update });
    return itemToDto(saved, mealType, tz);
  });
}

export async function deleteMealItem(db: Db, userId: string, id: string): Promise<void> {
  const res = await db.mealItem.deleteMany({ where: { id, userId } });
  if (res.count === 0) throw notFound("meal item");
}

export async function getDiaryDay(db: Db, userId: string, date: string): Promise<DiaryDayDto> {
  const tz = await userTz(db, userId);
  const [meals, target] = await Promise.all([
    db.meal.findMany({
      where: { userId, localDate: toDbDate(date) },
      include: { items: { orderBy: { eatenAt: "asc" } } },
    }),
    getTargetForDate(db, userId, date),
  ]);
  const items = meals
    .flatMap((m) => m.items.map((i) => itemToDto(i, m.type as MealType, tz)))
    .sort((a, b) => MEAL_TYPES.indexOf(a.mealType) - MEAL_TYPES.indexOf(b.mealType) || a.eatenAt.localeCompare(b.eatenAt));
  const totals = sumNutrients(items);
  const t = target ? targetToDto(target) : null;
  return {
    date,
    items,
    totalsByMeal: totalsByMeal(items),
    totals,
    target: t,
    remaining: t ? remainingAgainstTarget(totals, t) : null,
  };
}

/** Повторить приём пищи из другого дня. Копируются снимки КБЖУ. */
export async function repeatMeal(db: Db, userId: string, input: RepeatMealInput): Promise<MealItemDto[]> {
  const tz = await userTz(db, userId);
  const targetType = input.toMealType ?? input.fromMealType;
  return db.$transaction(async (tx) => {
    const source = await tx.meal.findUnique({
      where: { userId_localDate_type: { userId, localDate: toDbDate(input.fromDate), type: input.fromMealType } },
      include: { items: { orderBy: { eatenAt: "asc" } } },
    });
    if (!source || source.items.length === 0) throw new AppError(404, "nothing_to_repeat", "В выбранном приёме пищи нет записей");
    const meal = await ensureMeal(tx, userId, input.toDate, targetType);
    const created: MealItemDto[] = [];
    for (const s of source.items) {
      const time = localTimeHHMM(s.eatenAt, tz);
      const { id: _id, mealId: _m, createdAt: _c, updatedAt: _u, eatenAt: _e, ...rest } = s;
      const item = await tx.mealItem.create({ data: { ...rest, mealId: meal.id, eatenAt: eatenAtUtc(input.toDate, time, tz) } });
      created.push(itemToDto(item, targetType, tz));
    }
    await recordActivity(tx, userId, input.toDate, "meal");
    return created;
  });
}

export async function nutritionStats(db: Db, userId: string, from: string, to: string): Promise<NutritionStatsDto> {
  const days = dateRange(from, to);
  if (days.length > 400) throw badRequest("range_too_large", "Максимальный период — 400 дней");
  const meals = await db.meal.findMany({
    where: { userId, localDate: { gte: toDbDate(from), lte: toDbDate(to) } },
    include: { items: { select: { kcal: true, proteinG: true, fatG: true, carbsG: true } } },
  });
  const byDay = new Map<string, { kcal: number; proteinG: number; fatG: number; carbsG: number }[]>();
  for (const m of meals) {
    const d = fromDbDate(m.localDate);
    byDay.set(d, [...(byDay.get(d) ?? []), ...m.items]);
  }
  const series = days.map((date) => ({ date, totals: sumNutrients(byDay.get(date) ?? []) }));
  const target = await getTargetForDate(db, userId, to);
  return {
    from,
    to,
    days: series,
    average: averageDailyIntake(series),
    target: target ? { kcal: target.kcal, proteinG: target.proteinG, fatG: target.fatG, carbsG: target.carbsG } : null,
  };
}
