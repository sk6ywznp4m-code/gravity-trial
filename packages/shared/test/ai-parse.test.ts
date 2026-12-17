import { describe, expect, it } from "vitest";
import { extractAiJson, normalizeAiFoodParse } from "../src/ai.js";

const ok = (json: unknown) => {
  const r = normalizeAiFoodParse(json);
  if (!r.ok) throw new Error(r.reason);
  return r.data;
};

describe("приведение ответа ИИ о еде", () => {
  it("правильный ответ проходит без изменений", () => {
    const d = ok({
      items: [
        { name: "стейк говяжий", nameEn: "beef steak", grams: 200, gramsExplicit: false, weightState: "cooked", confidence: 0.8, per100g: { kcal: 250, proteinG: 26, fatG: 16, carbsG: 0 }, components: null },
      ],
      note: null,
    });
    expect(d.items[0]).toMatchObject({ name: "стейк говяжий", grams: 200, weightState: "cooked", confidence: 0.8 });
    expect(d.items[0]!.components).toBeNull();
  });

  it("мелкие отступления исправляются, а не ломают весь ответ", () => {
    const d = ok({
      items: [
        {
          name: "плов",
          grams: "300 г",
          confidence: 85,
          weightState: "приготовленный",
          per100g: { kcal: 2000, proteinG: 5, fatG: 7, carbsG: 20 },
          components: [{ name: "рис", grams: 150, weightState: "cooked" }, { name: "масло", grams: 0 }, "морковь 40 г", { grams: 30 }],
        },
        { name: "", grams: 100 },
        { name: "картофель фри", grams: 0 },
        { name: "рис", nameEn: 5, grams: 150, gramsExplicit: "true" },
      ],
    });
    expect(d.items).toHaveLength(2);
    expect(d.items[0]).toMatchObject({ name: "плов", grams: 300, confidence: 0.85, weightState: "as_sold", per100g: null });
    expect(d.items[0]!.components?.map((c) => [c.name, c.grams])).toEqual([
      ["рис", 150],
      ["морковь", 40],
    ]);
    expect(d.items[1]).toMatchObject({ name: "рис", nameEn: null, grams: 150, gramsExplicit: true });
  });

  it("пустой ответ с причиной; массив вместо объекта; текст вокруг JSON", () => {
    expect(ok({ items: [], note: "На фото нет еды" })).toEqual({ items: [], note: "На фото нет еды" });
    expect(ok([{ name: "яблоко", grams: 200 }]).items[0]!.name).toBe("яблоко");
    expect(extractAiJson('Вот ответ:\n```json\n{"items":[]}\n```')).toEqual({ items: [] });
    expect(extractAiJson('Ответ: {"items":[{"name":"яблоко","grams":200}]} — готово')).toEqual({ items: [{ name: "яблоко", grams: 200 }] });
  });

  it("совсем неверный формат — понятная причина без текста пользователя", () => {
    const r = normalizeAiFoodParse({ items: [{ food: "стейк", weight: 200 }] });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toContain("keys: food,weight");
      expect(r.reason).not.toContain("стейк");
    }
    expect(normalizeAiFoodParse("строка").ok).toBe(false);
    expect(() => extractAiJson("не json")).toThrow();
  });
});
