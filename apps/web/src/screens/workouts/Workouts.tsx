import {
  defaultDose,
  EXERCISE_GROUPS,
  exerciseGroup,
  getExercise,
  PROGRAM_DAY_LIMITS,
  WEEKDAYS,
  type ExerciseGroup,
  type ProgramDay,
  type ProgramDayEdit,
  type Weekday,
  type WorkoutProgramDto,
} from "@form/shared";
import { AlertTriangle, ArrowDown, ArrowUp, CalendarDays, ChevronLeft, ChevronRight, Dumbbell, History, MapPin, Pencil, Plus, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ExerciseAnim, ExerciseThumb, TechniqueSheet } from "../../components/ExerciseMedia";
import { useMe } from "../../lib/session";
import { PageHeader, Screen } from "../../components/Shell";
import { Badge, Button, Card, CenterSpinner, Chip, cx, ErrorState, NumberInput, SectionTitle, Sheet, Spinner, useToast } from "../../components/ui";
import { ApiError } from "../../lib/api";
import { exerciseName, formatRest, repsRange } from "../../lib/exercises";
import { fmt, formatDate } from "../../lib/format";
import {
  useAllowedExercises,
  useAlternatives,
  useRegenerateProgram,
  useReplaceExercise,
  useSaveProgramDay,
  useSetSchedule,
  useStartWorkout,
  useWorkoutHistory,
  useWorkoutProgram,
} from "../../lib/queries";
import type { Route } from "../../lib/router";

/** «Сегодня» или «чт, 17 дек.» */
function useWhen() {
  const { t } = useTranslation();
  return (date: string, isToday: boolean) => (isToday ? t("workouts.today") : formatDate(date, { weekday: "short", day: "numeric", month: "short" }));
}

export function WorkoutsScreen({ navigate }: { navigate: (r: Route) => void }) {
  const { t } = useTranslation();
  const { data, isLoading, error, refetch } = useWorkoutProgram();

  if (isLoading) return <CenterSpinner />;
  if (error || !data)
    return (
      <Screen>
        <ErrorState error={error} onRetry={() => void refetch()} />
      </Screen>
    );

  const p = data.program;
  return (
    <Screen testId="workouts-screen">
      <PageHeader title={t("workouts.title")} />
      <Card className="mb-3 flex items-center gap-3 !py-3" onClick={() => navigate("route")} testId="open-route">
        <div className="grid size-11 shrink-0 place-items-center rounded-2xl bg-accent/15">
          <MapPin className="size-5 text-accent" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-semibold">{t("route.open")}</div>
          <div className="text-[12px] text-ink-3">{t("route.openHint")}</div>
        </div>
        <ChevronRight className="size-5 text-ink-3" />
      </Card>
      {!p ? (
        <Card className="flex flex-col items-center py-8 text-center" testId="workouts-no-program">
          <div className="grid size-16 place-items-center rounded-3xl bg-card-2">
            <Dumbbell className="size-7 text-accent" />
          </div>
          <p className="mt-3 max-w-sm text-[14px] text-ink-2">{t(`workouts.noProgram.${data.reason ?? "onboarding_required"}`)}</p>
          <Button variant="secondary" className="mt-4" onClick={() => navigate("settings/profile")}>
            {t("workouts.openProfile")}
          </Button>
        </Card>
      ) : (
        <ProgramView program={p} navigate={navigate} />
      )}
    </Screen>
  );
}

