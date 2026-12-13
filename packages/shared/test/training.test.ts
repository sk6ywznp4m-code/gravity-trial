import { describe, expect, it } from "vitest";
import {
  EXERCISES,
  EQUIPMENT,
  HEALTH_FLAGS,
  alternativesFor,
  bestOf,
  buildSchedule,
  estimateOneRepMax,
  exerciseExclusions,
  exercisesPerSession,
  generateProgram,
  getExercise,
  hasEquipmentFor,
  isNewRecord,
  nextScheduledDate,
  suggestNext,
  weekStart,
  weekdayOf,
  workoutKcal,
  workoutVolumeKg,
  type ProgramInput,
} from "../src/index.js";

const DEMO: ProgramInput = {
  goal: "recomposition",
  fitnessLevel: "returning",
  daysPerWeek: 3,
  sessionMinutes: 60,
  equipment: ["full_gym"],
  healthFlags: ["lower_back_discomfort"],
};

const ids = (p: ReturnType<typeof generateProgram>) => p.days.flatMap((d) => d.exercises.map((e) => e.exerciseId));

describe("каталог упражнений", () => {
  it("уникальные id, корректные варианты оборудования и шаги веса", () => {
    expect(new Set(EXERCISES.map((e) => e.id)).size).toBe(EXERCISES.length);
    for (const e of EXERCISES) {
      expect(e.needs.length).toBeGreaterThan(0);
      for (const v of e.needs) for (const item of v) expect(EQUIPMENT).toContain(item);
      if (e.weighted) expect(e.incrementKg).toBeGreaterThan(0);
      expect(e.cuesRu.length).toBeGreaterThan(10);
    }
  });

  it("оборудование: «зал» покрывает всё, без оборудования — только упражнения с собственным весом", () => {
    const bench = getExercise("bench_press")!;
    expect(hasEquipmentFor(bench, ["full_gym"])).toBe(true);
    expect(hasEquipmentFor(bench, ["barbell"])).toBe(false);
    expect(hasEquipmentFor(bench, ["barbell", "bench"])).toBe(true);
    expect(hasEquipmentFor(getExercise("goblet_squat")!, ["kettlebell"])).toBe(true);
    expect(hasEquipmentFor(getExercise("push_up")!, ["none"])).toBe(true);
    expect(hasEquipmentFor(getExercise("dips")!, ["pullup_bar", "barbell"])).toBe(false);
  });
});

describe("безопасность", () => {
  it("демо-профиль с дискомфортом в пояснице: ни одного упражнения с осевой нагрузкой или высокой нагрузкой на поясницу", () => {
    const p = generateProgram(DEMO);
    expect(p.days).toHaveLength(3);
    for (const id of ids(p)) {
      const ex = getExercise(id)!;
      expect(ex.load.spinalAxial, id).toBe(false);
      expect(ex.load.lumbar, id).toBeLessThan(2);
    }
    const excluded = p.excluded.map((x) => x.exerciseId);
    expect(excluded).toEqual(expect.arrayContaining(["back_squat", "deadlift", "overhead_press", "barbell_row"]));
    expect(p.excluded.find((x) => x.exerciseId === "deadlift")!.reasons).toContain("lower_back");
  });

  it("каждый флаг исключает только свои риски: колени, плечи, давление, беременность", () => {
    expect(exerciseExclusions(getExercise("jump_squat")!, ["knee_issues"])).toEqual(["knee"]);
    expect(exerciseExclusions(getExercise("goblet_squat")!, ["knee_issues"])).toEqual([]);
    expect(exerciseExclusions(getExercise("overhead_press")!, ["shoulder_issues"])).toContain("shoulder");
    expect(exerciseExclusions(getExercise("bench_press")!, ["hypertension"])).toEqual(["cardio"]);
    expect(exerciseExclusions(getExercise("burpee")!, ["pregnancy"])).toEqual(["pregnancy"]);
    expect(exerciseExclusions(getExercise("dead_bug")!, [...HEALTH_FLAGS])).toEqual([]);
  });

  it("при любой комбинации флагов программа не содержит запрещённых упражнений", () => {
    for (const flag of HEALTH_FLAGS) {
      for (const equipment of [["full_gym"], ["none"], ["dumbbells", "bench"], ["barbell", "pullup_bar"]] as const) {
        const p = generateProgram({ ...DEMO, fitnessLevel: "advanced", equipment, healthFlags: [flag] });
        for (const id of ids(p)) expect(exerciseExclusions(getExercise(id)!, [flag]), `${flag} ${id}`).toEqual([]);
      }
    }
  });

  it("сердце / давление / беременность: потолок RPE и предупреждение о допуске врача", () => {
    const p = generateProgram({ ...DEMO, healthFlags: ["heart_condition"] });
    expect(p.doctorClearance).toBe(true);
    expect(p.maxRpe).toBe(6);
    for (const d of p.days) for (const e of d.exercises) expect(e.rpe).toBeLessThanOrEqual(6);
    expect(generateProgram({ ...DEMO, healthFlags: [] }).doctorClearance).toBe(false);
  });
});

