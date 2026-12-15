import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localDateInTz, type RecognitionDto } from "@form/shared";
import { devProvider } from "../src/lib/ai/dev.js";
import { asTranscriber, composeAiService, type AiProvider } from "../src/lib/ai/index.js";
import { ALL_CONSENTS, INTERNAL_TOKEN, ONBOARDING, auth, loginTelegram, onboard, setup, teardown, type TestCtx } from "./helpers.js";

/** Тестовый поставщик: как DEV, но запоминает системный промпт тренера. */
const seen: { system?: string } = {};
const spyProvider: AiProvider = {
  ...devProvider,
  async chat(input) {
    seen.system = input.system;
    return devProvider.chat(input);
  },
};

let ctx: TestCtx;
let token: string;
let noConsent: string;
const today = () => localDateInTz(new Date(), "Europe/Moscow");
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";

/** Версия согласия тестового ИИ — «dev» (для настоящих поставщиков — их названия). */
const aiConsent = (t: string, granted = true, version = "dev") =>
  ctx.app.inject({ method: "POST", url: "/v1/consents", headers: auth(t), payload: { consents: [{ type: "ai_processing", granted, version }] } });

beforeAll(async () => {
  ctx = await setup({ AI_DAILY_LIMIT_COACH: "3" }, { ai: composeAiService(spyProvider, asTranscriber(devProvider)) });
  token = await loginTelegram(ctx.app, 2001);
  noConsent = await loginTelegram(ctx.app, 2002);
  await ctx.app.inject({ method: "POST", url: "/v1/consents", headers: auth(token), payload: { consents: [{ type: "health_data", granted: true, version: "2026-12" }] } });
  await onboard(ctx.app, token, {
    ...ONBOARDING,
    healthFlags: ["lower_back_discomfort"],
    injuriesNotes: "тянет поясницу",
  });
  await onboard(ctx.app, noConsent);
  await aiConsent(token);
});
afterAll(async () => teardown(ctx));

describe("ИИ: статус и согласие", () => {
  it("статус показывает тестовый режим, согласие и лимиты", async () => {
    const r = await ctx.app.inject({ method: "GET", url: "/v1/ai/status", headers: auth(token) });
    expect(r.statusCode).toBe(200);
    const s = r.json();
    expect(s).toMatchObject({ enabled: true, provider: "dev", consentGiven: true, voiceEnabled: true, consentVersion: "dev", processors: [], dataUsedForTraining: false });
    expect(s.limits.coach).toEqual({ used: 0, limit: 3 });
  });

  it("согласие, данное для другого поставщика, не действует — нужно согласиться заново", async () => {
    const t = await loginTelegram(ctx.app, 2004);
    await onboard(ctx.app, t);
    await aiConsent(t, true, "openai");
    const s = await ctx.app.inject({ method: "GET", url: "/v1/ai/status", headers: auth(t) });
    expect(s.json().consentGiven).toBe(false);
    const r = await ctx.app.inject({ method: "POST", url: "/v1/recognitions/text", headers: auth(t), payload: { text: "яблоко" } });
    expect(r.statusCode).toBe(403);
    expect(r.json().error.code).toBe("ai_consent_required");
    await aiConsent(t, true, "dev");
    const ok = await ctx.app.inject({ method: "POST", url: "/v1/recognitions/text", headers: auth(t), payload: { text: "яблоко" } });
    expect(ok.statusCode).toBe(200);
  });

  it("без согласия на обработку ИИ — 403", async () => {
    const r = await ctx.app.inject({ method: "POST", url: "/v1/recognitions/text", headers: auth(noConsent), payload: { text: "яблоко" } });
    expect(r.statusCode).toBe(403);
    expect(r.json().error.code).toBe("ai_consent_required");
  });
});

