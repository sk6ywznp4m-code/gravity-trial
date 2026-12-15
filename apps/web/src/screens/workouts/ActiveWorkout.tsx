import {
  getExercise,
  REST_TIMER_OPTIONS,
  restFor,
  warmupMinutes,
  warmupSets,
  type MeDto,
  type WarmupStep,
  type WorkoutExerciseDto,
  type WorkoutSessionDto,
  type WorkoutSetDto,
} from "@form/shared";
import { Check, ChevronDown, ChevronLeft, Copy, Flame, Minus, Plus, Timer, Trash2, Trophy, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ExerciseThumb, TechniqueSheet } from "../../components/ExerciseMedia";
import { PageHeader, Screen } from "../../components/Shell";
import { useMe, useSession } from "../../lib/session";
import { api } from "../../lib/api";
import { playBell, unlockAudio } from "../../lib/sound";
import { Badge, Button, Card, CenterSpinner, Chip, ErrorState, IconButton, NumberInput, SectionTitle, Sheet, cx, useToast } from "../../components/ui";
import { ApiError } from "../../lib/api";
import { exerciseCues, exerciseName, formatRest, repsRange } from "../../lib/exercises";
import { fmt, formatDate } from "../../lib/format";
import { useAddSet, useCurrentWorkout, useDeleteSet, useDiscardWorkout, useFinishWorkout, useUpdateSet } from "../../lib/queries";
import type { Route } from "../../lib/router";
import { bindBackButton, haptic } from "../../lib/telegram";

const errText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

/** Секундомер с начала тренировки (по времени сервера). */
function useElapsed(startedAt: string | undefined) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  if (!startedAt) return "0:00";
  const sec = Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000));
  const h = Math.floor(sec / 3600);
  const rest = formatRest(sec % 3600);
  return h ? `${h}:${rest.padStart(5, "0")}` : rest;
}

/**
 * Таймер отдыха: обратный отсчёт после отмеченного подхода, в конце — звонок и вибрация.
 * Время окончания хранится на устройстве: таймер переживает переход между экранами и перезагрузку.
 */
