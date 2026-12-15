import { HEARTBEAT_SEC } from "@form/shared";
import { useEffect, useRef } from "react";
import { sendBeaconJson } from "./api";

/** После такого перерыва (приложение было свёрнуто) начинается новая сессия. */
const NEW_SESSION_AFTER_MS = 30 * 60 * 1000;

function platform(): string {
  const tg = (window as unknown as { Telegram?: { WebApp?: { platform?: string } } }).Telegram?.WebApp;
  return tg?.platform || "web";
}

/**
 * Статистика использования: сессия, активное время и экраны.
 * Время считается только пока приложение на экране; раз в 30 секунд и при смене экрана отправляется короткий сигнал.
 * Ничего не отправляется, если пользователь отключил статистику в Настройках.
 */
export function useUsageTracking(screen: string, enabled: boolean) {
  const st = useRef({ sessionId: crypto.randomUUID(), screen, since: Date.now(), hiddenAt: 0, started: false });

  useEffect(() => {
    if (!enabled) return;
    const s = st.current;
    const send = (scr: string, seconds: number, view: boolean) =>
      sendBeaconJson("/analytics/heartbeat", { sessionId: s.sessionId, screen: scr, seconds, view, platform: platform() });
    const flush = () => {
      const now = Date.now();
      const seconds = Math.round((now - s.since) / 1000);
      s.since = now;
      if (seconds > 0) send(s.screen, seconds, false);
    };

    // Смена экрана: досылаем время прошлого экрана и отмечаем просмотр нового.
    if (!s.started || s.screen !== screen) {
      if (s.started && document.visibilityState === "visible") flush();
      s.screen = screen;
      s.since = Date.now();
      s.started = true;
      if (document.visibilityState === "visible") send(screen, 0, true);
    }

    const tick = setInterval(() => {
      if (document.visibilityState === "visible") flush();
    }, HEARTBEAT_SEC * 1000);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        flush();
        s.hiddenAt = Date.now();
      } else {
        if (s.hiddenAt && Date.now() - s.hiddenAt > NEW_SESSION_AFTER_MS) s.sessionId = crypto.randomUUID();
        s.since = Date.now();
        send(s.screen, 0, true);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [screen, enabled]);
}
