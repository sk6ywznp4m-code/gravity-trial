import type { MetricCard } from "@form/shared";
import { Bell, ChevronRight, Dumbbell, Flame, Settings, Plus, Target } from "lucide-react";
import { motion } from "motion/react";
import { useTranslation } from "react-i18next";
import { Journey } from "../components/Journey";
import { CalorieRing, MacroBar } from "../components/nutrition-viz";
import { PageHeader, Screen } from "../components/Shell";
import { Badge, Card, CenterSpinner, ErrorState, IconButton, SectionTitle, cx } from "../components/ui";
import { fmt, formatDate, greetingKey, longToday, signed } from "../lib/format";
import { useGoals, useHome } from "../lib/queries";
import { GoalBar, RewardList } from "./goals/Goals";
import type { Route } from "../lib/router";
import { useMe } from "../lib/session";

/** Карточка цели на главной: долгосрочная цель (прогресс и план) и цели на сегодня/неделю. */
function GoalCard({ navigate }: { navigate: (r: Route) => void }) {
  const { t } = useTranslation();
  const { data } = useGoals();
  if (!data) return null;
  const g = data.active;
  const daily = data.shortTerm.daily;
  const weekly = data.shortTerm.weekly;
  const done = (l: { done: boolean }[]) => l.filter((x) => x.done).length;
  return (
    <>
      {data.rewards.length > 0 && (
        <div className="mt-3">
          <RewardList rewards={data.rewards} />
        </div>
      )}
      <Card className="mt-3" onClick={() => navigate("goals")} testId="home-goal">
        <div className="flex items-center gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-2xl bg-accent/15 text-accent">
            <Target className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-bold leading-tight">{g ? t(`goalPlan.horizonLong.${g.horizon}`) : t("goalPlan.homeTitle")}</div>
            <div className="text-[12px] text-ink-3">
              {g ? `${t("goalPlan.daysLeft", { n: g.daysLeft })} · ${t(`goalPlan.pace.${g.pace}`)}` : t("goalPlan.homeCta")}
            </div>
          </div>
          {g ? <div className="num text-[20px] font-bold">{Math.round(g.progress.overall * 100)}%</div> : <ChevronRight className="size-5 text-ink-3" />}
        </div>
        {g ? (
          <GoalBar progress={g.progress.overall} planned={g.plannedProgress} className="mt-3" />
        ) : (
          <p className="mt-2 text-[13px] leading-snug text-ink-2">{t("goalPlan.homeEmpty")}</p>
        )}
        {(daily.length > 0 || weekly.length > 0) && (
          <div className="mt-3 flex gap-2 text-[12px]" data-testid="home-short-goals">
            {daily.length > 0 && (
              <span className="num rounded-full bg-card-2 px-3 py-1 text-ink-2">
                {t("goalPlan.today")}: <b className="text-ink">{done(daily)}/{daily.length}</b>
              </span>
            )}
            {weekly.length > 0 && (
              <span className="num rounded-full bg-card-2 px-3 py-1 text-ink-2">
                {t("goalPlan.thisWeek")}: <b className="text-ink">{done(weekly)}/{weekly.length}</b>
              </span>
            )}
          </div>
        )}
      </Card>
    </>
  );
}

function Metric({
  label,
  card,
  unit,
  digits = 1,
  testId,
}: {
  label: string;
  card: MetricCard;
  unit: string;
  digits?: number;
  testId?: string;
}) {
  const { t } = useTranslation();
  // Для веса/талии/жира снижение — не «хорошо» и не «плохо» само по себе; цвет нейтральный.
  return (
    <Card className="min-h-[112px]" testId={testId}>
      <div className="flex items-start justify-between gap-1">
        <span className="text-[12px] font-medium text-ink-3">{label}</span>
        {card.isCalculated && <Badge>{t("common.calculated")}</Badge>}
      </div>
      {card.value == null ? (
        <div className="mt-3 text-[15px] text-ink-3">{t("home.noData")}</div>
      ) : (
        <>
          <div className="num mt-2 text-[26px] font-bold leading-none">
            {fmt(card.value, digits)}
            <span className="ml-1 text-[13px] font-medium text-ink-3">{unit}</span>
          </div>
          <div className="mt-2 flex items-center gap-1.5 text-[11px] text-ink-3">
            {card.change != null && <span className="num font-semibold text-ink-2">{signed(card.change, digits)}</span>}
            <span className="truncate">
              {card.date ? formatDate(card.date) : ""} · {card.source ? t(`sources.${card.source}`) : ""}
            </span>
          </div>
        </>
      )}
    </Card>
  );
}

