import { localDateInTz } from "@form/shared";
import { Suspense, lazy, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { BottomNav } from "./components/Shell";
import { Button, CenterSpinner } from "./components/ui";
import { isTabRoute, useHashRoute } from "./lib/router";
import { devAuthAvailable, useSession } from "./lib/session";
import { HomeScreen } from "./screens/Home";
import { Onboarding } from "./screens/onboarding/Onboarding";
import { CoachScreen } from "./screens/Coach";
import { WorkoutsScreen } from "./screens/Placeholders";
import { ProfileEditScreen, SettingsScreen, TargetsScreen } from "./screens/Settings";

// Экраны с графиками (Recharts) грузятся по требованию — главная открывается быстрее.
const NutritionScreen = lazy(() => import("./screens/nutrition/Nutrition").then((m) => ({ default: m.NutritionScreen })));
const ProgressScreen = lazy(() => import("./screens/Progress").then((m) => ({ default: m.ProgressScreen })));

/** «Сегодня» по часовому поясу пользователя, с обновлением после полуночи. */
function useToday(tz: string) {
  const [today, setToday] = useState(() => localDateInTz(new Date(), tz));
  useEffect(() => {
    const id = setInterval(() => setToday(localDateInTz(new Date(), tz)), 60_000);
    setToday(localDateInTz(new Date(), tz));
    return () => clearInterval(id);
  }, [tz]);
  return today;
}

function LoginScreen() {
  const { t } = useTranslation();
  const { devLogin, status, error } = useSession();
  return (
    <div className="pt-safe pb-safe mx-auto flex min-h-full max-w-[560px] flex-col items-center justify-center px-6 text-center">
      <div className="grid size-20 place-items-center rounded-[28px] bg-accent text-[34px] font-black text-accent-ink">F</div>
      <h1 className="mt-6 text-[34px] font-bold tracking-tight">{t("auth.title")}</h1>
      <p className="mt-1 text-[15px] text-ink-2">{t("auth.subtitle")}</p>
      <p className="mt-8 max-w-xs text-[14px] text-ink-3">{t("auth.openInTelegram")}</p>
      {status === "error" && <p className="mt-4 text-[13px] text-danger">{t("auth.failed")}: {error}</p>}
      {devAuthAvailable && (
        <div className="mt-8 w-full max-w-xs">
          <Button block variant="secondary" onClick={() => void devLogin()} data-testid="dev-login">
            {t("auth.devLogin")}
          </Button>
          <p className="mt-2 text-[11px] text-ink-3">{t("auth.devNote")}</p>
        </div>
      )}
    </div>
  );
}

export function App() {
  const { status, me } = useSession();
  const [route, navigate] = useHashRoute();
  const today = useToday(me?.timeZone ?? "Europe/Moscow");

  if (status === "loading") return <CenterSpinner />;
  if (status !== "ready" || !me) return <LoginScreen />;
  if (!me.onboardingCompleted) return <Onboarding mode="create" onFinished={() => navigate("home")} />;

  return (
    <Suspense fallback={<CenterSpinner />}>
      {route === "home" && <HomeScreen navigate={navigate} />}
      {route === "nutrition" && <NutritionScreen today={today} />}
      {route === "workouts" && <WorkoutsScreen />}
      {route === "progress" && <ProgressScreen today={today} />}
      {route === "coach" && <CoachScreen />}
      {route === "settings" && <SettingsScreen navigate={navigate} />}
      {route === "settings/profile" && <ProfileEditScreen navigate={navigate} />}
      {route === "settings/targets" && <TargetsScreen navigate={navigate} />}
      {isTabRoute(route) && <BottomNav route={route} onNavigate={navigate} />}
    </Suspense>
  );
}
