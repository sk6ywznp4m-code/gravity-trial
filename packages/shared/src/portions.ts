/**
 * Расчёт пищевой ценности порций и суммирование дневника.
 */
import type { MealType, WeightState } from "./enums.js";
import { MEAL_TYPES } from "./enums.js";

export interface Per100g {
  kcal: number;
  proteinG: number;
  fatG: number;
  carbsG: number;
}

export interface Nutrients {
  kcal: number;
  proteinG: number;
  fatG: number;
  carbsG: number;
}

export const ZERO_NUTRIENTS: Nutrients = Object.freeze({ kcal: 0, proteinG: 0, fatG: 0, carbsG: 0 });

const round1 = (v: number) => Math.round(v * 10) / 10;

/**
 * Перевод введённого веса в вес в том состоянии, в котором указана пищевая ценность продукта.
 *
 * `cookedYield` — во сколько раз меняется масса при приготовлении (готовый / сырой).
 * Например, рис ≈ 2.5–3.0, куриная грудка ≈ 0.75.
 */
export function gramsInProductBasis(
  grams: number,
  inputState: WeightState,
  productState: WeightState,
  cookedYield?: number | null,
): number {
  if (inputState === productState || inputState === "as_sold" || productState === "as_sold") return grams;
  if (!cookedYield || cookedYield <= 0) return grams;
  // Ввели готовый вес, а ценность указана на сырой продукт: делим на выход.
  if (inputState === "cooked" && productState === "raw") return grams / cookedYield;
  // Ввели сырой вес, а ценность на готовый: умножаем.
  return grams * cookedYield;
}

export function nutrientsForPortion(per100: Per100g, grams: number): Nutrients {
  if (!Number.isFinite(grams) || grams < 0) throw new RangeError(`Invalid grams: ${grams}`);
  const k = grams / 100;
  return {
    kcal: round1(per100.kcal * k),
    proteinG: round1(per100.proteinG * k),
    fatG: round1(per100.fatG * k),
    carbsG: round1(per100.carbsG * k),
  };
}

export function sumNutrients(items: readonly Nutrients[]): Nutrients {
  const total = items.reduce(
    (acc, n) => ({
      kcal: acc.kcal + n.kcal,
      proteinG: acc.proteinG + n.proteinG,
      fatG: acc.fatG + n.fatG,
      carbsG: acc.carbsG + n.carbsG,
    }),
    { ...ZERO_NUTRIENTS },
  );
  return {
    kcal: Math.round(total.kcal),
    proteinG: round1(total.proteinG),
    fatG: round1(total.fatG),
    carbsG: round1(total.carbsG),
  };
}

export interface DiaryItemLike extends Nutrients {
  mealType: MealType;
}

export type MealTotals = Record<MealType, Nutrients>;

export function totalsByMeal(items: readonly DiaryItemLike[]): MealTotals {
  const result = {} as MealTotals;
  for (const type of MEAL_TYPES) {
    result[type] = sumNutrients(items.filter((i) => i.mealType === type));
  }
  return result;
}

export interface Remaining extends Nutrients {
  /** Доля выполнения калорийности 0..∞ (может превышать 1 — это не ошибка и не наказание). */
  kcalProgress: number;
}

export function remainingAgainstTarget(eaten: Nutrients, target: Nutrients): Remaining {
  return {
    kcal: Math.round(target.kcal - eaten.kcal),
    proteinG: round1(target.proteinG - eaten.proteinG),
    fatG: round1(target.fatG - eaten.fatG),
    carbsG: round1(target.carbsG - eaten.carbsG),
    kcalProgress: target.kcal > 0 ? eaten.kcal / target.kcal : 0,
  };
}

/** Средние за период: делим только на дни, в которые что-то записано. */
export function averageDailyIntake(days: readonly { date: string; totals: Nutrients }[]): Nutrients & { loggedDays: number } {
  const logged = days.filter((d) => d.totals.kcal > 0);
  if (logged.length === 0) return { ...ZERO_NUTRIENTS, loggedDays: 0 };
  const s = sumNutrients(logged.map((d) => d.totals));
  return {
    kcal: Math.round(s.kcal / logged.length),
    proteinG: round1(s.proteinG / logged.length),
    fatG: round1(s.fatG / logged.length),
    carbsG: round1(s.carbsG / logged.length),
    loggedDays: logged.length,
  };
}
