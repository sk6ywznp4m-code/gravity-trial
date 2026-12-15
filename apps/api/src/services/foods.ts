import { buildFoodSearchText, foodMatchScore, foodPrefixScore, normalizeFoodText, type CustomFoodInput, type FoodDto, type NutritionSource, type WeightState } from "@form/shared";
import type { Db, Prisma } from "../db.js";
import { notFound } from "../lib/errors.js";

type FoodRow = Prisma.FoodProductGetPayload<object>;

export const normalizeSearch = normalizeFoodText;

export function foodSearchText(f: { nameRu: string; nameEn?: string | null; brand?: string | null; aliases?: readonly string[] }): string {
  return buildFoodSearchText(f);
}

export function foodToDto(f: FoodRow, favoriteIds: Set<string>): FoodDto {
  return {
    id: f.id,
    nameRu: f.nameRu,
    nameEn: f.nameEn,
    brand: f.brand,
    barcode: f.barcode,
    per100g: { kcal: f.kcal100, proteinG: f.protein100, fatG: f.fat100, carbsG: f.carbs100 },
    state: f.state as WeightState,
    cookedYield: f.cookedYield,
    source: f.source as NutritionSource,
    isCustom: f.ownerId != null,
    isFavorite: favoriteIds.has(f.id),
  };
}

/** Видимые пользователю продукты: общий справочник + свои. */
export function visibleFoodsWhere(userId: string): Prisma.FoodProductWhereInput {
  return { deletedAt: null, OR: [{ ownerId: null }, { ownerId: userId }] };
}

async function favoriteSet(db: Db, userId: string): Promise<Set<string>> {
  const favs = await db.favoriteFood.findMany({ where: { userId }, select: { foodId: true } });
  return new Set(favs.map((f) => f.foodId));
}

/**
 * Поиск продуктов и блюд. Сначала — по началу слов («кур гру» → «Куриная грудка»), это быстро и точно;
 * если таких мало — добавляются совпадения внутри слов. Ранжирование: свои → избранные → совпадение с запросом → короче.
 */
export async function searchFoods(db: Db, userId: string, q: string, limit: number): Promise<FoodDto[]> {
  const terms = normalizeSearch(q).split(" ").filter(Boolean).slice(0, 5);
  const isBarcode = /^\d{8,14}$/.test(q.trim());
  const visible = visibleFoodsWhere(userId);
  const favs = await favoriteSet(db, userId);
  let rows: FoodRow[];
  if (isBarcode) {
    rows = await db.foodProduct.findMany({ where: { ...visible, barcode: q.trim() }, take: 50 });
  } else {
    if (!terms.length) return [];
    // Поисковый текст — слова через пробел: начало слова = начало текста или « » + слово.
    rows = await db.foodProduct.findMany({
      where: { ...visible, AND: terms.map((t) => ({ OR: [{ searchText: { startsWith: t } }, { searchText: { contains: ` ${t}` } }] })) },
      take: 2000,
    });
    if (rows.length < limit) {
      const seen = new Set(rows.map((r) => r.id));
      const more = await db.foodProduct.findMany({ where: { ...visible, AND: terms.map((t) => ({ searchText: { contains: t } })) }, take: 300 });
      rows = [...rows, ...more.filter((r) => !seen.has(r.id))];
    }
  }
  const score = (f: FoodRow) =>
    (f.ownerId ? 4 : 0) + (favs.has(f.id) ? 2 : 0) + (isBarcode ? 0 : Math.max(foodMatchScore(q, f.searchText).score, foodPrefixScore(q, f.searchText)));
  const scores = new Map(rows.map((r) => [r.id, score(r)]));
  rows.sort((a, b) => scores.get(b.id)! - scores.get(a.id)! || a.nameRu.length - b.nameRu.length);
  return rows.slice(0, limit).map((r) => foodToDto(r, favs));
}

export async function getFood(db: Db, userId: string, id: string): Promise<FoodRow> {
  const f = await db.foodProduct.findFirst({ where: { id, ...visibleFoodsWhere(userId) } });
  if (!f) throw notFound("food");
  return f;
}

export async function createCustomFood(db: Db, userId: string, input: CustomFoodInput): Promise<FoodDto> {
  const f = await db.foodProduct.create({
    data: {
      ownerId: userId,
      nameRu: input.nameRu,
      nameEn: input.nameEn ?? null,
      brand: input.brand ?? null,
      barcode: input.barcode ?? null,
      kcal100: input.per100g.kcal,
      protein100: input.per100g.proteinG,
      fat100: input.per100g.fatG,
      carbs100: input.per100g.carbsG,
      state: input.state,
      cookedYield: input.cookedYield ?? null,
      source: input.source,
      searchText: foodSearchText(input),
    },
  });
  return foodToDto(f, new Set());
}

export async function deleteCustomFood(db: Db, userId: string, id: string): Promise<void> {
  const res = await db.foodProduct.updateMany({ where: { id, ownerId: userId, deletedAt: null }, data: { deletedAt: new Date() } });
  if (res.count === 0) throw notFound("food");
}

export async function setFavorite(db: Db, userId: string, foodId: string, favorite: boolean): Promise<void> {
  await getFood(db, userId, foodId);
  if (favorite) {
    await db.favoriteFood.upsert({ where: { userId_foodId: { userId, foodId } }, create: { userId, foodId }, update: {} });
  } else {
    await db.favoriteFood.deleteMany({ where: { userId, foodId } });
  }
}

export async function listFavorites(db: Db, userId: string): Promise<FoodDto[]> {
  const favs = await db.favoriteFood.findMany({
    where: { userId, food: { deletedAt: null } },
    include: { food: true },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const ids = new Set(favs.map((f) => f.foodId));
  return favs.map((f) => foodToDto(f.food, ids));
}

export async function listCustom(db: Db, userId: string): Promise<FoodDto[]> {
  const [rows, favs] = await Promise.all([
    db.foodProduct.findMany({ where: { ownerId: userId, deletedAt: null }, orderBy: { createdAt: "desc" }, take: 200 }),
    favoriteSet(db, userId),
  ]);
  return rows.map((r) => foodToDto(r, favs));
}

/** Недавние продукты: уникальные по foodId из последних записей. */
export async function listRecent(db: Db, userId: string, limit = 20): Promise<FoodDto[]> {
  const items = await db.mealItem.findMany({
    where: { userId, foodId: { not: null }, food: { deletedAt: null } },
    orderBy: { eatenAt: "desc" },
    take: 200,
    select: { foodId: true },
  });
  const ids: string[] = [];
  for (const i of items) if (i.foodId && !ids.includes(i.foodId)) ids.push(i.foodId);
  const top = ids.slice(0, limit);
  const [rows, favs] = await Promise.all([db.foodProduct.findMany({ where: { id: { in: top } } }), favoriteSet(db, userId)]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  return top.flatMap((id) => (byId.has(id) ? [foodToDto(byId.get(id)!, favs)] : []));
}
