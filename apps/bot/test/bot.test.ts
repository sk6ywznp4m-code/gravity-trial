import { describe, expect, it, vi } from "vitest";
import type { Update } from "grammy/types";
import { createBot } from "../src/bot.js";
import { MemoryDedupStore } from "../src/dedup.js";
import type { RecognitionDto } from "@form/shared";
import type { FormApi } from "../src/api-client.js";

const botInfo = {
  id: 1,
  is_bot: true as const,
  first_name: "Fit AI",
  username: "form_ai_test_bot",
  can_join_groups: false,
  can_read_all_group_messages: false,
  supports_inline_queries: false,
  can_connect_to_business: false,
  has_main_web_app: false,
  has_topics_enabled: false,
  allows_users_to_create_topics: false,
} as unknown as NonNullable<Parameters<typeof createBot>[0]["botInfo"]>;

const RECOGNITION: RecognitionDto = {
  id: "11111111-2222-3333-4444-555555555555",
  kind: "photo",
  status: "pending",
  inputText: null,
  note: null,
  items: [
    {
      index: 0,
      name: "Гречка",
      grams: 180,
      weightState: "cooked",
      confidence: 0.8,
      match: null,
      basis: "ai_estimate",
      components: null,
      per100g: { kcal: 110, proteinG: 4, fatG: 1, carbsG: 21 },
      nutrients: { kcal: 198, proteinG: 7.2, fatG: 1.8, carbsG: 37.8 },
      isApproximate: true,
    },
  ],
  totals: { kcal: 198, proteinG: 7.2, fatG: 1.8, carbsG: 37.8 },
  isDevStub: false,
  createdAt: "2026-12-13T10:00:00.000Z",
};

function setup(webAppUrl = "https://app.example.com") {
  const api: FormApi = {
    registerUser: vi.fn(async () => ({ id: "u1" })),
    summary: vi.fn(async () => ({
      streakDays: 4,
      onboardingCompleted: true,
      nutrition: { eaten: { kcal: 1200, proteinG: 80, fatG: 40, carbsG: 120 }, target: { kcal: 2700, proteinG: 178, fatG: 75, carbsG: 331 } },
      weight: { value: 88.5, change: -0.5, date: "2026-12-13" },
    })),
    recognize: vi.fn(async () => ({ ok: true as const, recognition: RECOGNITION })),
    dueReminders: vi.fn(async () => []),
    reportReminder: vi.fn(async () => undefined),
  };
  const downloadFile = vi.fn(async () => Buffer.from("fake-image-bytes"));
  const bot = createBot({ token: "1:test", webAppUrl, api, dedup: new MemoryDedupStore(), botInfo, downloadFile });
  const calls: { method: string; payload: Record<string, unknown> }[] = [];
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload: payload as Record<string, unknown> });
    return { ok: true, result: method === "sendMessage" ? { message_id: 1, date: 0, chat: { id: 1, type: "private" } } : true } as never;
  });
  return { bot, api, calls, downloadFile };
}

const msg = (updateId: number, text: string, chatType: "private" | "group" = "private"): Update => ({
  update_id: updateId,
  message: {
    message_id: updateId,
    date: Math.floor(Date.now() / 1000),
    chat: chatType === "private" ? { id: 42, type: "private", first_name: "Ann" } : { id: -5, type: "group", title: "g" },
    from: { id: 42, is_bot: false, first_name: "Ann", language_code: "ru" },
    text,
    ...(text.startsWith("/") ? { entities: [{ type: "bot_command", offset: 0, length: text.split(" ")[0]!.length }] } : {}),
  },
});