describe("распознавание еды", () => {
  let rec: RecognitionDto;

  it("текст → черновик, в дневник ничего не записано", async () => {
    const r = await ctx.app.inject({ method: "POST", url: "/v1/recognitions/text", headers: auth(token), payload: { text: "яблоко 200 г, банан" } });
    expect(r.statusCode).toBe(200);
    rec = r.json().recognition;
    expect(rec.status).toBe("pending");
    expect(rec.isDevStub).toBe(true);
    expect(rec.items).toHaveLength(2);
    const apple = rec.items[0]!;
    expect(apple.match?.name).toBe("Яблоко");
    expect(apple.grams).toBe(200);
    expect(apple.isApproximate).toBe(false); // вес назван, продукт из справочника
    expect(apple.nutrients?.kcal).toBe(104); // 52 ккал/100 г × 2 — посчитано кодом
    expect(rec.items[1]!.isApproximate).toBe(true); // вес не назван
    const day = await ctx.app.inject({ method: "GET", url: `/v1/meals/day?date=${today()}`, headers: auth(token) });
    expect(day.json().items).toHaveLength(0);
  });

  it("сопоставление со справочником по корню слова не путает похожие продукты", async () => {
    const r = await ctx.app.inject({ method: "POST", url: "/v1/recognitions/text", headers: auth(token), payload: { text: "200 г гречки, грудку куриную 100 г" } });
    const names = r.json().recognition.items.map((i: { match: { name: string } | null }) => i.match?.name);
    expect(names[0]).toMatch(/^Гречка/);
    expect(names[1]).toMatch(/^Куриная грудка/);
  });

  it("стейк, креветки и паста находятся в расширенном справочнике", async () => {
    const r = await ctx.app.inject({ method: "POST", url: "/v1/recognitions/text", headers: auth(token), payload: { text: "стейк рибай 250 г, креветки 150 г, спагетти 200 г" } });
    const items = r.json().recognition.items as RecognitionDto["items"];
    expect(items.map((i) => i.match?.name)).toEqual([expect.stringMatching(/^Стейк рибай/), expect.stringMatching(/^Креветки/), expect.stringMatching(/^Паста/)]);
    expect(items.every((i) => i.basis === "food" && i.nutrients !== null)).toBe(true);
  });

  it("блюдо не из справочника считается кодом по ингредиентам и сохраняется с составом", async () => {
    const text = "паста по-домашнему 300 г (спагетти 200 г + бекон 30 г + пармезан 20 г + сливки 50 г)";
    const r = await ctx.app.inject({ method: "POST", url: "/v1/recognitions/text", headers: auth(token), payload: { text } });
    const rec2 = r.json().recognition as RecognitionDto;
    const item = rec2.items[0]!;
    expect(item.basis).toBe("components");
    expect(item.match).toBeNull();
    expect(item.components?.map((c) => c.grams)).toEqual([200, 30, 20, 50]);
    expect(item.components?.[0]?.name).toMatch(/^Паста/);
    expect(item.isApproximate).toBe(true);
    // Ценность на 100 г — сумма ингредиентов из справочника, делённая на их массу; порция считается кодом.
    const foods = await ctx.db.foodProduct.findMany({ where: { nameRu: { in: item.components!.map((c) => c.name) } } });
    const kcal = item.components!.reduce((a, c) => a + (foods.find((f) => f.nameRu === c.name)!.kcal100 * c.grams) / 100, 0);
    expect(item.per100g!.kcal).toBeCloseTo((kcal / 300) * 100, 0);
    expect(item.nutrients!.kcal).toBeCloseTo(kcal, -1);

    const c = await ctx.app.inject({
      method: "POST",
      url: `/v1/recognitions/${rec2.id}/confirm`,
      headers: auth(token),
      payload: { date: today(), mealType: "dinner", items: [{ index: 0, grams: 300, include: true }] },
    });
    expect(c.statusCode).toBe(200);
    const saved = await ctx.db.mealItem.findFirstOrThrow({ where: { name: "паста по-домашнему" } });
    expect(saved.source).toBe("reference");
    expect(saved.note).toContain("по составу");
    expect(saved.isApproximate).toBe(true);
    await ctx.db.mealItem.deleteMany({ where: { id: saved.id } });
  });

  it("подтверждение с исправленными граммами пишет в дневник один раз", async () => {
    const body = {
      date: today(),
      mealType: "breakfast",
      items: [
        { index: 0, include: true, grams: 150 },
        { index: 1, include: false, grams: 120 },
      ],
    };
    const r = await ctx.app.inject({ method: "POST", url: `/v1/recognitions/${rec.id}/confirm`, headers: auth(token), payload: body });
    expect(r.statusCode).toBe(200);
    const items = r.json().items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ name: "Яблоко", grams: 150, kcal: 78 });
    const again = await ctx.app.inject({ method: "POST", url: `/v1/recognitions/${rec.id}/confirm`, headers: auth(token), payload: body });
    expect(again.statusCode).toBe(409);
    const day = await ctx.app.inject({ method: "GET", url: `/v1/meals/day?date=${today()}`, headers: auth(token) });
    expect(day.json().items).toHaveLength(1);
  });

  it("фото → приблизительный черновик; фото не сохраняется", async () => {
    const r = await ctx.app.inject({ method: "POST", url: "/v1/recognitions/photo", headers: auth(token), payload: { image: PNG } });
    expect(r.statusCode).toBe(200);
    const p: RecognitionDto = r.json().recognition;
    expect(p.kind).toBe("photo");
    expect(p.items.length).toBeGreaterThan(0);
    expect(p.items.every((i) => i.isApproximate)).toBe(true);
    const row = await ctx.db.foodRecognition.findUniqueOrThrow({ where: { id: p.id } });
    expect(JSON.stringify(row)).not.toContain("base64");
  });

  it("неверный формат фото — 400", async () => {
    const r = await ctx.app.inject({ method: "POST", url: "/v1/recognitions/photo", headers: auth(token), payload: { image: "data:text/html;base64,AAAA" } });
    expect(r.statusCode).toBe(400);
  });

  it("голос → расшифровка → черновик", async () => {
    const audio = Buffer.alloc(1000, 1).toString("base64");
    const r = await ctx.app.inject({ method: "POST", url: "/v1/recognitions/voice", headers: auth(token), payload: { audio, mimeType: "audio/webm;codecs=opus" } });
    expect(r.statusCode).toBe(200);
    const v: RecognitionDto = r.json().recognition;
    expect(v.kind).toBe("voice");
    expect(v.inputText).toContain("гречки");
    expect(v.items.every((i) => i.isApproximate)).toBe(true);
  });

  it("отмена черновика; чужой черновик недоступен", async () => {
    const r = await ctx.app.inject({ method: "POST", url: "/v1/recognitions/text", headers: auth(token), payload: { text: "банан" } });
    const id = r.json().recognition.id;
    const other = await ctx.app.inject({ method: "GET", url: `/v1/recognitions/${id}`, headers: auth(noConsent) });
    expect(other.statusCode).toBe(404);
    const d = await ctx.app.inject({ method: "POST", url: `/v1/recognitions/${id}/discard`, headers: auth(token) });
    expect(d.statusCode).toBe(204);
    const c = await ctx.app.inject({
      method: "POST",
      url: `/v1/recognitions/${id}/confirm`,
      headers: auth(token),
      payload: { date: today(), mealType: "lunch", items: [{ index: 0, include: true, grams: 100 }] },
    });
    expect(c.statusCode).toBe(409);
  });
});

