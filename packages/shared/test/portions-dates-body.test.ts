import { describe, expect, it } from "vitest";
import {
  averageDailyIntake,
  gramsInProductBasis,
  nutrientsForPortion,
  remainingAgainstTarget,
  sumNutrients,
  totalsByMeal,
} from "../src/portions.js";
import { addDays, ageOn, dateRange, localDateInTz, zonedTimeToUtc } from "../src/dates.js";
import {
  bodyComposition,
  currentStreak,
  journeyLevel,
  sevenDayAverage,
  suggestCalorieAdjustment,
} from "../src/body.js";
import { mealItemCreateSchema, onboardingSchema, per100gSchema } from "../src/schemas.js";

const chicken = { kcal: 165, proteinG: 31, fatG: 3.6, carbsG: 0 };

describe("порции", () => {
  it("пересчёт на граммовку", () => {
    expect(nutrientsForPortion(chicken, 200)).toEqual({ kcal: 330, proteinG: 62, fatG: 7.2, carbsG: 0 });
    expect(nutrientsForPortion(chicken, 0)).toEqual({ kcal: 0, proteinG: 0, fatG: 0, carbsG: 0 });
    expect(() => nutrientsForPortion(chicken, -1)).toThrow();
  });
  it("изменение граммовки пропорционально меняет КБЖУ", () => {
    const a = nutrientsForPortion(chicken, 150);
    const b = nutrientsForPortion(chicken, 300);
    expect(b.kcal).toBeCloseTo(a.kcal * 2, 5);
    expect(b.proteinG).toBeCloseTo(a.proteinG * 2, 5);
  });
  it("сырой/готовый вес", () => {
    // рис: ценность на сухой (сырой) продукт, выход ×3; съели 300 г готового = 100 г сухого
    expect(gramsInProductBasis(300, "cooked", "raw", 3)).toBe(100);
    expect(gramsInProductBasis(100, "raw", "cooked", 3)).toBe(300);
    expect(gramsInProductBasis(100, "raw", "raw", 3)).toBe(100);
    expect(gramsInProductBasis(100, "cooked", "raw", null)).toBe(100);
  });
  it("суммирование и разбивка по приёмам пищи", () => {
    const items = [
      { mealType: "breakfast" as const, kcal: 300.4, proteinG: 20.1, fatG: 10, carbsG: 30 },
      { mealType: "breakfast" as const, kcal: 99.7, proteinG: 1, fatG: 0.3, carbsG: 25 },
      { mealType: "dinner" as const, kcal: 500, proteinG: 40, fatG: 20, carbsG: 40 },
    ];
    expect(sumNutrients(items)).toEqual({ kcal: 900, proteinG: 61.1, fatG: 30.3, carbsG: 95 });
    const by = totalsByMeal(items);
    expect(by.breakfast.kcal).toBe(400);
    expect(by.lunch.kcal).toBe(0);
    expect(by.drink.kcal).toBe(0);
  });
  it("остаток и превышение нормы не дают ошибок", () => {
    const r = remainingAgainstTarget({ kcal: 2900, proteinG: 150, fatG: 80, carbsG: 300 }, { kcal: 2700, proteinG: 178, fatG: 75, carbsG: 326 });
    expect(r.kcal).toBe(-200);
    expect(r.kcalProgress).toBeCloseTo(2900 / 2700);
  });
  it("средние считаются только по дням с записями", () => {
    const avg = averageDailyIntake([
      { date: "2026-01-01", totals: { kcal: 2000, proteinG: 100, fatG: 70, carbsG: 200 } },
      { date: "2026-01-02", totals: { kcal: 0, proteinG: 0, fatG: 0, carbsG: 0 } },
      { date: "2026-01-03", totals: { kcal: 3000, proteinG: 200, fatG: 90, carbsG: 300 } },
    ]);
    expect(avg.kcal).toBe(2500);
    expect(avg.loggedDays).toBe(2);
  });
  it("валидация БЖУ на 100 г", () => {
    expect(per100gSchema.safeParse({ kcal: 100, proteinG: 60, fatG: 30, carbsG: 30 }).success).toBe(false);
    expect(per100gSchema.safeParse(chicken).success).toBe(true);
  });
  it("запись дневника: либо продукт, либо ручной ввод", () => {
    const base = { date: "2026-12-13", mealType: "lunch", grams: 100 };
    expect(mealItemCreateSchema.safeParse(base).success).toBe(false);
    expect(mealItemCreateSchema.safeParse({ ...base, foodId: "7e0c6b2a-8f1b-4a8e-9a39-0e2b7a6b1f11" }).success).toBe(true);
    expect(
      mealItemCreateSchema.safeParse({ ...base, manual: { name: "Суп", kcal: 200, proteinG: 10, fatG: 5, carbsG: 20 } }).success,
    ).toBe(true);
  });
});

