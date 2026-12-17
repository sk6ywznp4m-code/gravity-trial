import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { collectDueReminders, reportDelivery } from "../src/services/reminders.js";
import { ALL_CONSENTS, INTERNAL_TOKEN, ONBOARDING, auth, loginTelegram, onboard, setup, teardown, type TestCtx } from "./helpers.js";

/**
 * Время в тестах фиксированное: понедельник 2026-12-07 (Москва, UTC+3).
 * Программа на 3 дня в неделю по умолчанию — пн, ср, пт.
 */
const MSK = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00+03:00`);
const MON = "2026-12-07";
const TUE = "2026-12-08";

let ctx: TestCtx;
let tokenA: string;
let tokenC: string;
const TG_A = 5_100_001;
const TG_B = 5_100_002; // анкета пройдена, но бот не запущен
const TG_C = 5_100_003; // РПП в анамнезе (с согласием на данные о здоровье)
const TG_D = 5_100_004; // Владивосток

const startBot = (tgId: number) =>
  ctx.app.inject({ method: "POST", url: "/v1/internal/bot/users", headers: { "x-internal-token": INTERNAL_TOKEN }, payload: { user: { id: tgId, first_name: "Bot" } } });

beforeAll(async () => {
  ctx = await setup();
  tokenA = await loginTelegram(ctx.app, TG_A);
  await onboard(ctx.app, tokenA, { ...ONBOARDING, displayName: "Иван Петров", trainingTime: "evening" });
  await startBot(TG_A);

  const tokenB = await loginTelegram(ctx.app, TG_B);
  await onboard(ctx.app, tokenB);

  tokenC = await loginTelegram(ctx.app, TG_C);
  await ctx.app.inject({
    method: "POST",
    url: "/v1/consents",
    headers: auth(tokenC),
    payload: { consents: [...ALL_CONSENTS, { type: "health_data", granted: true, version: "2026-12" }] },
  });
  await onboard(ctx.app, tokenC, { ...ONBOARDING, healthFlags: ["eating_disorder_history"] });
  await startBot(TG_C);

  const tokenD = await loginTelegram(ctx.app, TG_D);
  await onboard(ctx.app, tokenD, { ...ONBOARDING, timeZone: "Asia/Vladivostok" });
  await startBot(TG_D);
  // Нормы созданы «сегодня»; тесты используют фиксированную неделю 7–11 декабря — переносим начало действия нормы.
  await ctx.db.nutritionTarget.updateMany({ data: { effectiveFrom: new Date("2026-12-01T00:00:00Z") } });
});
afterAll(async () => teardown(ctx));

const forUser = (items: Awaited<ReturnType<typeof collectDueReminders>>, tgId: number) => items.filter((i) => i.telegramId === tgId);

describe("настройки напоминаний", () => {
  it("по умолчанию: утро 08:00, тренировка — по времени из анкеты, вечер 20:00; бот подключён", async () => {
    const r = await ctx.app.inject({ method: "GET", url: "/v1/reminders/settings", headers: auth(tokenA) });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({
      isDefault: true,
      botConnected: true,
      timeZone: "Europe/Moscow",
      enabled: true,
      motivationTime: "08:00",
      workoutTime: "18:30",
      nutritionEnabled: true,
      nutritionTime: "20:00",
      weighInDay: "mon",
    });
  });

  it("при РПП в анамнезе вечерние подсказки о еде по умолчанию выключены", async () => {
    const r = await ctx.app.inject({ method: "GET", url: "/v1/reminders/settings", headers: auth(tokenC) });
    expect(r.json().nutritionEnabled).toBe(false);
  });

  it("неверное время отклоняется, верное — сохраняется", async () => {
    const cur = (await ctx.app.inject({ method: "GET", url: "/v1/reminders/settings", headers: auth(tokenA) })).json();
    const { botConnected: _b, timeZone: _t, isDefault: _d, ...settings } = cur;
    const bad = await ctx.app.inject({ method: "PUT", url: "/v1/reminders/settings", headers: auth(tokenA), payload: { ...settings, workoutTime: "24:10" } });
    expect(bad.statusCode).toBe(400);
    const ok = await ctx.app.inject({ method: "PUT", url: "/v1/reminders/settings", headers: auth(tokenA), payload: { ...settings, workoutTime: "19:15" } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ workoutTime: "19:15", isDefault: false });
  });

  it("без авторизации — 401", async () => {
    expect((await ctx.app.inject({ method: "GET", url: "/v1/reminders/settings" })).statusCode).toBe(401);
  });
});

describe("отправка напоминаний", () => {
  it("взвешивание — по понедельникам в 07:30", async () => {
    const items = await collectDueReminders(ctx.db, MSK(MON, "07:31"));
    expect(forUser(items, TG_A).find((i) => i.type === "weigh_in")?.route).toBe("progress");
  });

  it("утро: мотивация в 08:00 по местному времени, только тем, кто запустил бота; повторно — не отправляется", async () => {
    expect(forUser(await collectDueReminders(ctx.db, MSK(MON, "07:59")), TG_A).filter((i) => i.type === "motivation")).toHaveLength(0);
    const items = await collectDueReminders(ctx.db, MSK(MON, "08:00"));
    const a = forUser(items, TG_A).find((i) => i.type === "motivation");
    expect(a?.text).toContain("Доброе утро, Иван!");
    expect(a?.text).toContain("Всё тело · A"); // понедельник — тренировочный день
    expect(forUser(items, TG_B)).toHaveLength(0);
    // Владивосток (UTC+10): там уже 15:00 — утреннее сообщение ушло бы раньше, не сейчас
    expect(forUser(items, TG_D).filter((i) => i.type === "motivation")).toHaveLength(0);
    const again = await collectDueReminders(ctx.db, MSK(MON, "08:10"));
    expect(forUser(again, TG_A).filter((i) => i.type === "motivation")).toHaveLength(0);
  });

  it("у каждого своё время: во Владивостоке утро наступает на 7 часов раньше", async () => {
    const items = await collectDueReminders(ctx.db, new Date(`${TUE}T08:00:00+10:00`));
    expect(forUser(items, TG_D).map((i) => i.type)).toContain("motivation");
  });

  it("тренировка — в выбранное пользователем время и только в тренировочный день", async () => {
    expect(forUser(await collectDueReminders(ctx.db, MSK(MON, "18:30")), TG_A).find((i) => i.type === "workout")).toBeUndefined();
    const w = forUser(await collectDueReminders(ctx.db, MSK(MON, "19:20")), TG_A).find((i) => i.type === "workout");
    expect(w?.text).toContain("Всё тело · A");
    expect(w?.route).toBe("workouts");
    // Вторник — день отдыха: сообщение не отправляется, запись помечается «пропущено»
    expect(forUser(await collectDueReminders(ctx.db, MSK(TUE, "19:20")), TG_A).find((i) => i.type === "workout")).toBeUndefined();
    const skipped = await ctx.db.notificationDelivery.findFirst({ where: { type: "workout", localDate: new Date(`${TUE}T00:00:00Z`), user: { telegramId: TG_A } } });
    expect(skipped?.status).toBe("skipped");
  });

  it("вечер: пустой дневник — приглашение записать; с записями — белок и калории", async () => {
    const empty = forUser(await collectDueReminders(ctx.db, MSK(MON, "20:00")), TG_A).find((i) => i.type === "nutrition");
    expect(empty?.text).toContain("пока пусто");

    await ctx.app.inject({
      method: "POST",
      url: "/v1/meals/items",
      headers: auth(tokenA),
      payload: { date: TUE, mealType: "lunch", grams: 100, manual: { name: "Обед", kcal: 600, proteinG: 30, fatG: 20, carbsG: 60 } },
    });
    const day = forUser(await collectDueReminders(ctx.db, MSK(TUE, "20:05")), TG_A).find((i) => i.type === "nutrition");
    expect(day?.text).toContain("Итоги дня по питанию");
    expect(day?.text).toMatch(/Белок: 30 из \d+ г/);
    expect(day?.text).toContain("До нормы белка");
    expect(day?.route).toBe("nutrition");
  });

  it("при РПП в анамнезе: по умолчанию вечером ничего; если включить — сообщение без цифр", async () => {
    expect(forUser(await collectDueReminders(ctx.db, MSK(MON, "20:00")), TG_C)).toHaveLength(0);
    const cur = (await ctx.app.inject({ method: "GET", url: "/v1/reminders/settings", headers: auth(tokenC) })).json();
    const { botConnected: _b, timeZone: _t, isDefault: _d, ...settings } = cur;
    await ctx.app.inject({ method: "PUT", url: "/v1/reminders/settings", headers: auth(tokenC), payload: { ...settings, nutritionEnabled: true } });
    const m = forUser(await collectDueReminders(ctx.db, MSK(TUE, "20:00")), TG_C).find((i) => i.type === "nutrition");
    expect(m?.text).toBeTruthy();
    expect(m?.text).not.toMatch(/\d/);
  });

  it("общий выключатель отключает всё", async () => {
    const cur = (await ctx.app.inject({ method: "GET", url: "/v1/reminders/settings", headers: auth(tokenC) })).json();
    const { botConnected: _b, timeZone: _t, isDefault: _d, ...settings } = cur;
    await ctx.app.inject({ method: "PUT", url: "/v1/reminders/settings", headers: auth(tokenC), payload: { ...settings, enabled: false } });
    expect(forUser(await collectDueReminders(ctx.db, MSK("2026-12-09", "08:00")), TG_C)).toHaveLength(0);
  });

  it("заблокировал бота — сообщения прекращаются до нового /start", async () => {
    const items = forUser(await collectDueReminders(ctx.db, MSK("2026-12-10", "08:00")), TG_A);
    expect(items.map((i) => i.type)).toEqual(["motivation"]);
    expect(await reportDelivery(ctx.db, items[0]!.deliveryId, "blocked")).toBe(true);
    expect((await ctx.app.inject({ method: "GET", url: "/v1/reminders/settings", headers: auth(tokenA) })).json().botConnected).toBe(false);
    expect(forUser(await collectDueReminders(ctx.db, MSK("2026-12-11", "08:00")), TG_A)).toHaveLength(0);
    await startBot(TG_A);
    expect(forUser(await collectDueReminders(ctx.db, MSK("2026-12-12", "08:00")), TG_A).map((i) => i.type)).toEqual(["motivation"]);
  });

  it("внутренние маршруты бота защищены токеном; результат отправки фиксируется", async () => {
    expect((await ctx.app.inject({ method: "POST", url: "/v1/internal/bot/reminders/due" })).statusCode).toBe(404);
    const due = await ctx.app.inject({ method: "POST", url: "/v1/internal/bot/reminders/due", headers: { "x-internal-token": INTERNAL_TOKEN } });
    expect(due.statusCode).toBe(200);
    expect(Array.isArray(due.json().items)).toBe(true);

    const items = forUser(await collectDueReminders(ctx.db, MSK("2026-12-11", "07:31")), TG_A);
    const id = items.find((i) => i.type === "weigh_in")?.deliveryId;
    expect(id).toBeUndefined(); // пятница — не день взвешивания
    const fri = forUser(await collectDueReminders(ctx.db, MSK("2026-12-11", "19:20")), TG_A).find((i) => i.type === "workout")!;
    const res = await ctx.app.inject({
      method: "POST",
      url: `/v1/internal/bot/reminders/${fri.deliveryId}/result`,
      headers: { "x-internal-token": INTERNAL_TOKEN },
      payload: { result: "sent" },
    });
    expect(res.statusCode).toBe(204);
    const row = await ctx.db.notificationDelivery.findUnique({ where: { id: fri.deliveryId } });
    expect(row?.status).toBe("sent");
    expect(row?.sentAt).toBeTruthy();
    const unknown = await ctx.app.inject({
      method: "POST",
      url: "/v1/internal/bot/reminders/00000000-0000-4000-8000-000000000000/result",
      headers: { "x-internal-token": INTERNAL_TOKEN },
      payload: { result: "sent" },
    });
    expect(unknown.statusCode).toBe(404);
  });

  it("настройки и журнал отправок входят в экспорт данных", async () => {
    const r = await ctx.app.inject({ method: "GET", url: "/v1/account/export", headers: auth(tokenA) });
    expect(r.statusCode).toBe(200);
    const body = r.json();
    expect(body.user.reminderSettings).toBeTruthy();
    expect(body.user.notifications.length).toBeGreaterThan(0);
  });
});
