import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, LATEST_RELEASE, localDateInTz } from "@form/shared";
import {
  ALL_CONSENTS,
  INTERNAL_TOKEN,
  ONBOARDING,
  auth,
  initDataFor,
  loginTelegram,
  onboard,
  setup,
  teardown,
  type TestCtx,
} from "./helpers.js";

let ctx: TestCtx;
let tokenA: string;
let tokenB: string;
const today = () => localDateInTz(new Date(), "Europe/Moscow");

async function findFood(token: string, q: string) {
  const r = await ctx.app.inject({ method: "GET", url: `/v1/foods/search?q=${encodeURIComponent(q)}`, headers: auth(token) });
  return r.json<{ items: { id: string; nameRu: string }[] }>().items[0]!;
}

beforeAll(async () => {
  ctx = await setup();
  tokenA = await loginTelegram(ctx.app, 1001);
  tokenB = await loginTelegram(ctx.app, 1002);
});
afterAll(async () => teardown(ctx));

describe("авторизация", () => {
  it("без токена — 401", async () => {
    const r = await ctx.app.inject({ method: "GET", url: "/v1/me" });
    expect(r.statusCode).toBe(401);
    expect(r.json().error.code).toBe("unauthorized");
  });

  it("поддельный initData — 401", async () => {
    const bad = initDataFor(1001).replace(/hash=[0-9a-f]+/, `hash=${"0".repeat(64)}`);
    const r = await ctx.app.inject({ method: "POST", url: "/v1/auth/telegram", payload: { initData: bad } });
    expect(r.statusCode).toBe(401);
  });

  it("одновременные первые входы нового пользователя — оба успешны, аккаунт один", async () => {
    const send = () => ctx.app.inject({ method: "POST", url: "/v1/auth/telegram", payload: { initData: initDataFor(1099) } });
    const rs = await Promise.all([send(), send(), send()]);
    expect(rs.map((r) => r.statusCode)).toEqual([200, 200, 200]);
    const ids = await Promise.all(rs.map(async (r) => (await ctx.app.inject({ method: "GET", url: "/v1/me", headers: auth(r.json().token) })).json().id));
    expect(new Set(ids).size).toBe(1);
  });

  it("устаревший initData — 401", async () => {
    const old = initDataFor(1001, {}, Math.floor(Date.now() / 1000) - 200_000);
    const r = await ctx.app.inject({ method: "POST", url: "/v1/auth/telegram", payload: { initData: old } });
    expect(r.statusCode).toBe(401);
    expect(r.json().error.code).toBe("telegram_expired");
  });

  it("повторный вход возвращает того же пользователя", async () => {
    const t2 = await loginTelegram(ctx.app, 1001);
    const a = (await ctx.app.inject({ method: "GET", url: "/v1/me", headers: auth(tokenA) })).json();
    const b = (await ctx.app.inject({ method: "GET", url: "/v1/me", headers: auth(t2) })).json();
    expect(a.id).toBe(b.id);
    expect(a.isDemo).toBe(false);
  });

  it("DEV-вход отключается флагом", async () => {
    const off = await setup({ DEV_AUTH_ENABLED: "false" });
    const r = await off.app.inject({ method: "POST", url: "/v1/auth/dev" });
    expect(r.statusCode).toBe(404);
    await teardown(off);
    // setup() очищает БД — заново логиним пользователей основного набора
    tokenA = await loginTelegram(ctx.app, 1001);
    tokenB = await loginTelegram(ctx.app, 1002);
  });
});