describe("даты и часовые пояса", () => {
  it("локальная дата зависит от часового пояса", () => {
    const instant = new Date("2026-03-01T22:30:00Z");
    expect(localDateInTz(instant, "UTC")).toBe("2026-03-01");
    expect(localDateInTz(instant, "Europe/Moscow")).toBe("2026-03-02");
    expect(localDateInTz(instant, "America/Los_Angeles")).toBe("2026-03-01");
  });
  it("перевод местного времени в UTC с учётом летнего времени", () => {
    // Берлин: зимой UTC+1, летом UTC+2
    expect(zonedTimeToUtc("2026-01-15", "09:00", "Europe/Berlin").toISOString()).toBe("2026-01-15T08:00:00.000Z");
    expect(zonedTimeToUtc("2026-07-15", "09:00", "Europe/Berlin").toISOString()).toBe("2026-07-15T07:00:00.000Z");
    // Нью-Йорк, день перехода на летнее время (8 марта 2026): 02:30 не существует → сдвиг вперёд
    const gap = zonedTimeToUtc("2026-03-08", "02:30", "America/New_York");
    expect(localDateInTz(gap, "America/New_York")).toBe("2026-03-08");
    // Москва без перехода
    expect(zonedTimeToUtc("2026-07-15", "09:00", "Europe/Moscow").toISOString()).toBe("2026-07-15T06:00:00.000Z");
  });
  it("календарная арифметика", () => {
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(dateRange("2026-12-30", "2027-01-02")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(ageOn("1992-06-15", "2026-06-14")).toBe(33);
    expect(ageOn("1992-06-15", "2026-06-15")).toBe(34);
  });
});

describe("тело и прогресс", () => {
  it("состав тела помечен как расчётный", () => {
    const c = bodyComposition(89, 18, "self_reported");
    expect(c.fatMassKg).toBe(16);
    expect(c.leanMassKg).toBe(73);
    expect(c.source).toBe("calculated");
  });
  it("среднее за 7 дней только при достаточном числе измерений", () => {
    const pts = [
      { date: "2026-12-07", value: 89.0 },
      { date: "2026-12-09", value: 88.8 },
      { date: "2026-12-11", value: 88.6 },
    ];
    expect(sevenDayAverage(pts, "2026-12-13")).toBeNull();
    const more = [...pts, { date: "2026-12-13", value: 88.4 }, { date: "2026-12-13", value: 88.6 }];
    expect(sevenDayAverage(more, "2026-12-13")).toBeCloseTo((89 + 88.8 + 88.6 + 88.5) / 4, 1);
  });
  it("серия не обнуляется, пока день не закончился", () => {
    const days = ["2026-12-10", "2026-12-11", "2026-12-12"];
    expect(currentStreak(days, "2026-12-13")).toBe(3);
    expect(currentStreak([...days, "2026-12-13"], "2026-12-13")).toBe(4);
    expect(currentStreak(["2026-12-10"], "2026-12-13")).toBe(0);
  });
  it("уровни игрового пути", () => {
    expect(journeyLevel(0)).toMatchObject({ level: 1, progress: 0 });
    expect(journeyLevel(100).level).toBe(2);
    expect(journeyLevel(99).level).toBe(1);
  });
  it("корректировка калорийности: мало данных → не предлагаем", () => {
    const r = suggestCalorieAdjustment({ goal: "fat_loss", currentTargetKcal: 2200, weights: [], loggingAdherence: 1, today: "2026-12-13" });
    expect(r.status).toBe("insufficient_data");
  });
  it("корректировка калорийности: слишком быстрое снижение → +ккал, не больше 150", () => {
    const weights = Array.from({ length: 15 }, (_, i) => ({ date: addDays("2026-11-28", i), value: 90 - i * 0.25 }));
    const r = suggestCalorieAdjustment({ goal: "fat_loss", currentTargetKcal: 2000, weights, loggingAdherence: 0.9, today: "2026-12-13" });
    expect(r.status).toBe("suggest_change");
    expect(r.reason).toBe("losing_too_fast");
    expect(r.suggestedDeltaKcal).toBeGreaterThan(0);
    expect(r.suggestedDeltaKcal).toBeLessThanOrEqual(150);
  });
  it("корректировка калорийности: в целевом коридоре → on_track", () => {
    const weights = Array.from({ length: 15 }, (_, i) => ({ date: addDays("2026-11-28", i), value: 90 - i * 0.07 }));
    const r = suggestCalorieAdjustment({ goal: "fat_loss", currentTargetKcal: 2000, weights, loggingAdherence: 0.9, today: "2026-12-13" });
    expect(r.status).toBe("on_track");
  });
});

describe("анкета", () => {
  it("отклоняет несовершеннолетних и неизвестный часовой пояс", () => {
    const base = {
      displayName: "Тест",
      ageYears: 34,
      sex: "male",
      heightCm: 192,
      weightKg: 89,
      goal: "recomposition",
      fitnessLevel: "returning",
      jobActivity: "sedentary",
      trainingDaysPerWeek: 3,
      timeZone: "Europe/Moscow",
    };
    expect(onboardingSchema.safeParse(base).success).toBe(true);
    expect(onboardingSchema.safeParse({ ...base, ageYears: 17 }).success).toBe(false);
    expect(onboardingSchema.safeParse({ ...base, timeZone: "Mars/Olympus" }).success).toBe(false);
  });
});

import { aiFoodParseSchema, isPlausiblePer100, recognizePhotoSchema } from "../src/ai.js";

describe("ИИ: проверки", () => {
  it("правдоподобие оценки на 100 г", () => {
    expect(isPlausiblePer100({ kcal: 110, proteinG: 23, fatG: 1.5, carbsG: 0 })).toBe(true); // курица
    expect(isPlausiblePer100({ kcal: 900, proteinG: 0, fatG: 100, carbsG: 0 })).toBe(true); // масло
    expect(isPlausiblePer100({ kcal: 500, proteinG: 5, fatG: 1, carbsG: 10 })).toBe(false); // калории не сходятся с БЖУ
    expect(isPlausiblePer100({ kcal: 400, proteinG: 60, fatG: 10, carbsG: 40 })).toBe(false); // БЖУ > 100 г
  });

  it("ответ модели валидируется схемой", () => {
    const ok = aiFoodParseSchema.safeParse({ items: [{ name: "гречка", grams: 200, gramsExplicit: true, weightState: "cooked" }] });
    expect(ok.success).toBe(true);
    expect(aiFoodParseSchema.safeParse({ items: [{ name: "", grams: -1 }] }).success).toBe(false);
  });

  it("фото принимается только как data URL изображения", () => {
    expect(recognizePhotoSchema.safeParse({ image: "data:image/jpeg;base64,AAAA" }).success).toBe(true);
    expect(recognizePhotoSchema.safeParse({ image: "data:text/html;base64,AAAA" }).success).toBe(false);
    expect(recognizePhotoSchema.safeParse({ image: "https://example.com/a.jpg" }).success).toBe(false);
  });
});