describe("генерация программы", () => {
  it("число дней и сплит по частоте; 0 дней — без программы", () => {
    expect(generateProgram({ ...DEMO, daysPerWeek: 2 }).days.map((d) => d.titleKey)).toEqual(["full_a", "full_b"]);
    const four = generateProgram({ ...DEMO, daysPerWeek: 4 });
    expect(four.split).toBe("upper_lower");
    expect(four.days.map((d) => d.key)).toEqual(["A", "B", "C", "D"]);
    expect(generateProgram({ ...DEMO, daysPerWeek: 0 }).days).toEqual([]);
  });

  it("длительность занятия определяет число упражнений; повторов внутри дня нет", () => {
    expect(exercisesPerSession(30)).toBe(3);
    expect(exercisesPerSession(60)).toBe(6);
    expect(exercisesPerSession(180)).toBe(8);
    const p = generateProgram({ ...DEMO, sessionMinutes: 45, healthFlags: [] });
    for (const d of p.days) {
      expect(d.exercises.length).toBeLessThanOrEqual(exercisesPerSession(45));
      expect(new Set(d.exercises.map((e) => e.exerciseId)).size).toBe(d.exercises.length);
    }
  });

  it("без оборудования — только упражнения с собственным весом; новичку — без продвинутых", () => {
    const p = generateProgram({ ...DEMO, equipment: [], fitnessLevel: "beginner", healthFlags: [] });
    expect(p.days.every((d) => d.exercises.length >= 3)).toBe(true);
    for (const id of ids(p)) {
      const ex = getExercise(id)!;
      expect(hasEquipmentFor(ex, ["none"]), id).toBe(true);
      expect(ex.level, id).toBe("beginner");
    }
  });

  it("цель задаёт дозировку: сила — меньше повторов и больше отдыха, чем снижение веса", () => {
    const strength = generateProgram({ ...DEMO, goal: "strength", fitnessLevel: "advanced", healthFlags: [] });
    const fat = generateProgram({ ...DEMO, goal: "fat_loss", fitnessLevel: "advanced", healthFlags: [] });
    const firstS = strength.days[0]!.exercises[0]!;
    const firstF = fat.days[0]!.exercises[0]!;
    expect(firstS.repsMax).toBeLessThan(firstF.repsMax);
    expect(firstS.restSec).toBeGreaterThan(firstF.restSec);
    expect(ids(fat).some((id) => getExercise(id)!.pattern === "conditioning")).toBe(true);
    expect(ids(strength).some((id) => getExercise(id)!.pattern === "conditioning")).toBe(false);
  });

  it("замены: тот же паттерн, только разрешённые и доступные", () => {
    const alts = alternativesFor("goblet_squat", { equipment: ["full_gym"], healthFlags: ["lower_back_discomfort"], fitnessLevel: "advanced" });
    expect(alts.length).toBeGreaterThan(0);
    expect(alts.every((a) => a.pattern === "squat" && !a.load.spinalAxial)).toBe(true);
    expect(alts.map((a) => a.id)).not.toContain("back_squat");
  });

  it("чередование дней не заменяет упражнение с весом на собственный вес (регрессия)", () => {
    const p = generateProgram({ ...DEMO, goal: "muscle_gain", fitnessLevel: "intermediate", daysPerWeek: 4, equipment: ["dumbbells", "bench", "pullup_bar"], healthFlags: [] });
    expect(ids(p)).not.toContain("box_squat_bw");
    expect(ids(p)).toContain("goblet_squat");
  });

  it("детерминированность: одинаковый ввод — одинаковая программа", () => {
    expect(generateProgram(DEMO)).toEqual(generateProgram(DEMO));
  });
});

