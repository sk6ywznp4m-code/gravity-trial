import { describe, expect, it } from "vitest";
import { getExercise } from "../src/exercises.js";
import {
  allowedExercises,
  exerciseGroup,
  groupAlternatives,
  normalizeProgramDay,
  restFor,
  warmupPlan,
  warmupSets,
} from "../src/workout-extras.js";

const GYM = { equipment: ["full_gym"] as const, healthFlags: [] as const };
const BACK = { equipment: ["full_gym"] as const, healthFlags: ["lower_back_discomfort"] as const };

describe("группы мышц и замены", () => {
  it("замены жима лёжа — вся группа «грудь», сначала тот же тип движения", () => {
    const alts = groupAlternatives("bench_press", GYM).map((e) => e.id);
    expect(alts).not.toContain("bench_press");
    expect(alts).toContain("dumbbell_bench_press");
    expect(alts).toContain("push_up");
    expect(alts.every((id) => exerciseGroup(getExercise(id)!) === "chest")).toBe(true);
  });

  it("замены ног включают и присед, и тягу/мосты (вся группа), но не запрещённое здоровьем", () => {
    const all = groupAlternatives("leg_press", GYM).map((e) => e.id);
    expect(all).toEqual(expect.arrayContaining(["back_squat", "hip_thrust", "calf_raise"]));
    const safe = groupAlternatives("leg_press", BACK).map((e) => e.id);
    expect(safe).not.toContain("back_squat");
    expect(safe).not.toContain("deadlift");
    expect(safe).toContain("hip_thrust");
  });

  it("без оборудования — только упражнения без инвентаря", () => {
    const ids = allowedExercises({ equipment: [], healthFlags: [] }).map((e) => e.id);
    expect(ids).toContain("push_up");
    expect(ids).not.toContain("bench_press");
  });
});

describe("своя программа", () => {
  const ok = { exerciseId: "bench_press", sets: 4, repsMin: 6, repsMax: 8, restSec: 150 };
  it("сохраняет порядок и дозировку, RPE — прежний или 8, не выше предела здоровья", () => {
    const r = normalizeProgramDay([ok, { exerciseId: "push_up", sets: 3, repsMin: 10, repsMax: 15, restSec: 60 }], GYM, [
      { exerciseId: "bench_press", sets: 3, repsMin: 8, repsMax: 10, restSec: 120, rpe: 7 },
    ]);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.exercises.map((e) => [e.exerciseId, e.sets, e.rpe])).toEqual([
        ["bench_press", 4, 7],
        ["push_up", 3, 8],
      ]);
    }
    const hyper = normalizeProgramDay([{ ...ok, exerciseId: "push_up" }], { equipment: ["full_gym"], healthFlags: ["hypertension"] });
    expect(hyper.ok).toBe(true);
    if (hyper.ok) expect(hyper.exercises[0]!.rpe).toBe(7);
  });

  it("отклоняет запрещённое здоровьем, повтор, неверную дозировку и пустой день", () => {
    expect(normalizeProgramDay([{ ...ok, exerciseId: "deadlift" }], BACK)).toMatchObject({ ok: false, error: "exercise_not_allowed" });
    expect(normalizeProgramDay([ok, ok], GYM)).toMatchObject({ ok: false, error: "exercise_duplicate" });
    expect(normalizeProgramDay([{ ...ok, repsMin: 10, repsMax: 6 }], GYM)).toMatchObject({ ok: false, error: "bad_dose" });
    expect(normalizeProgramDay([{ ...ok, exerciseId: "nope" }], GYM)).toMatchObject({ ok: false, error: "unknown_exercise" });
    expect(normalizeProgramDay([], GYM)).toMatchObject({ ok: false, error: "too_few" });
  });
});

describe("таймер отдыха", () => {
  it("по умолчанию 2,5 минуты; 0 — отдых из программы", () => {
    expect(restFor(undefined, 90)).toBe(150);
    expect(restFor(120, 90)).toBe(120);
    expect(restFor(0, 90)).toBe(90);
  });
});

describe("разминка", () => {
  it("день ног: суставы ног и присед; при больных коленях — мост вместо приседа", () => {
    const keys = warmupPlan(["back_squat", "leg_curl"]).map((s) => s.key);
    expect(keys[0]).toBe("cardio");
    expect(keys).toContain("bw_squat");
    expect(keys).not.toContain("wall_slides");
    const knees = warmupPlan(["back_squat"], ["knee_issues"]).map((s) => s.key);
    expect(knees).toContain("glute_bridge");
    expect(knees).not.toContain("bw_squat");
  });
  it("день верха: плечи, без приседа", () => {
    const keys = warmupPlan(["bench_press", "pull_up"]).map((s) => s.key);
    expect(keys).toContain("wall_slides");
    expect(keys).not.toContain("bw_squat");
  });
});

describe("разминочные подходы", () => {
  it("штанга 100 кг: гриф, 40/60/80 %, кратно 2,5 кг", () => {
    expect(warmupSets(getExercise("back_squat")!, 100)).toEqual([
      { weightKg: 20, reps: 10 },
      { weightKg: 40, reps: 8 },
      { weightKg: 60, reps: 5 },
      { weightKg: 80, reps: 3 },
    ]);
  });
  it("лёгкий рабочий вес — меньше разминочных; изоляция — один подход; без веса — нет", () => {
    expect(warmupSets(getExercise("bench_press")!, 30).every((s) => s.weightKg > 20 && s.weightKg < 30)).toBe(true);
    expect(warmupSets(getExercise("biceps_curl")!, 14)).toHaveLength(1);
    expect(warmupSets(getExercise("push_up")!, 50)).toEqual([]);
    expect(warmupSets(getExercise("back_squat")!, null)).toEqual([]);
  });
});
