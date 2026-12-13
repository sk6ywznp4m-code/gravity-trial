import { remindersInQuietHours, WEEKDAYS, type ReminderSettings, type ReminderType, type Weekday } from "@form/shared";
import { Bell, ChevronLeft, Dumbbell, Moon, Scale, Sun, Utensils } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { PageHeader, Screen } from "../components/Shell";
import { Button, Card, CenterSpinner, cx, ErrorState, IconButton, Label, Toggle, useToast } from "../components/ui";
import { api, ApiError } from "../lib/api";
import { keys, useReminderSettings, useSaveReminderSettings, useWorkoutProgram } from "../lib/queries";
import type { Route } from "../lib/router";
import { useSession } from "../lib/session";
import { bindBackButton, systemTimeZone } from "../lib/telegram";

function TimeField({ value, onChange, testId, label }: { value: string; onChange: (v: string) => void; testId: string; label: string }) {
  return (
    <label className="flex items-center justify-between gap-3 py-2">
      <span className="text-[14px] text-ink-2">{label}</span>
      <input
        type="time"
        required
        data-testid={testId}
        value={value}
        onChange={(e) => e.target.value && onChange(e.target.value)}
        className="num h-10 rounded-xl border border-line bg-card-2 px-3 text-[15px] text-ink outline-none focus:border-accent"
      />
    </label>
  );
}

function ReminderCard({
  icon,
  title,
  hint,
  enabled,
  onToggle,
  testId,
  children,
}: {
  icon: ReactNode;
  title: string;
  hint: string;
  enabled: boolean;
  onToggle: (v: boolean) => void;
  testId: string;
  children?: ReactNode;
}) {
  return (
    <Card className="mb-3 !py-2" testId={`${testId}-card`}>
      <Toggle
        testId={`${testId}-toggle`}
        checked={enabled}
        onChange={onToggle}
        label={
          <span className="flex items-center gap-2.5">
            <span className="text-accent">{icon}</span>
            {title}
          </span>
        }
      />
      <p className="-mt-1 pb-2 text-[13px] leading-snug text-ink-3">{hint}</p>
      {enabled && children}
    </Card>
  );
}

const TYPE_TITLE: Record<ReminderType, string> = {
  motivation: "reminders.motivation",
  workout: "reminders.workout",
  nutrition: "reminders.nutrition",
  weigh_in: "reminders.weighIn",
};

