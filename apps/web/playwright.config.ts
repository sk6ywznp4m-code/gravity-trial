import { defineConfig, devices } from "@playwright/test";

/**
 * E2E: настоящий API (тестовая БД) + Vite. Авторизация — через подписанную initData Telegram,
 * т.е. проверяется реальный путь входа Mini App.
 */
const API_PORT = 3100;
const WEB_PORT = 5174;
export const E2E_BOT_TOKEN = "777000:E2E_TEST_TOKEN_not_real";

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 8_000 },
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${WEB_PORT}`, trace: "off", ...devices["iPhone 13"] },
  projects: [{ name: "mobile-chromium", use: { browserName: "chromium" } }],
  webServer: [
    {
      command: "pnpm --filter @form/api exec tsx --env-file-if-exists=../../.env src/server.ts",
      port: API_PORT,
      reuseExistingServer: false,
      env: {
        PORT: String(API_PORT),
        NODE_ENV: "test",
        DATABASE_URL: process.env.DATABASE_URL_TEST ?? "postgresql://form:form@localhost:5432/form_ai_test",
        TELEGRAM_BOT_TOKEN: E2E_BOT_TOKEN,
        DEV_AUTH_ENABLED: "true",
        JWT_SECRET: "e2e-secret-e2e-secret-e2e-secret-123456",
        RATE_LIMIT_PER_MINUTE: "10000",
        AUTH_RATE_LIMIT_PER_MINUTE: "1000",
        REDIS_URL: "",
        LOG_LEVEL: "warn",
        ADMIN_TELEGRAM_IDS: "424242",
      },
    },
    {
      command: `pnpm exec vite --port ${WEB_PORT} --strictPort`,
      port: WEB_PORT,
      reuseExistingServer: false,
      env: { VITE_DEV_API_PROXY: `http://localhost:${API_PORT}` },
    },
  ],
});
