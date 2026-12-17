import { describe, expect, it } from "vitest";
import {
  buildGoalPlan,
  goalPace,
  goalProgress,
  plannedProgress,
  proposeGoal,
  shortTermGoals,
  validateGoalChoice,
  workingWeightFor,
  workoutsTarget,
  type GoalPlanInput,
  type GoalSpec,
} from "../src/index.js";

const base: GoalPlanInput = {
  goal: "fat_loss",
  fitnessLevel: "beginner",
  horizon: "month",
  startDate: "2026-12-14",
  weightKg: 90,
  heightCm: 180,
  workoutsPerWeek: 3,
  lifts: [
    { exerciseId: "goblet_squat", e1rm: 40, reps: 8, incrementKg: 2 },
    { exerciseId: "dumbbell_bench_press", e1rm: null, reps: 8, incrementKg: 2 },
  ],
  noWeightTargets: false,
};

describe("предложение цели", () => {
  it("снижение веса — в безопасном темпе (0,4–1 % в неделю)", () => {
    const p = proposeGoal(base);
    expect(p.endDate).toBe("2027-01-13");
    const weeks = 30 / 7;
    expect(p.weight!.target.min).toBeCloseTo(90 * 0.99 ** weeks, 0);
    expect(p.weight!.target.max).toBeCloseTo(90 * 0.996 ** weeks, 0);
    expect(p.weight!.target.value).toBeLessThan(90);
    expect(p.weight!.target.value).toBeGreaterThanOrEqual(p.weight!.target.min);
  });

  it("год: цель не ниже ИМТ 18,5", () => {
    const p = proposeGoal({ ...base, horizon: "year", weightKg: 64, heightCm: 182 });
    expect(p.weight!.target.min).toBeCloseTo(18.5 * 1.82 ** 2, 0);
    expect(p.notes).toContain("bmi_floor");
  });

  it("РПП/беременность — без целей по весу", () => {
    const p = proposeGoal({ ...base, noWeightTargets: true });
    expect(p.weight).toBeNull();
    expect(p.notes).toContain("no_weight_targets");
  });

  it("сила: цель выше текущей, без данных — цель после первой тренировки", () => {
    const p = proposeGoal({ ...base, goal: "muscle_gain", horizon: "half_year" });
    const squat = p.lifts[0]!;
    expect(squat.target!.value).toBeGreaterThan(40);
    expect(squat.target!.min).toBe(40);
    expect(squat.target!.max).toBeGreaterThan(squat.target!.value);
    expect(p.lifts[1]!.target).toBeNull();
    expect(p.notes).toContain("lifts_need_history");
  });

  it("продвинутый за неделю почти не прибавляет — цель скромная", () => {
    const p = proposeGoal({ ...base, fitnessLevel: "advanced", horizon: "week", lifts: [{ exerciseId: "back_squat", e1rm: 150, reps: 5, incrementKg: 5 }] });
    expect(p.lifts[0]!.target!.value).toBeLessThanOrEqual(151);
  });

  it("выбор вне пределов отклоняется", () => {
    const p = proposeGoal(base);
    const ok = { horizon: "month" as const, targetWeightKg: p.weight!.target.value, workoutsPerWeek: 3, lifts: [{ exerciseId: "goblet_squat", targetE1rm: 42 }] };
    expect(validateGoalChoice(p, ok)).toBeNull();
    expect(validateGoalChoice(p, { ...ok, targetWeightKg: 80 })).toBe("weight_out_of_range");
    expect(validateGoalChoice(p, { ...ok, lifts: [{ exerciseId: "goblet_squat", targetE1rm: 80 }] })).toBe("lift_out_of_range");
    expect(validateGoalChoice(p, { ...ok, lifts: [{ exerciseId: "dumbbell_bench_press", targetE1rm: 30 }] })).toBe("lift_out_of_range");
    expect(validateGoalChoice(proposeGoal({ ...base, noWeightTargets: true }), ok)).toBe("weight_not_allowed");
  });
});

const spec: GoalSpec = {
  horizon: "half_year",
  startDate: "2026-12-14",
  endDate: "2027-06-14",
  startWeightKg: 90,
  targetWeightKg: 82,
  workoutsPerWeek: 3,
  lifts: [{ exerciseId: "goblet_squat", reps: 8, incrementKg: 2, startE1rm: 40, targetE1rm: 52 }],
};

