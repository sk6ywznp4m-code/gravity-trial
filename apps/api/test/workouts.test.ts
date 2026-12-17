import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getExercise, type WorkoutProgramResponse, type WorkoutSessionDto } from "@form/shared";
import { ONBOARDING, auth, loginTelegram, onboard, setup, teardown, type TestCtx } from "./helpers.js";

let ctx: TestCtx;
let token: string;
let other: string;

const req = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, t = token, payload?: unknown) =>
  ctx.app.inject({ method, url: `/v1${url}`, headers: auth(t), ...(payload !== undefined ? { payload: payload as object } : {}) });

const HEALTH = { type: "health_data", granted: true, version: "2026-12" } as const;

beforeAll(async () => {
  ctx = await setup();
  token = await loginTelegram(ctx.app, 3001);
  other = await loginTelegram(ctx.app, 3002);
  await req("POST", "/consents", token, { consents: [HEALTH] });
  await onboard(ctx.app, token, { ...ONBOARDING, equipment: ["full_gym"], healthFlags: ["lower_back_discomfort"] });
  await onboard(ctx.app, other);
});
afterAll(async () => teardown(ctx));

describe("программа тренировок", () => {
  it("до анкеты программы нет; каталог упражнений доступен", async () => {
    const fresh = await loginTelegram(ctx.app, 3003);
    const r = await req("GET", "/workouts/program", fresh);
    expect(r.json()).toEqual({ program: null, reason: "onboarding_required" });
    const cat = await req("GET", "/exercises");
    expect(cat.json().items.length).toBeGreaterThan(40);
  });

  it("программа по анкете: 3 дня, поясница учтена — без осевой нагрузки; следующая тренировка и план недели", async () => {
    const r = await req("GET", "/workouts/program");
    expect(r.statusCode).toBe(200);
    const { program } = r.json() as WorkoutProgramResponse;
    expect(program).not.toBeNull();
    expect(program!.days).toHaveLength(3);
    expect(program!.schedule).toEqual(["mon", "wed", "fri"]);
    expect(program!.healthAware).toBe(true);
    for (const d of program!.days) for (const e of d.exercises) expect(getExercise(e.exerciseId)!.load.spinalAxial, e.exerciseId).toBe(false);
    expect(program!.excluded.map((x) => x.exerciseId)).toContain("deadlift");
    expect(program!.next).toMatchObject({ dayKey: "A", titleKey: "full_a", inProgressSessionId: null });
    expect(program!.week).toEqual({ done: 0, planned: 3 });
    // Повторный запрос — та же программа (не пересоздаётся без изменений анкеты).
    expect((await req("GET", "/workouts/program")).json().program.id).toBe(program!.id);
  });

  it("замена упражнения: безопасная альтернатива — да; рискованная или другого типа — 422", async () => {
    const { program } = (await req("GET", "/workouts/program")).json() as WorkoutProgramResponse;
    const first = program!.days[0]!.exercises[0]!;
    const alts = (await req("GET", `/workouts/alternatives?exerciseId=${first.exerciseId}`)).json().alternatives as string[];
    expect(alts.length).toBeGreaterThan(0);
    expect(alts).not.toContain("back_squat");
    const bad = await req("POST", "/workouts/program/replace", token, { dayKey: "A", index: 0, exerciseId: "back_squat" });
    expect(bad.statusCode).toBe(422);
    expect(bad.json().error.code).toBe("exercise_not_allowed");
    const target = alts.find((a) => !program!.days[0]!.exercises.some((e) => e.exerciseId === a))!;
    const ok = await req("POST", "/workouts/program/replace", token, { dayKey: "A", index: 0, exerciseId: target });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().program.days[0].exercises[0].exerciseId).toBe(target);
    expect(ok.json().program.customized).toBe(true);
  });

  it("замены — вся группа мышц; своя программа: день целиком, правила здоровья соблюдаются", async () => {
    const { program } = (await req("GET", "/workouts/program")).json() as WorkoutProgramResponse;
    const day = program!.days[0]!;
    const allowed = (await req("GET", "/workouts/allowed-exercises")).json().items as string[];
    expect(allowed).toContain("hip_thrust");
    expect(allowed).not.toContain("deadlift"); // поясница — без осевой нагрузки
    const legPress = (await req("GET", "/workouts/alternatives?exerciseId=leg_press")).json().alternatives as string[];
    expect(legPress).toEqual(expect.arrayContaining(["hip_thrust", "calf_raise"])); // не только тот же тип движения

    const edits = day.exercises.map(({ exerciseId, sets, repsMin, repsMax, restSec }) => ({ exerciseId, sets, repsMin, repsMax, restSec }));
    const reordered = [...edits.slice(1), { ...edits[0]!, sets: 5, restSec: 180 }];
    const extra = allowed.find((id) => !edits.some((e) => e.exerciseId === id) && id === "calf_raise") ?? allowed.find((id) => !edits.some((e) => e.exerciseId === id))!;
    const r = await req("PUT", `/workouts/program/days/${day.key}`, token, { exercises: [...reordered, { exerciseId: extra, sets: 3, repsMin: 12, repsMax: 15, restSec: 60 }] });
    expect(r.statusCode).toBe(200);
    const saved = (r.json() as WorkoutProgramResponse).program!.days[0]!.exercises;
    expect(saved.map((e) => e.exerciseId)).toEqual([...reordered.map((e) => e.exerciseId), extra]);
    expect(saved[saved.length - 2]).toMatchObject({ sets: 5, restSec: 180 });

    const risky = await req("PUT", `/workouts/program/days/${day.key}`, token, { exercises: [{ exerciseId: "deadlift", sets: 3, repsMin: 5, repsMax: 8, restSec: 180 }] });
    expect(risky.statusCode).toBe(422);
    expect(risky.json().error.code).toBe("exercise_not_allowed");
    const dup = await req("PUT", `/workouts/program/days/${day.key}`, token, { exercises: [edits[0], edits[0]] });
    expect(dup.statusCode).toBe(409);
    expect((await req("PUT", `/workouts/program/days/${day.key}`, token, { exercises: [] })).statusCode).toBe(400);
    expect((await req("PUT", "/workouts/program/days/Z", token, { exercises: [edits[0]] })).statusCode).toBe(404);
    // вернуть как было для следующих тестов
    expect((await req("PUT", `/workouts/program/days/${day.key}`, token, { exercises: edits })).statusCode).toBe(200);
  });

  it("изменилась анкета: программа с ручными правками помечается устаревшей; пересоздание по запросу", async () => {
    await req("PATCH", "/profile", token, { sessionMinutes: 45 });
    const r = (await req("GET", "/workouts/program")).json() as WorkoutProgramResponse;
    expect(r.program!.outdated).toBe(true);
    const re = (await req("POST", "/workouts/program/regenerate")).json() as WorkoutProgramResponse;
    expect(re.program!.outdated).toBe(false);
    expect(re.program!.customized).toBe(false);
    expect(re.program!.id).not.toBe(r.program!.id);
    // Без ручных правок — пересоздаётся автоматически.
    await req("PATCH", "/profile", token, { sessionMinutes: 60 });
    const auto = (await req("GET", "/workouts/program")).json() as WorkoutProgramResponse;
    expect(auto.program!.outdated).toBe(false);
    expect(auto.program!.id).not.toBe(re.program!.id);
  });
});

