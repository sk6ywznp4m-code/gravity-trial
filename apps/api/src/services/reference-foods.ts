import type { Db } from "../db.js";
import { REFERENCE_FOODS } from "../data/reference-foods.js";
import { foodSearchText } from "./foods.js";

/** Идемпотентная загрузка базового справочника (по external_key). */
export async function seedReferenceFoods(db: Db): Promise<number> {
  let n = 0;
  for (const [key, nameRu, nameEn, kcal, p, f, c, state, cookedYield] of REFERENCE_FOODS) {
    const data = {
      nameRu,
      nameEn,
      kcal100: kcal,
      protein100: p,
      fat100: f,
      carbs100: c,
      state,
      cookedYield: cookedYield ?? null,
      source: "reference" as const,
      searchText: foodSearchText({ nameRu, nameEn }),
    };
    await db.foodProduct.upsert({ where: { externalKey: `ref:${key}` }, create: { externalKey: `ref:${key}`, ...data }, update: data });
    n++;
  }
  return n;
}
