import { createHmac } from "node:crypto";
import { test as base, type Page } from "@playwright/test";
import { E2E_BOT_TOKEN } from "../playwright.config";

/** Подписывает initData так же, как это делает Telegram (тестовым токеном бота). */
export function signInitData(user: { id: number; first_name: string; language_code?: string }): string {
  const params = new URLSearchParams({
    query_id: "AAE2e",
    user: JSON.stringify(user),
    auth_date: String(Math.floor(Date.now() / 1000)),
  });
  const dcs = [...params].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const secret = createHmac("sha256", "WebAppData").update(E2E_BOT_TOKEN).digest();
  params.set("hash", createHmac("sha256", secret).update(dcs).digest("hex"));
  return params.toString();
}

/** Эмулирует окружение Telegram Mini App: подменяет SDK и передаёт подписанную initData. */
export async function openAsTelegramUser(page: Page, user: { id: number; first_name: string; language_code?: string }, hash = "") {
  const initData = signInitData(user);
  await page.route("https://telegram.org/**", (r) => r.fulfill({ body: "", contentType: "text/javascript" }));
  await page.addInitScript((data: string) => {
    const noop = () => undefined;
    (window as unknown as { Telegram: unknown }).Telegram = {
      WebApp: {
        initData: data,
        initDataUnsafe: {},
        platform: "ios",
        version: "8.0",
        colorScheme: "dark",
        isVersionAtLeast: () => true,
        ready: noop,
        expand: noop,
        requestFullscreen: noop,
        disableVerticalSwipes: noop,
        setHeaderColor: noop,
        setBackgroundColor: noop,
        setBottomBarColor: noop,
        onEvent: noop,
        offEvent: noop,
        BackButton: { show: noop, hide: noop, onClick: noop, offClick: noop },
        HapticFeedback: { impactOccurred: noop, notificationOccurred: noop, selectionChanged: noop },
      },
    };
  }, initData);
  await page.goto(`/${hash}`);
}

export const test = base;
export { expect } from "@playwright/test";