describe("анкета и норма", () => {
  it("без обязательных согласий анкета не сохраняется", async () => {
    const r = await ctx.app.inject({ method: "POST", url: "/v1/profile/onboarding", headers: auth(tokenA), payload: ONBOARDING });
    expect(r.statusCode).toBe(403);
    expect(r.json().error.code).toBe("consent_required");
  });

  it("медицинские данные требуют отдельного согласия", async () => {
    await ctx.app.inject({ method: "POST", url: "/v1/consents", headers: auth(tokenA), payload: { consents: ALL_CONSENTS } });
    const r = await ctx.app.inject({
      method: "POST",
      url: "/v1/profile/onboarding",
      headers: auth(tokenA),
      payload: { ...ONBOARDING, healthFlags: ["lower_back_discomfort"] },
    });
    expect(r.statusCode).toBe(403);
  });

  it("анкета рассчитывает норму кодом (демо-профиль)", async () => {
    const res = await onboard(ctx.app, tokenA);
    expect(res.targetRecalculated).toBe(true);
    const t = (await ctx.app.inject({ method: "GET", url: "/v1/nutrition/targets", headers: auth(tokenA) })).json().target;
    expect(t.kcal).toBe(2710);
    expect(t.proteinG).toBe(178);
    expect(t.bmr).toBe(1925);
    expect(t.isManual).toBe(false);
  });

  it("фигура в иллюстрациях упражнений: по полу из анкеты или выбор пользователя", async () => {
    const me = async () => (await ctx.app.inject({ method: "GET", url: "/v1/me", headers: auth(tokenA) })).json();
    expect((await me()).preferences.exerciseFigure).toBe("auto");
    expect((await me()).exerciseFigure).toBe("male"); // пол из анкеты
    const r = await ctx.app.inject({ method: "PATCH", url: "/v1/me/preferences", headers: auth(tokenA), payload: { exerciseFigure: "female" } });
    expect(r.statusCode).toBe(200);
    expect(r.json().exerciseFigure).toBe("female");
    const bad = await ctx.app.inject({ method: "PATCH", url: "/v1/me/preferences", headers: auth(tokenA), payload: { exerciseFigure: "robot" } });
    expect(bad.statusCode).toBe(400);
    await ctx.app.inject({ method: "PATCH", url: "/v1/me/preferences", headers: auth(tokenA), payload: { exerciseFigure: "auto" } });
    expect((await me()).exerciseFigure).toBe("male");
  });

  it("обучение и «Что нового»: новому пользователю обучение, отметки сохраняются", async () => {
    const me = async () => (await ctx.app.inject({ method: "GET", url: "/v1/me", headers: auth(tokenA) })).json();
    expect((await me()).preferences).toMatchObject({ tourDone: false, seenRelease: null });
    const r = await ctx.app.inject({ method: "PATCH", url: "/v1/me/preferences", headers: auth(tokenA), payload: { tourDone: true, seenRelease: LATEST_RELEASE } });
    expect(r.statusCode).toBe(200);
    expect(r.json().preferences).toMatchObject({ tourDone: true, seenRelease: LATEST_RELEASE });
    const bad = await ctx.app.inject({ method: "PATCH", url: "/v1/me/preferences", headers: auth(tokenA), payload: { seenRelease: "x".repeat(60) } });
    expect(bad.statusCode).toBe(400);
    // Пройти обучение заново из настроек
    await ctx.app.inject({ method: "PATCH", url: "/v1/me/preferences", headers: auth(tokenA), payload: { tourDone: false } });
    expect((await me()).preferences.tourDone).toBe(false);
  });

  it("быстрый поиск еды по первым буквам слов", async () => {
    const names = async (q: string) =>
      (await ctx.app.inject({ method: "GET", url: `/v1/foods/search?q=${encodeURIComponent(q)}&limit=5`, headers: auth(tokenA) })).json<{ items: { nameRu: string }[] }>().items.map((i) => i.nameRu);
    expect((await names("кур гру"))[0]).toMatch(/^Куриная грудка/);
    expect((await names("гру кур"))[0]).toMatch(/^Куриная грудка/);
    expect((await names("греч"))[0]).toMatch(/^Гречк/);
    // середина слова по-прежнему находится, если по началу слов ничего нет
    expect((await names("рудка")).some((n) => /грудка/i.test(n))).toBe(true);
  });

  it("невалидная анкета — 400 с деталями", async () => {
    const r = await ctx.app.inject({ method: "POST", url: "/v1/profile/onboarding", headers: auth(tokenA), payload: { ...ONBOARDING, ageYears: 16 } });
    expect(r.statusCode).toBe(400);
    expect(r.json().error.code).toBe("validation_error");
  });

  it("ручная норма сохраняется и не перезаписывается при правке анкеты", async () => {
    const put = await ctx.app.inject({
      method: "PUT",
      url: "/v1/nutrition/targets",
      headers: auth(tokenA),
      payload: { kcal: 2500, proteinG: 180, fatG: 70, carbsG: 293 },
    });
    expect(put.statusCode).toBe(200);
    expect(put.json().check.ok).toBe(true);
    const patch = await ctx.app.inject({ method: "PATCH", url: "/v1/profile", headers: auth(tokenA), payload: { avgSteps: 12000 } });
    expect(patch.json().manualTargetKept).toBe(true);
    const t = (await ctx.app.inject({ method: "GET", url: "/v1/nutrition/targets", headers: auth(tokenA) })).json().target;
    expect(t.kcal).toBe(2500);
    expect(t.isManual).toBe(true);
    // Явный пересчёт возвращает расчётную норму.
    const re = await ctx.app.inject({ method: "POST", url: "/v1/nutrition/targets/recalculate", headers: auth(tokenA) });
    expect(re.json().target.isManual).toBe(false);
    expect(re.json().target.activityFactor).toBe(1.5);
  });

  it("слишком низкая ручная норма — предупреждение", async () => {
    const put = await ctx.app.inject({ method: "PUT", url: "/v1/nutrition/targets", headers: auth(tokenA), payload: { kcal: 1200, proteinG: 50, fatG: 30, carbsG: 157 } });
    expect(put.json().check.issues).toContain("below_floor");
    await ctx.app.inject({ method: "POST", url: "/v1/nutrition/targets/recalculate", headers: auth(tokenA) });
  });
});

