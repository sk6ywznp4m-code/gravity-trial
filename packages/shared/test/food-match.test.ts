import { describe, expect, it } from "vitest";
import { buildFoodSearchText, foodMatchScore, foodQueryWords, rankFoodCandidates, type FoodCandidate } from "../src/food-match.js";

const food = (nameRu: string, nameEn: string, aliases: string[], state: FoodCandidate["state"], cookedYield: number | null = null): FoodCandidate => ({
  nameRu,
  state,
  cookedYield,
  searchText: buildFoodSearchText({ nameRu, nameEn, aliases }),
});

const FOODS = [
  food("Стейк рибай (жареный)", "Ribeye steak, grilled", ["стейк", "рибай"], "cooked"),
  food("Стейк рибай (сырой)", "Ribeye steak, raw", ["рибай"], "raw", 0.72),
  food("Креветки (варёные/жареные)", "Shrimp, cooked", ["креветки", "shrimp"], "cooked"),
  food("Сало свиное", "Pork fat (salo)", ["сало"], "as_sold"),
  food("Паста / макароны (отварные)", "Pasta, cooked", ["паста", "спагетти"], "cooked"),
  food("Арахисовая паста", "Peanut butter", [], "as_sold"),
  food("Куриная грудка (сырая)", "Chicken breast, raw", [], "raw", 0.75),
];

describe("сопоставление еды со справочником", () => {
  it("поисковый текст: названия, синонимы и уточнения из скобок отдельно", () => {
    expect(buildFoodSearchText({ nameRu: "Стейк рибай (жареный)", nameEn: "Ribeye steak", aliases: ["Рибай"] })).toBe("стейк рибай | ribeye steak | рибай # жареный");
  });

  it("слова состояния и служебные слова не обязательны", () => {
    expect(foodQueryWords("креветки жареные с чесноком")).toEqual({ required: ["креветки", "чесноком"], state: ["жареные"] });
    expect(foodQueryWords("отварная гречка").required).toEqual(["гречка"]);
  });

  it("окончания не мешают, но короткие основы не путают разные слова", () => {
    expect(foodMatchScore("грудку куриную", FOODS[6]!.searchText).coverage).toBe(1);
    expect(foodMatchScore("салат", FOODS[3]!.searchText).coverage).toBe(0);
    expect(foodMatchScore("salted salmon", FOODS[3]!.searchText).coverage).toBe(0);
    // «сырая» в уточнении — состояние, а не «сыр».
    expect(foodMatchScore("сыр", FOODS[6]!.searchText).coverage).toBe(0);
  });

  it("стейк → жареный рибай; креветки → креветки; паста → макароны, а не арахисовая паста", () => {
    const best = (name: string, weightState: FoodCandidate["state"] = "cooked") => rankFoodCandidates(FOODS, { name, weightState })[0]?.item.nameRu;
    expect(best("стейк")).toBe("Стейк рибай (жареный)");
    expect(best("рибай", "raw")).toBe("Стейк рибай (сырой)");
    expect(best("тигровые креветки жареные")).toBe("Креветки (варёные/жареные)");
    expect(best("паста")).toBe("Паста / макароны (отварные)");
    expect(best("арахисовая паста", "as_sold")).toBe("Арахисовая паста");
  });

  it("английское название — запасной путь; несовместимое состояние отбрасывается", () => {
    expect(rankFoodCandidates(FOODS, { name: "креветочки тигровые", nameEn: "shrimp", weightState: "cooked" })[0]?.item.nameRu).toBe("Креветки (варёные/жареные)");
    // Сырая грудка с выходом при варке подходит к готовой порции; жареный стейк к сырой — нет.
    expect(rankFoodCandidates(FOODS, { name: "стейк", weightState: "raw" }).map((r) => r.item.nameRu)).not.toContain("Стейк рибай (жареный)");
  });
});
