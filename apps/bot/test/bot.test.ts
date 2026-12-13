import { describe, expect, it, vi } from "vitest";
import type { Update } from "grammy/types";
import { createBot } from "../src/bot.js";
import { MemoryDedupStore } from "../src/dedup.js";
import type { FormApi } from "../src/api-client.js";

const botInfo = {
  id: 1,
  is_bot: true as const,
  first_name: "FORM AI",
  username: "form_ai_test_bot",
  can_join_groups: false,
  can_read_all_group_messages: false,
  supports_inline_queries: false,
  can_connect_to_business: false,
  has_main_web_app: false,
  has_topics_enabled: false,
  allows_users_to_create_topics: false,
} as unknown as NonNullable<Parameters<typeof createBot>[0]["botInfo"]>;

function setup(webAppUrl = "https://app.example.com") {
  const api: FormApi = {
    registerUser: vi.fn(async () => ({ id: "u1" })),
    summary: vi.fn(async () => ({
      streakDays: 4,
      onboardingCompleted: true,
      nutrition: { eaten: { kcal: 1200, proteinG: 80, fatG: 40, carbsG: 120 }, target: { kcal: 2700, proteinG: 178, fatG: 75, carbsG: 331 } },
      weight: { value: 88.5, change: -0.5, date: "2026-12-13" },
    })),
  };
  const bot = createBot({ token: "1:test", webAppUrl, api, dedup: new MemoryDedupStore(), botInfo });
  const calls: { method: string; payload: Record<string, unknown> }[] = [];
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload: payload as Record<string, unknown> });
    return { ok: true, result: method === "sendMessage" ? { message_id: 1, date: 0, chat: { id: 1, type: "private" } } : true } as never;
  });
  return { bot, api, calls };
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
    expect(String(send.payload.text)).toContain("FORM AI");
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