describe("дневник питания", () => {
  let itemId: string;

  it("добавление продукта из справочника — КБЖУ считает сервер", async () => {
    const chicken = await findFood(tokenA, "куриная грудка запечен");
    const r = await ctx.app.inject({
      method: "POST",
      url: "/v1/meals/items",
      headers: auth(tokenA),
      payload: { date: today(), mealType: "lunch", foodId: chicken.id, grams: 200, weightState: "cooked", time: "13:00" },
    });
    expect(r.statusCode).toBe(201);
    const item = r.json();
    itemId = item.id;
    expect(item.kcal).toBe(330);
    expect(item.proteinG).toBe(62);
    expect(item.localTime).toBe("13:00");
  });

  it("сырой/готовый вес: 300 г готового риса из сухого продукта = 100 г сухого", async () => {
    const rice = await findFood(tokenA, "рис белый сухой");
    const r = await ctx.app.inject({
      method: "POST",
      url: "/v1/meals/items",
      headers: auth(tokenA),
      payload: { date: today(), mealType: "lunch", foodId: rice.id, grams: 300, weightState: "cooked" },
    });
    expect(r.json().kcal).toBe(365);
  });

  it("итоги дня суммируются и сравниваются с нормой", async () => {
    const d = (await ctx.app.inject({ method: "GET", url: `/v1/meals/day?date=${today()}`, headers: auth(tokenA) })).json();
    expect(d.items).toHaveLength(2);
    expect(d.totals.kcal).toBe(695);
    expect(d.totalsByMeal.lunch.kcal).toBe(695);
    expect(d.remaining.kcal).toBe(d.target.kcal - 695);
  });

  it("изменение граммовки пересчитывает КБЖУ и статистику", async () => {
    const r = await ctx.app.inject({ method: "PATCH", url: `/v1/meals/items/${itemId}`, headers: auth(tokenA), payload: { grams: 100 } });
    expect(r.statusCode).toBe(200);
    expect(r.json().kcal).toBe(165);
    const d = (await ctx.app.inject({ method: "GET", url: `/v1/meals/day?date=${today()}`, headers: auth(tokenA) })).json();
    expect(d.totals.kcal).toBe(530);
    const stats = (await ctx.app.inject({ method: "GET", url: `/v1/nutrition/stats?from=${addDays(today(), -6)}&to=${today()}`, headers: auth(tokenA) })).json();
    expect(stats.days).toHaveLength(7);
    expect(stats.average.kcal).toBe(530);
    expect(stats.average.loggedDays).toBe(1);
  });

  it("перенос записи в другой приём пищи", async () => {
    const r = await ctx.app.inject({ method: "PATCH", url: `/v1/meals/items/${itemId}`, headers: auth(tokenA), payload: { mealType: "dinner" } });
    expect(r.json().mealType).toBe("dinner");
  });

  it("ручная запись и пропорциональный пересчёт при смене веса", async () => {
    const r = await ctx.app.inject({
      method: "POST",
      url: "/v1/meals/items",
      headers: auth(tokenA),
      payload: { date: today(), mealType: "snack", grams: 100, manual: { name: "Домашний пирог", kcal: 300, proteinG: 6, fatG: 14, carbsG: 38 } },
    });
    expect(r.json().source).toBe("manual");
    expect(r.json().isApproximate).toBe(true);
    const p = await ctx.app.inject({ method: "PATCH", url: `/v1/meals/items/${r.json().id}`, headers: auth(tokenA), payload: { grams: 50 } });
    expect(p.json().kcal).toBe(150);
  });

  it("Idempotency-Key: повтор не создаёт дубль", async () => {
    const apple = await findFood(tokenA, "яблоко");
    const req = {
      method: "POST" as const,
      url: "/v1/meals/items",
      headers: { ...auth(tokenA), "idempotency-key": "test-key-apple-0001" },
      payload: { date: today(), mealType: "snack", foodId: apple.id, grams: 150 },
    };
    const r1 = await ctx.app.inject(req);
    const r2 = await ctx.app.inject(req);
    expect(r1.statusCode).toBe(201);
    expect(r2.statusCode).toBe(201);
    expect(r2.headers["idempotent-replay"]).toBe("true");
    expect(r2.json().id).toBe(r1.json().id);
    const conflict = await ctx.app.inject({ ...req, payload: { ...req.payload, grams: 200 } });
    expect(conflict.statusCode).toBe(422);
    const d = (await ctx.app.inject({ method: "GET", url: `/v1/meals/day?date=${today()}`, headers: auth(tokenA) })).json();
    expect(d.items.filter((i: { name: string }) => i.name === "Яблоко")).toHaveLength(1);
  });

  it("повторить приём пищи на другой день", async () => {
    const r = await ctx.app.inject({
      method: "POST",
      url: "/v1/meals/repeat",
      headers: auth(tokenA),
      payload: { fromDate: today(), fromMealType: "lunch", toDate: addDays(today(), -1) },
    });
    expect(r.statusCode).toBe(201);
    expect(r.json().items).toHaveLength(1);
  });

  it("запись в будущее запрещена", async () => {
    const apple = await findFood(tokenA, "яблоко");
    const r = await ctx.app.inject({
      method: "POST",
      url: "/v1/meals/items",
      headers: auth(tokenA),
      payload: { date: addDays(today(), 5), mealType: "snack", foodId: apple.id, grams: 100 },
    });
    expect(r.statusCode).toBe(400);
  });

  it("свой продукт, избранное и недавние", async () => {
    const c = await ctx.app.inject({
      method: "POST",
      url: "/v1/foods",
      headers: auth(tokenA),
      payload: { nameRu: "Батончик протеиновый X", per100g: { kcal: 380, proteinG: 33, fatG: 12, carbsG: 35 }, source: "label" },
    });
    expect(c.statusCode).toBe(201);
    const foodId = c.json().id;
    expect((await ctx.app.inject({ method: "PUT", url: `/v1/foods/${foodId}/favorite`, headers: auth(tokenA) })).statusCode).toBe(204);
    const favs = (await ctx.app.inject({ method: "GET", url: "/v1/foods/favorites", headers: auth(tokenA) })).json().items;
    expect(favs.map((f: { id: string }) => f.id)).toContain(foodId);
    const recent = (await ctx.app.inject({ method: "GET", url: "/v1/foods/recent", headers: auth(tokenA) })).json().items;
    expect(recent.length).toBeGreaterThan(0);
    // Пользователь B не видит чужой продукт
    const s = (await ctx.app.inject({ method: "GET", url: `/v1/foods/search?q=${encodeURIComponent("батончик протеиновый")}`, headers: auth(tokenB) })).json();
    expect(s.items).toHaveLength(0);
    expect((await ctx.app.inject({ method: "GET", url: `/v1/foods/${foodId}`, headers: auth(tokenB) })).statusCode).toBe(404);
  });

  it("некорректная пищевая ценность отклоняется", async () => {
    const r = await ctx.app.inject({
      method: "POST",
      url: "/v1/foods",
      headers: auth(tokenA),
      payload: { nameRu: "Ошибка", per100g: { kcal: 100, proteinG: 80, fatG: 30, carbsG: 10 } },
    });
    expect(r.statusCode).toBe(400);
  });

  it("удаление записи", async () => {
    expect((await ctx.app.inject({ method: "DELETE", url: `/v1/meals/items/${itemId}`, headers: auth(tokenA) })).statusCode).toBe(204);
    expect((await ctx.app.inject({ method: "DELETE", url: `/v1/meals/items/${itemId}`, headers: auth(tokenA) })).statusCode).toBe(404);
  });
});

