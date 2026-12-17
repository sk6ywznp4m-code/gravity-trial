import { describe, expect, it } from "vitest";
import {
  activityFactorFromSteps,
  calculateBmr,
  calculateNutritionPlan,
  calculateTdee,
  checkManualTargets,
  dailyActivityFactor,
  distributeMacros,
  kcalFromMacros,
  referenceWeightKg,
  trainingKcalPerDay,
  type NutritionPlanInput,
} from "../src/nutrition.js";

/** Демо-профиль из ТЗ: мужчина 34 года, 192 см, 89 кг, рекомпозиция, 3 тренировки. */
const demo: NutritionPlanInput = {
  sex: "male",
  ageYears: 34,
  heightCm: 192,
  weightKg: 89,
  jobActivity: "sedentary",
  avgSteps: 8000,
  trainingSessionsPerWeek: 3,
  trainingMinutesPerSession: 60,
  goal: "recomposition",
  healthFlags: ["lower_back_discomfort"],
};

describe("calculateBmr (Mifflin–St Jeor)", () => {
  it("мужчина: 10×вес + 6.25×рост − 5×возраст + 5", () => {
    expect(calculateBmr({ sex: "male", weightKg: 89, heightCm: 192, ageYears: 34 })).toBe(1925);
    expect(calculateBmr({ sex: "male", weightKg: 80, heightCm: 180, ageYears: 30 })).toBe(1780);
  });
  it("женщина: … − 161", () => {
    expect(calculateBmr({ sex: "female", weightKg: 60, heightCm: 165, ageYears: 30 })).toBe(1320.25);
  });
  it("отклоняет некорректные входные данные", () => {
    expect(() => calculateBmr({ sex: "male", weightKg: 0, heightCm: 180, ageYears: 30 })).toThrow(RangeError);
    expect(() => calculateBmr({ sex: "male", weightKg: 80, heightCm: 180, ageYears: 15 })).toThrow(RangeError);
    expect(() => calculateBmr({ sex: "male", weightKg: Number.NaN, heightCm: 180, ageYears: 30 })).toThrow();
  });
});

describe("активность без двойного учёта", () => {
  it("коэффициент по шагам", () => {
    expect(activityFactorFromSteps(3000)).toBe(1.2);
    expect(activityFactorFromSteps(5000)).toBe(1.3);
    expect(activityFactorFromSteps(8000)).toBe(1.4);
    expect(activityFactorFromSteps(11000)).toBe(1.5);
    expect(activityFactorFromSteps(20000)).toBe(1.6);
  });
  it("работа и шаги не суммируются — берётся максимум", () => {
    expect(dailyActivityFactor("sedentary", 8000)).toBe(1.4);
    expect(dailyActivityFactor("physical", 8000)).toBe(1.55);
    expect(dailyActivityFactor("mixed", null)).toBe(1.3);
  });
  it("тренировки считаются отдельно и не включают шаги", () => {
    // 4 MET нетто × 89 кг × 1 ч × 3 / 7
    expect(trainingKcalPerDay(89, 3, 60)).toBeCloseTo(152.57, 1);
    expect(trainingKcalPerDay(89, 0, 60)).toBe(0);
  });
  it("TDEE = BMR × PAL + тренировки", () => {
    const t = calculateTdee(demo);
    expect(t.bmr).toBe(1925);
    expect(t.activityFactor).toBe(1.4);
    expect(t.dailyActivityKcal).toBeCloseTo(2695, 5);
    expect(t.tdee).toBeCloseTo(2695 + 152.571, 2);
  });
  it("TDEE ограничен сверху", () => {
    const t = calculateTdee({ ...demo, jobActivity: "physical", avgSteps: 30000, trainingSessionsPerWeek: 14, trainingMinutesPerSession: 180 });
    expect(t.tdee).toBeLessThanOrEqual(t.bmr * 2.2 + 1e-9);
  });
});

