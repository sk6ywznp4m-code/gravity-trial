import {
  foodQueryStems,
  gramsInProductBasis,
  rankFoodCandidates,
  type AiFoodComponent,
  isPlausiblePer100,
  nutrientsForPortion,
  sumNutrients,
  type AiFoodItem,
  type Nutrients,
  type RecognitionConfirmInput,
  type RecognitionDto,
  type RecognitionItemDto,
  type RecognitionKind,
  type MealItemDto,
  type MealType,
  type WeightState,
} from "@form/shared";
import type { Db, Prisma } from "../db.js";
import type { AiService } from "../lib/ai/index.js";
import type { Locale } from "../lib/ai/provider.js";
import { AppError, notFound } from "../lib/errors.js";
import { recordActivity } from "./activity.js";
import { recordUsage } from "./ai-usage.js";
import { ensureMeal, itemToDto } from "./diary.js";
import { visibleFoodsWhere } from "./foods.js";
import { eatenAtUtc } from "./time.js";

/** Позиция черновика в БД: результат ИИ + найденный продукт (значения на 100 г — снимок). */
interface StoredItem {
  index: number;
  name: string;
  grams: number;
  gramsExplicit: boolean;
  weightState: WeightState;
  confidence: number;
  match: { foodId: string; name: string; source: string; state: WeightState; cookedYield: number | null } | null;
  per100g: Nutrients | null;
  /** Откуда значения на 100 г: справочник, расчёт по ингредиентам или оценка ИИ. */
  per100Source: "food" | "components" | "ai_estimate" | null;
  /** Ингредиенты из справочника, по которым посчитано блюдо. */
  components?: { name: string; grams: number }[] | null;
}

type FoodRow = Prisma.FoodProductGetPayload<object>;

/** Минимальная доля совпавших слов названия для «частичного» совпадения. */
const PARTIAL_COVERAGE = 0.5;
/** Частичное совпадение принимается, если его калорийность близка к оценке ИИ (±30 %). */
const PARTIAL_KCAL_TOLERANCE = 0.3;
/** Блюдо считается по составу, если в справочнике нашлись ингредиенты на ≥ 80 % массы. */
const COMPONENTS_MIN_SHARE = 0.8;

/** Поиск продукта в справочнике и собственных продуктах пользователя: лучшее совпадение и его полнота. */
export async function matchFood(
  db: Db,
  userId: string,
  item: Pick<AiFoodItem, "name" | "nameEn" | "weightState">,
): Promise<{ food: FoodRow; coverage: number } | null> {
  const stems = [...foodQueryStems(item.name), ...(item.nameEn ? foodQueryStems(item.nameEn) : [])];
  if (!stems.length) return null;
  const rows = await db.foodProduct.findMany({
    where: { ...visibleFoodsWhere(userId), OR: stems.map((t) => ({ searchText: { contains: t } })) },
    take: 500,
  });
  const best = rankFoodCandidates(rows, item)[0];
  return best ? { food: best.item, coverage: best.coverage } : null;
}

const foodPer100 = (f: FoodRow): Nutrients => ({ kcal: f.kcal100, proteinG: f.protein100, fatG: f.fat100, carbsG: f.carbs100 });

/** Ценность продукта для порции в заданном состоянии (сырое ↔ готовое пересчитывается по выходу). */
function foodNutrients(f: FoodRow, grams: number, state: WeightState): Nutrients {
  return nutrientsForPortion(foodPer100(f), gramsInProductBasis(grams, state, f.state as WeightState, f.cookedYield));
}

/** Блюдо по составу: каждый ингредиент ищется в справочнике, ценность считает код. */
async function componentsPer100(
  db: Db,
  userId: string,
  components: AiFoodComponent[],
): Promise<{ per100g: Nutrients; parts: { name: string; grams: number }[] } | null> {
  const total = components.reduce((a, c) => a + c.grams, 0);
  if (!total) return null;
  const found: Nutrients[] = [];
  const parts: { name: string; grams: number }[] = [];
  let matchedGrams = 0;
  for (const c of components) {
    const m = await matchFood(db, userId, c);
    if (!m || m.coverage < 1) continue;
    found.push(foodNutrients(m.food, c.grams, c.weightState));
    parts.push({ name: m.food.nameRu, grams: Math.round(c.grams) });
    matchedGrams += c.grams;
  }
  if (matchedGrams < total * COMPONENTS_MIN_SHARE) return null;
  return { per100g: nutrientsForPortion(sumNutrients(found), 10_000 / matchedGrams), parts };
}

