import { useCallback, useEffect, useState } from "react";

/**
 * Простой hash-роутер: Mini App открывается по одному URL, а бот может вести на раздел (#/nutrition).
 */
export type Route =
  | "home"
  | "nutrition"
  | "workouts"
  | "workouts/active"
  | "progress"
  | "coach"
  | "settings"
  | "settings/profile"
  | "settings/targets"
  | "settings/reminders"
  | "goals"
  | "goals/new"
  | "news"
  | "route"
  | "admin";

const ROUTES: Route[] = ["home", "nutrition", "workouts", "workouts/active", "progress", "coach", "settings", "settings/profile", "settings/targets", "settings/reminders", "goals", "goals/new", "news", "route", "admin"];

function parse(): Route {
  const h = window.location.hash.replace(/^#\/?/, "").split("?")[0] ?? "";
  return (ROUTES as string[]).includes(h) ? (h as Route) : "home";
}

export function useHashRoute(): [Route, (r: Route) => void] {
  const [route, setRoute] = useState<Route>(parse);
  useEffect(() => {
    const on = () => setRoute(parse());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const navigate = useCallback((r: Route) => {
    if (parse() !== r) window.location.hash = `/${r}`;
    window.scrollTo({ top: 0 });
  }, []);
  return [route, navigate];
}

export const isTabRoute = (r: Route) => ["home", "nutrition", "workouts", "progress", "coach"].includes(r);
export const parentRoute = (r: Route): Route | null =>
  r.startsWith("settings/") || r === "admin" ? "settings" : r === "settings" || r === "goals" || r === "news" ? "home" : r === "goals/new" ? "goals" : r === "workouts/active" || r === "route" ? "workouts" : null;
