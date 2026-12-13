import { describe, expect, it } from "vitest";
import { TelegramAuthError, signInitDataForTest, validateInitData } from "../src/lib/telegram-auth.js";
import { loadConfig } from "../src/config.js";

const TOKEN = "123456:ABC-test";
const now = new Date("2026-12-13T10:00:00Z");
const nowSec = Math.floor(now.getTime() / 1000);
const make = (fields: Record<string, string>) => signInitDataForTest(fields, TOKEN);
const user = JSON.stringify({ id: 42, first_name: "Ann", language_code: "ru" });

describe("validateInitData", () => {
  it("принимает корректно подписанные данные", () => {
    const r = validateInitData(make({ user, auth_date: String(nowSec - 10), query_id: "q" }), TOKEN, { maxAgeSeconds: 3600, now });
    expect(r.user.id).toBe(42);
    expect(r.queryId).toBe("q");
  });

  it("отклоняет подделку пользователя (изменённые данные)", () => {
    const data = make({ user, auth_date: String(nowSec) });
    const tampered = data.replace(encodeURIComponent('"id":42'), encodeURIComponent('"id":43'));
    expect(tampered).not.toBe(data);
    expect(() => validateInitData(tampered, TOKEN, { maxAgeSeconds: 3600, now })).toThrow(TelegramAuthError);
  });

  it("отклоняет подпись другим токеном", () => {
    const data = signInitDataForTest({ user, auth_date: String(nowSec) }, "999:OTHER");
    expect(() => validateInitData(data, TOKEN, { maxAgeSeconds: 3600, now })).toThrow(/bad_signature/);
  });

  it("отклоняет устаревшие данные", () => {
    const data = make({ user, auth_date: String(nowSec - 7200) });
    expect(() => validateInitData(data, TOKEN, { maxAgeSeconds: 3600, now })).toThrow(/expired/);
  });

  it("отклоняет дату из будущего", () => {
    const data = make({ user, auth_date: String(nowSec + 3600) });
    expect(() => validateInitData(data, TOKEN, { maxAgeSeconds: 3600, now })).toThrow(/future_date/);
  });

  it("отклоняет данные без hash и без user", () => {
    expect(() => validateInitData(`user=${encodeURIComponent(user)}&auth_date=${nowSec}`, TOKEN, { maxAgeSeconds: 3600, now })).toThrow(/missing_hash/);
    expect(() => validateInitData(make({ auth_date: String(nowSec) }), TOKEN, { maxAgeSeconds: 3600, now })).toThrow(/missing_user/);
  });

  it("не работает без токена бота", () => {
    expect(() => validateInitData(make({ user, auth_date: String(nowSec) }), "", { maxAgeSeconds: 3600, now })).toThrow();
  });
});

describe("loadConfig", () => {
  const base = { DATABASE_URL: "postgresql://a:b@localhost/x", JWT_SECRET: "x".repeat(40) };
  it("DEV-вход запрещён в production даже при включённом флаге", () => {
    const cfg = loadConfig({ ...base, NODE_ENV: "production", DEV_AUTH_ENABLED: "true", TELEGRAM_BOT_TOKEN: "1:a" });
    expect(cfg.devAuthAllowed).toBe(false);
  });
  it("production требует токен бота и не-dev секрет", () => {
    expect(() => loadConfig({ ...base, NODE_ENV: "production" })).toThrow(/TELEGRAM_BOT_TOKEN/);
    expect(() => loadConfig({ ...base, NODE_ENV: "production", TELEGRAM_BOT_TOKEN: "1:a", JWT_SECRET: "dev-only-" + "x".repeat(40) })).toThrow(/JWT_SECRET/);
  });
  it("короткий JWT_SECRET отклоняется", () => {
    expect(() => loadConfig({ ...base, JWT_SECRET: "short" })).toThrow();
  });
});