function nutrientsFor(item: Pick<StoredItem, "per100g" | "per100Source" | "match">, grams: number, state: WeightState): Nutrients | null {
  if (!item.per100g) return null;
  const basis = item.match && item.per100Source === "food" ? gramsInProductBasis(grams, state, item.match.state, item.match.cookedYield) : grams;
  return nutrientsForPortion(item.per100g, basis);
}

function toItemDto(s: StoredItem, kind: RecognitionKind): RecognitionItemDto {
  return {
    index: s.index,
    name: s.match?.name ?? s.name,
    grams: s.grams,
    weightState: s.weightState,
    confidence: s.confidence,
    match: s.match ? { foodId: s.match.foodId, name: s.match.name, source: s.match.source } : null,
    basis: s.per100g ? s.per100Source : null,
    components: s.per100Source === "components" ? (s.components ?? null) : null,
    per100g: s.per100g,
    nutrients: nutrientsFor(s, s.grams, s.weightState),
    // Фото и голос — всегда оценка; текст точен, только если вес назван явно и продукт найден.
    isApproximate: kind !== "text" || !s.gramsExplicit || s.per100Source !== "food",
  };
}

type RecognitionRow = Prisma.FoodRecognitionGetPayload<object>;

export function recognitionToDto(r: RecognitionRow): RecognitionDto {
  const items = (r.items as unknown as StoredItem[]).map((s) => toItemDto(s, r.kind as RecognitionKind));
  return {
    id: r.id,
    kind: r.kind as RecognitionKind,
    status: r.status,
    inputText: r.inputText,
    note: r.note,
    items,
    totals: sumNutrients(items.flatMap((i) => (i.nutrients ? [i.nutrients] : []))),
    isDevStub: r.provider === "dev",
    createdAt: r.createdAt.toISOString(),
  };
}

/** Распознаёт еду и сохраняет черновик. В дневник ничего не пишется до подтверждения. */
export async function createRecognition(
  db: Db,
  ai: AiService,
  userId: string,
  input: { kind: RecognitionKind; text?: string | null; imageDataUrl?: string | null; locale: Locale },
) {
  const { result, usage } = await ai.parseFood({ text: input.text, imageDataUrl: input.imageDataUrl, locale: input.locale });
  const stored: StoredItem[] = [];
  for (const [index, it] of result.items.entries()) {
    const aiPer100 = it.per100g && isPlausiblePer100(it.per100g) ? it.per100g : null;
    const m = await matchFood(db, userId, it);
    // 1) точное совпадение со справочником; 2) блюдо по ингредиентам; 3) частичное совпадение, если оно
    // похоже на оценку ИИ по калорийности; 4) оценка ИИ; 5) частичное совпадение, если оценки нет.
    let food: FoodRow | null = m && m.coverage >= 1 ? m.food : null;
    const comp = !food && it.components?.length ? await componentsPer100(db, userId, it.components) : null;
    if (!food && !comp && m && m.coverage >= PARTIAL_COVERAGE) {
      const kcal = foodNutrients(m.food, 100, it.weightState).kcal;
      if (!aiPer100 || Math.abs(kcal - aiPer100.kcal) <= Math.max(25, aiPer100.kcal * PARTIAL_KCAL_TOLERANCE)) food = m.food;
    }
    stored.push({
      index,
      name: it.name,
      grams: Math.round(it.grams),
      gramsExplicit: it.gramsExplicit,
      weightState: it.weightState,
      confidence: it.confidence,
      match: food
        ? { foodId: food.id, name: food.brand ? `${food.nameRu} (${food.brand})` : food.nameRu, source: food.source, state: food.state as WeightState, cookedYield: food.cookedYield }
        : null,
      per100g: food ? foodPer100(food) : comp ? comp.per100g : aiPer100,
      per100Source: food ? "food" : comp ? "components" : aiPer100 ? "ai_estimate" : null,
      components: comp?.parts ?? null,
    });
  }
  const row = await db.foodRecognition.create({
    data: {
      userId,
      kind: input.kind,
      inputText: input.text ?? null,
      note: result.note ?? null,
      items: stored as unknown as Prisma.InputJsonValue,
      provider: ai.name,
      model: usage.model,
    },
  });
  return { recognition: recognitionToDto(row), usage };
}

export async function getRecognition(db: Db, userId: string, id: string): Promise<RecognitionDto> {
  const r = await db.foodRecognition.findFirst({ where: { id, userId } });
  if (!r) throw notFound("recognition");
  return recognitionToDto(r);
}