describe("тренировка", () => {
  let s: WorkoutSessionDto;

  it("старт: план дня, подходы заполнены подсказкой; повторный старт возвращает ту же тренировку", async () => {
    const r = await req("POST", "/workouts/sessions", token, {});
    expect(r.statusCode).toBe(200);
    s = r.json();
    expect(s.status).toBe("in_progress");
    expect(s.dayKey).toBe("A");
    expect(s.exercises.length).toBeGreaterThanOrEqual(3);
    const first = s.exercises[0]!;
    expect(first.sets).toHaveLength(first.plan.sets);
    expect(first.suggestion?.reason).toBe("start");
    expect(first.sets[0]!.completed).toBe(false);
    expect((await req("POST", "/workouts/sessions", token, { dayKey: "B" })).json().id).toBe(s.id);
    expect((await req("GET", "/workouts/current")).json().session.id).toBe(s.id);
    const prog = (await req("GET", "/workouts/program")).json() as WorkoutProgramResponse;
    expect(prog.program!.next!.inProgressSessionId).toBe(s.id);
  });

  it("чужая тренировка недоступна (404)", async () => {
    expect((await req("GET", `/workouts/sessions/${s.id}`, other)).statusCode).toBe(404);
    expect((await req("PATCH", `/workouts/sessions/${s.id}/sets/${s.exercises[0]!.sets[0]!.id}`, other, { completed: true })).statusCode).toBe(404);
  });

  it("завершить без выполненных подходов нельзя (422); проверка значений (400)", async () => {
    const r = await req("POST", `/workouts/sessions/${s.id}/finish`, token, {});
    expect(r.statusCode).toBe(422);
    expect(r.json().error.code).toBe("no_completed_sets");
    const bad = await req("PATCH", `/workouts/sessions/${s.id}/sets/${s.exercises[0]!.sets[0]!.id}`, token, { reps: -1 });
    expect(bad.statusCode).toBe(400);
  });

  it("подходы: отметка, изменение, добавление и удаление", async () => {
    const ex = s.exercises[0]!;
    const weighted = getExercise(ex.exerciseId)!.weighted;
    for (const set of ex.sets) {
      const r = await req("PATCH", `/workouts/sessions/${s.id}/sets/${set.id}`, token, { ...(weighted ? { weightKg: 40 } : {}), reps: ex.plan.repsMax, completed: true });
      expect(r.statusCode).toBe(200);
      expect(r.json().completed).toBe(true);
    }
    const added = (await req("POST", `/workouts/sessions/${s.id}/sets`, token, { exerciseIndex: 0 })).json() as WorkoutSessionDto;
    const sets = added.exercises[0]!.sets;
    expect(sets).toHaveLength(ex.plan.sets + 1);
    expect(sets[sets.length - 1]!.completed).toBe(false);
    expect((await req("DELETE", `/workouts/sessions/${s.id}/sets/${sets[sets.length - 1]!.id}`)).statusCode).toBe(204);
  });

  it("завершение: длительность, объём, расход (оценка), XP; невыполненные подходы убираются; повтор — 409", async () => {
    const r = await req("POST", `/workouts/sessions/${s.id}/finish`, token, { rpe: 7, notes: "норм" });
    expect(r.statusCode).toBe(200);
    const f = r.json() as WorkoutSessionDto;
    expect(f.status).toBe("completed");
    expect(f.durationMin).toBeGreaterThanOrEqual(1);
    expect(f.kcalEstimate).toBeGreaterThan(0);
    expect(f.beyondPlan).toBe(false);
    expect(f.records).toEqual([]);
    expect(f.xpEarned).toBeGreaterThan(0);
    expect(f.exercises.flatMap((e) => e.sets).every((x) => x.completed)).toBe(true);
    const again = await req("POST", `/workouts/sessions/${s.id}/finish`, token, {});
    expect(again.statusCode).toBe(409);
    const prog = (await req("GET", "/workouts/program")).json() as WorkoutProgramResponse;
    expect(prog.program!.week.done).toBe(1);
    expect(prog.program!.next!.dayKey).toBe("B");
    expect(prog.program!.next!.isToday).toBe(false);
  });

  it("следующий раз — прогрессия: все подходы на верхней границе → вес больше; рекорд фиксируется", async () => {
    const r = (await req("POST", "/workouts/sessions", token, { dayKey: "A" })).json() as WorkoutSessionDto;
    const first = r.exercises[0]!;
    const ex = getExercise(first.exerciseId)!;
    expect(first.last).not.toBeNull();
    if (ex.weighted) {
      expect(first.suggestion).toMatchObject({ reason: "increase", weightKg: 40 + ex.incrementKg });
      expect(first.sets[0]!.weightKg).toBe(40 + ex.incrementKg);
    }
    await req("PATCH", `/workouts/sessions/${r.id}/sets/${first.sets[0]!.id}`, token, { ...(ex.weighted ? {} : { reps: first.plan.repsMax + 3 }), completed: true });
    const f = (await req("POST", `/workouts/sessions/${r.id}/finish`, token, {})).json() as WorkoutSessionDto;
    expect(f.records!.map((x) => x.exerciseId)).toContain(first.exerciseId);
    // Вторая тренировка за день XP не даёт.
    expect(f.xpEarned).toBe(0);
  });

  it("отмена незавершённой тренировки удаляет её; история показывает завершённые", async () => {
    const r = (await req("POST", "/workouts/sessions", token, {})).json() as WorkoutSessionDto;
    expect((await req("POST", `/workouts/sessions/${r.id}/discard`)).statusCode).toBe(204);
    expect((await req("GET", `/workouts/sessions/${r.id}`)).statusCode).toBe(404);
    expect((await req("GET", "/workouts/current")).json().session).toBeNull();
    const h = (await req("GET", "/workouts/history")).json();
    expect(h.items).toHaveLength(2);
    expect(h.week).toEqual({ done: 2, planned: 3 });
  });

  it("главная показывает следующую тренировку и план недели", async () => {
    const home = (await req("GET", "/home")).json();
    expect(home.nextWorkout).toMatchObject({ dayKey: expect.any(String), exerciseCount: expect.any(Number) });
    expect(home.workoutWeek).toEqual({ done: 2, planned: 3 });
  });

  it("экспорт включает программы и тренировки", async () => {
    const e = (await req("GET", "/account/export")).json();
    const data = e.data ?? e;
    expect(JSON.stringify(data)).toContain("workoutSessions");
  });
});

