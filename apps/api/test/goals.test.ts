import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, localDateInTz, REWARD_XP, type GoalDto, type GoalProposal, type GoalsResponse } from "@form/shared";
import { toDbDate } from "../src/services/time.js";
import { ONBOARDING, auth, loginTelegram, onboard, setup, teardown, type TestCtx } from "./helpers.js";

let ctx: TestCtx;
let token: string;
let tokenEd: string;
let tokenNew: string;
let userId: string;

const today = () => localDateInTz(new Date(), "Europe/Moscow");
const HEALTH = { type: "health_data", granted: true, version: "2026-12" } as const;

const req = (method: "GET" | "POST" | "DELETE", url: string, t = token, payload?: unknown) =>
  ctx.app.inject({ method, url: `/v1${url}`, headers: auth(t), ...(payload !== undefined ? { payload: payload as object } : {}) });

/** Завершённая тренировка на дату с подходами (упражнение → вес × повторы). */
async function completedSession(uid: string, date: string, sets: { exerciseId: string; weightKg: number; reps: number }[]) {
  await ctx.db.workoutSession.create({
    data: {
      userId: uid,
      status: "completed",
      localDate: toDbDate(date),
      finishedAt: new Date(),
      plan: [],
      sets: { create: sets.map((s, i) => ({ userId: uid, exerciseId: s.exerciseId, exerciseIndex: i, setIndex: 0, weightKg: s.weightKg, reps: s.reps, completed: true })) },
    },
  });
}

beforeAll(async () => {
  ctx = await setup();
  token = await loginTelegram(ctx.app, 7001);
  await onboard(ctx.app, token, { ...ONBOARDING, goal: "fat_loss", equipment: ["full_gym"] });
  userId = (await ctx.db.user.findFirstOrThrow({ where: { telegramId: 7001n } })).id;

  tokenEd = await loginTelegram(ctx.app, 7002);
  await req("POST", "/consents", tokenEd, { consents: [HEALTH] });
  await onboard(ctx.app, tokenEd, { ...ONBOARDING, healthFlags: ["eating_disorder_history"] });

  tokenNew = await loginTelegram(ctx.app, 7003);
});
afterAll(async () => teardown(ctx));

describe("предложение цели", () => {
  it("без анкеты — 409 profile_incomplete", async () => {
    const r = await req("POST", "/goals/proposal", tokenNew, { horizon: "month" });
    expect(r.statusCode).toBe(409);
    expect(r.json().error.code).toBe("profile_incomplete");
  });

  it("месяц: снижение веса в безопасных пределах, тренировки по программе; без истории — силовых целей нет", async () => {
    const r = await req("POST", "/goals/proposal", token, { horizon: "month" });
    expect(r.statusCode).toBe(200);
    const p = r.json() as GoalProposal;
    expect(p.endDate).toBe(addDays(today(), 30));
    expect(p.weight!.current).toBe(89);
    expect(p.weight!.target.value).toBeLessThan(89);
    expect(p.weight!.target.min).toBeGreaterThan(80);
    expect(p.workoutsPerWeek.value).toBe(3);
    expect(p.lifts.length).toBeGreaterThan(0);
    expect(p.lifts.every((l) => l.target === null)).toBe(true);
    expect(p.notes).toContain("lifts_need_history");
  });

  it("с историей подходов — цели по рабочим весам", async () => {
    const p0 = (await req("POST", "/goals/proposal", token, { horizon: "month" })).json() as GoalProposal;
    await completedSession(
      userId,
      addDays(today(), -3),
      p0.lifts.map((l) => ({ exerciseId: l.exerciseId, weightKg: 60, reps: 8 })),
    );
    const p = (await req("POST", "/goals/proposal", token, { horizon: "half_year" })).json() as GoalProposal;
    for (const l of p.lifts) {
      expect(l.currentE1rm).toBeGreaterThan(60);
      expect(l.target!.value).toBeGreaterThan(l.currentE1rm!);
      expect(l.target!.max).toBeGreaterThanOrEqual(l.target!.value);
    }
    expect(p.notes).not.toContain("lifts_need_history");
  });

  it("РПП в анамнезе: целей по весу нет, краткосрочных целей по еде и взвешиванию нет", async () => {
    const p = (await req("POST", "/goals/proposal", tokenEd, { horizon: "month" })).json() as GoalProposal;
    expect(p.weight).toBeNull();
    expect(p.notes).toContain("no_weight_targets");
    const bad = await req("POST", "/goals", tokenEd, { horizon: "month", targetWeightKg: 80, workoutsPerWeek: 3, lifts: [] });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.code).toBe("weight_not_allowed");
    const g = (await req("GET", "/goals", tokenEd)).json() as GoalsResponse;
    const ids = [...g.shortTerm.daily, ...g.shortTerm.weekly].map((x) => x.id);
    expect(ids).not.toContain("log_food");
    expect(ids).not.toContain("protein");
    expect(ids).not.toContain("weigh_in");
  });
});