describe("calculateNutritionPlan", () => {
  it("демо-профиль: рекомпозиция — небольшой дефицит", () => {
    const p = calculateNutritionPlan(demo);
    expect(p.kcal).toBe(2710); // 2847.6 − 5 % = 2705 → округление до 10
    expect(p.goalAdjustmentKcal).toBeLessThan(0);
    expect(p.goalAdjustmentKcal).toBeGreaterThanOrEqual(-250);
    expect(p.proteinG).toBe(178); // 2.0 г/кг × 89
    expect(p.fatG).toBe(75); // max(0.8×89, 25 % калорий)
    expect(Math.abs(kcalFromMacros(p) - p.kcal)).toBeLessThanOrEqual(4);
    expect(p.requiresMedicalReview).toBe(false);
  });

  it("набор массы — умеренный профицит не более +400", () => {
    const p = calculateNutritionPlan({ ...demo, goal: "muscle_gain" });
    expect(p.goalAdjustmentKcal).toBeGreaterThanOrEqual(190);
    expect(p.goalAdjustmentKcal).toBeLessThanOrEqual(410);
  });

  it("снижение жира — умеренный дефицит 300–700", () => {
    const p = calculateNutritionPlan({ ...demo, goal: "fat_loss" });
    expect(-p.goalAdjustmentKcal).toBeGreaterThanOrEqual(290);
    expect(-p.goalAdjustmentKcal).toBeLessThanOrEqual(710);
  });

  it("поддержание — равенство расхода и потребления", () => {
    const p = calculateNutritionPlan({ ...demo, goal: "maintenance" });
    expect(Math.abs(p.goalAdjustmentKcal)).toBeLessThanOrEqual(10);
  });

  it("не опускается ниже безопасного порога", () => {
    const p = calculateNutritionPlan({
      sex: "female",
      ageYears: 70,
      heightCm: 150,
      weightKg: 42,
      jobActivity: "sedentary",
      avgSteps: 1000,
      trainingSessionsPerWeek: 0,
      trainingMinutesPerSession: 0,
      goal: "fat_loss",
    });
    expect(p.kcal).toBeGreaterThanOrEqual(1200);
    expect(p.kcal).toBeGreaterThanOrEqual(p.breakdown.bmr);
    expect(p.floorApplied).toBe(true);
    expect(p.warnings).toContain("calorie_floor_applied");
  });

  it("при заболевании почек белок ограничен и рекомендован специалист", () => {
    const p = calculateNutritionPlan({ ...demo, healthFlags: ["kidney_condition"] });
    expect(p.proteinG).toBe(Math.round(0.8 * 89));
    expect(p.requiresMedicalReview).toBe(true);
    expect(p.warnings).toContain("kidney_protein_limited");
  });

  it("при истории РПП дефицит не применяется", () => {
    const p = calculateNutritionPlan({ ...demo, goal: "fat_loss", healthFlags: ["eating_disorder_history"] });
    expect(p.goalAdjustmentKcal).toBeGreaterThanOrEqual(0);
  });

  it("при ИМТ > 30 белок считается от референсного веса", () => {
    expect(referenceWeightKg(89, 192)).toBe(89);
    const ref = referenceWeightKg(130, 175);
    expect(ref).toBeCloseTo(27 * 1.75 * 1.75, 5);
    const p = calculateNutritionPlan({ ...demo, weightKg: 130, heightCm: 175, goal: "fat_loss" });
    expect(p.proteinG).toBe(Math.round(2.0 * ref));
  });

  it("углеводы — остаток, не отрицательные", () => {
    const m = distributeMacros(1500, 200, 100);
    expect(m.carbsG).toBeGreaterThanOrEqual(0);
    expect(m.fatG).toBeGreaterThanOrEqual(60);
  });

  it("все цели дают согласованные БЖУ", () => {
    for (const goal of ["muscle_gain", "fat_loss", "recomposition", "maintenance", "strength", "general_fitness"] as const) {
      const p = calculateNutritionPlan({ ...demo, goal });
      expect(Math.abs(kcalFromMacros(p) - p.kcal)).toBeLessThanOrEqual(4);
      expect(p.carbsG).toBeGreaterThan(0);
    }
  });
});

describe("checkManualTargets", () => {
  it("предупреждает о слишком низкой калорийности и рассогласовании", () => {
    const r = checkManualTargets({ kcal: 1200, proteinG: 50, fatG: 30, carbsG: 100 }, { sex: "male", bmr: 1925, weightKg: 89 });
    expect(r.ok).toBe(false);
    expect(r.issues).toContain("below_floor");
    expect(r.issues).toContain("protein_too_low");
  });
  it("принимает разумную норму", () => {
    const r = checkManualTargets({ kcal: 2700, proteinG: 180, fatG: 75, carbsG: 326 }, { sex: "male", bmr: 1925, weightKg: 89 });
    expect(r.ok).toBe(true);
  });
});