describe("дни тренировок", () => {
  it("те же 3 дня, но вт/чт/сб: расписание меняется, программа и ручные замены сохраняются", async () => {
    const before = (await req("GET", "/workouts/program", other)).json() as WorkoutProgramResponse;
    expect(before.program!.schedule).toEqual(["mon", "wed", "fri"]);
    // Ручная замена: первое упражнение дня A, у которого есть безопасная альтернатива.
    const dayA = before.program!.days[0]!;
    let index = -1;
    let target = "";
    for (const [i, ex] of dayA.exercises.entries()) {
      const alts = (await req("GET", `/workouts/alternatives?exerciseId=${ex.exerciseId}`, other)).json().alternatives as string[];
      const a = alts.find((x) => !dayA.exercises.some((e) => e.exerciseId === x));
      if (a) {
        index = i;
        target = a;
        break;
      }
    }
    expect(index).toBeGreaterThanOrEqual(0);
    const rep = await req("POST", "/workouts/program/replace", other, { dayKey: "A", index, exerciseId: target });
    expect(rep.statusCode, rep.body).toBe(200);

    const r = await req("PUT", "/workouts/schedule", other, { days: ["sat", "tue", "thu"] });
    expect(r.statusCode).toBe(200);
    const { program } = r.json() as WorkoutProgramResponse;
    expect(program!.schedule).toEqual(["tue", "thu", "sat"]);
    expect(program!.id).toBe(before.program!.id);
    expect(program!.customized).toBe(true);
    expect(program!.outdated).toBe(false);
    expect(program!.days[0]!.exercises[index]!.exerciseId).toBe(target);
    expect(["tue", "thu", "sat"]).toContain(new Date(`${program!.next!.date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }).toLowerCase().slice(0, 3));
    const profile = (await req("GET", "/profile", other)).json();
    expect(profile.preferredDays).toEqual(["tue", "thu", "sat"]);
    // Повторный запрос программы — та же (не пересоздаётся).
    expect(((await req("GET", "/workouts/program", other)).json() as WorkoutProgramResponse).program!.id).toBe(program!.id);
  });

  it("другое число дней — программа составляется заново; норма пересчитывается", async () => {
    const targetsBefore = await ctx.db.nutritionTarget.count();
    const r = (await req("PUT", "/workouts/schedule", other, { days: ["sat", "tue"] })).json() as WorkoutProgramResponse;
    expect(r.program!.schedule).toEqual(["tue", "sat"]);
    expect(r.program!.days).toHaveLength(2);
    expect(r.program!.customized).toBe(false);
    expect((await req("GET", "/profile", other)).json().trainingDaysPerWeek).toBe(2);
    expect(await ctx.db.nutritionTarget.count()).toBeGreaterThanOrEqual(targetsBefore);
  });

  it("пустой список, повторы и неизвестные дни отклоняются (400)", async () => {
    for (const days of [[], ["mon", "mon"], ["xyz"]]) expect((await req("PUT", "/workouts/schedule", other, { days })).statusCode).toBe(400);
  });
});

describe("отзыв согласия на данные о здоровье", () => {
  it("программа удаляется и пересоздаётся без ограничений; тренировки остаются", async () => {
    await req("POST", "/consents", token, { consents: [{ ...HEALTH, granted: false }] });
    const r = (await req("GET", "/workouts/program")).json() as WorkoutProgramResponse;
    expect(r.program!.healthAware).toBe(false);
    expect(r.program!.excluded).toEqual([]);
    expect((await req("GET", "/workouts/history")).json().items).toHaveLength(2);
  });
});
