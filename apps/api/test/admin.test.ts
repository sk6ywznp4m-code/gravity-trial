import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ALL_CONSENTS, ONBOARDING, auth, loginTelegram, onboard, setup, teardown, type TestCtx } from "./helpers.js";

let ctx: TestCtx;
let admin: string;
let user: string;
let other: string;
let userId: string;
const SESSION = randomUUID();

const get = (token: string, url: string) => ctx.app.inject({ method: "GET", url, headers: auth(token) });
const post = (token: string, url: string, payload: unknown) => ctx.app.inject({ method: "POST", url, headers: auth(token), payload: payload as object });
const beat = (token: string, body: Record<string, unknown>) => post(token, "/v1/analytics/heartbeat", { sessionId: SESSION, platform: "ios", ...body });

beforeAll(async () => {
  ctx = await setup({ ADMIN_TELEGRAM_IDS: "5001, not-a-number" });
  admin = await loginTelegram(ctx.app, 5001);
  user = await loginTelegram(ctx.app, 5002);
  other = await loginTelegram(ctx.app, 5003);
  await ctx.app.inject({ method: "POST", url: "/v1/consents", headers: auth(user), payload: { consents: [{ type: "health_data", granted: true, version: "2026-12" }] } });
  await onboard(ctx.app, user, { ...ONBOARDING, healthFlags: ["knee_issues"], injuriesNotes: "секретная заметка о колене" });
  await ctx.app.inject({ method: "POST", url: "/v1/consents", headers: auth(other), payload: { consents: ALL_CONSENTS } });
  userId = (await get(user, "/v1/me")).json().id;
});
afterAll(async () => teardown(ctx));

describe("админ-панель: доступ", () => {
  it("права администратора — по ADMIN_TELEGRAM_IDS; остальным 403", async () => {
    expect((await get(admin, "/v1/me")).json().isAdmin).toBe(true);
    expect((await get(user, "/v1/me")).json().isAdmin).toBe(false);
    const r = await get(user, "/v1/admin/overview");
    expect(r.statusCode).toBe(403);
    expect(r.json().error.code).toBe("admin_only");
    expect((await get(admin, "/v1/admin/overview")).statusCode).toBe(200);
    expect((await ctx.app.inject({ method: "GET", url: "/v1/admin/users" })).statusCode).toBe(401);
  });
});

describe("статистика использования", () => {
  it("сигналы активности складываются в сессию и время по экранам", async () => {
    expect((await beat(user, { screen: "home", seconds: 0, view: true })).statusCode).toBe(204);
    await beat(user, { screen: "home", seconds: 30 });
    await beat(user, { screen: "nutrition", seconds: 0, view: true });
    await beat(user, { screen: "nutrition", seconds: 600 }); // засчитывается не больше 90 с
    const s = await ctx.db.appSession.findUniqueOrThrow({ where: { id: SESSION } });
    expect(s.activeSec).toBe(120);
    expect(s.screenViews).toBe(2);
    expect(s.platform).toBe("ios");
    // Чужая сессия не дописывается
    await beat(other, { screen: "home", seconds: 30 });
    expect((await ctx.db.appSession.findUniqueOrThrow({ where: { id: SESSION } })).activeSec).toBe(120);
    // Некорректный экран — 400
    expect((await beat(user, { screen: "Home<script>", seconds: 1 })).statusCode).toBe(400);
  });

  it("статистику можно отключить в настройках: время не пишется, «последний визит» обновляется", async () => {
    await ctx.app.inject({ method: "PATCH", url: "/v1/me/preferences", headers: auth(other), payload: { analyticsEnabled: false } });
    const sid = randomUUID();
    await post(other, "/v1/analytics/heartbeat", { sessionId: sid, screen: "home", seconds: 30, view: true });
    expect(await ctx.db.appSession.findUnique({ where: { id: sid } })).toBeNull();
    const u = await ctx.db.user.findFirstOrThrow({ where: { telegramId: 5003n } });
    expect(u.lastSeenAt).not.toBeNull();
    expect((await get(other, "/v1/me")).json().preferences.analyticsEnabled).toBe(false);
  });

  it("обзор: активные пользователи, время, экраны, платформы, функции, ИИ", async () => {
    const o = (await get(admin, "/v1/admin/overview?days=7")).json();
    expect(o.totals.users).toBe(3);
    expect(o.totals.dau).toBe(1);
    expect(o.totals.sessions).toBe(1);
    expect(o.totals.activeMinutes).toBe(2);
    expect(o.totals.avgSessionSec).toBe(120);
    expect(o.days).toHaveLength(7);
    expect(o.days.at(-1).activeUsers).toBe(1);
    expect(o.screens[0]).toEqual({ screen: "nutrition", views: 1, minutes: 1.5 });
    expect(o.platforms).toEqual([{ platform: "ios", sessions: 1 }]);
    expect(o.features.map((f: { key: string }) => f.key)).toContain("water");
    expect(o.ai.map((a: { kind: string }) => a.kind)).toEqual(["coach", "recognition", "transcription", "body"]);
    expect(o.retention.d1.eligible).toBe(0); // первый день — сегодня
    expect((await get(admin, "/v1/admin/overview?days=5")).statusCode).toBe(400);
  });
});