function ProgramView({ program: p, navigate }: { program: WorkoutProgramDto; navigate: (r: Route) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const when = useWhen();
  const start = useStartWorkout();
  const regenerate = useRegenerateProgram();
  const [swap, setSwap] = useState<{ dayKey: string; index: number; exerciseId: string } | null>(null);
  const [technique, setTechnique] = useState<string | null>(null);
  const [editDay, setEditDay] = useState<ProgramDay | null>(null);
  const figure = useMe().exerciseFigure;
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const next = p.next;

  const begin = async () => {
    if (!next) return;
    if (next.inProgressSessionId) return navigate("workouts/active");
    try {
      await start.mutateAsync(next.dayKey);
      navigate("workouts/active");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t("common.error"), "error");
    }
  };

  return (
    <>
      {next && (
        <Card testId="workout-next" className="border border-accent/30">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[12px] font-medium text-ink-3">{t("workouts.next")}</div>
              <div className="mt-1 text-[20px] font-bold leading-tight">{t(`workouts.day.${next.titleKey}`)}</div>
              <div className="mt-1 text-[13px] text-ink-2">
                {when(next.date, next.isToday)} · {t("workouts.exercises", { n: next.exerciseCount })}
              </div>
            </div>
            <Badge tone="accent">{t("workouts.week", { done: p.week.done, planned: p.week.planned })}</Badge>
          </div>
          <Button block className="mt-4" loading={start.isPending} onClick={() => void begin()} data-testid="start-workout">
            {next.inProgressSessionId ? t("workouts.continue") : t("workouts.start")}
          </Button>
        </Card>
      )}

      {p.outdated && (
        <Card className="mt-3" testId="program-outdated">
          <p className="text-[14px] text-ink-2">{t("workouts.outdated")}</p>
          <Button
            variant="secondary"
            className="mt-3"
            loading={regenerate.isPending}
            onClick={() =>
              regenerate.mutate(undefined, {
                onSuccess: () => toast(t("workouts.regenerated")),
                onError: (e) => toast(e instanceof ApiError ? e.message : t("common.error"), "error"),
              })
            }
          >
            <RefreshCw className="size-4" />
            {t("workouts.regenerate")}
          </Button>
        </Card>
      )}

      {p.doctorClearance && (
        <p className="mt-3 flex gap-2 rounded-2xl bg-warn/10 p-3 text-[13px] text-warn" data-testid="doctor-note">
          <AlertTriangle className="size-4 shrink-0" />
          {t("workouts.doctor")}
        </p>
      )}
      {p.maxRpe < 9 && <p className="mt-2 px-1 text-[12px] text-ink-3">{t("workouts.maxRpe", { n: p.maxRpe })}</p>}
      {!p.healthAware && <p className="mt-2 px-1 text-[12px] text-ink-3">{t("workouts.notHealthAware")}</p>}

      <SectionTitle
        action={
          <button onClick={() => setScheduleOpen(true)} className="flex items-center gap-1 text-[14px] font-semibold text-accent" data-testid="edit-schedule">
            <CalendarDays className="size-4" />
            {t("workouts.scheduleEdit")}
          </button>
        }
      >
        {t("workouts.schedule")}
      </SectionTitle>
      <button className="flex w-full flex-wrap gap-2 text-left" onClick={() => setScheduleOpen(true)} data-testid="program-schedule">
        {p.schedule.map((d) => (
          <span key={d} className="rounded-full bg-card px-3.5 py-1.5 text-[13px] font-semibold">
            {t(`days.${d}`)}
          </span>
        ))}
      </button>

      <SectionTitle
        action={p.customized ? <Badge>{t("workouts.customized")}</Badge> : undefined}
      >
        {t("workouts.program")}
      </SectionTitle>
      <div className="space-y-3" data-testid="program-days">
        {p.days.map((day) => (
          <Card key={day.key} testId={`program-day-${day.key}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="text-[16px] font-bold">{t(`workouts.day.${day.titleKey}`)}</div>
              <div className="flex items-center gap-2">
                {next?.dayKey === day.key && <Badge tone="accent">{t("workouts.next")}</Badge>}
                <button
                  className="flex h-8 items-center gap-1 rounded-full bg-card-2 px-3 text-[12px] font-semibold text-ink-2 active:scale-95"
                  onClick={() => setEditDay(day)}
                  data-testid={`edit-day-${day.key}`}
                >
                  <Pencil className="size-3.5" />
                  {t("workouts.edit.open")}
                </button>
              </div>
            </div>
            <ul className="mt-2 divide-y divide-line/60">
              {day.exercises.map((ex, index) => {
                const def = getExercise(ex.exerciseId);
                const time = def?.mode === "time";
                return (
                  <li key={`${ex.exerciseId}-${index}`} className="flex items-center gap-3 py-2.5" data-testid="program-exercise">
                    <ExerciseThumb id={ex.exerciseId} figure={figure} onOpen={() => setTechnique(ex.exerciseId)} />
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-medium leading-snug">{exerciseName(ex.exerciseId)}</div>
                      <div className="num mt-0.5 text-[12px] text-ink-3">
                        {t(time ? "workouts.setsSec" : "workouts.setsReps", { sets: ex.sets, reps: repsRange(ex.repsMin, ex.repsMax) })} ·{" "}
                        {t("workouts.rest", { t: formatRest(ex.restSec) })} · {t("workouts.rpe", { n: ex.rpe })}
                      </div>
                    </div>
                    <button
                      className="flex h-8 shrink-0 items-center gap-1 rounded-full bg-card-2 px-3 text-[12px] font-semibold text-ink-2 active:scale-95"
                      onClick={() => setSwap({ dayKey: day.key, index, exerciseId: ex.exerciseId })}
                      data-testid="swap-exercise"
                    >
                      <RefreshCw className="size-3.5" />
                      {t("workouts.replace")}
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>
        ))}
      </div>
      <p className="mt-2 px-1 text-[12px] text-ink-3">{t("workouts.rpeHint")}</p>

      {p.excluded.length > 0 && (
        <>
          <SectionTitle>{t("workouts.excluded")}</SectionTitle>
          <Card testId="excluded-list">
            <div className="flex items-start gap-2">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-accent" />
              <ul className="space-y-1 text-[13px] text-ink-2">
                {p.excluded.map((e) => (
                  <li key={e.exerciseId}>
                    {exerciseName(e.exerciseId)} <span className="text-ink-3">— {e.reasons.map((r) => t(`workouts.exclusion.${r}`)).join(", ")}</span>
                  </li>
                ))}
              </ul>
            </div>
          </Card>
        </>
      )}

      <HistoryList />

      <SwapSheet target={swap} onClose={() => setSwap(null)} />
      <DayEditor day={editDay} onClose={() => setEditDay(null)} />
      <TechniqueSheet id={technique} onClose={() => setTechnique(null)} />
      <ScheduleSheet open={scheduleOpen} program={p} onClose={() => setScheduleOpen(false)} />
    </>
  );
}

function ScheduleSheet({ open, program, onClose }: { open: boolean; program: WorkoutProgramDto; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const save = useSetSchedule();
  const [days, setDays] = useState<Weekday[]>(program.schedule);
  useEffect(() => {
    if (open) setDays(program.schedule);
  }, [open, program.schedule]);
  const toggle = (d: Weekday) => setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : WEEKDAYS.filter((x) => x === d || cur.includes(x))));
  const from = program.schedule.length;
  const changed = days.length !== from || days.some((d) => !program.schedule.includes(d));
  const onSave = async () => {
    try {
      await save.mutateAsync(days);
      toast(t("workouts.scheduleSaved"));
      onClose();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t("common.error"), "error");
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title={t("workouts.scheduleTitle")} testId="schedule-sheet">
      <p className="text-[14px] leading-snug text-ink-2">{t("workouts.scheduleHint")}</p>
      <div className="mt-4 grid grid-cols-7 gap-1.5">
        {WEEKDAYS.map((d) => {
          const on = days.includes(d);
          return (
            <button
              key={d}
              type="button"
              aria-pressed={on}
              data-testid={`schedule-day-${d}`}
              onClick={() => toggle(d)}
              className={cx(
                "h-12 rounded-2xl border text-[14px] font-semibold transition active:scale-95",
                on ? "border-accent bg-accent text-accent-ink" : "border-line bg-card-2 text-ink-2",
              )}
            >
              {t(`days.${d}`)}
            </button>
          );
        })}
      </div>
      <div className="mt-3 text-[13px] text-ink-3" data-testid="schedule-count">
        {days.length ? t("workouts.scheduleCount", { n: days.length }) : t("workouts.scheduleNone")}
      </div>
      {changed && days.length > 0 && (
        <p className={cx("mt-3 rounded-2xl p-3 text-[13px] leading-snug", days.length !== from ? "bg-warn/10 text-warn" : "bg-card-2 text-ink-2")} data-testid="schedule-note">
          {days.length !== from ? (
            <>
              {t("workouts.scheduleNewProgram", { from, to: days.length })}
              {program.customized && ` ${t("workouts.scheduleResetCustom")}`}
            </>
          ) : (
            t("workouts.scheduleKeep")
          )}
        </p>
      )}
      <Button block className="mt-4" disabled={!changed || days.length === 0} loading={save.isPending} onClick={() => void onSave()} data-testid="schedule-save">
        {t("workouts.scheduleSave")}
      </Button>
    </Sheet>
  );
}

function SwapSheet({ target, onClose }: { target: { dayKey: string; index: number; exerciseId: string } | null; onClose: () => void }) {
  const figure = useMe().exerciseFigure;
  const { t } = useTranslation();
  const toast = useToast();
  const alts = useAlternatives(target?.exerciseId ?? null);
  const replace = useReplaceExercise();
  return (
    <Sheet open={Boolean(target)} onClose={onClose} title={t("workouts.replaceTitle")} testId="swap-sheet">
      {target && (
        <>
          <p className="text-[13px] text-ink-3">
            {exerciseName(target.exerciseId)} → … {t("workouts.replaceHint")}
          </p>
          {alts.isLoading ? (
            <div className="grid place-items-center py-8">
              <Spinner />
            </div>
          ) : !alts.data?.alternatives.length ? (
            <p className="py-6 text-center text-[14px] text-ink-3">{t("workouts.noAlternatives")}</p>
          ) : (
            <div className="mt-3 space-y-2">
              {(() => {
                const src = getExercise(target.exerciseId);
                const same = alts.data.alternatives.filter((id) => getExercise(id)?.pattern === src?.pattern);
                const other = alts.data.alternatives.filter((id) => getExercise(id)?.pattern !== src?.pattern);
                const row = (id: string) => (
                  <button
                    key={id}
                    disabled={replace.isPending}
                    data-testid="alternative"
                    className="flex w-full items-center justify-between gap-3 rounded-2xl bg-card px-4 py-3 text-left text-[15px] active:scale-[0.99] disabled:opacity-50"
                    onClick={() =>
                      replace.mutate(
                        { dayKey: target.dayKey, index: target.index, exerciseId: id },
                        {
                          onSuccess: () => {
                            toast(t("workouts.replaced"));
                            onClose();
                          },
                          onError: (e) => toast(e instanceof ApiError ? e.message : t("common.error"), "error"),
                        },
                      )
                    }
                  >
                    <ExerciseAnim id={id} figure={figure} className="h-11 w-14 shrink-0 rounded-lg" />
                    <span className="min-w-0 flex-1">{exerciseName(id)}</span>
                    <ChevronRight className="size-4 shrink-0 text-ink-3" />
                  </button>
                );
                return (
                  <>
                    {same.length > 0 && <div className="px-1 pt-1 text-[12px] font-semibold uppercase tracking-wide text-ink-3">{t("workouts.swapSame")}</div>}
                    {same.map(row)}
                    {other.length > 0 && (
                      <div className="px-1 pt-3 text-[12px] font-semibold uppercase tracking-wide text-ink-3" data-testid="swap-group-title">
                        {t("workouts.swapGroup", { group: src ? t(`workouts.groups.${exerciseGroup(src)}`) : "" })}
                      </div>
                    )}
                    {other.map(row)}
                  </>
                );
              })()}
            </div>
          )}
        </>
      )}
    </Sheet>
  );
}

function HistoryList() {
  const { t } = useTranslation();
  const { data } = useWorkoutHistory();
  return (
    <>
      <SectionTitle>{t("workouts.history")}</SectionTitle>
      {!data?.items.length ? (
        <Card className="flex items-center gap-3 text-[14px] text-ink-3">
          <History className="size-5 shrink-0" />
          {t("workouts.historyEmpty")}
        </Card>
      ) : (
        <Card className="!py-1" testId="workout-history">
          {data.items.map((w) => (
            <div key={w.id} className="flex items-center justify-between gap-3 border-b border-line/60 py-3 last:border-0">
              <div className="min-w-0">
                <div className="text-[14px] font-semibold">{w.titleKey ? t(`workouts.day.${w.titleKey}`) : t("workouts.active")}</div>
                <div className="text-[12px] text-ink-3">
                  {formatDate(w.localDate, { weekday: "short", day: "numeric", month: "short" })} ·{" "}
                  {t("workouts.historyItem", { min: w.durationMin ?? "—", sets: w.setsDone })}
                </div>
              </div>
              {w.volumeKg ? <span className="num shrink-0 text-[13px] text-ink-2">{t("workouts.volume", { v: fmt(w.volumeKg) })}</span> : null}
            </div>
          ))}
        </Card>
      )}
    </>
  );
}

type Draft = { exerciseId: string; sets: number | null; repsMin: number | null; repsMax: number | null; restSec: number | null };
const complete = (x: Draft): x is ProgramDayEdit => x.sets != null && x.repsMin != null && x.repsMax != null && x.restSec != null;

const toEdit = (d: ProgramDay): ProgramDayEdit[] => d.exercises.map(({ exerciseId, sets, repsMin, repsMax, restSec }) => ({ exerciseId, sets, repsMin, repsMax, restSec }));

/** Своя программа: упражнения дня, порядок, подходы, повторы (секунды) и отдых. Правила здоровья проверяет сервер. */
function DayEditor({ day, onClose }: { day: ProgramDay | null; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const figure = useMe().exerciseFigure;
  const save = useSaveProgramDay();
  const [items, setItems] = useState<Draft[]>([]);
  const [picking, setPicking] = useState(false);
  const [group, setGroup] = useState<ExerciseGroup>("legs");
  const allowed = useAllowedExercises(Boolean(day));
  useEffect(() => {
    if (day) {
      setItems(toEdit(day));
      setPicking(false);
    }
  }, [day]);
  const patch = (i: number, p: Partial<Draft>) => setItems((cur) => cur.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const move = (i: number, d: -1 | 1) =>
    setItems((cur) => {
      const next = [...cur];
      const [x] = next.splice(i, 1);
      next.splice(i + d, 0, x!);
      return next;
    });
  const changed = day ? JSON.stringify(items) !== JSON.stringify(toEdit(day)) : false;
  const onSave = async () => {
    if (!day) return;
    if (!items.every(complete)) return toast(t("workouts.edit.fillAll"), "error");
    try {
      await save.mutateAsync({ dayKey: day.key, input: { exercises: items.filter(complete).map((x) => ({ ...x, sets: Math.round(x.sets), repsMin: Math.round(x.repsMin), repsMax: Math.round(x.repsMax), restSec: Math.round(x.restSec) })) } });
      toast(t("workouts.edit.saved"));
      onClose();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t("common.error"), "error");
    }
  };
  const candidates = (allowed.data?.items ?? []).filter((id) => {
    const def = getExercise(id);
    return def && exerciseGroup(def) === group && !items.some((x) => x.exerciseId === id);
  });

  return (
    <Sheet open={Boolean(day)} onClose={onClose} title={day ? t(`workouts.day.${day.titleKey}`) : ""} testId="day-editor">
      {picking ? (
        <div data-testid="exercise-picker">
          <button className="mb-3 flex items-center gap-1 text-[14px] font-semibold text-accent" onClick={() => setPicking(false)}>
            <ChevronLeft className="size-4" />
            {t("workouts.edit.backToDay")}
          </button>
          <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-2">
            {EXERCISE_GROUPS.map((g) => (
              <Chip key={g} active={group === g} onClick={() => setGroup(g)} testId={`pick-group-${g}`}>
                {t(`workouts.groups.${g}`)}
              </Chip>
            ))}
          </div>
          {allowed.isLoading ? (
            <div className="grid place-items-center py-8">
              <Spinner />
            </div>
          ) : !candidates.length ? (
            <p className="py-6 text-center text-[14px] text-ink-3">{t("workouts.edit.noneInGroup")}</p>
          ) : (
            <div className="mt-1 space-y-2">
              {candidates.map((id) => (
                <button
                  key={id}
                  data-testid="pick-exercise"
                  className="flex w-full items-center gap-3 rounded-2xl bg-card px-4 py-3 text-left text-[15px] active:scale-[0.99]"
                  onClick={() => {
                    setItems((cur) => [...cur, defaultDose(getExercise(id)!)]);
                    setPicking(false);
                  }}
                >
                  <ExerciseAnim id={id} figure={figure} className="h-11 w-14 shrink-0 rounded-lg" />
                  <span className="min-w-0 flex-1">{exerciseName(id)}</span>
                  <Plus className="size-4 shrink-0 text-accent" />
                </button>
              ))}
            </div>
          )}
          <p className="mt-3 text-[12px] text-ink-3">{t("workouts.edit.safetyNote")}</p>
        </div>
      ) : (
        <>
          <ul className="space-y-2">
            {items.map((x, i) => {
              const def = getExercise(x.exerciseId);
              const time = def?.mode === "time";
              return (
                <li key={x.exerciseId} className="rounded-2xl bg-card p-3" data-testid="edit-exercise">
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 text-[14px] font-semibold leading-snug">{exerciseName(x.exerciseId)}</span>
                    <button className="grid size-8 place-items-center rounded-full bg-card-2 disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label="up" data-testid="edit-up">
                      <ArrowUp className="size-4" />
                    </button>
                    <button className="grid size-8 place-items-center rounded-full bg-card-2 disabled:opacity-30" disabled={i === items.length - 1} onClick={() => move(i, 1)} aria-label="down" data-testid="edit-down">
                      <ArrowDown className="size-4" />
                    </button>
                    <button
                      className="grid size-8 place-items-center rounded-full bg-danger/15 text-danger disabled:opacity-30"
                      disabled={items.length <= PROGRAM_DAY_LIMITS.minExercises}
                      onClick={() => setItems((cur) => cur.filter((_, j) => j !== i))}
                      aria-label={t("workouts.edit.remove")}
                      data-testid="edit-remove"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                  <div className="mt-2 grid grid-cols-4 gap-2 text-[11px] text-ink-3">
                    <div>
                      {t("workouts.edit.sets")}
                      <NumberInput value={x.sets} onChange={(v) => patch(i, { sets: v })} min={1} max={10} testId="edit-sets" />
                    </div>
                    <div>
                      {t(time ? "workouts.edit.secFrom" : "workouts.edit.repsFrom")}
                      <NumberInput value={x.repsMin} onChange={(v) => patch(i, { repsMin: v })} min={1} max={600} testId="edit-reps-min" />
                    </div>
                    <div>
                      {t("workouts.edit.to")}
                      <NumberInput value={x.repsMax} onChange={(v) => patch(i, { repsMax: v })} min={1} max={600} testId="edit-reps-max" />
                    </div>
                    <div>
                      {t("workouts.edit.restSec")}
                      <NumberInput value={x.restSec} onChange={(v) => patch(i, { restSec: v })} min={15} max={600} step={15} testId="edit-rest" />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          <button
            className="mt-3 flex items-center gap-1 text-[14px] font-semibold text-accent disabled:opacity-40"
            disabled={items.length >= PROGRAM_DAY_LIMITS.maxExercises}
            onClick={() => {
              const first = getExercise(items[0]?.exerciseId ?? "");
              if (first) setGroup(exerciseGroup(first));
              setPicking(true);
            }}
            data-testid="edit-add"
          >
            <Plus className="size-4" />
            {t("workouts.edit.add")}
          </button>
          <p className="mt-3 text-[12px] text-ink-3">{t("workouts.edit.hint")}</p>
          <Button block className="mt-4" disabled={!changed} loading={save.isPending} onClick={() => void onSave()} data-testid="edit-save">
            {t("workouts.edit.save")}
          </Button>
        </>
      )}
    </Sheet>
  );
}