export function HomeScreen({ navigate }: { navigate: (r: Route) => void }) {
  const { t } = useTranslation();
  const me = useMe();
  const { data, isLoading, error, refetch } = useHome();

  if (isLoading) return <CenterSpinner />;
  if (error || !data)
    return (
      <Screen>
        <ErrorState error={error} onRetry={() => void refetch()} />
      </Screen>
    );

  const target = data.nutrition.target;
  const eaten = data.nutrition.eaten;

  return (
    <Screen testId="home-screen">
      <PageHeader
        subtitle={longToday(data.today)}
        title={
          <span data-testid="greeting">
            {t(`home.greeting.${greetingKey()}`)}
            {data.greetingName ? `, ${data.greetingName.split(" ")[0]}` : ""}
          </span>
        }
        right={
          <>
            <IconButton label="notifications" className="relative">
              <Bell className="size-[18px]" />
              {data.unreadNotifications > 0 && <span className="absolute right-2 top-2 size-2 rounded-full bg-accent" />}
            </IconButton>
            <IconButton label={t("settings.title")} onClick={() => navigate("settings")} data-testid="open-settings">
              <Settings className="size-[18px]" />
            </IconButton>
          </>
        }
      />

      <div className="grid grid-cols-[auto_1fr] gap-3">
        <Card className="flex items-center gap-3 !py-3" testId="streak">
          <motion.div animate={me.preferences.animationsEnabled ? { scale: [1, 1.12, 1] } : undefined} transition={{ duration: 1.6, repeat: Infinity }}>
            <Flame className="size-6 text-accent" />
          </motion.div>
          <div>
            <div className="num text-[20px] font-bold leading-none">{data.streakDays}</div>
            <div className="text-[11px] text-ink-3">{t("home.streakTitle")}</div>
          </div>
        </Card>
        <Card className="!py-3">
          <div className="text-[11px] text-ink-3">{data.goal ? t(`goals.${data.goal}`) : ""}</div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-card-2">
            <motion.div className="h-full rounded-full bg-accent" initial={{ width: 0 }} animate={{ width: `${data.journey.progress * 100}%` }} />
          </div>
          <div className="num mt-1 text-[11px] text-ink-3">
            XP {data.journey.levelXp}/{data.journey.nextLevelXp}
          </div>
        </Card>
      </div>

      <Card className="mt-3">
        <Journey level={data.journey.level} progress={data.journey.progress} animated={me.preferences.animationsEnabled} />
      </Card>

      <GoalCard navigate={navigate} />

      <SectionTitle
        action={
          <button onClick={() => navigate("nutrition")} className="flex items-center gap-1 text-[14px] font-semibold text-accent" data-testid="home-add-food">
            <Plus className="size-4" />
            {t("nutrition.add")}
          </button>
        }
      >
        {t("home.caloriesTitle")}
      </SectionTitle>
      <Card onClick={() => navigate("nutrition")} testId="home-calories">
        {target ? (
          <div className="flex flex-col items-center">
            <CalorieRing eaten={eaten.kcal} target={target.kcal} />
            <div className="mt-5 flex w-full gap-4">
              <MacroBar testId="macro-protein" label={t("macros.protein")} eaten={eaten.proteinG} target={target.proteinG} color="var(--c-protein)" />
              <MacroBar label={t("macros.fat")} eaten={eaten.fatG} target={target.fatG} color="var(--c-fat)" />
              <MacroBar label={t("macros.carbs")} eaten={eaten.carbsG} target={target.carbsG} color="var(--c-carbs)" />
            </div>
            {target.requiresMedicalReview && <p className="mt-4 w-full rounded-2xl bg-warn/10 p-3 text-[12px] text-warn">{t("home.medicalReview")}</p>}
          </div>
        ) : (
          <p className="text-ink-3">{t("home.noData")}</p>
        )}
      </Card>

      <SectionTitle>{t("home.nextWorkout")}</SectionTitle>
      <Card onClick={() => navigate(data.nextWorkout?.inProgressSessionId ? "workouts/active" : "workouts")} testId="home-workout">
        <div className="flex items-center gap-4">
          <div className={cx("grid size-12 shrink-0 place-items-center rounded-2xl", data.nextWorkout ? "bg-accent/15" : "bg-card-2")}>
            <Dumbbell className={cx("size-5", data.nextWorkout ? "text-accent" : "text-ink-2")} />
          </div>
          <div className="min-w-0 flex-1">
            {data.nextWorkout ? (
              <>
                <div className="text-[16px] font-bold leading-tight">{t(`workouts.day.${data.nextWorkout.titleKey}`)}</div>
                <div className="mt-1 text-[13px] text-ink-2">
                  {data.nextWorkout.inProgressSessionId
                    ? t("workouts.continue")
                    : `${data.nextWorkout.isToday ? t("workouts.today") : formatDate(data.nextWorkout.date, { weekday: "short", day: "numeric", month: "short" })} · ${t("workouts.exercises", { n: data.nextWorkout.exerciseCount })}`}
                </div>
              </>
            ) : (
              <p className="text-[14px] text-ink-2">{t("home.noWorkout")}</p>
            )}
          </div>
          {data.workoutWeek && data.workoutWeek.planned > 0 && (
            <div className="shrink-0 text-right" data-testid="home-workout-week">
              <div className="num text-[18px] font-bold leading-none">
                {data.workoutWeek.done}
                <span className="text-[13px] text-ink-3">/{data.workoutWeek.planned}</span>
              </div>
              <div className="mt-1 text-[11px] text-ink-3">{t("home.thisWeek")}</div>
            </div>
          )}
        </div>
      </Card>

      <SectionTitle
        action={
          <button onClick={() => navigate("progress")} className="text-[14px] font-semibold text-accent">
            {t("home.addMeasurement")}
          </button>
        }
      >
        {t("home.metricsTitle")}
      </SectionTitle>
      <div className="grid grid-cols-2 gap-3">
        <Metric testId="metric-weight" label={t("home.weight")} card={data.metrics.weight} unit={t("common.kg")} />
        <Metric label={t("home.waist")} card={data.metrics.waist} unit={t("common.cm")} />
        <Metric label={t("home.bodyFat")} card={data.metrics.bodyFat} unit="%" />
        <Metric testId="metric-fatmass" label={t("home.fatMass")} card={data.metrics.fatMass} unit={t("common.kg")} />
        <Metric label={t("home.leanMass")} card={data.metrics.leanMass} unit={t("common.kg")} />
        <Card className="min-h-[112px]">
          <span className="text-[12px] font-medium text-ink-3">{t("home.dailyKcal")}</span>
          <div className="num mt-2 text-[26px] font-bold leading-none">
            {fmt(target?.kcal)}
            <span className="ml-1 text-[13px] font-medium text-ink-3">{t("common.kcal")}</span>
          </div>
          <div className="mt-2 text-[11px] text-ink-3">
            {target?.isManual ? t("settings.targetsManual") : t("settings.targetsAuto")} · {t("home.workouts")}: {data.metrics.workoutsCompleted}
          </div>
        </Card>
      </div>
      {data.metrics.weight7dAvg != null && <p className="mt-3 px-1 text-[12px] text-ink-3">{t("home.avg7", { v: fmt(data.metrics.weight7dAvg, 1) })}</p>}
    </Screen>
  );
}