describe("изоляция данных пользователей", () => {
  it("B не может читать, менять и удалять записи A", async () => {
    const day = (await ctx.app.inject({ method: "GET", url: `/v1/meals/day?date=${today()}`, headers: auth(tokenA) })).json();
    const foreignId = day.items[0].id;
    const dayB = (await ctx.app.inject({ method: "GET", url: `/v1/meals/day?date=${today()}`, headers: auth(tokenB) })).json();
    expect(dayB.items).toHaveLength(0);
    expect((await ctx.app.inject({ method: "PATCH", url: `/v1/meals/items/${foreignId}`, headers: auth(tokenB), payload: { grams: 1 } })).statusCode).toBe(404);
    expect((await ctx.app.inject({ method: "DELETE", url: `/v1/meals/items/${foreignId}`, headers: auth(tokenB) })).statusCode).toBe(404);
    const still = (await ctx.app.inject({ method: "GET", url: `/v1/meals/day?date=${today()}`, headers: auth(tokenA) })).json();
    expect(still.items.map((i: { id: string }) => i.id)).toContain(foreignId);
  });

  it("одинаковые Idempotency-Key у разных пользователей не пересекаются", async () => {
    await onboard(ctx.app, tokenB, { ...ONBOARDING, sex: "female", weightKg: 60, heightCm: 165, goal: "fat_loss" });
    const r = await ctx.app.inject({
      method: "POST",
      url: "/v1/measurements",
      headers: { ...auth(tokenB), "idempotency-key": "test-key-apple-0001" },
      payload: { date: today(), weightKg: 60.2 },
    });
    expect(r.statusCode).toBe(201);
    expect(r.json().measurement.weightKg).toBe(60.2);
  });
});

