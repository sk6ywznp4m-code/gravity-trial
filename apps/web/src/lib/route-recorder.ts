import { judgePoint, paceSecPerKm, simplifyPath, summarizeRoute, type GeoPoint, type RouteActivity, type RouteSegments, type RouteSummary } from "@form/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { tg } from "./telegram";

/**
 * Запись маршрута (этап 4д). Геоданные обрабатываются и хранятся только на этом устройстве (localStorage),
 * на сервер не отправляются. Запись идёт, пока открыт экран: экран не гаснет (Wake Lock), а закрытие
 * Mini App требует подтверждения.
 */

export interface RouteRecording {
  activity: RouteActivity;
  status: "recording" | "paused";
  startedAt: number;
  /** Время записи до последнего возобновления, мс (паузы не считаются). */
  activeMs: number;
  /** Когда запись последний раз началась/возобновилась; null — на паузе. */
  resumedAt: number | null;
  segments: RouteSegments;
}

/** Сколько длится запись без пауз, с. */
export const elapsedS = (r: RouteRecording, now = Date.now()) => (r.activeMs + (r.resumedAt ? now - r.resumedAt : 0)) / 1000;

export interface SavedRoute {
  id: string;
  activity: RouteActivity;
  startedAt: number;
  endedAt: number;
  summary: RouteSummary;
  segments: RouteSegments;
}

export type GeoError = "unsupported" | "denied" | "unavailable" | "timeout";

const LS_CURRENT = "fitai.route.current";
const LS_HISTORY = "fitai.route.history";
const HISTORY_MAX = 20;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export const loadRouteHistory = (): SavedRoute[] => read<SavedRoute[]>(LS_HISTORY, []);

export function deleteSavedRoute(id: string): SavedRoute[] {
  const next = loadRouteHistory().filter((r) => r.id !== id);
  localStorage.setItem(LS_HISTORY, JSON.stringify(next));
  return next;
}

const toPoint = (p: GeolocationPosition): GeoPoint => ({
  lat: p.coords.latitude,
  lon: p.coords.longitude,
  alt: p.coords.altitude ?? null,
  acc: p.coords.accuracy ?? null,
  t: p.timestamp || Date.now(),
});

/** Экран не гаснет, пока идёт запись (если браузер умеет). */
function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = () =>
      navigator.wakeLock
        .request("screen")
        .then((l) => {
          if (cancelled) void l.release();
          else lock = l;
        })
        .catch(() => undefined);
    void acquire();
    // После сворачивания блокировка снимается — берём снова при возвращении.
    const onVisible = () => document.visibilityState === "visible" && void acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release().catch(() => undefined);
    };
  }, [active]);
}

export function useRouteRecorder() {
  const [rec, setRec] = useState<RouteRecording | null>(() => read<RouteRecording | null>(LS_CURRENT, null));
  const [position, setPosition] = useState<GeoPoint | null>(null);
  const [error, setError] = useState<GeoError | null>(null);
  const recRef = useRef(rec);
  recRef.current = rec;

  const persist = useCallback((next: RouteRecording | null) => {
    recRef.current = next;
    setRec(next);
    if (next) localStorage.setItem(LS_CURRENT, JSON.stringify(next));
    else localStorage.removeItem(LS_CURRENT);
  }, []);

  // Слежение за положением — пока есть начатый маршрут (во время паузы тоже: для «возврата к старту»).
  const watching = rec !== null;
  useEffect(() => {
    if (!watching) return;
    if (!("geolocation" in navigator)) {
      setError("unsupported");
      return;
    }
    const id = navigator.geolocation.watchPosition(
      (p) => {
        setError(null);
        const pt = toPoint(p);
        setPosition(pt);
        const cur = recRef.current;
        if (!cur || cur.status !== "recording") return;
        const seg = cur.segments[cur.segments.length - 1] ?? [];
        if (judgePoint(seg[seg.length - 1] ?? null, pt, cur.activity) !== "keep") return;
        const segments = cur.segments.length ? [...cur.segments.slice(0, -1), [...seg, pt]] : [[pt]];
        persist({ ...cur, segments });
      },
      (e) => setError(e.code === e.PERMISSION_DENIED ? "denied" : e.code === e.TIMEOUT ? "timeout" : "unavailable"),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [watching, persist]);

  const recording = rec?.status === "recording";
  useWakeLock(recording);
  useEffect(() => {
    const app = tg() as (ReturnType<typeof tg> & { disableClosingConfirmation?: () => void }) | null;
    if (!app || !recording) return;
    app.enableClosingConfirmation?.();
    return () => app.disableClosingConfirmation?.();
  }, [recording]);

  const start = useCallback(
    (activity: RouteActivity) => {
      setError(null);
      const now = Date.now();
      persist({ activity, status: "recording", startedAt: now, activeMs: 0, resumedAt: now, segments: [[]] });
    },
    [persist],
  );
  const pause = useCallback(() => {
    const cur = recRef.current;
    if (cur && cur.resumedAt) persist({ ...cur, status: "paused", activeMs: cur.activeMs + (Date.now() - cur.resumedAt), resumedAt: null });
  }, [persist]);
  const resume = useCallback(() => {
    const cur = recRef.current;
    // Новый отрезок: путь, пройденный во время паузы, не считается.
    if (cur) persist({ ...cur, status: "recording", resumedAt: Date.now(), segments: [...cur.segments.filter((s) => s.length > 0), []] });
  }, [persist]);
  const discard = useCallback(() => persist(null), [persist]);

  /** Завершить: сохранить в историю на устройстве (упрощённый путь) и вернуть итог. */
  const finish = useCallback((): SavedRoute | null => {
    const cur = recRef.current;
    if (!cur) return null;
    const segments = cur.segments.filter((s) => s.length > 0);
    const base = summarizeRoute(segments);
    const movingS = Math.round(elapsedS(cur));
    const saved: SavedRoute = {
      id: `${cur.startedAt}`,
      activity: cur.activity,
      startedAt: cur.startedAt,
      endedAt: Date.now(),
      summary: { ...base, movingS, paceSecPerKm: paceSecPerKm(base.distanceM, movingS), avgSpeedKmh: movingS >= 10 && base.distanceM >= 50 ? base.distanceM / 1000 / (movingS / 3600) : null },
      segments: segments.map((s) => simplifyPath(s, 3)),
    };
    persist(null);
    if (saved.summary.points >= 2) {
      const history = [saved, ...loadRouteHistory().filter((r) => r.id !== saved.id)].slice(0, HISTORY_MAX);
      localStorage.setItem(LS_HISTORY, JSON.stringify(history));
    }
    return saved;
  }, [persist]);

  return { rec, position, error, start, pause, resume, finish, discard };
}
