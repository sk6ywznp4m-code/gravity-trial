import { describe, expect, it } from "vitest";
import { buildFoodSearchText, foodPrefixScore } from "../src/food-match.js";

const st = (nameRu: string, aliases: string[] = [], nameEn?: string) => buildFoodSearchText({ nameRu, nameEn, aliases });

describe("поиск по началу слов", () => {
  it("«кур гру» находит куриную грудку, порядок слов не важен", () => {
    expect(foodPrefixScore("кур гру", st("Куриная грудка (сырая)"))).toBeGreaterThan(0);
    expect(foodPrefixScore("гру кур", st("Куриная грудка (сырая)"))).toBeGreaterThan(0);
  });
  it("не подходит, если хоть одно слово не начинает слово названия", () => {
    expect(foodPrefixScore("кур рыб", st("Куриная грудка"))).toBe(0);
    expect(foodPrefixScore("руд", st("Куриная грудка"))).toBe(0); // середина слова — не начало
  });
  it("начало названия и меньше лишних слов — выше", () => {
    const breast = foodPrefixScore("кур гру", st("Куриная грудка"));
    const salad = foodPrefixScore("кур гру", st("Салат с куриной грудкой и овощами"));
    expect(breast).toBeGreaterThan(salad);
    expect(foodPrefixScore("греч", st("Гречка (отварная)"))).toBeGreaterThan(foodPrefixScore("греч", st("Каша гречневая молочная")));
  });
  it("работает по синонимам и английскому названию", () => {
    expect(foodPrefixScore("чик фи", st("Куриная грудка (жареная)", ["чикен филе"]))).toBeGreaterThan(0);
    expect(foodPrefixScore("chick", st("Куриная грудка", [], "Chicken breast"))).toBeGreaterThan(0);
  });
});
