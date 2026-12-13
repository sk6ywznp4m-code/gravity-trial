import { Dumbbell, ShieldCheck, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import { PageHeader, Screen } from "../components/Shell";
import { Badge, Card } from "../components/ui";
import { useProfile } from "../lib/queries";

/** Тренировки — этап 3. Экран показывает, что уже известно из анкеты, без нерабочих кнопок. */
export function WorkoutsScreen() {
  const { t } = useTranslation();
  const { data: p } = useProfile();
  const flags = p?.healthFlags ?? [];
  return (
    <Screen testId="workouts-screen">
      <PageHeader title={t("workouts.title")} />
      <Card className="flex flex-col items-center py-8 text-center">
        <div className="grid size-16 place-items-center rounded-3xl bg-card-2">
          <Dumbbell className="size-7 text-accent" />
        </div>
        <Badge>{t("common.stage", { n: 3 })}</Badge>
        <p className="mt-3 max-w-sm text-[14px] text-ink-2">{t("workouts.lead")}</p>
      </Card>
      {p?.onboardingCompleted && (
        <Card className="mt-3">
          <div className="text-[13px] font-semibold text-ink-2">{t("workouts.yourSetup")}</div>
          <div className="mt-2 flex flex-wrap gap-2 text-[13px]">
            <span className="rounded-full bg-card-2 px-3 py-1">{t("workouts.perWeek", { n: p.trainingDaysPerWeek })}</span>
            {p.sessionMinutes && (
              <span className="rounded-full bg-card-2 px-3 py-1">
                {p.sessionMinutes} {t("common.min")}
              </span>
            )}
            {p.fitnessLevel && <span className="rounded-full bg-card-2 px-3 py-1">{t(`levels.${p.fitnessLevel}`)}</span>}
            {p.equipment?.map((e) => (
              <span key={e} className="rounded-full bg-card-2 px-3 py-1">
                {t(`equipment.${e}`)}
              </span>
            ))}
          </div>
          {flags.length > 0 && (
            <p className="mt-3 flex gap-2 rounded-2xl bg-accent/10 p-3 text-[13px] text-ink-2">
              <ShieldCheck className="size-4 shrink-0 text-accent" />
              {t("workouts.safety", { list: flags.map((f) => t(`health.${f}`)).join(", ") })}
            </p>
          )}
        </Card>
      )}
    </Screen>
  );
}

/** ИИ-тренер — этап 2. */
export function CoachScreen() {
  const { t } = useTranslation();
  return (
    <Screen testId="coach-screen">
      <PageHeader title={t("coach.title")} />
      <Card className="flex flex-col items-center py-8 text-center">
        <div className="grid size-16 place-items-center rounded-3xl bg-accent/15">
          <Sparkles className="size-7 text-accent" />
        </div>
        <Badge>{t("common.stage", { n: 2 })}</Badge>
        <p className="mt-3 max-w-sm text-[14px] text-ink-2">{t("coach.lead")}</p>
      </Card>
      <div className="mt-5 px-1 text-[13px] font-semibold text-ink-3">{t("coach.examples")}</div>
      <div className="mt-2 space-y-2">
        {(["q1", "q2", "q3"] as const).map((q) => (
          <div key={q} className="rounded-2xl rounded-bl-md bg-card px-4 py-3 text-[14px] text-ink-2">
            {t(`coach.${q}`)}
          </div>
        ))}
      </div>
      <p className="mt-4 px-1 text-[12px] text-ink-3">{t("coach.disclaimer")}</p>
    </Screen>
  );
}
