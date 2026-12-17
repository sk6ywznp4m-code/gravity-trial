/**
 * Обёртка над Telegram WebApp SDK. Вне Telegram (браузер, DEV) все методы безопасно ничего не делают.
 * Документация: https://core.telegram.org/bots/webapps
 */

type HapticImpact = "light" | "medium" | "heavy" | "rigid" | "soft";
type HapticNotice = "error" | "success" | "warning";

interface TgWebApp {
  initData: string;
  initDataUnsafe: { user?: { id: number; first_name?: string; language_code?: string } };
  platform: string;
  version: string;
  colorScheme: "light" | "dark";
  isVersionAtLeast(v: string): boolean;
  ready(): void;
  expand(): void;
  requestFullscreen?(): void;
  disableVerticalSwipes?(): void;
  enableClosingConfirmation?(): void;
  setHeaderColor?(c: string): void;
  setBackgroundColor?(c: string): void;
  setBottomBarColor?(c: string): void;
  openLink?(url: string, options?: { try_instant_view?: boolean }): void;
  onEvent(e: string, cb: () => void): void;
  offEvent(e: string, cb: () => void): void;
  BackButton: { show(): void; hide(): void; onClick(cb: () => void): void; offClick(cb: () => void): void };
  HapticFeedback: {
    impactOccurred(s: HapticImpact): void;
    notificationOccurred(t: HapticNotice): void;
    selectionChanged(): void;
  };
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TgWebApp };
  }
}

export function tg(): TgWebApp | null {
  const app = window.Telegram?.WebApp;
  // SDK загружается и вне Telegram, но initData тогда пустая.
  return app && app.initData ? app : null;
}

export const isInTelegram = () => tg() !== null;

let hapticsEnabled = true;
export function setHapticsEnabled(v: boolean) {
  hapticsEnabled = v;
}

export const haptic = {
  tap: () => hapticsEnabled && tg()?.HapticFeedback.impactOccurred("light"),
  medium: () => hapticsEnabled && tg()?.HapticFeedback.impactOccurred("medium"),
  select: () => hapticsEnabled && tg()?.HapticFeedback.selectionChanged(),
  success: () => hapticsEnabled && tg()?.HapticFeedback.notificationOccurred("success"),
  error: () => hapticsEnabled && tg()?.HapticFeedback.notificationOccurred("error"),
  warning: () => hapticsEnabled && tg()?.HapticFeedback.notificationOccurred("warning"),
};

export function initTelegram() {
  const app = tg();
  if (!app) return;
  app.ready();
  app.expand();
  if (app.isVersionAtLeast("7.7")) app.disableVerticalSwipes?.();
  // Полноэкранный режим только на мобильных: на десктопе он неудобен.
  if (app.isVersionAtLeast("8.0") && ["ios", "android"].includes(app.platform)) {
    try {
      app.requestFullscreen?.();
    } catch {
      /* старые клиенты */
    }
  }
}

export function applyTelegramColors(bg: string) {
  const app = tg();
  if (!app) return;
  try {
    app.setHeaderColor?.(bg);
    app.setBackgroundColor?.(bg);
    if (app.isVersionAtLeast("7.10")) app.setBottomBarColor?.(bg);
  } catch {
    /* noop */
  }
}

/** Системная кнопка «Назад» Telegram. Возвращает функцию очистки. */
export function bindBackButton(onBack: (() => void) | null): () => void {
  const app = tg();
  if (!app || !onBack) {
    app?.BackButton.hide();
    return () => undefined;
  }
  app.BackButton.show();
  app.BackButton.onClick(onBack);
  return () => {
    app.BackButton.offClick(onBack);
    app.BackButton.hide();
  };
}

/** Открыть внешнюю ссылку: в Telegram — во встроенном браузере (с «быстрым просмотром», если он есть). */
export function openExternal(url: string) {
  const app = tg();
  if (app?.openLink) {
    app.openLink(url, { try_instant_view: true });
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

export function systemTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Moscow";
  } catch {
    return "Europe/Moscow";
  }
}
