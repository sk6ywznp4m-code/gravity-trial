import { describe, expect, it } from "vitest";
import { activeInWindow, adminAiLimitsSchema, creditedSeconds, fillDays, heartbeatSchema, normalizePlatform, retention } from "../src/analytics.js";

describe("статистика использования", () => {
  it("сигнал активности: проверка полей и засчитываемые секунды", () => {
    const ok = heartbeatSchema.safeParse({ sessionId: "6f1c1a52-5d0e-4c6b-9d38-8f6e2f1b7a10", screen: "workouts/active", seconds: 30 });
    expect(ok.success && ok.data.view).toBe(false);
    expect(heartbeatSchema.safeParse({ sessionId: "x", screen: "home", seconds: 1 }).success).toBe(false);
    expect(heartbeatSchema.safeParse({ sessionId: "6f1c1a52-5d0e-4c6b-9d38-8f6e2f1b7a10", screen: "<script>", seconds: 1 }).success).toBe(false);
    expect(creditedSeconds(30)).toBe(30);
    expect(creditedSeconds(600)).toBe(90);
    expect(creditedSeconds(-5)).toBe(0);
    expect(normalizePlatform("ios")).toBe("ios");
    expect(normalizePlatform("smart-fridge")).toBe("unknown");
  });

  it("удержание D1/D7: только когорты, чей день уже наступил", () => {
    const first = new Map([
      ["a", "2026-12-01"],
      ["b", "2026-12-01"],
      ["c", "2026-12-10"],
    ]);
    const act = [
      { userId: "a", date: "2026-12-02" },
      { userId: "a", date: "2026-12-08" },
      { userId: "b", date: "2026-12-05" },
      { userId: "c", date: "2026-12-11" },
    ];
    const r = retention(first, act, [1, 7], "2026-12-12");
    expect(r[1]).toEqual({ eligible: 3, returned: 2, rate: 66.7 });
    expect(r[7]).toEqual({ eligible: 2, returned: 1, rate: 50 });
    expect(retention(new Map(), act, [1], "2026-12-12")[1]!.rate).toBeNull();
  });

  it("ряд по дням без пропусков и активные в окне", () => {
    const rows = fillDays([{ date: "2026-12-02", n: 5 }], "2026-12-01", "2026-12-03", (date) => ({ date, n: 0 }));
    expect(rows.map((r) => r.n)).toEqual([0, 5, 0]);
    const act = [
      { userId: "a", date: "2026-12-10" },
      { userId: "a", date: "2026-12-11" },
      { userId: "b", date: "2026-12-01" },
    ];
    expect(activeInWindow(act, "2026-12-11", 1)).toBe(1);
    expect(activeInWindow(act, "2026-12-11", 30)).toBe(2);
  });

  it("лимиты ИИ из админ-панели: число или null", () => {
    expect(adminAiLimitsSchema.safeParse({ coach: 10, recognition: null, transcription: 0, body: 5 }).success).toBe(true);
    expect(adminAiLimitsSchema.safeParse({ coach: -1, recognition: null, transcription: 0, body: 5 }).success).toBe(false);
  });
});