describe("план и прогресс", () => {
  it("рабочий вес — по обратной формуле Эпли с шагом снаряда", () => {
    expect(workingWeightFor(100, 5, 2.5)).toBe(85);
    expect(workingWeightFor(40, 8, 2)).toBe(30);
  });

  it("план: этапы по месяцам, вес монотонно к цели, сила растёт быстрее в начале", () => {
    const plan = buildGoalPlan(spec);
    expect(plan).toHaveLength(6);
    expect(plan[5]!.date).toBe("2027-06-14");
    expect(plan[5]!.weightKg).toBe(82);
    expect(plan[5]!.lifts[0]!.e1rm).toBe(52);
    for (let i = 1; i < plan.length; i++) expect(plan[i]!.weightKg!).toBeLessThan(plan[i - 1]!.weightKg!);
    const gain1 = plan[0]!.lifts[0]!.e1rm - 40;
    const gain6 = plan[5]!.lifts[0]!.e1rm - plan[4]!.lifts[0]!.e1rm;
    expect(gain1).toBeGreaterThan(gain6);
    expect(plan[5]!.workouts).toBe(workoutsTarget(spec));
  });

  it("прогресс: среднее по весу, тренировкам и силе; темп относительно плана", () => {
    const p = goalProgress(spec, { weightKg: 86, workouts: 39, lifts: { goblet_squat: 46 } });
    expect(p.weight).toBeCloseTo(0.5);
    expect(p.workouts).toBeCloseTo(0.5, 1);
    expect(p.lifts.goblet_squat).toBeCloseTo(0.5);
    expect(p.overall).toBeCloseTo(0.5, 1);
    expect(goalPace(0.5, 0.3)).toBe("ahead");
    expect(goalPace(0.5, 0.52)).toBe("on_track");
    expect(goalPace(0.2, 0.5)).toBe("behind");
    expect(plannedProgress(spec, "2026-12-14")).toBe(0);
    expect(plannedProgress(spec, "2027-06-14")).toBeCloseTo(1);
  });

  it("удержание веса не тянет прогресс вниз", () => {
    const hold = { ...spec, targetWeightKg: 90.2 };
    const p = goalProgress(hold, { weightKg: 91, workouts: 78, lifts: { goblet_squat: 52 } });
    expect(p.weight).toBeNull();
    expect(p.overall).toBe(1);
  });
});

describe("краткосрочные цели", () => {
  it("день тренировки + питание; неделя", () => {
    const g = shortTermGoals({
      isTrainingDay: true,
      workoutDoneToday: true,
      mealsToday: 2,
      proteinTodayG: 150,
      proteinTargetG: 160,
      workoutsThisWeek: 2,
      workoutsPlannedThisWeek: 3,
      weighInsThisWeek: 1,
      proteinDaysThisWeek: 5,
      foodGoals: true,
      weightGoals: true,
    });
    expect(g.daily.map((d) => [d.id, d.done])).toEqual([
      ["workout", true],
      ["log_food", false],
      ["protein", true],
    ]);
    expect(g.weekly.map((d) => [d.id, d.done])).toEqual([
      ["weekly_workouts", false],
      ["weigh_in", true],
      ["protein_days", true],
    ]);
  });

  it("при РПП — без целей по еде и весу; день отдыха — без тренировки", () => {
    const g = shortTermGoals({
      isTrainingDay: false,
      workoutDoneToday: false,
      mealsToday: 0,
      proteinTodayG: 0,
      proteinTargetG: 160,
      workoutsThisWeek: 0,
      workoutsPlannedThisWeek: 3,
      weighInsThisWeek: 0,
      proteinDaysThisWeek: 0,
      foodGoals: false,
      weightGoals: false,
    });
    expect(g.daily).toEqual([]);
    expect(g.weekly.map((w) => w.id)).toEqual(["weekly_workouts"]);
  });
});

describe("stepLiftTarget", () => {
  it("шагает по рабочему весу и не выходит за пределы", async () => {
    const { stepLiftTarget, workingWeightFor } = await import("../src/goals.js");
    const range = { value: 83, min: 76, max: 95, step: 0.5 };
    const up = stepLiftTarget(83, range, 8, 10, 1)!;
    expect(workingWeightFor(up, 8, 10)).toBe(70);
    expect(stepLiftTarget(up, range, 8, 10, 1)).toBeNull(); // 80 кг × 8 → максимум 101 > 95
    const down = stepLiftTarget(up, range, 8, 10, -1)!;
    expect(workingWeightFor(down, 8, 10)).toBe(60);
    expect(stepLiftTarget(down, range, 8, 10, -1)).toBeNull();
    const dbUp = stepLiftTarget(76, range, 8, 2, 1)!;
    expect(workingWeightFor(dbUp, 8, 2)).toBe(62);
  });
});