export async function discardRecognition(db: Db, userId: string, id: string): Promise<void> {
  const res = await db.foodRecognition.updateMany({ where: { id, userId, status: "pending" }, data: { status: "discarded", resolvedAt: new Date() } });
  if (res.count === 0) await getRecognition(db, userId, id); // 404, если чужой/нет; иначе уже обработан
}

/**
 * Подтверждение: пользователь проверил позиции и граммы. Записи создаются одной транзакцией;
 * повторное подтверждение невозможно (статус меняется атомарно).
 */
export async function confirmRecognition(
  db: Db,
  userId: string,
  id: string,
  input: RecognitionConfirmInput,
): Promise<{ items: MealItemDto[] }> {
  const u = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { timeZone: true } });
  return db.$transaction(async (tx) => {
    const r = await tx.foodRecognition.findFirst({ where: { id, userId } });
    if (!r) throw notFound("recognition");
    const claimed = await tx.foodRecognition.updateMany({ where: { id, userId, status: "pending" }, data: { status: "confirmed", resolvedAt: new Date() } });
    if (claimed.count === 0) throw new AppError(409, "recognition_resolved", "Это распознавание уже сохранено или отменено");

    const stored = r.items as unknown as StoredItem[];
    const chosen = input.items.filter((c) => c.include);
    if (!chosen.length) throw new AppError(400, "nothing_selected", "Выберите хотя бы одну позицию");

    const meal = await ensureMeal(tx, userId, input.date, input.mealType as MealType);
    const eatenAt = eatenAtUtc(input.date, input.time, u.timeZone);
    const created: MealItemDto[] = [];
    for (const c of chosen) {
      const s = stored.find((x) => x.index === c.index);
      if (!s) throw new AppError(400, "bad_item", `Нет позиции ${c.index}`);
      const state = c.weightState ?? s.weightState;
      const n = nutrientsFor(s, c.grams, state);
      if (!n) throw new AppError(422, "no_nutrition_data", `Для «${s.name}» нет данных о пищевой ценности — добавьте её вручную`);
      const fromFood = s.per100Source === "food" && s.match;
      const item = await tx.mealItem.create({
        data: {
          mealId: meal.id,
          userId,
          eatenAt,
          foodId: fromFood ? s.match!.foodId : null,
          name: s.match?.name ?? s.name,
          grams: c.grams,
          weightState: state,
          ...n,
          kcal100: s.per100g!.kcal,
          protein100: s.per100g!.proteinG,
          fat100: s.per100g!.fatG,
          carbs100: s.per100g!.carbsG,
          productState: fromFood ? s.match!.state : state,
          cookedYield: fromFood ? s.match!.cookedYield : null,
          // Блюдо по составу посчитано кодом из справочника; иначе — оценка ИИ.
          source: fromFood ? (s.match!.source as FoodRow["source"]) : s.per100Source === "components" ? "reference" : "ai_estimate",
          isApproximate: toItemDto({ ...s, grams: c.grams, weightState: state }, r.kind as RecognitionKind).isApproximate,
          note:
            (r.kind === "photo" ? "Распознано по фото" : r.kind === "voice" ? "Распознано по голосу" : "Распознано по описанию") +
            (s.per100Source === "components" && s.components?.length ? `; по составу: ${s.components.map((x) => `${x.name} ${x.grams} г`).join(", ")}` : ""),
        },
      });
      created.push(itemToDto(item, input.mealType as MealType, u.timeZone));
    }
    await recordActivity(tx, userId, input.date, "meal");
    return { items: created };
  });
}

/** Голос: расшифровка → распознавание еды по тексту. Учитывает оба обращения к ИИ. */
export async function transcribeAndRecognize(
  db: Db,
  ai: AiService,
  userId: string,
  input: { audio: Buffer; mimeType: string; locale: Locale },
): Promise<RecognitionDto> {
  if (input.audio.length < 200) throw new AppError(422, "voice_empty", "Запись слишком короткая");
  if (!ai.transcriber) throw new AppError(503, "ai_voice_unavailable", "Голосовой ввод пока не подключён");
  const t = await ai.transcriber.transcribe(input);
  await recordUsage(db, userId, "transcription", ai.transcriber.name, t.usage);
  const text = t.text.trim().slice(0, 600);
  if (text.length < 2) throw new AppError(422, "voice_empty", "Не удалось разобрать речь — попробуйте ещё раз");
  const { recognition, usage } = await createRecognition(db, ai, userId, { kind: "voice", text, locale: input.locale });
  await recordUsage(db, userId, "recognition", ai.name, usage);
  return recognition;
}