describe("замеры и главная", () => {
  it("замер учитывается на главной, расчётные показатели помечены", async () => {
    await ctx.app.inject({ method: "POST", url: "/v1/measurements", headers: auth(tokenA), payload: { date: today(), weightKg: 88.5, waistCm: 91 } });
    const h = (await ctx.app.inject({ method: "GET", url: "/v1/home", headers: auth(tokenA) })).json();
    expect(h.metrics.weight.value).toBe(88.5);
    expect(h.metrics.weight.change).toBe(-0.5);
    expect(h.metrics.fatMass.isCalculated).toBe(true);
    expect(h.metrics.fatMass.source).toBe("calculated");
    expect(h.metrics.bodyFat.isCalculated).toBe(false);
    expect(h.streakDays).toBeGreaterThanOrEqual(1);
    // Этап 3: после анкеты на главной есть ближайшая тренировка из программы.
    expect(h.nextWorkout?.dayKey).toBe("A");
    expect(h.workoutWeek?.planned).toBeGreaterThan(0);
  });

  it("пустой замер отклоняется", async () => {
    const r = await ctx.app.inject({ method: "POST", url: "/v1/measurements", headers: auth(tokenA), payload: { date: today() } });
    expect(r.statusCode).toBe(400);
  });
});

describe("внутренний API бота", () => {
  it("без токена — 404, с токеном — регистрация", async () => {
    expect((await ctx.app.inject({ method: "POST", url: "/v1/internal/bot/users", payload: { user: { id: 5 } } })).statusCode).toBe(404);
    const r = await ctx.app.inject({
      method: "POST",
      url: "/v1/internal/bot/users",
      headers: { "x-internal-token": INTERNAL_TOKEN },
      payload: { user: { id: 1001, first_name: "Test" } },
    });
    expect(r.statusCode).toBe(200);
    // Бот и Mini App видят одного и того же пользователя
    const me = (await ctx.app.inject({ method: "GET", url: "/v1/me", headers: auth(tokenA) })).json();
    expect(r.json().id).toBe(me.id);
  });
});