export function RemindersScreen({ navigate }: { navigate: (r: Route) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const qc = useQueryClient();
  const { refreshMe } = useSession();
  const q = useReminderSettings();
  const save = useSaveReminderSettings();
  const program = useWorkoutProgram().data?.program;
  const [draft, setDraft] = useState<ReminderSettings | null>(null);
  const [tzBusy, setTzBusy] = useState(false);

  useEffect(() => bindBackButton(() => navigate("settings")), [navigate]);
  useEffect(() => {
    if (q.data && !draft) {
      const { botConnected: _b, timeZone: _tz, isDefault: _d, ...s } = q.data;
      setDraft(s);
    }
  }, [q.data, draft]);

  if (q.error) return <Screen><ErrorState error={q.error} onRetry={() => void q.refetch()} /></Screen>;
  if (!q.data || !draft) return <CenterSpinner />;

  const set = <K extends keyof ReminderSettings>(k: K, v: ReminderSettings[K]) => setDraft({ ...draft, [k]: v });
  const deviceTz = systemTimeZone();
  const quietList = draft.enabled ? remindersInQuietHours(draft) : [];
  const trainingDays = program?.schedule.map((d) => t(`days.${d}`)).join(", ");

  const onSave = async () => {
    try {
      await save.mutateAsync(draft);
      toast(t("reminders.saved"));
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t("common.error"), "error");
    }
  };

  const switchTz = async () => {
    setTzBusy(true);
    try {
      await api("/profile", { method: "PATCH", body: { timeZone: deviceTz } });
      await refreshMe();
      await qc.invalidateQueries({ queryKey: keys.reminders });
      toast(t("reminders.tzUpdated"));
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t("common.error"), "error");
    } finally {
      setTzBusy(false);
    }
  };

  return (
    <Screen testId="reminders-screen" className="!pb-12">
      <div className="mb-2">
        <IconButton label={t("common.back")} onClick={() => navigate("settings")} className="size-9">
          <ChevronLeft className="size-5" />
        </IconButton>
      </div>
      <PageHeader title={t("reminders.title")} />
      <p className="-mt-2 mb-4 px-1 text-[14px] leading-snug text-ink-3">{t("reminders.lead")}</p>

      {!q.data.botConnected && (
        <Card className="mb-3 border-warn/40 !bg-warn/10" testId="reminders-bot-warning">
          <p className="text-[14px] leading-snug text-ink">{t("reminders.botNotConnected")}</p>
        </Card>
      )}

      <Card className="mb-4 !py-1">
        <Toggle
          testId="reminders-master"
          checked={draft.enabled}
          onChange={(v) => set("enabled", v)}
          label={
            <span className="flex items-center gap-2.5">
              <Bell className="size-5 text-accent" />
              {t("reminders.master")}
            </span>
          }
        />
      </Card>

      {draft.enabled && (
        <>
          <ReminderCard
            testId="rem-motivation"
            icon={<Sun className="size-5" />}
            title={t("reminders.motivation")}
            hint={t("reminders.motivationHint")}
            enabled={draft.motivationEnabled}
            onToggle={(v) => set("motivationEnabled", v)}
          >
            <TimeField testId="rem-motivation-time" label={t("reminders.time")} value={draft.motivationTime} onChange={(v) => set("motivationTime", v)} />
          </ReminderCard>

          <ReminderCard
            testId="rem-workout"
            icon={<Dumbbell className="size-5" />}
            title={t("reminders.workout")}
            hint={trainingDays ? t("reminders.workoutHint", { days: trainingDays }) : t("reminders.workoutHintNoProgram")}
            enabled={draft.workoutEnabled}
            onToggle={(v) => set("workoutEnabled", v)}
          >
            <TimeField testId="rem-workout-time" label={t("reminders.time")} value={draft.workoutTime} onChange={(v) => set("workoutTime", v)} />
          </ReminderCard>

          <ReminderCard
            testId="rem-nutrition"
            icon={<Utensils className="size-5" />}
            title={t("reminders.nutrition")}
            hint={t("reminders.nutritionHint")}
            enabled={draft.nutritionEnabled}
            onToggle={(v) => set("nutritionEnabled", v)}
          >
            <TimeField testId="rem-nutrition-time" label={t("reminders.time")} value={draft.nutritionTime} onChange={(v) => set("nutritionTime", v)} />
          </ReminderCard>

          <ReminderCard
            testId="rem-weigh"
            icon={<Scale className="size-5" />}
            title={t("reminders.weighIn")}
            hint={t("reminders.weighInHint")}
            enabled={draft.weighInEnabled}
            onToggle={(v) => set("weighInEnabled", v)}
          >
            <div className="py-2">
              <Label>{t("reminders.weighInDay")}</Label>
              <div className="grid grid-cols-7 gap-1">
                {WEEKDAYS.map((d: Weekday) => (
                  <button
                    key={d}
                    type="button"
                    data-testid={`rem-weigh-day-${d}`}
                    aria-pressed={draft.weighInDay === d}
                    onClick={() => set("weighInDay", d)}
                    className={cx(
                      "h-10 rounded-xl border text-[13px] font-medium transition active:scale-95",
                      draft.weighInDay === d ? "border-accent bg-accent text-accent-ink" : "border-line bg-card-2 text-ink-2",
                    )}
                  >
                    {t(`days.${d}`)}
                  </button>
                ))}
              </div>
            </div>
            <TimeField testId="rem-weigh-time" label={t("reminders.time")} value={draft.weighInTime} onChange={(v) => set("weighInTime", v)} />
          </ReminderCard>

          <Card className="mb-3 !py-2">
            <div className="flex items-center gap-2.5 py-2 text-[15px]">
              <Moon className="size-5 text-accent" />
              {t("reminders.quiet")}
            </div>
            <p className="-mt-1 pb-1 text-[13px] text-ink-3">{t("reminders.quietHint")}</p>
            <TimeField testId="rem-quiet-start" label={t("reminders.from")} value={draft.quietStart} onChange={(v) => set("quietStart", v)} />
            <TimeField testId="rem-quiet-end" label={t("reminders.to")} value={draft.quietEnd} onChange={(v) => set("quietEnd", v)} />
            {quietList.length > 0 && (
              <p className="pb-2 text-[13px] leading-snug text-warn" data-testid="rem-quiet-warning">
                {t("reminders.inQuiet", { list: quietList.map((r) => t(TYPE_TITLE[r])).join(", ") })}
              </p>
            )}
          </Card>
        </>
      )}

      <div className="mb-4 px-1 text-[13px] text-ink-3">
        <div data-testid="rem-timezone">{t("reminders.timeZone", { tz: q.data.timeZone })}</div>
        {deviceTz !== q.data.timeZone && (
          <button type="button" className="mt-1 font-medium text-accent" disabled={tzBusy} onClick={() => void switchTz()} data-testid="rem-use-device-tz">
            {t("reminders.useDeviceTz", { tz: deviceTz })}
          </button>
        )}
      </div>

      <Button data-testid="rem-save" block loading={save.isPending} onClick={() => void onSave()}>
        {t("reminders.save")}
      </Button>
    </Screen>
  );
}
