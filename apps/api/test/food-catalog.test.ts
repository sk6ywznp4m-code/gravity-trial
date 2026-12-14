import { isPlausiblePer100, rankFoodCandidates, type WeightState } from "@form/shared";
import { describe, expect, it } from "vitest";
import { USDA_FOODS } from "../src/data/usda-foods.js";
import { referenceFoodRows } from "../src/services/reference-foods.js";

const rows = referenceFoodRows().map((r) => ({ ...r, state: r.state as WeightState, cookedYield: r.cookedYield ?? null }));
const best = (name: string, weightState: WeightState = "cooked", nameEn: string | null = null) => {
  const top = rankFoodCandidates(rows, { name, nameEn, weightState })[0];
  return top && top.coverage >= 1 ? top.item.nameRu : null;
};

describe("справочник продуктов (USDA SR28 + блюда)", () => {
  it("сотни позиций, ключи уникальны, значения правдоподобны", () => {
    expect(rows.length).toBeGreaterThan(450);
    expect(new Set(rows.map((r) => r.externalKey)).size).toBe(rows.length);
    for (const r of rows) {
      const ok = isPlausiblePer100({ kcal: r.kcal100, proteinG: r.protein100, fatG: r.fat100, carbsG: r.carbs100 });
      // Исключения: алкоголь (калории без БЖУ) и какао (много клетчатки в углеводах).
      if (!ok) expect(r.externalKey, r.nameRu).toMatch(/vodka|wine|beer|cocoa/);
    }
  });

  it("значения USDA взяты из таблицы, а не придуманы: выборочная сверка с SR28", () => {
    const byNdb = new Map(USDA_FOODS.map((f) => [f[1], f]));
    expect(byNdb.get("23100")?.slice(5, 9)).toEqual([207, 28, 10.6, 0]); // рибай жареный
    expect(byNdb.get("15271")?.slice(5, 9)).toEqual([99, 24, 0.3, 0.2]); // креветки варёные
    expect(byNdb.get("20121")?.slice(5, 9)).toEqual([158, 5.8, 0.9, 30.9]); // паста отварная
  });

  it("популярная еда находится: мясо, стейки, креветки, паста, гарниры, фастфуд, блюда", () => {
    const cases: [string, WeightState, RegExp][] = [
      ["стейк", "cooked", /^Стейк рибай/],
      ["говяжий стейк", "cooked", /^Стейк рибай/],
      ["стейк стриплойн", "cooked", /стриплойн/],
      ["филе миньон", "cooked", /вырезка/],
      ["креветки", "cooked", /^Креветки/],
      ["тигровые креветки жареные", "cooked", /^Креветки/],
      ["кальмар", "cooked", /^Кальмар/],
      ["мидии", "cooked", /^Мидии/],
      ["лосось", "cooked", /^Лосось/],
      ["семга слабосоленая", "as_sold", /слабосол/],
      ["паста", "cooked", /^Паста \/ макароны/],
      ["спагетти", "cooked", /^Паста \/ макароны/],
      ["паста карбонара", "cooked", /карбонара/],
      ["свиные ребрышки", "cooked", /рёбра/],
      ["шашлык из свинины", "cooked", /Свинина/],
      ["куриные крылышки", "cooked", /крылья/],
      ["картофель фри", "cooked", /^Картофель фри/],
      ["жареная картошка", "cooked", /Картошка жареная/],
      ["гречка", "cooked", /^Гречка \(отварная\)/],
      ["бургер", "as_sold", /бургер/i],
      ["пицца пепперони", "as_sold", /пепперони/],
      ["роллы филадельфия", "as_sold", /Филадельфия/],
      ["салат цезарь", "as_sold", /Цезарь/],
      ["оливье", "as_sold", /оливье/],
      ["плов", "cooked", /^Плов/],
      ["блины", "cooked", /^Блины/],
      ["сырники", "cooked", /^Сырники/],
      ["шаурма", "as_sold", /Шаурма/],
      ["помидоры черри", "as_sold", /Помидор/],
      ["арахисовая паста", "as_sold", /^Арахисовая паста/],
    ];
    for (const [q, state, re] of cases) expect(best(q, state) ?? "не найдено", q).toMatch(re);
  });

  it("жареное и сырое не путаются: сырой продукт только с выходом при варке", () => {
    expect(best("стейк рибай", "raw")).toBe("Стейк рибай (сырой)");
    expect(best("креветки", "raw")).toMatch(/сыр/);
  });
});