describe("оценка телосложения по фото", () => {
  const assess = (t: string, view = "front") =>
    ctx.app.inject({ method: "POST", url: "/v1/body/assess", headers: auth(t), payload: { image: PNG, view } });

  it("нужны согласия ai_processing и body_photos; оценка — черновик, фото не сохраняется", async () => {
    expect((await assess(noConsent)).json().error.code).toBe("ai_consent_required");
    const before = await ctx.db.bodyMeasurement.count();
    const r1 = await assess(token);
    expect(r1.statusCode).toBe(403);
    expect(r1.json().error.code).toBe("body_photos_consent_required");

    await ctx.app.inject({ method: "POST", url: "/v1/consents", headers: auth(token), payload: { consents: [{ type: "body_photos", granted: true, version: "2026-12" }] } });
    const r = await assess(token);
    expect(r.statusCode).toBe(200);
    const a = r.json().assessment;
    expect(a.source).toBe("ai_estimate");
    expect(a.isApproximate).toBe(true);
    expect(a.photoStored).toBe(false);
    // Тестовый ИИ для мужчины: 17–21 %, середина 19 → «average»; масса жира считается кодом от последнего веса.
    expect(a.bodyFatPct).toEqual({ low: 17, high: 21, mid: 19 });
    expect(a.category).toBe("average");
    expect(a.composition.fatMassKg).toBeCloseTo((a.composition.weightKg * 19) / 100, 1);
    expect(a.focusAreas).toEqual(["back", "core"]);
    // В замеры ничего не записано автоматически, фото нигде не сохранено
    expect(await ctx.db.bodyMeasurement.count()).toBe(before);
    const usage = await ctx.db.aiUsage.findFirstOrThrow({ where: { kind: "body" }, orderBy: { createdAt: "desc" } });
    expect(JSON.stringify(usage)).not.toContain("base64");

    // Пользователь сам сохраняет оценку в замеры с пометкой «оценка ИИ по фото»
    const m = await ctx.app.inject({
      method: "POST",
      url: "/v1/measurements",
      headers: auth(token),
      payload: { date: today(), bodyFatPct: a.bodyFatPct.mid, bodyFatSource: "ai_photo" },
    });
    expect(m.statusCode).toBe(201);
    expect(m.json().measurement.bodyFatSource).toBe("ai_photo");
  });

  it("неверный ракурс или формат — 400; дневной лимит — 429", async () => {
    expect((await assess(token, "top")).statusCode).toBe(400);
    expect((await ctx.app.inject({ method: "POST", url: "/v1/body/assess", headers: auth(token), payload: { image: "data:text/html;base64,AAAA" } })).statusCode).toBe(400);
    // Лимит по умолчанию — 3 в день; одна оценка уже была
    expect((await assess(token, "side")).statusCode).toBe(200);
    expect((await assess(token, "back")).statusCode).toBe(200);
    const over = await assess(token);
    expect(over.statusCode).toBe(429);
    expect(over.json().error.code).toBe("ai_limit_reached");
  });
});

