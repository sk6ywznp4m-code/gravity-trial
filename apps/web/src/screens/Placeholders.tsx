import { Dumbbell, ShieldCheck } from "lucide-react";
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
