import { localDateInTz } from "@form/shared";
import { Suspense, lazy, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { IntroHost } from "./components/Intro";
import { BottomNav } from "./components/Shell";
import { Splash } from "./components/Splash";
import { Button, CenterSpinner, Spinner } from "./components/ui";
import { useUsageTracking } from "./lib/analytics";
import { isTabRoute, useHashRoute } from "./lib/router";
import { devAuthAvailable, useSession } from "./lib/session";
import { HomeScreen } from "./screens/Home";
import { Onboarding } from "./screens/onboarding/Onboarding";
import { CoachScreen } from "./screens/Coach";
import { ActiveWorkoutScreen } from "./screens/workouts/ActiveWorkout";
import { WorkoutsScreen } from "./screens/workouts/Workouts";
import { ProfileEditScreen, SettingsScreen, TargetsScreen } from "./screens/Settings";
import { RemindersScreen } from "./screens/Reminders";
import { GoalsScreen } from "./screens/goals/Goals";
import { GoalNewScreen } from "./screens/goals/GoalNew";
import { NewsScreen } from "./screens/News";
import { RouteScreen } from "./screens/Route";

// Экраны с графиками (Recharts) грузятся по требованию — главная открывается быстрее.
const NutritionScreen = lazy(() => import("./screens/nutrition/Nutrition").then((m) => ({ default: m.NutritionScreen })));
const AdminScreen = lazy(() => import("./screens/Admin").then((m) => ({ default: m.AdminScreen })));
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
    <Splash testId="login-screen">
      {/* Название и слоган уже есть на постере; заголовок оставлен для экранных дикторов */}
      <h1 className="sr-only">{t("auth.title")}</h1>
      <p className="text-[15px] font-semibold">{t("auth.subtitle")}</p>
      <p className="mt-2 max-w-xs text-[14px] text-white/70">{t("auth.openInTelegram")}</p>
      {status === "error" && <p className="mt-3 text-[13px] text-danger">{t("auth.failed")}: {error}</p>}
      {devAuthAvailable && (
        <div className="mt-6 w-full max-w-xs">
          <Button block variant="secondary" onClick={() => void devLogin()} data-testid="dev-login">
            {t("auth.devLogin")}
          </Button>
          <p className="mt-2 text-[11px] text-white/50">{t("auth.devNote")}</p>
        </div>
      )}
    </Splash>
  );
}

export function App() {
  const { status, me } = useSession();
  const [route, navigate] = useHashRoute();
  const today = useToday(me?.timeZone ?? "Europe/Moscow");
  useUsageTracking(route, status === "ready" && Boolean(me?.onboardingCompleted) && (me?.preferences.analyticsEnabled ?? true));

  if (status === "loading")
    return (
      <Splash testId="splash">
        <Spinner className="size-7 text-accent" />
      </Splash>
    );
  if (status !== "ready" || !me) return <LoginScreen />;
  if (!me.onboardingCompleted) return <Onboarding mode="create" onFinished={() => navigate("home")} />;

  return (
    <Suspense fallback={<CenterSpinner />}>
      {route === "home" && <HomeScreen navigate={navigate} />}
      {route === "nutrition" && <NutritionScreen today={today} />}
      {route === "workouts" && <WorkoutsScreen navigate={navigate} />}
      {route === "workouts/active" && <ActiveWorkoutScreen navigate={navigate} />}
      {route === "progress" && <ProgressScreen today={today} />}
      {route === "coach" && <CoachScreen />}
      {route === "settings" && <SettingsScreen navigate={navigate} />}
      {route === "settings/profile" && <ProfileEditScreen navigate={navigate} />}
      {route === "settings/targets" && <TargetsScreen navigate={navigate} />}
      {route === "settings/reminders" && <RemindersScreen navigate={navigate} />}
      {route === "goals" && <GoalsScreen navigate={navigate} />}
      {route === "goals/new" && <GoalNewScreen navigate={navigate} />}
      {route === "news" && <NewsScreen />}
      {route === "route" && <RouteScreen />}
      {route === "admin" && (me.isAdmin ? <AdminScreen /> : <HomeScreen navigate={navigate} />)}
      {isTabRoute(route) && <BottomNav route={route} onNavigate={navigate} />}
      {route === "home" && <IntroHost />}
    </Suspense>
  );
}
