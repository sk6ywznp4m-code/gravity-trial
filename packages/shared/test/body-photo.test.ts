import { describe, expect, it } from "vitest";
import { bodyFatCategory, buildBodyAssessment, normalizeAiBodyAssessment, parseAiBodyAssessment, bodyPhotoSchema } from "../src/body-photo.js";

describe("оценка тела по фото", () => {
  it("категории % жира по полу (ACE)", () => {
    expect(bodyFatCategory("male", 4)).toBe("essential");
    expect(bodyFatCategory("male", 12)).toBe("athletic");
    expect(bodyFatCategory("male", 15)).toBe("fitness");
    expect(bodyFatCategory("male", 20)).toBe("average");
    expect(bodyFatCategory("male", 28)).toBe("high");
    expect(bodyFatCategory("female", 18)).toBe("athletic");
    expect(bodyFatCategory("female", 23)).toBe("fitness");
    expect(bodyFatCategory("female", 28)).toBe("average");
    expect(bodyFatCategory("female", 35)).toBe("high");
  });

  it("ответ модели проверяется и приводится к границам", () => {
    const r = normalizeAiBodyAssessment({
      isBodyVisible: true,
      bodyFatLow: 30,
      bodyFatHigh: 5,
      confidence: 3,
      observations: ["а", " ", 5, "б", "в", "г", "д"],
      focusAreas: ["legs", "legs", "neck", "core", "back", "arms"],
      note: null,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.bodyFatHigh - r.data.bodyFatLow).toBeLessThanOrEqual(12); // слишком широкий диапазон сужается
    expect(r.data.bodyFatLow).toBeGreaterThanOrEqual(3);
    expect(r.data.confidence).toBe(1);
    expect(r.data.observations).toEqual(["а", "б", "в", "г"]);
    expect(r.data.focusAreas).toEqual(["legs", "core", "back"]);

    const narrow = normalizeAiBodyAssessment({ bodyFatLow: 70, bodyFatHigh: 70 });
    expect(narrow.ok && [narrow.data.bodyFatLow, narrow.data.bodyFatHigh]).toEqual([58, 60]);
    expect(normalizeAiBodyAssessment({ isBodyVisible: true }).ok).toBe(false);
    expect(parseAiBodyAssessment("не json").ok).toBe(false);
    const hidden = parseAiBodyAssessment('```json\n{"isBodyVisible": false, "note": "Нет человека"}\n```');
    expect(hidden.ok && hidden.data.isBodyVisible).toBe(false);
  });

  it("итог: середина диапазона, состав тела считает код, предупреждения", () => {
    const ok = buildBodyAssessment(
      { isBodyVisible: true, note: null, bodyFatLow: 18, bodyFatHigh: 22, confidence: 0.7, observations: ["x"], focusAreas: ["back"] },
      { sex: "male", weightKg: 80, heightCm: 180 },
    );
    expect(ok.bodyFatPct).toEqual({ low: 18, high: 22, mid: 20 });
    expect(ok.category).toBe("average");
    expect(ok.composition).toEqual({ weightKg: 80, fatMassKg: 16, leanMassKg: 64, source: "calculated" });
    expect(ok.warnings).toEqual([]);
    expect(ok.photoStored).toBe(false);
    expect(ok.isApproximate).toBe(true);

    const thin = buildBodyAssessment(
      { isBodyVisible: true, note: null, bodyFatLow: 11, bodyFatHigh: 15, confidence: 0.3, observations: [], focusAreas: [] },
      { sex: "female", weightKg: 45, heightCm: 170 },
    );
    expect(thin.warnings).toEqual(["very_low_fat", "low_bmi", "low_confidence"]);

    const none = buildBodyAssessment(
      { isBodyVisible: false, note: "Нет человека", bodyFatLow: 0, bodyFatHigh: 0, confidence: 0, observations: [], focusAreas: [] },
      { sex: "male", weightKg: 80, heightCm: 180 },
    );
    expect(none.bodyFatPct).toBeNull();
    expect(none.composition).toBeNull();
  });

  it("принимается только изображение", () => {
    expect(bodyPhotoSchema.safeParse({ image: "data:image/jpeg;base64,AAAA" }).success).toBe(true);
    expect(bodyPhotoSchema.safeParse({ image: "data:text/html;base64,AAAA" }).success).toBe(false);
  });
});