describe("согласия и аккаунт", () => {
  it("отзыв согласия на данные о здоровье удаляет их", async () => {
    await ctx.app.inject({ method: "POST", url: "/v1/consents", headers: auth(tokenA), payload: { consents: [{ type: "health_data", granted: true, version: "2026-12" }] } });
    const p = await ctx.app.inject({ method: "PATCH", url: "/v1/profile", headers: auth(tokenA), payload: { healthFlags: ["lower_back_discomfort"] } });
    expect(p.statusCode).toBe(200);
    expect(p.json().profile.healthFlags).toEqual(["lower_back_discomfort"]);
    await ctx.app.inject({ method: "POST", url: "/v1/consents", headers: auth(tokenA), payload: { consents: [{ type: "health_data", granted: false, version: "2026-12" }] } });
    const prof = (await ctx.app.inject({ method: "GET", url: "/v1/profile", headers: auth(tokenA) })).json();
    expect(prof.healthFlags).toEqual([]);
    const me = (await ctx.app.inject({ method: "GET", url: "/v1/me", headers: auth(tokenA) })).json();
    expect(await ctx.db.healthConstraint.count({ where: { userId: me.id } })).toBe(0);
  });

  it("экспорт данных содержит только свои данные", async () => {
    const r = await ctx.app.inject({ method: "GET", url: "/v1/account/export", headers: auth(tokenB) });
    expect(r.statusCode).toBe(200);
    const body = r.json();
    expect(body.user.meals).toHaveLength(0);
    expect(JSON.stringify(body)).not.toContain("Домашний пирог");
  });

  it("удаление аккаунта требует подтверждения и удаляет данные", async () => {
    expect((await ctx.app.inject({ method: "DELETE", url: "/v1/account", headers: auth(tokenB), payload: {} })).statusCode).toBe(400);
    const r = await ctx.app.inject({ method: "DELETE", url: "/v1/account", headers: auth(tokenB), payload: { confirm: "DELETE" } });
    expect(r.statusCode).toBe(204);
    expect((await ctx.app.inject({ method: "GET", url: "/v1/me", headers: auth(tokenB) })).statusCode).toBe(401);
    expect(await ctx.db.bodyMeasurement.count({ where: { weightKg: 60.2 } })).toBe(0);
  });
});

describe("демо-режим", () => {
  it("демо-пользователь изолирован и имеет синтетические данные", async () => {
    const r = await ctx.app.inject({ method: "POST", url: "/v1/auth/dev" });
    expect(r.statusCode).toBe(200);
    const { token, user } = r.json();
    expect(user.isDemo).toBe(true);
    const prof = (await ctx.app.inject({ method: "GET", url: "/v1/profile", headers: auth(token) })).json();
    expect(prof.heightCm).toBe(192);
    expect(prof.goal).toBe("recomposition");
    expect(prof.healthFlags).toContain("lower_back_discomfort");
    const demoUser = await ctx.db.user.findFirstOrThrow({ where: { isDemo: true } });
    expect(demoUser.telegramId).toBeNull();
  });
});

describe("вода", () => {
  it("запись, норма, удаление, чужие записи недоступны, пределы", async () => {
    const get = async (token: string) => (await ctx.app.inject({ method: "GET", url: `/v1/nutrition/water?date=${today()}`, headers: auth(token) })).json();
    const add = (token: string, amountMl: number, date = today()) =>
      ctx.app.inject({ method: "POST", url: "/v1/nutrition/water", headers: auth(token), payload: { date, amountMl } });

    const empty = await get(tokenA);
    expect(empty.totalMl).toBe(0);
    expect(empty.baseMl).toBeGreaterThan(0);
    expect(empty.targetMl).toBe(empty.baseMl + empty.workoutBonusMl);
    expect(empty.source).toBe("calculated");

    expect((await add(tokenA, 250)).statusCode).toBe(201);
    const r = await add(tokenA, 500);
    const day = r.json();
    expect(day.totalMl).toBe(750);
    expect(day.entries).toHaveLength(2);
    expect(day.entries[0].localTime).toMatch(/^\d\d:\d\d$/);
    expect(day.progress.leftMl).toBe(Math.max(0, day.targetMl - 750));

    // Чужой пользователь не видит и не может удалить записи
    const tokenC = await loginTelegram(ctx.app, 1077);
    const other = await get(tokenC);
    expect(other.totalMl, JSON.stringify(other)).toBe(0);
    const id = day.entries[0].id as string;
    expect((await ctx.app.inject({ method: "DELETE", url: `/v1/nutrition/water/${id}`, headers: auth(tokenC) })).statusCode).toBe(404);

    const del = await ctx.app.inject({ method: "DELETE", url: `/v1/nutrition/water/${id}`, headers: auth(tokenA) });
    expect(del.statusCode).toBe(200);
    expect(del.json().totalMl).toBe(500);

    // Ошибочные значения и будущее
    expect((await add(tokenA, 5)).statusCode).toBe(400);
    expect((await add(tokenA, 2500)).statusCode).toBe(400);
    expect((await add(tokenA, 250, addDays(today(), 2))).statusCode).toBe(400);
    // Дневной предел 10 л
    for (let i = 0; i < 4; i++) expect((await add(tokenA, 2000)).statusCode).toBe(201);
    const over = await add(tokenA, 2000);
    expect(over.statusCode).toBe(400);
    expect(over.json().error.code).toBe("water_day_limit");
  });
});
