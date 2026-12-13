import { describe, expect, it } from "vitest";
import { loadBotConfig, normalizeUrl } from "../src/config.js";

const base = { TELEGRAM_BOT_TOKEN: "123456:token_for_tests", INTERNAL_API_TOKEN: "0123456789abcdef" };

describe("конфигурация бота", () => {
  it("исправляет типичные ошибки ввода адреса", () => {
    expect(normalizeUrl("form-ai.up.railway.app")).toBe("https://form-ai.up.railway.app");
    expect(normalizeUrl(" https://form-ai.up.railway.app/ ")).toBe("https://form-ai.up.railway.app");
    expect(normalizeUrl("<https://form-ai.up.railway.app>")).toBe("https://form-ai.up.railway.app");
    expect(normalizeUrl('"https://x.example"')).toBe("https://x.example");
    expect(normalizeUrl("http://localhost:3000")).toBe("http://localhost:3000");
    expect(normalizeUrl("")).toBeUndefined();
  });

  it("принимает адрес без https://", () => {
    const c = loadBotConfig({ ...base, API_INTERNAL_URL: "form-ai.up.railway.app", WEB_APP_URL: "form-ai.up.railway.app/" });
    expect(c.API_INTERNAL_URL).toBe("https://form-ai.up.railway.app");
    expect(c.WEB_APP_URL).toBe("https://form-ai.up.railway.app");
  });

  it("пустой адрес API — значение по умолчанию", () => {
    expect(loadBotConfig({ ...base, API_INTERNAL_URL: "" }).API_INTERNAL_URL).toBe("http://localhost:3000");
  });

  it("в ошибке показывает полученный адрес, но не токены", () => {
    expect(() => loadBotConfig({ ...base, TELEGRAM_BOT_TOKEN: "short", API_INTERNAL_URL: "https://bad host" })).toThrow(
      /API_INTERNAL_URL: .*получено: "https:\/\/bad host"/,
    );
    try {
      loadBotConfig({ ...base, TELEGRAM_BOT_TOKEN: "short", API_INTERNAL_URL: "https://bad host" });
    } catch (e) {
      expect((e as Error).message).not.toContain("short\"");
    }
  });
});
