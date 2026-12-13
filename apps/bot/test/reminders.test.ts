import { GrammyError } from "grammy";
import { describe, expect, it, vi } from "vitest";
import type { DueReminder, FormApi } from "../src/api-client.js";
import { createReminderTick, isUnreachable } from "../src/reminders.js";

const item = (id: string, telegramId: number, route = "workouts"): DueReminder => ({
  deliveryId: id,
  telegramId,
  type: "workout",
  text: "💪 Время тренировки",
  buttonText: "Начать тренировку",
  route,
});

const grammyError = (code: number, description: string) =>
  new GrammyError(description, { ok: false, error_code: code, description }, "sendMessage", {});

function apiWith(items: DueReminder[]) {
  return {
    registerUser: vi.fn(),
    summary: vi.fn(),
    recognize: vi.fn(),
    dueReminders: vi.fn(async () => items),
    reportReminder: vi.fn(async () => undefined),
  } satisfies FormApi;
}

describe("рассылка напоминаний ботом", () => {
  it("отправляет каждое напоминание с кнопкой в нужный раздел и сообщает об успехе", async () => {
    const api = apiWith([item("d1", 101), item("d2", 102, "nutrition")]);
    const send = vi.fn(async () => undefined);
    const tick = createReminderTick({ api, send, webAppUrl: "https://app.example.com", delayMs: 0 });
    expect(await tick()).toEqual({ sent: 2, failed: 0, skipped: false });
    expect(send).toHaveBeenCalledTimes(2);
    const [chatId, text, keyboard] = send.mock.calls[1] as unknown as [number, string, { inline_keyboard: { web_app: { url: string } }[][] }];
    expect(chatId).toBe(102);
    expect(text).toContain("Время тренировки");
    expect(keyboard.inline_keyboard[0]![0]!.web_app.url).toBe("https://app.example.com/#/nutrition");
    expect(api.reportReminder).toHaveBeenCalledWith("d1", "sent");
    expect(api.reportReminder).toHaveBeenCalledWith("d2", "sent");
  });

  it("пользователь заблокировал бота — API получает «blocked»; другая ошибка — «failed», остальные продолжают отправляться", async () => {
    const api = apiWith([item("d1", 101), item("d2", 102), item("d3", 103)]);
    const send = vi
      .fn()
      .mockRejectedValueOnce(grammyError(403, "Forbidden: bot was blocked by the user"))
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValueOnce(undefined);
    const tick = createReminderTick({ api, send, webAppUrl: "https://app.example.com", delayMs: 0, log: () => undefined });
    expect(await tick()).toEqual({ sent: 1, failed: 2, skipped: false });
    expect(api.reportReminder).toHaveBeenCalledWith("d1", "blocked", expect.any(String));
    expect(api.reportReminder).toHaveBeenCalledWith("d2", "failed", "network down");
    expect(api.reportReminder).toHaveBeenCalledWith("d3", "sent");
  });

  it("без https-адреса приложения сообщение уходит без кнопки", async () => {
    const api = apiWith([item("d1", 101)]);
    const send = vi.fn(async () => undefined);
    await createReminderTick({ api, send, webAppUrl: "", delayMs: 0 })();
    expect(send).toHaveBeenCalledWith(101, expect.any(String), undefined);
  });

  it("API недоступен — проход завершается без падения; параллельные проходы не запускаются", async () => {
    const logs: string[] = [];
    const failing = { ...apiWith([]), dueReminders: vi.fn(async () => Promise.reject(new Error("dueReminders failed: 502"))) };
    expect(await createReminderTick({ api: failing, send: vi.fn(), webAppUrl: "", log: (m) => logs.push(m) })()).toEqual({ sent: 0, failed: 0, skipped: false });
    expect(logs[0]).toContain("502");

    let release!: () => void;
    const slow = { ...apiWith([]), dueReminders: vi.fn(() => new Promise<DueReminder[]>((r) => (release = () => r([])))) };
    const tick = createReminderTick({ api: slow, send: vi.fn(), webAppUrl: "" });
    const first = tick();
    expect(await tick()).toEqual({ sent: 0, failed: 0, skipped: true });
    release();
    await first;
    expect(slow.dueReminders).toHaveBeenCalledTimes(1);
  });

  it("недоступные чаты распознаются по ответу Telegram", () => {
    expect(isUnreachable(grammyError(403, "Forbidden: user is deactivated"))).toBe(true);
    expect(isUnreachable(grammyError(400, "Bad Request: chat not found"))).toBe(true);
    expect(isUnreachable(grammyError(429, "Too Many Requests"))).toBe(false);
    expect(isUnreachable(new Error("x"))).toBe(false);
  });
});