describe("бот", () => {
  it("/start регистрирует пользователя через API и отправляет кнопку Mini App", async () => {
    const { bot, api, calls } = setup();
    await bot.handleUpdate(msg(1, "/start"));
    expect(api.registerUser).toHaveBeenCalledWith(expect.objectContaining({ id: 42 }));
    const send = calls.find((c) => c.method === "sendMessage")!;
    expect(String(send.payload.text)).toContain("Fit AI");
    expect(JSON.stringify(send.payload.reply_markup)).toContain("web_app");
  });

  it("/start отвечает, даже если API недоступен", async () => {
    const { bot, api, calls } = setup();
    vi.mocked(api.registerUser).mockRejectedValueOnce(new Error("registerUser failed: 401"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await bot.handleUpdate(msg(10, "/start"));
    expect(calls.some((c) => c.method === "sendMessage")).toBe(true);
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("registerUser failed"), expect.stringContaining("401"));
    spy.mockRestore();
  });

  it("/progress отвечает кнопкой приложения, если API недоступен", async () => {
    const { bot, api, calls } = setup();
    vi.mocked(api.summary).mockRejectedValueOnce(new Error("summary failed: 502"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await bot.handleUpdate(msg(11, "/progress"));
    const send = calls.find((c) => c.method === "sendMessage")!;
    expect(JSON.stringify(send.payload.reply_markup)).toContain("web_app");
    spy.mockRestore();
  });

  it("повторный update с тем же update_id не обрабатывается", async () => {
    const { bot, api } = setup();
    await bot.handleUpdate(msg(7, "/start"));
    await bot.handleUpdate(msg(7, "/start"));
    expect(api.registerUser).toHaveBeenCalledTimes(1);
  });

  it("групповые чаты игнорируются", async () => {
    const { bot, calls } = setup();
    await bot.handleUpdate(msg(9, "/progress", "group"));
    expect(calls.filter((c) => c.method === "sendMessage")).toHaveLength(0);
  });

  it("/progress показывает сводку из backend", async () => {
    const { bot, calls } = setup();
    await bot.handleUpdate(msg(10, "/progress"));
    const text = String(calls.find((c) => c.method === "sendMessage")!.payload.text);
    expect(text).toContain("1200 из 2700");
    expect(text).toContain("88.5");
  });

  it("без https WEB_APP_URL кнопка WebApp не отправляется", async () => {
    const { bot, calls } = setup("http://localhost:5173");
    await bot.handleUpdate(msg(11, "/app"));
    expect(calls.find((c) => c.method === "sendMessage")!.payload.reply_markup).toBeUndefined();
  });
});

describe("бот: распознавание еды", () => {
  const from = { id: 42, is_bot: false, first_name: "Ann", language_code: "ru" };
  const chat = { id: 42, type: "private" as const, first_name: "Ann" };
  const photoMsg = { message_id: 100, date: 0, chat, from, photo: [{ file_id: "small", file_unique_id: "s", width: 90, height: 90 }, { file_id: "big", file_unique_id: "b", width: 1280, height: 960 }], caption: "обед" };
  const callback = (updateId: number, data: string): Update => ({
    update_id: updateId,
    callback_query: {
      id: "cb",
      from,
      chat_instance: "x",
      data,
      message: { message_id: 101, date: 0, chat, text: "Что на фото?", reply_to_message: photoMsg } as never,
    },
  });

  it("фото: сначала спрашивает назначение, в ИИ ничего не отправляет", async () => {
    const { bot, api, calls } = setup();
    await bot.handleUpdate({ update_id: 30, message: photoMsg } as Update);
    const send = calls.find((c) => c.method === "sendMessage")!;
    expect(String(send.payload.text)).toContain("Что на фото");
    expect(api.recognize).not.toHaveBeenCalled();
  });

  it("фото еды → черновик с кнопкой проверки в Mini App", async () => {
    const { bot, api, calls, downloadFile } = setup();
    await bot.handleUpdate(callback(31, "photo:food"));
    expect(downloadFile).toHaveBeenCalledWith("big");
    expect(api.recognize).toHaveBeenCalledWith(42, { photo: { image: expect.stringMatching(/^data:image\/jpeg;base64,/), hint: "обед" } });
    const reply = calls.filter((c) => c.method === "sendMessage").at(-1)!;
    expect(String(reply.payload.text)).toContain("Гречка — 180 г");
    expect(String(reply.payload.text)).toContain("ничего не записано");
    expect(JSON.stringify(reply.payload.reply_markup)).toContain("https://app.example.com/?recognition=11111111-2222-3333-4444-555555555555#/nutrition");
  });

  it("фото тела никогда не отправляется в ИИ", async () => {
    const { bot, api, downloadFile } = setup();
    await bot.handleUpdate(callback(32, "photo:body"));
    expect(downloadFile).not.toHaveBeenCalled();
    expect(api.recognize).not.toHaveBeenCalled();
  });

  it("голос → расшифровка и черновик", async () => {
    const { bot, api } = setup();
    await bot.handleUpdate({ update_id: 33, message: { message_id: 102, date: 0, chat, from, voice: { file_id: "v1", file_unique_id: "v", duration: 5, mime_type: "audio/ogg" } } } as Update);
    expect(api.recognize).toHaveBeenCalledWith(42, { voice: { audio: Buffer.from("fake-image-bytes").toString("base64"), mimeType: "audio/ogg" } });
  });

  it("слишком длинное голосовое не отправляется", async () => {
    const { bot, api, calls } = setup();
    await bot.handleUpdate({ update_id: 34, message: { message_id: 103, date: 0, chat, from, voice: { file_id: "v2", file_unique_id: "v2", duration: 600 } } } as Update);
    expect(api.recognize).not.toHaveBeenCalled();
    expect(String(calls.find((c) => c.method === "sendMessage")!.payload.text)).toContain("слишком большой");
  });

  it("без согласия на ИИ — просит разрешить в приложении", async () => {
    const { bot, api, calls } = setup();
    vi.mocked(api.recognize).mockResolvedValueOnce({ ok: false, code: "ai_consent_required" });
    await bot.handleUpdate(callback(35, "photo:food"));
    const reply = calls.filter((c) => c.method === "sendMessage").at(-1)!;
    expect(String(reply.payload.text)).toContain("разрешите обработку");
  });
});