describe("цель и план", () => {
  let goal: GoalDto;

  it("значения вне пределов отклоняются (400)", async () => {
    const p = (await req("POST", "/goals/proposal", token, { horizon: "half_year" })).json() as GoalProposal;
    const tooFast = await req("POST", "/goals", token, { horizon: "half_year", targetWeightKg: 60, workoutsPerWeek: 3, lifts: [] });
    expect(tooFast.json().error.code).toBe("weight_out_of_range");
    const l = p.lifts[0]!;
    const bad = await req("POST", "/goals", token, { horizon: "half_year", targetWeightKg: null, workoutsPerWeek: 3, lifts: [{ exerciseId: l.exerciseId, targetE1rm: l.target!.max * 2 }] });
    expect(bad.json().error.code).toBe("lift_out_of_range");
    const unknown = await req("POST", "/goals", token, { horizon: "half_year", targetWeightKg: null, workoutsPerWeek: 3, lifts: [{ exerciseId: "nope", targetE1rm: 50 }] });
    expect(unknown.json().error.code).toBe("unknown_lift");
  });

  it("согласование: план по этапам (полгода — 6 этапов) с весом, тренировками и рабочими весами", async () => {
    const p = (await req("POST", "/goals/proposal", token, { horizon: "half_year" })).json() as GoalProposal;
    const r = await req("POST", "/goals", token, {
      horizon: "half_year",
      targetWeightKg: p.weight!.target.value,
      workoutsPerWeek: 3,
      lifts: p.lifts.map((l) => ({ exerciseId: l.exerciseId, targetE1rm: l.target!.value })),
    });
    expect(r.statusCode).toBe(201);
    goal = r.json();
    expect(goal.status).toBe("active");
    expect(goal.milestones).toHaveLength(6);
    expect(goal.milestones.at(-1)!.date).toBe(goal.endDate);
    expect(goal.milestones.at(-1)!.weightKg).toBeCloseTo(p.weight!.target.value, 1);
    // Вес по плану монотонно снижается, рабочие веса — не убывают.
    for (let i = 1; i < goal.milestones.length; i++) {
      expect(goal.milestones[i]!.weightKg!).toBeLessThanOrEqual(goal.milestones[i - 1]!.weightKg!);
      for (let j = 0; j < goal.lifts.length; j++)
        expect(goal.milestones[i]!.lifts[j]!.workingKg).toBeGreaterThanOrEqual(goal.milestones[i - 1]!.lifts[j]!.workingKg);
    }
    // Факт показан только для текущего этапа.
    expect(goal.milestones[0]!.actual).not.toBeNull();
    expect(goal.milestones[1]!.actual).toBeNull();
    expect(goal.workoutsTarget).toBe(Math.round((3 * 182) / 7));
    // Рабочий вес растёт (у тренажёров с шагом 10 кг может остаться прежним — растёт расчётный максимум).
    for (const l of goal.lifts) {
      expect(l.targetE1rm).toBeGreaterThan(l.startE1rm);
      expect(l.targetWorkingKg).toBeGreaterThanOrEqual(l.currentWorkingKg!);
    }
    expect(goal.lifts.some((l) => l.targetWorkingKg > l.currentWorkingKg!)).toBe(true);
  });

  it("GET /goals: активная цель, сверка с фактом; новая цель заменяет прежнюю (только одна активная)", async () => {
    const g = (await req("GET", "/goals")).json() as GoalsResponse;
    expect(g.active!.id).toBe(goal.id);
    expect(g.active!.currentWeightKg).toBe(89);
    const second = await req("POST", "/goals", token, { horizon: "week", targetWeightKg: null, workoutsPerWeek: 2, lifts: [] });
    expect(second.statusCode).toBe(201);
    expect(await ctx.db.goalPlan.count({ where: { userId, status: "active" } })).toBe(1);
    expect((await ctx.db.goalPlan.findUniqueOrThrow({ where: { id: goal.id } })).status).toBe("abandoned");
  });

  it("отказ от цели; повторный отказ — 404", async () => {
    expect((await req("DELETE", "/goals/active")).statusCode).toBe(204);
    expect((await req("DELETE", "/goals/active")).statusCode).toBe(404);
    expect(((await req("GET", "/goals")).json() as GoalsResponse).active).toBeNull();
  });

  it("срок вышел — цель становится «истёкшей» и видна как последняя", async () => {
    const r = (await req("POST", "/goals", token, { horizon: "week", targetWeightKg: null, workoutsPerWeek: 7, lifts: [] })).json() as GoalDto;
    await ctx.db.goalPlan.update({ where: { id: r.id }, data: { startDate: toDbDate(addDays(today(), -10)), endDate: toDbDate(addDays(today(), -3)) } });
    const g = (await req("GET", "/goals")).json() as GoalsResponse;
    expect(g.active).toBeNull();
    expect(g.last).toMatchObject({ id: r.id, status: "expired" });
  });
});

