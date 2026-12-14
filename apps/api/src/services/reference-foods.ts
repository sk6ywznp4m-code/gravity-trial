import type { Db, Prisma } from "../db.js";
import { REFERENCE_FOODS } from "../data/reference-foods.js";
import { REFERENCE_ALIASES, USDA_FOODS } from "../data/usda-foods.js";
import { foodSearchText } from "./foods.js";

type FoodData = Omit<Prisma.FoodProductCreateManyInput, "externalKey"> & { externalKey: string };

/** Все позиции общего справочника: базовые (ref:), из USDA SR28 (usda:) и блюда по рецептам (dish:). */
export function referenceFoodRows(): FoodData[] {
  const base: FoodData[] = REFERENCE_FOODS.map(([key, nameRu, nameEn, kcal, p, f, c, state, cookedYield]) => ({
    externalKey: `ref:${key}`,
    nameRu,
    nameEn,
    kcal100: kcal,
    protein100: p,
    fat100: f,
    carbs100: c,
    state,
    cookedYield: cookedYield ?? null,
    source: "reference",
    searchText: foodSearchText({ nameRu, nameEn, aliases: REFERENCE_ALIASES[key] }),
  }));
  const usda: FoodData[] = USDA_FOODS.map(([externalKey, ndb, nameRu, nameEn, aliases, kcal, p, f, c, state, cookedYield]) => ({
    externalKey,
    nameRu,
    nameEn,
    kcal100: kcal,
    protein100: p,
    fat100: f,
    carbs100: c,
    state,
    cookedYield,
    source: ndb ? "usda" : "reference",
    searchText: foodSearchText({ nameRu, nameEn, aliases }),
  }));
  return [...base, ...usda];
}

const FIELDS = ["nameRu", "nameEn", "kcal100", "protein100", "fat100", "carbs100", "state", "cookedYield", "source", "searchText"] as const;

/**
 * Идемпотентная загрузка справочника (по external_key): новые позиции добавляются одним запросом,
 * изменённые — обновляются, неизменённые не трогаются (быстро при каждом запуске сервера).
 */
export async function seedReferenceFoods(db: Db): Promise<number> {
  const rows = referenceFoodRows();
  const existing = await db.foodProduct.findMany({ where: { externalKey: { in: rows.map((r) => r.externalKey) } } });
  const byKey = new Map(existing.map((e) => [e.externalKey!, e]));
  const missing = rows.filter((r) => !byKey.has(r.externalKey));
  if (missing.length) await db.foodProduct.createMany({ data: missing, skipDuplicates: true });
  for (const r of rows) {
    const e = byKey.get(r.externalKey);
    if (!e || e.deletedAt) continue;
    if (FIELDS.some((k) => (e[k] ?? null) !== (r[k] ?? null))) {
      const { externalKey, ...data } = r;
      await db.foodProduct.update({ where: { externalKey }, data });
    }
  }
  return rows.length;
}
