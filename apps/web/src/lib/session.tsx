import type { AuthResponse, MeDto } from "@form/shared";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, ApiError, getToken, setToken, setUnauthorizedHandler } from "./api";
import { setLocale } from "./i18n";
import { applyTelegramColors, initTelegram, setHapticsEnabled, tg } from "./telegram";

type Status = "loading" | "anonymous" | "ready" | "error";

interface SessionValue {
  status: Status;
  me: MeDto | null;
  error: string | null;
  setMe: (me: MeDto) => void;
  refreshMe: () => Promise<void>;
  devLogin: () => Promise<void>;
  logout: () => void;
}

const SessionContext = createContext<SessionValue | null>(null);

export const devAuthAvailable = import.meta.env.DEV || import.meta.env.VITE_DEV_AUTH === "true";

function resolveTheme(pref: MeDto["preferences"]["theme"]): "dark" | "light" {
  if (pref === "system") {
    const tgScheme = tg()?.colorScheme;
    if (tgScheme) return tgScheme;
    return window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }
  return pref;
}

/** Применяет пользовательские настройки к документу. */
export function applyPreferences(p: MeDto["preferences"]) {
  const theme = resolveTheme(p.theme);
  const root = document.documentElement;
  root.dataset.theme = theme;
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  root.dataset.motion = p.animationsEnabled && !reduce ? "on" : "off";
  setLocale(p.locale);
  setHapticsEnabled(p.hapticsEnabled);
  const bg = theme === "dark" ? "#101114" : "#f3f4f6";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bg);
  applyTelegramColors(bg);
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [me, setMeState] = useState<MeDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  const setMe = useCallback((m: MeDto) => {
    setMeState(m);
    applyPreferences(m.preferences);
  }, []);

  const finish = useCallback(
    (res: AuthResponse) => {
      setToken(res.token);
      setMe(res.user);
      setStatus("ready");
    },
    [setMe],
  );

  const logout = useCallback(() => {
    setToken(null);
    setMeState(null);
    setStatus("anonymous");
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => logout());
    initTelegram();
    const app = tg();
    if (app?.initDataUnsafe.user?.language_code) setLocale(app.initDataUnsafe.user.language_code.startsWith("ru") ? "ru" : "en");

    let cancelled = false;
    (async () => {
      try {
        // Внутри Telegram всегда авторизуемся свежей initData (подпись проверяет сервер).
        if (app) {
          const res = await api<AuthResponse>("/auth/telegram", { method: "POST", body: { initData: app.initData } });
          if (!cancelled) finish(res);
          return;
        }
        if (getToken()) {
          const m = await api<MeDto>("/me");
          if (!cancelled) {
            setMe(m);
            setStatus("ready");
          }
          return;
        }
        if (!cancelled) setStatus("anonymous");
      } catch (e) {
        if (cancelled) return;
        setToken(null);
        if (e instanceof ApiError && e.status === 401) setStatus("anonymous");
        else {
          setError(e instanceof Error ? e.message : String(e));
          setStatus("error");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [finish, logout, setMe]);

  const value = useMemo<SessionValue>(
    () => ({
      status,
      me,
      error,
      setMe,
      logout,
      refreshMe: async () => setMe(await api<MeDto>("/me")),
      devLogin: async () => {
        setStatus("loading");
        try {
          finish(await api<AuthResponse>("/auth/dev", { method: "POST" }));
        } catch (e) {
          setError(e instanceof Error ? e.message : String(e));
          setStatus("error");
        }
      },
    }),
    [status, me, error, setMe, logout, finish],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const v = useContext(SessionContext);
  if (!v) throw new Error("useSession outside SessionProvider");
  return v;
}

export function useMe(): MeDto {
  const { me } = useSession();
  if (!me) throw new Error("useMe requires an authenticated session");
  return me;
}