describe("пользователи", () => {
  it("список: поиск по имени пользователя, сортировка по времени; без медицинских данных", async () => {
    const all = (await get(admin, "/v1/admin/users?sort=time")).json();
    expect(all.total).toBe(3);
    expect(all.items[0].id).toBe(userId);
    expect(all.items[0].activeMinutes).toBe(2);
    expect(all.items[0].activeDays).toBe(1);
    const found = (await get(admin, "/v1/admin/users?q=u5003")).json();
    expect(found.items).toHaveLength(1);
    expect((await get(admin, "/v1/admin/users?q=5002")).json().items[0].id).toBe(userId);

    const d = await get(admin, `/v1/admin/users/${userId}`);
    expect(d.statusCode).toBe(200);
    const detail = d.json();
    expect(detail.days).toHaveLength(30);
    expect(detail.screens.map((s: { screen: string }) => s.screen)).toEqual(["nutrition", "home"]);
    expect(detail.consents.find((c: { type: string }) => c.type === "health_data").granted).toBe(true);
    expect(d.body).not.toContain("колене");
    expect(d.body).not.toContain("knee_issues");
    expect((await get(admin, `/v1/admin/users/${randomUUID()}`)).statusCode).toBe(404);
  });

  it("блокировка: вход закрыт, разблокировка возвращает доступ; себя и администратора не заблокировать", async () => {
    const r = await post(admin, `/v1/admin/users/${userId}/block`, { blocked: true, reason: "спам" });
    expect(r.statusCode).toBe(200);
    expect(r.json().user.blocked).toBe(true);
    expect(r.json().user.blockedReason).toBe("спам");
    const denied = await get(user, "/v1/me");
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error.code).toBe("account_blocked");
    await post(admin, `/v1/admin/users/${userId}/block`, { blocked: false });
    expect((await get(user, "/v1/me")).statusCode).toBe(200);

    const adminId = (await get(admin, "/v1/me")).json().id;
    expect((await post(admin, `/v1/admin/users/${adminId}/block`, { blocked: true })).json().error.code).toBe("admin_self");
    const log = await ctx.db.auditLog.findMany({ where: { action: { startsWith: "admin.user_" } } });
    expect(log.map((l) => l.action).sort()).toEqual(["admin.user_blocked", "admin.user_unblocked"]);
  });

  it("права администратора можно выдать и снять; выданные через переменную — нельзя снять из панели", async () => {
    expect((await post(admin, `/v1/admin/users/${userId}/role`, { role: "admin" })).json().user.isAdmin).toBe(true);
    expect((await get(user, "/v1/admin/overview")).statusCode).toBe(200);
    const adminId = (await get(admin, "/v1/me")).json().id;
    const r = await post(user, `/v1/admin/users/${adminId}/role`, { role: "user" });
    expect(r.json().error.code).toBe("admin_by_env");
    // Администратора нельзя заблокировать, пока не сняты права
    expect((await post(admin, `/v1/admin/users/${userId}/block`, { blocked: true })).json().error.code).toBe("admin_protected");
    await post(admin, `/v1/admin/users/${userId}/role`, { role: "user" });
    expect((await get(user, "/v1/admin/overview")).statusCode).toBe(403);
  });
});

describe("управление: лимиты ИИ", () => {
  it("лимит из панели действует сразу и виден в статусе ИИ; null — значение из переменных окружения", async () => {
    const before = (await get(admin, "/v1/admin/settings")).json();
    expect(before.aiLimits.coach).toEqual({ env: 30, override: null, effective: 30 });
    const r = await ctx.app.inject({
      method: "PUT",
      url: "/v1/admin/settings/ai-limits",
      headers: auth(admin),
      payload: { coach: 2, recognition: null, transcription: null, body: 0 },
    });
    expect(r.statusCode).toBe(200);
    expect(r.json().aiLimits.coach.effective).toBe(2);
    expect(r.json().aiLimits.body.effective).toBe(0);
    const status = (await get(user, "/v1/ai/status")).json();
    expect(status.limits.coach.limit).toBe(2);
    expect(status.limits.recognition.limit).toBe(20);
    expect((await ctx.app.inject({ method: "PUT", url: "/v1/admin/settings/ai-limits", headers: auth(user), payload: { coach: 999, recognition: null, transcription: null, body: null } })).statusCode).toBe(403);
    await ctx.app.inject({ method: "PUT", url: "/v1/admin/settings/ai-limits", headers: auth(admin), payload: { coach: null, recognition: null, transcription: null, body: null } });
    expect((await get(user, "/v1/ai/status")).json().limits.coach.limit).toBe(30);
  });
});