describe("расписание", () => {
  it("дни недели и ближайшая тренировка", () => {
    expect(buildSchedule(3)).toEqual(["mon", "wed", "fri"]);
    expect(buildSchedule(3, ["sun", "tue"])).toEqual(["mon", "tue", "sun"]);
    expect(weekdayOf("2026-12-13")).toBe("sun");
    expect(nextScheduledDate(["mon", "wed", "fri"], "2026-12-13")).toBe("2026-12-14");
    expect(nextScheduledDate(["sun"], "2026-12-13")).toBe("2026-12-13");
    expect(nextScheduledDate([], "2026-12-13")).toBeNull();
    expect(weekStart("2026-12-13")).toBe("2026-12-07");
    expect(weekStart("2026-12-14")).toBe("2026-12-14");
  });
});

describe("прогрессия и рекорды", () => {
  const goblet = getExercise("goblet_squat")!;
  const plan = { repsMin: 8, repsMax: 12 };
  const sets = (w: number, ...reps: number[]) => reps.map((r) => ({ weightKg: w, reps: r, durationSec: null, completed: true }));

  it("все подходы на верхней границе → +шаг веса и возврат к нижней границе", () => {
    expect(suggestNext(goblet, plan, sets(20, 12, 12, 12))).toEqual({ weightKg: 22, target: 8, reason: "increase" });
  });
  it("иначе — тот же вес, +1 повтор; два провала подряд — разгрузка", () => {
    expect(suggestNext(goblet, plan, sets(20, 10, 9, 9))).toEqual({ weightKg: 20, target: 10, reason: "repeat" });
    expect(suggestNext(goblet, plan, sets(20, 7, 6), sets(20, 7))).toEqual({ weightKg: 18, target: 8, reason: "deload" });
    expect(suggestNext(goblet, plan, [])).toEqual({ weightKg: null, target: 8, reason: "start" });
  });
  it("собственный вес — добавляем повторы; на время — секунды", () => {
    const push = getExercise("push_up")!;
    expect(suggestNext(push, plan, sets(0, 9, 8))).toMatchObject({ weightKg: null, target: 9, reason: "add_reps" });
    const plank = getExercise("plank")!;
    expect(suggestNext(plank, { repsMin: 20, repsMax: 40 }, [{ weightKg: null, reps: null, durationSec: 30, completed: true }])).toMatchObject({ target: 35 });
  });

  it("e1RM, лучший результат и рекорд; объём и расход энергии", () => {
    expect(estimateOneRepMax(100, 5)).toBeCloseTo(116.67, 1);
    expect(estimateOneRepMax(100, 15)).toBeNull();
    const b1 = bestOf(goblet, sets(20, 10));
    const b2 = bestOf(goblet, sets(22, 10));
    expect(b1).toEqual({ kind: "e1rm", value: 26.7 });
    expect(isNewRecord(b2, b1)).toBe(true);
    expect(isNewRecord(b1, null)).toBe(false);
    expect(bestOf(getExercise("push_up")!, sets(0, 15, 12))).toEqual({ kind: "reps", value: 15 });
    expect(workoutVolumeKg([...sets(20, 10, 10), { weightKg: 50, reps: 5, durationSec: null, completed: false }])).toBe(400);
    expect(workoutKcal(89, 60)).toBe(356);
    expect(workoutKcal(0, 60)).toBe(0);
  });
});