describe("награды", () => {
  it("цель выполнена → награда за цель; XP начисляется один раз; недоступная награда — 409", async () => {
    const before = (await ctx.db.user.findUniqueOrThrow({ where: { id: userId } })).xp;
    const notYet = await req("POST", "/goals/rewards/claim", token, { kind: "goal", key: "00000000-0000-0000-0000-000000000000" });
    expect(notYet.statusCode).toBe(409);

    const g0 = (await req("POST", "/goals", token, { horizon: "week", targetWeightKg: null, workoutsPerWeek: 1, lifts: [] })).json() as GoalDto;
    expect(g0.workoutsTarget).toBe(1);
    await completedSession(userId, today(), [{ exerciseId: "goblet_squat", weightKg: 20, reps: 10 }]);
    const g = (await req("GET", "/goals")).json() as GoalsResponse;
    expect(g.active).toBeNull();
    expect(g.last).toMatchObject({ id: g0.id, status: "completed" });
    const reward = g.rewards.find((r) => r.kind === "goal")!;
    expect(reward).toMatchObject({ key: g0.id, xp: REWARD_XP.goal });

    const c1 = (await req("POST", "/goals/rewards/claim", token, { kind: "goal", key: g0.id })).json();
    expect(c1).toEqual({ xp: REWARD_XP.goal, alreadyClaimed: false });
    const c2 = (await req("POST", "/goals/rewards/claim", token, { kind: "goal", key: g0.id })).json();
    expect(c2).toEqual({ xp: REWARD_XP.goal, alreadyClaimed: true });
    const after = (await ctx.db.user.findUniqueOrThrow({ where: { id: userId } })).xp;
    const milestoneXp = (await ctx.db.goalReward.findMany({ where: { userId, kind: "milestone" } })).reduce((s, r) => s + r.xp, 0);
    expect(after - before - milestoneXp).toBe(REWARD_XP.goal);
    expect(((await req("GET", "/goals")).json() as GoalsResponse).rewards.some((r) => r.kind === "goal")).toBe(false);
  });

  it("краткосрочные цели: недельные тренировки по программе и взвешивание", async () => {
    const g = (await req("GET", "/goals")).json() as GoalsResponse;
    const weekly = Object.fromEntries(g.shortTerm.weekly.map((x) => [x.id, x]));
    expect(weekly.weekly_workouts!.target).toBe(3);
    expect(weekly.weigh_in).toBeDefined();
    expect(g.shortTerm.daily.some((x) => x.id === "log_food")).toBe(true);
  });

  it("цели попадают в выгрузку данных", async () => {
    const r = await req("GET", "/account/export");
    expect(r.statusCode).toBe(200);
    const body = r.json();
    expect(JSON.stringify(body)).toContain("goalPlans");
  });
});