function useRestTimer(sessionId: string) {
  const key = `fitai.rest.${sessionId}`;
  const [endsAt, setEndsAt] = useState<number | null>(() => {
    const v = Number(localStorage.getItem(key));
    return v > Date.now() ? v : null;
  });
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (endsAt == null) localStorage.removeItem(key);
    else localStorage.setItem(key, String(endsAt));
  }, [endsAt, key]);
  useEffect(() => {
    if (endsAt == null) return;
    const tick = () => {
      const l = Math.ceil((endsAt - Date.now()) / 1000);
      if (l <= 0) {
        setEndsAt(null);
        setLeft(0);
        haptic.success();
        playBell();
      } else setLeft(l);
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [endsAt]);
  return {
    left: endsAt == null ? 0 : left,
    start: (sec: number) => setEndsAt(Date.now() + sec * 1000),
    stop: () => setEndsAt(null),
    add: (sec: number) => setEndsAt((e) => (e == null ? e : Math.max(Date.now() + 1000, e + sec * 1000))),
  };
}

export function ActiveWorkoutScreen({ navigate }: { navigate: (r: Route) => void }) {
  const { t } = useTranslation();
  const { data, isLoading, error, refetch } = useCurrentWorkout();
  const [summary, setSummary] = useState<WorkoutSessionDto | null>(null);
  const back = useRef(() => navigate("workouts")).current;
  useEffect(() => bindBackButton(back), [back]);

  if (summary) return <Summary session={summary} onDone={() => navigate("workouts")} />;
  if (isLoading) return <CenterSpinner />;
  if (error)
    return (
      <Screen>
        <ErrorState error={error} onRetry={() => void refetch()} />
      </Screen>
    );
  const session = data?.session;
  if (!session)
    return (
      <Screen testId="workout-none">
        <Card className="mt-6 text-center">
          <p className="text-[14px] text-ink-2">{t("workouts.noSession")}</p>
          <Button variant="secondary" className="mt-3" onClick={() => navigate("workouts")}>
            {t("workouts.toProgram")}
          </Button>
        </Card>
      </Screen>
    );
  return <Session session={session} onBack={back} onFinished={setSummary} onDiscarded={() => navigate("workouts")} />;
}

function Session({
  session,
  onBack,
  onFinished,
  onDiscarded,
}: {
  session: WorkoutSessionDto;
  onBack: () => void;
  onFinished: (s: WorkoutSessionDto) => void;
  onDiscarded: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const elapsed = useElapsed(session.startedAt);
  const rest = useRestTimer(session.id);
  const me = useMe();
  const { setMe } = useSession();
  const [restPickOpen, setRestPickOpen] = useState(false);
  const restPref = me.preferences.restTimerSec;
  const saveRest = async (sec: number) => {
    setRestPickOpen(false);
    setMe({ ...me, preferences: { ...me.preferences, restTimerSec: sec } });
    try {
      setMe(await api<MeDto>("/me/preferences", { method: "PATCH", body: { restTimerSec: sec } }));
    } catch {
      toast(t("common.error"), "error");
    }
  };
  const [finishOpen, setFinishOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const discard = useDiscardWorkout();
  const done = session.exercises.reduce((n, e) => n + e.sets.filter((s) => s.completed).length, 0);
  const total = session.exercises.reduce((n, e) => n + e.sets.length, 0);

  return (
    <Screen testId="active-workout" className="!pb-44">
      <div className="mb-2 flex items-center justify-between">
        <IconButton label={t("common.back")} onClick={onBack} className="size-9">
          <ChevronLeft className="size-5" />
        </IconButton>
        <IconButton label={t("workouts.discard")} onClick={() => setDiscardOpen(true)} className="size-9" data-testid="discard-workout">
          <Trash2 className="size-4 text-ink-3" />
        </IconButton>
      </div>
      <PageHeader
        title={session.titleKey ? t(`workouts.day.${session.titleKey}`) : t("workouts.active")}
        subtitle={
          <span className="num">
            <Timer className="mr-1 inline size-3.5 -translate-y-px" />
            {elapsed} · {done}/{total}
          </span>
        }
      />

      <button
        className="-mt-2 mb-3 ml-1 flex items-center gap-1.5 rounded-full bg-card-2 px-3 py-1.5 text-[13px] font-semibold text-ink-2"
        onClick={() => setRestPickOpen(true)}
        data-testid="rest-setting"
      >
        <Timer className="size-3.5 text-accent" />
        {t("workouts.restSetting", { t: restPref > 0 ? formatRest(restPref) : t("workouts.restByProgram") })}
      </button>

      {session.warmup && session.warmup.length > 0 && <WarmupCard sessionId={session.id} steps={session.warmup} />}

      <div className="space-y-3">
        {session.exercises.map((ex) => (
          <ExerciseCard key={ex.index} sessionId={session.id} ex={ex} onSetDone={(planSec) => rest.start(restFor(restPref, planSec))} />
        ))}
      </div>

      <Sheet open={restPickOpen} onClose={() => setRestPickOpen(false)} title={t("workouts.restPickTitle")} testId="rest-pick">
        <p className="mb-3 text-[13px] text-ink-3">{t("workouts.restPickHint")}</p>
        <div className="flex flex-wrap gap-2">
          {REST_TIMER_OPTIONS.map((sec) => (
            <Chip key={sec} active={restPref === sec} onClick={() => void saveRest(sec)} testId={`rest-option-${sec}`}>
              {sec > 0 ? formatRest(sec) : t("workouts.restByProgram")}
            </Chip>
          ))}
        </div>
      </Sheet>

      {/* Нижняя панель: таймер отдыха и завершение */}
      <div className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-line/60 bg-bg/90 backdrop-blur-xl">
        <div className="mx-auto max-w-[560px] px-4 py-3">
          {rest.left > 0 && (
            <div className="mb-2 flex items-center justify-between rounded-2xl bg-accent/15 px-4 py-2" data-testid="rest-timer">
              <span className="text-[13px] font-semibold text-accent">{t("workouts.restTimer")}</span>
              <span className="flex items-center gap-2">
                <button className="grid size-8 place-items-center rounded-full bg-accent/15 text-accent" onClick={() => rest.add(-15)} aria-label="-15" data-testid="rest-minus">
                  <Minus className="size-4" />
                </button>
                <span className="num min-w-[3.6ch] text-center text-[22px] font-bold text-accent" data-testid="rest-left">
                  {formatRest(rest.left)}
                </span>
                <button className="grid size-8 place-items-center rounded-full bg-accent/15 text-accent" onClick={() => rest.add(15)} aria-label="+15" data-testid="rest-plus">
                  <Plus className="size-4" />
                </button>
              </span>
              <button className="text-[13px] font-semibold text-ink-2" onClick={rest.stop} data-testid="rest-skip">
                {t("workouts.skipRest")}
              </button>
            </div>
          )}
          <Button block onClick={() => setFinishOpen(true)} data-testid="finish-workout">
            <Check className="size-4" />
            {t("workouts.finish")}
          </Button>
        </div>
      </div>

      <FinishSheet
        open={finishOpen}
        onClose={() => setFinishOpen(false)}
        sessionId={session.id}
        onFinished={(s) => {
          setFinishOpen(false);
          onFinished(s);
        }}
      />

      <Sheet open={discardOpen} onClose={() => setDiscardOpen(false)} title={t("workouts.discard")}>
        <p className="text-[14px] text-ink-2">{t("workouts.discardConfirm")}</p>
        <div className="mt-4 flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={() => setDiscardOpen(false)}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="danger"
            className="flex-1"
            loading={discard.isPending}
            data-testid="discard-confirm"
            onClick={() =>
              discard.mutate(session.id, {
                onSuccess: () => {
                  toast(t("workouts.discarded"));
                  onDiscarded();
                },
                onError: (e) => toast(errText(e, t("common.error")), "error"),
              })
            }
          >
            {t("workouts.discard")}
          </Button>
        </div>
      </Sheet>
    </Screen>
  );
}

function ExerciseCard({ sessionId, ex, onSetDone }: { sessionId: string; ex: WorkoutExerciseDto; onSetDone: (restSec: number) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const def = getExercise(ex.exerciseId);
  const time = def?.mode === "time";
  const weighted = Boolean(def?.weighted);
  const addSet = useAddSet();
  const update = useUpdateSet();
  const [showCues, setShowCues] = useState(false);
  // «Одинаковый вес»: вес последнего выполненного подхода (или первого заполненного) — во все невыполненные.
  const source = [...ex.sets].reverse().find((s) => s.completed && s.weightKg) ?? ex.sets.find((s) => s.weightKg);
  const toAlign = source ? ex.sets.filter((s) => !s.completed && s.weightKg !== source.weightKg) : [];
  const alignWeights = async () => {
    for (const s of toAlign) {
      try {
        await update.mutateAsync({ sessionId, setId: s.id, patch: { weightKg: source!.weightKg } });
      } catch (e) {
        toast(errText(e, t("common.error")), "error");
        return;
      }
    }
    haptic.select();
  };
  const workingKg = ex.sets.find((s) => s.weightKg)?.weightKg ?? ex.suggestion?.weightKg ?? null;
  const warm = def ? warmupSets(def, workingKg) : [];
  const [technique, setTechnique] = useState(false);
  const figure = useMe().exerciseFigure;
  const lastText = ex.last?.sets
    .filter((s) => s.completed)
    .map((s) => (time ? `${s.durationSec ?? 0} с` : s.weightKg ? `${fmt(s.weightKg, 1)}×${s.reps ?? 0}` : `${s.reps ?? 0}`))
    .join(", ");

  return (
    <Card testId="workout-exercise">
      <div className="flex items-start gap-3">
        <ExerciseThumb id={ex.exerciseId} figure={figure} onOpen={() => setTechnique(true)} />
        <button className="block min-w-0 flex-1 text-left" onClick={() => setShowCues((v) => !v)}>
          <div className="text-[16px] font-bold leading-snug">{exerciseName(ex.exerciseId)}</div>
          <div className="num mt-0.5 text-[12px] text-ink-3">
            {t(time ? "workouts.setsSec" : "workouts.setsReps", { sets: ex.plan.sets, reps: repsRange(ex.plan.repsMin, ex.plan.repsMax) })} ·{" "}
            {t("workouts.rest", { t: formatRest(ex.plan.restSec) })} · {t("workouts.rpe", { n: ex.plan.rpe })}
          </div>
        </button>
      </div>
      <TechniqueSheet id={technique ? ex.exerciseId : null} onClose={() => setTechnique(false)} />
      {showCues && def && <p className="mt-2 rounded-xl bg-card-2 p-2.5 text-[13px] text-ink-2">{exerciseCues(def)}</p>}
      {ex.suggestion && <p className="mt-2 text-[12px] text-accent">{t(`workouts.suggestion.${ex.suggestion.reason}`)}</p>}
      {ex.last && lastText && (
        <p className="mt-1 text-[12px] text-ink-3">{t("workouts.lastTime", { date: formatDate(ex.last.date), sets: lastText })}</p>
      )}

      {warm.length > 0 && <WarmupSets sessionId={sessionId} index={ex.index} sets={warm} />}

      <div className="mt-3 space-y-2">
        <div className="grid grid-cols-[28px_1fr_1fr_44px] gap-2 px-1 text-[11px] font-medium text-ink-3">
          <span>#</span>
          <span>{weighted ? t("workouts.weight") : ""}</span>
          <span>{time ? t("workouts.seconds") : t("workouts.reps")}</span>
          <span />
        </div>
        {ex.sets.map((s, i) => (
          <SetRow key={s.id} sessionId={sessionId} set={s} n={i + 1} weighted={weighted} time={time} onDone={() => onSetDone(ex.plan.restSec)} />
        ))}
      </div>
      {weighted && source && toAlign.length > 0 && (
        <button
          className="mt-2 flex items-center gap-1.5 text-[13px] font-semibold text-accent disabled:opacity-50"
          disabled={update.isPending}
          onClick={() => void alignWeights()}
          data-testid="align-weights"
        >
          <Copy className="size-3.5" />
          {t("workouts.alignWeights", { kg: fmt(source.weightKg, 1) })}
        </button>
      )}
      <button
        className="mt-3 flex items-center gap-1 text-[13px] font-semibold text-accent disabled:opacity-50"
        disabled={addSet.isPending || ex.sets.length >= 30}
        data-testid="add-set"
        onClick={() =>
          addSet.mutate({ sessionId, exerciseIndex: ex.index }, { onError: (e) => toast(errText(e, t("common.error")), "error") })
        }
      >
        <Plus className="size-4" />
        {t("workouts.addSet")}
      </button>
    </Card>
  );
}

function SetRow({
  sessionId,
  set,
  n,
  weighted,
  time,
  onDone,
}: {
  sessionId: string;
  set: WorkoutSetDto;
  n: number;
  weighted: boolean;
  time: boolean;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const update = useUpdateSet();
  const del = useDeleteSet();
  const [weight, setWeight] = useState<number | null>(set.weightKg);
  const [amount, setAmount] = useState<number | null>(time ? set.durationSec : set.reps);
  // Вес мог измениться извне (кнопка «одинаковый вес») — подтягиваем.
  useEffect(() => setWeight(set.weightKg), [set.weightKg]);
  // Удаление в два касания: первое показывает крестик, второе удаляет (крестик гаснет через 3 с).
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const id = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(id);
  }, [armed]);

  const values = () => ({
    ...(weighted && { weightKg: weight }),
    ...(time ? { durationSec: amount == null ? null : Math.round(amount) } : { reps: amount == null ? null : Math.round(amount) }),
  });
  const changed = () => (weighted && weight !== set.weightKg) || amount !== (time ? set.durationSec : set.reps);
  const send = (patch: Parameters<typeof update.mutate>[0]["patch"], after?: () => void) =>
    update.mutate({ sessionId, setId: set.id, patch }, { onSuccess: after, onError: (e) => toast(errText(e, t("common.error")), "error") });

  return (
    <div
      className={cx("grid grid-cols-[28px_1fr_1fr_44px] items-center gap-2 rounded-2xl px-1 transition", set.completed && "bg-accent/10")}
      data-testid="set-row"
      // Значения сохраняются, когда поле теряет фокус (без запроса на каждую цифру).
      onBlur={() => changed() && send(values())}
    >
      <button
        className={cx("num grid h-11 place-items-center rounded-xl text-[14px] font-semibold", armed ? "bg-danger/15 text-danger" : "text-ink-3")}
        aria-label={t("workouts.deleteSet")}
        title={t("workouts.deleteSet")}
        data-testid="set-delete"
        disabled={set.completed || del.isPending}
        onClick={() => {
          if (!armed) return setArmed(true);
          del.mutate({ sessionId, setId: set.id }, { onError: (e) => toast(errText(e, t("common.error")), "error") });
        }}
      >
        {armed ? <X className="size-4" /> : n}
      </button>
      {weighted ? <NumberInput value={weight} onChange={setWeight} step={0.5} min={0} max={1000} testId="set-weight" /> : <span />}
      <NumberInput value={amount} onChange={setAmount} min={0} max={time ? 36000 : 1000} testId="set-reps" />
      <button
        aria-label={t("common.done")}
        aria-pressed={set.completed}
        data-testid="set-done"
        disabled={update.isPending}
        onClick={() => {
          const completed = !set.completed;
          haptic.medium();
          unlockAudio(); // звук в конце отдыха разрешается только после касания
          send({ ...values(), completed }, () => completed && onDone());
        }}
        className={cx(
          "grid size-11 place-items-center rounded-2xl border-2 transition active:scale-95",
          set.completed ? "border-accent bg-accent text-accent-ink" : "border-line text-ink-3",
        )}
      >
        <Check className="size-5" />
      </button>
    </div>
  );
}

function FinishSheet({ open, onClose, sessionId, onFinished }: { open: boolean; onClose: () => void; sessionId: string; onFinished: (s: WorkoutSessionDto) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const finish = useFinishWorkout();
  const [rpe, setRpe] = useState<number | null>(null);
  const [notes, setNotes] = useState("");
  return (
    <Sheet open={open} onClose={onClose} title={t("workouts.finishTitle")} testId="finish-sheet">
      <div className="text-[13px] font-medium text-ink-2">{t("workouts.howHard")}</div>
      <div className="no-scrollbar -mx-1 mt-2 flex gap-2 overflow-x-auto px-1 pb-1">
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
          <Chip key={n} active={rpe === n} onClick={() => setRpe(rpe === n ? null : n)}>
            {n}
          </Chip>
        ))}
      </div>
      <p className="mt-1 text-[11px] text-ink-3">{t("workouts.rpeHint")}</p>
      <label className="mt-4 block">
        <span className="mb-2 block text-[13px] font-medium text-ink-2">
          {t("workouts.notes")} <span className="text-ink-3">· {t("common.optional")}</span>
        </span>
        <textarea
          value={notes}
          maxLength={1000}
          onChange={(e) => setNotes(e.target.value)}
          placeholder={t("workouts.notesPlaceholder")}
          className="h-24 w-full resize-none rounded-2xl border border-line bg-card px-4 py-3 text-[15px] text-ink outline-none placeholder:text-ink-3 focus:border-accent"
        />
      </label>
      <Button
        block
        className="mt-4"
        loading={finish.isPending}
        data-testid="finish-confirm"
        onClick={() =>
          finish.mutate(
            { sessionId, input: { rpe, notes: notes.trim() || null } },
            {
              onSuccess: (s) => {
                haptic.success();
                onFinished(s);
              },
              onError: (e) =>
                toast(e instanceof ApiError && e.code === "no_completed_sets" ? t("workouts.noneDone") : errText(e, t("common.error")), "error"),
            },
          )
        }
      >
        {t("workouts.finish")}
      </Button>
    </Sheet>
  );
}

function Summary({ session, onDone }: { session: WorkoutSessionDto; onDone: () => void }) {
  const { t } = useTranslation();
  useEffect(() => bindBackButton(onDone), [onDone]);
  const stat = (label: string, value: string, note?: string) => (
    <Card className="!p-3.5">
      <div className="text-[12px] text-ink-3">{label}</div>
      <div className="num mt-1 text-[22px] font-bold leading-none">{value}</div>
      {note && <div className="mt-1 text-[11px] text-ink-3">{note}</div>}
    </Card>
  );
  return (
    <Screen testId="workout-summary" className="!pb-12">
      <div className="flex flex-col items-center pt-6 text-center">
        <div className="grid size-20 place-items-center rounded-full bg-accent/15">
          <Flame className="size-9 text-accent" />
        </div>
        <h1 className="mt-4 text-[26px] font-bold tracking-tight">{t("workouts.summaryTitle")}</h1>
        <p className="mt-1 text-[14px] text-ink-2">{session.titleKey ? t(`workouts.day.${session.titleKey}`) : ""}</p>
        {session.xpEarned ? (
          <Badge tone="accent">{t("workouts.xp", { n: session.xpEarned })}</Badge>
        ) : (
          <p className="mt-1 text-[11px] text-ink-3">{t("workouts.xpOncePerDay")}</p>
        )}
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3">
        {stat(t("workouts.duration"), `${session.durationMin ?? "—"} ${t("common.min")}`)}
        {stat(t("workouts.volumeTitle"), session.volumeKg ? t("workouts.volume", { v: fmt(session.volumeKg) }) : "—")}
      </div>
      {session.kcalEstimate != null && (
        <Card className="mt-3" testId="summary-kcal">
          <div className="flex items-baseline justify-between">
            <span className="text-[13px] text-ink-3">{t("workouts.kcal")}</span>
            <span className="num text-[22px] font-bold">
              ≈ {fmt(session.kcalEstimate)} <span className="text-[13px] font-medium text-ink-3">{t("common.kcal")}</span>
            </span>
          </div>
          <p className="mt-2 text-[12px] text-ink-3">{session.beyondPlan ? t("workouts.kcalBeyond") : t("workouts.kcalInPlan")}</p>
        </Card>
      )}

      {!!session.records?.length && (
        <>
          <SectionTitle>{t("workouts.records")}</SectionTitle>
          <Card testId="summary-records">
            <ul className="space-y-2">
              {session.records.map((r) => (
                <li key={`${r.exerciseId}-${r.kind}`} className="flex items-start gap-2 text-[14px]">
                  <Trophy className="mt-0.5 size-4 shrink-0 text-accent" />
                  <span>
                    <span className="font-semibold">{exerciseName(r.exerciseId)}</span>
                    <span className="text-ink-2"> — {t(`workouts.record.${r.kind}`, { v: fmt(r.value, 1) })}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}

      <Button block className="mt-6" onClick={onDone} data-testid="summary-done">
        {t("common.done")}
      </Button>
    </Screen>
  );
}

/** Разминка перед тренировкой: список с отметками (отметки — только на устройстве). */
function WarmupCard({ sessionId, steps }: { sessionId: string; steps: WarmupStep[] }) {
  const { t } = useTranslation();
  const key = `fitai.warmup.${sessionId}`;
  const [done, setDone] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? "[]") as string[];
    } catch {
      return [];
    }
  });
  const all = done.length >= steps.length;
  const [open, setOpen] = useState(!all);
  const toggle = (k: string) => {
    const next = done.includes(k) ? done.filter((x) => x !== k) : [...done, k];
    setDone(next);
    localStorage.setItem(key, JSON.stringify(next));
    haptic.select();
    if (next.length >= steps.length) setOpen(false);
  };
  return (
    <Card className="mb-3" testId="warmup">
      <button className="flex w-full items-center justify-between gap-3 text-left" onClick={() => setOpen((v) => !v)} data-testid="warmup-toggle">
        <span>
          <span className="block text-[16px] font-bold">{t("workouts.warmup.title")}</span>
          <span className="num block text-[12px] text-ink-3">
            {all ? t("workouts.warmup.done") : t("workouts.warmup.subtitle", { min: warmupMinutes(steps), done: done.length, total: steps.length })}
          </span>
        </span>
        <ChevronDown className={cx("size-5 text-ink-3 transition", open && "rotate-180")} />
      </button>
      {open && (
        <ul className="mt-3 space-y-1.5">
          {steps.map((st) => {
            const checked = done.includes(st.key);
            return (
              <li key={st.key}>
                <button
                  className={cx("flex w-full items-start gap-3 rounded-2xl p-2.5 text-left transition", checked ? "bg-accent/10" : "bg-card-2")}
                  onClick={() => toggle(st.key)}
                  data-testid={`warmup-${st.key}`}
                >
                  <span className={cx("mt-0.5 grid size-6 shrink-0 place-items-center rounded-lg border-2", checked ? "border-accent bg-accent text-accent-ink" : "border-line")}>
                    {checked && <Check className="size-4" />}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[14px] font-semibold">
                      {t(`workouts.warmup.steps.${st.key}.name`)}{" "}
                      <span className="num font-normal text-ink-3">
                        · {st.unit === "sec" ? t("workouts.warmup.min", { n: Math.round(st.amount / 60) }) : t("workouts.warmup.reps", { n: st.amount })}
                      </span>
                    </span>
                    <span className="block text-[12.5px] leading-snug text-ink-3">{t(`workouts.warmup.steps.${st.key}.how`)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/** Разминочные подходы с лёгкими весами: не входят в объём тренировки, отметки — только на устройстве. */
function WarmupSets({ sessionId, index, sets }: { sessionId: string; index: number; sets: { weightKg: number; reps: number }[] }) {
  const { t } = useTranslation();
  const key = `fitai.warmsets.${sessionId}.${index}`;
  const [done, setDone] = useState<number[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? "[]") as number[];
    } catch {
      return [];
    }
  });
  const toggle = (i: number) => {
    const next = done.includes(i) ? done.filter((x) => x !== i) : [...done, i];
    setDone(next);
    localStorage.setItem(key, JSON.stringify(next));
    haptic.select();
  };
  return (
    <div className="mt-3" data-testid="warmup-sets">
      <div className="mb-1.5 px-1 text-[11px] font-medium text-ink-3">{t("workouts.warmupSets")}</div>
      <div className="flex flex-wrap gap-1.5">
        {sets.map((s, i) => (
          <button
            key={i}
            onClick={() => toggle(i)}
            data-testid="warmup-set"
            className={cx(
              "num rounded-xl border px-2.5 py-1.5 text-[13px] font-semibold transition",
              done.includes(i) ? "border-accent bg-accent/15 text-accent" : "border-line text-ink-2",
            )}
          >
            {fmt(s.weightKg, 1)} × {s.reps}
          </button>
        ))}
      </div>
    </div>
  );
}
