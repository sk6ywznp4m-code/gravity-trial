import { describe, expect, it } from "vitest";
import {
  WATER_DAY_MAX_ML,
  canAddWater,
  waterBaseMl,
  waterEntryCreateSchema,
  waterProgress,
  waterTargetForDay,
  waterWorkoutBonusMl,
} from "../src/water.js";

describe("вода", () => {
  it("базовая норма — 30 мл/кг с округлением до 50 мл", () => {
    expect(waterBaseMl(70)).toBe(2100);
    expect(waterBaseMl(83)).toBe(2500); // 2490 → 2500
    expect(waterBaseMl(55.5)).toBe(1650);
  });

  it("за тренировку добавляется ≈ 0,5 л в час, не больше чем за 4 часа", () => {
    expect(waterWorkoutBonusMl(0)).toBe(0);
    expect(waterWorkoutBonusMl(-5)).toBe(0);
    expect(waterWorkoutBonusMl(60)).toBe(500);
    expect(waterWorkoutBonusMl(45)).toBe(400); // 375 → 400
    expect(waterWorkoutBonusMl(600)).toBe(2000);
    expect(waterTargetForDay(2100, 60)).toBe(2600);
    expect(waterTargetForDay(null, 60)).toBeNull();
    expect(waterTargetForDay(0, 60)).toBeNull();
  });

  it("прогресс и остаток", () => {
    expect(waterProgress(1000, 2000)).toEqual({ pct: 50, leftMl: 1000, done: false });
    expect(waterProgress(2500, 2000)).toEqual({ pct: 125, leftMl: 0, done: true });
    expect(waterProgress(500, null)).toBeNull();
  });

  it("дневной предел и проверка порции", () => {
    expect(canAddWater(WATER_DAY_MAX_ML - 250, 250)).toBe(true);
    expect(canAddWater(WATER_DAY_MAX_ML - 200, 250)).toBe(false);
    expect(waterEntryCreateSchema.safeParse({ date: "2026-12-15", amountMl: 250 }).success).toBe(true);
    expect(waterEntryCreateSchema.safeParse({ date: "2026-12-15", amountMl: 5 }).success).toBe(false);
    expect(waterEntryCreateSchema.safeParse({ date: "2026-12-15", amountMl: 2500 }).success).toBe(false);
    expect(waterEntryCreateSchema.safeParse({ date: "2026-12-15", amountMl: 250.5 }).success).toBe(false);
  });
});
