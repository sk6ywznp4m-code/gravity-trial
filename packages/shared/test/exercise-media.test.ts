import { describe, expect, it } from "vitest";
import { EXERCISES } from "../src/exercises.js";
import { EXERCISE_MUSCLES, exerciseFrames, MUSCLES, resolveExerciseFigure } from "../src/exercise-media.js";

describe("медиа упражнений", () => {
  it("у каждого упражнения каталога есть мышцы для экрана техники", () => {
    for (const ex of EXERCISES) {
      const m = EXERCISE_MUSCLES[ex.id];
      expect(m, ex.id).toBeDefined();
      expect(m!.primary.length, ex.id).toBeGreaterThan(0);
      for (const x of [...m!.primary, ...m!.secondary]) expect(MUSCLES).toContain(x);
    }
    expect(Object.keys(EXERCISE_MUSCLES).sort()).toEqual(EXERCISES.map((e) => e.id).sort());
  });

  it("фигура: выбор пользователя важнее пола из профиля; по умолчанию — мужская", () => {
    expect(resolveExerciseFigure("female", "male")).toBe("female");
    expect(resolveExerciseFigure("auto", "female")).toBe("female");
    expect(resolveExerciseFigure("auto", null)).toBe("male");
    expect(exerciseFrames("deadlift", "female")).toEqual(["/exercises/deadlift_f_0.webp", "/exercises/deadlift_f_1.webp"]);
  });
});