describe("ИИ-тренер", () => {
  it("отвечает и сохраняет историю; контекст содержит норму и ограничения здоровья", async () => {
    const r = await ctx.app.inject({ method: "POST", url: "/v1/coach/messages", headers: auth(token), payload: { text: "Что мне съесть на ужин?" } });
    expect(r.statusCode).toBe(200);
    const msgs = r.json().messages;
    expect(msgs.map((m: { role: string }) => m.role)).toEqual(["user", "assistant"]);
    expect(seen.system).toContain("Дневная норма (расчёт приложения)");
    expect(seen.system).toContain("lower_back_discomfort");
    expect(seen.system).toContain("Ты не врач");
    const h = await ctx.app.inject({ method: "GET", url: "/v1/coach/messages", headers: auth(token) });
    expect(h.json().messages).toHaveLength(2);
  });

  it("без согласия health_data ограничения здоровья в ИИ не передаются", async () => {
    await ctx.app.inject({ method: "POST", url: "/v1/consents", headers: auth(token), payload: { consents: [{ type: "health_data", granted: false, version: "2026-12" }] } });
    await ctx.app.inject({ method: "POST", url: "/v1/coach/messages", headers: auth(token), payload: { text: "План на неделю?" } });
    expect(seen.system).not.toContain("lower_back_discomfort");
    expect(seen.system).not.toContain("поясницу");
  });

  it("дневной лимит → 429", async () => {
    const ok = await ctx.app.inject({ method: "POST", url: "/v1/coach/messages", headers: auth(token), payload: { text: "третий" } });
    expect(ok.statusCode).toBe(200);
    const r = await ctx.app.inject({ method: "POST", url: "/v1/coach/messages", headers: auth(token), payload: { text: "четвёртый" } });
    expect(r.statusCode).toBe(429);
    expect(r.json().error.code).toBe("ai_limit_reached");
  });

  it("очистка истории", async () => {
    expect((await ctx.app.inject({ method: "DELETE", url: "/v1/coach/messages", headers: auth(token) })).statusCode).toBe(204);
    const h = await ctx.app.inject({ method: "GET", url: "/v1/coach/messages", headers: auth(token) });
    expect(h.json().messages).toHaveLength(0);
  });

  it("экспорт данных включает черновики и учёт ИИ", async () => {
    const r = await ctx.app.inject({ method: "GET", url: "/v1/account/export", headers: auth(token) });
    const u = r.json().user;
    expect(u.recognitions.length).toBeGreaterThan(0);
    expect(u.aiUsage.length).toBeGreaterThan(0);
  });
});

describe("бот: фото и голос", () => {
  it("фото от бота создаёт черновик", async () => {
    const r = await ctx.app.inject({
      method: "POST",
      url: "/v1/internal/bot/recognitions",
      headers: { "x-internal-token": INTERNAL_TOKEN },
      payload: { telegramId: 2001, photo: { image: PNG } },
    });
    expect(r.statusCode).toBe(200);
    expect(r.json().recognition.kind).toBe("photo");
  });

  it("без согласия — понятный код ошибки для бота", async () => {
    const r = await ctx.app.inject({
      method: "POST",
      url: "/v1/internal/bot/recognitions",
      headers: { "x-internal-token": INTERNAL_TOKEN },
      payload: { telegramId: 2002, photo: { image: PNG } },
    });
    expect(r.statusCode).toBe(403);
    expect(r.json().error.code).toBe("ai_consent_required");
  });

  it("без внутреннего токена — 404", async () => {
    const r = await ctx.app.inject({ method: "POST", url: "/v1/internal/bot/recognitions", payload: { telegramId: 2001, photo: { image: PNG } } });
    expect(r.statusCode).toBe(404);
  });
});

describe("ИИ не подключён", () => {
  it("в production без ключа — 503 ai_not_configured, статус enabled=false", async () => {
    const off = await setup({ AI_PROVIDER: "none" });
    const t = await loginTelegram(off.app, 2003);
    await off.app.inject({ method: "POST", url: "/v1/consents", headers: auth(t), payload: { consents: [...ALL_CONSENTS, { type: "ai_processing", granted: true, version: "dev" }] } });
    const s = await off.app.inject({ method: "GET", url: "/v1/ai/status", headers: auth(t) });
    expect(s.json().enabled).toBe(false);
    const r = await off.app.inject({ method: "POST", url: "/v1/coach/messages", headers: auth(t), payload: { text: "привет" } });
    expect(r.statusCode).toBe(503);
    expect(r.json().error.code).toBe("ai_not_configured");
    await teardown(off);
  });

  it("без поставщика расшифровки голос выключен: статус voiceEnabled=false и 503", async () => {
    const noVoice = await setup({}, { ai: composeAiService(devProvider, null) });
    const t = await loginTelegram(noVoice.app, 2005);
    await noVoice.app.inject({ method: "POST", url: "/v1/consents", headers: auth(t), payload: { consents: [...ALL_CONSENTS, { type: "ai_processing", granted: true, version: "dev" }] } });
    const s = await noVoice.app.inject({ method: "GET", url: "/v1/ai/status", headers: auth(t) });
    expect(s.json()).toMatchObject({ enabled: true, voiceEnabled: false });
    const r = await noVoice.app.inject({
      method: "POST",
      url: "/v1/recognitions/voice",
      headers: auth(t),
      payload: { audio: Buffer.alloc(400, 1).toString("base64"), mimeType: "audio/webm" },
    });
    expect(r.statusCode).toBe(503);
    expect(r.json().error.code).toBe("ai_voice_unavailable");
    await teardown(noVoice);
  });
});
