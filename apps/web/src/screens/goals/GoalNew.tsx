import {
  buildGoalPlan,
  GOAL_HORIZONS,
  stepLiftTarget,
  workingWeightFor,
  type GoalHorizon,
  type GoalProposal,
  type GoalSpec,
} from "@form/shared";
import { ChevronLeft, Info, Minus, Plus } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { PageHeader, Screen } from "../../components/Shell";
import { Button, Card, CenterSpinner, Chip, cx, ErrorState, IconButton, SectionTitle, useToast } from "../../components/ui";
import { ApiError } from "../../lib/api";
import { exerciseName } from "../../lib/exercises";
import { fmt, formatDate } from "../../lib/format";
import { useCreateGoal, useGoalProposal, useGoals } from "../../lib/queries";
import type { Route } from "../../lib/router";
import { bindBackButton, haptic } from "../../lib/telegram";

function Stepper({
  value,
  onMinus,
  onPlus,
  testId,
  children,
}: {
  value: ReactNode;
  onMinus: (() => void) | null;
  onPlus: (() => void) | null;
  testId: string;
  children?: ReactNode;
}) {
  const btn = "grid size-10 shrink-0 place-items-center rounded-2xl bg-card-2 text-ink transition active:scale-95 disabled:opacity-30";
  return (
    <div className="flex items-center gap-3">
      <button type="button" className={btn} disabled={!onMinus} onClick={() => (haptic.select(), onMinus?.())} data-testid={`${testId}-minus`} aria-label="−">
        <Minus className="size-4" />
      </button>
      <div className="min-w-0 flex-1 text-center">
        <div className="num text-[22px] font-bold leading-tight" data-testid={`${testId}-value`}>
          {value}
        </div>
        {children}
      </div>
      <button type="button" className={btn} disabled={!onPlus} onClick={() => (haptic.select(), onPlus?.())} data-testid={`${testId}-plus`} aria-label="+">
        <Plus className="size-4" />
      </button>
    </div>
  );
}

interface Draft {
  weight: number | null;
  workouts: number;
  lifts: Record<string, number>;
}

const initialDraft = (p: GoalProposal): Draft => ({
  weight: p.weight?.target.value ?? null,
  workouts: p.workoutsPerWeek.value,
  lifts: Object.fromEntries(p.lifts.filter((l) => l.target).map((l) => [l.exerciseId, l.target!.value])),
});

export function GoalNewScreen({ navigate }: { navigate: (r: Route) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [horizon, setHorizon] = useState<GoalHorizon>("month");
  const { data: p, isLoading, error, refetch } = useGoalProposal(horizon);
  const { data: goals } = useGoals();
  const create = useCreateGoal();
  const [draft, setDraft] = useState<Draft | null>(null);
  useEffect(() => bindBackButton(() => navigate("goals")), [navigate]);
  useEffect(() => setDraft(p ? initialDraft(p) : null), [p]);

  const spec: GoalSpec | null = useMemo(() => {
    if (!p || !draft) return null;
    return {
      horizon: p.horizon,
      startDate: p.startDate,
      endDate: p.endDate,
      startWeightKg: draft.weight != null ? (p.weight?.current ?? null) : null,
      targetWeightKg: draft.weight,
      workoutsPerWeek: draft.workouts,
      lifts: p.lifts
        .filter((l) => l.target && draft.lifts[l.exerciseId] != null)
        .map((l) => ({ exerciseId: l.exerciseId, reps: l.reps, incrementKg: l.incrementKg, startE1rm: l.currentE1rm!, targetE1rm: draft.lifts[l.exerciseId]! })),
    };
  }, [p, draft]);
  const plan = useMemo(() => (spec ? buildGoalPlan(spec) : []), [spec]);

  const onAgree = async () => {
    if (!spec) return;
    try {
      await create.mutateAsync({
        horizon,
        targetWeightKg: spec.targetWeightKg,
        workoutsPerWeek: spec.workoutsPerWeek,
        lifts: spec.lifts.map((l) => ({ exerciseId: l.exerciseId, targetE1rm: l.targetE1rm })),
      });
      haptic.success();
      toast(t("goalPlan.created"));
      navigate("goals");
    } catch (e) {
      const code = e instanceof ApiError ? e.code : null;
      toast(code && code in (t("goalPlan.errors", { returnObjects: true }) as object) ? t(`goalPlan.errors.${code}`) : e instanceof Error ? e.message : t("common.error"), "error");
      void refetch();
    }
  };

  const w = p?.weight;
  return (
    <Screen testId="goal-new-screen" className="!pb-12">
      <div className="mb-2">
        <IconButton label={t("common.back")} onClick={() => navigate("goals")} className="size-9">
          <ChevronLeft className="size-5" />
        </IconButton>
      </div>
      <PageHeader title={t("goalPlan.newTitle")} />
      <p className="-mt-2 mb-4 px-1 text-[14px] leading-snug text-ink-2">{t("goalPlan.newLead")}</p>

      <div className="mb-1 px-1 text-[13px] font-semibold text-ink-3">{t("goalPlan.chooseHorizon")}</div>
      <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {GOAL_HORIZONS.map((h) => (
          <Chip key={h} active={h === horizon} onClick={() => setHorizon(h)} testId={`horizon-${h}`}>
            {t(`goalPlan.horizon.${h}`)}
          </Chip>
        ))}
      </div>

      {isLoading || (!draft && !error) ? (
        <CenterSpinner />
      ) : error || !p || !draft ? (
        <div className="mt-4">
          <ErrorState error={error} onRetry={() => void refetch()} />
        </div>
      ) : (
        <>
          <div className="mt-2 px-1 text-[13px] text-ink-3">
            {formatDate(p.startDate, { day: "numeric", month: "long" })} — {formatDate(p.endDate, { day: "numeric", month: "long", year: "numeric" })}
          </div>

          {p.notes.length > 0 && (
            <div className="mt-3 space-y-2" data-testid="goal-notes">
              {p.notes.map((n) => (
                <div key={n} className="flex gap-2 rounded-2xl bg-card-2 p-3 text-[13px] leading-snug text-ink-2">
                  <Info className="mt-0.5 size-4 shrink-0 text-accent" />
                  {t(`goalPlan.notes.${n}`)}
                </div>
              ))}
            </div>
          )}

          {w && draft.weight != null && (
            <>
              <SectionTitle>{t("goalPlan.targetWeight")}</SectionTitle>
              <Card>
                <Stepper
                  testId="goal-weight"
                  value={`${fmt(draft.weight, 1)} ${t("common.kg")}`}
                  onMinus={draft.weight - 0.5 >= w.target.min - 1e-9 ? () => setDraft({ ...draft, weight: Math.round((draft.weight! - 0.5) * 10) / 10 }) : null}
                  onPlus={draft.weight + 0.5 <= w.target.max + 1e-9 ? () => setDraft({ ...draft, weight: Math.round((draft.weight! + 0.5) * 10) / 10 }) : null}
                >
                  <div className="text-[12px] text-ink-3">
                    {t("goalPlan.now")}: {fmt(w.current, 1)} · {fmt(w.target.min, 1)}–{fmt(w.target.max, 1)} {t("common.kg")}
                  </div>
                </Stepper>
                {w.weeklyRatePct !== 0 && <p className="mt-3 text-center text-[12px] text-ink-3">{t("goalPlan.weightRate", { v: fmt(Math.abs(w.weeklyRatePct), 2) })}</p>}
              </Card>
            </>
          )}

          <SectionTitle>{t("goalPlan.workoutsPerWeek")}</SectionTitle>
          <Card>
            <Stepper
              testId="goal-workouts"
              value={draft.workouts}
              onMinus={draft.workouts > p.workoutsPerWeek.min ? () => setDraft({ ...draft, workouts: draft.workouts - 1 }) : null}
              onPlus={draft.workouts < p.workoutsPerWeek.max ? () => setDraft({ ...draft, workouts: draft.workouts + 1 }) : null}
            />
          </Card>

          {p.lifts.length > 0 && (
            <>
              <SectionTitle>{t("goalPlan.liftsTitle")}</SectionTitle>
              <div className="space-y-2">
                {p.lifts.map((l) => {
                  const e = draft.lifts[l.exerciseId];
                  return (
                    <Card key={l.exerciseId} testId={`goal-lift-${l.exerciseId}`}>
                      <div className="mb-2 text-[14px] font-semibold">{exerciseName(l.exerciseId)}</div>
                      {l.target && e != null ? (
                        <Stepper
                          testId={`goal-lift-${l.exerciseId}`}
                          value={`${fmt(workingWeightFor(e, l.reps, l.incrementKg), 1)} ${t("common.kg")} ${t("goalPlan.reps", { n: l.reps })}`}
                          onMinus={(() => {
                            const v = stepLiftTarget(e, l.target, l.reps, l.incrementKg, -1);
                            return v == null ? null : () => setDraft({ ...draft, lifts: { ...draft.lifts, [l.exerciseId]: v } });
                          })()}
                          onPlus={(() => {
                            const v = stepLiftTarget(e, l.target, l.reps, l.incrementKg, 1);
                            return v == null ? null : () => setDraft({ ...draft, lifts: { ...draft.lifts, [l.exerciseId]: v } });
                          })()}
                        >
                          <div className="text-[12px] text-ink-3">
                            {t("goalPlan.now")}: {fmt(l.currentWorkingKg, 1)} {t("common.kg")} · {t("goalPlan.e1rm", { from: fmt(l.currentE1rm, 1), to: fmt(e, 1) })}
                          </div>
                        </Stepper>
                      ) : (
                        <p className="text-[13px] text-ink-3">{t("goalPlan.liftNoData")}</p>
                      )}
                    </Card>
                  );
                })}
              </div>
            </>
          )}

          <SectionTitle>{t("goalPlan.preview")}</SectionTitle>
          <Card className="!py-2" testId="goal-preview">
            {plan.map((m) => (
              <div key={m.index} className={cx("flex items-center gap-3 py-2 text-[13px]", m.index > 0 && "border-t border-line/60")}>
                <span className="num w-16 shrink-0 text-ink-3">{formatDate(m.date)}</span>
                <span className="num flex-1 text-right">
                  {m.weightKg != null && (
                    <>
                      <b>{fmt(m.weightKg, 1)}</b> {t("common.kg")} ·{" "}
                    </>
                  )}
                  {t("goalPlan.workouts").toLowerCase()} <b>{m.workouts}</b>
                  {m.lifts.length > 0 && (
                    <span className="block text-[12px] text-ink-3">
                      {m.lifts.map((x) => `${fmt(x.workingKg, 1)}`).join(" · ")} {t("common.kg")}
                    </span>
                  )}
                </span>
              </div>
            ))}
          </Card>

          {goals?.active && <p className="mt-4 px-1 text-[12px] text-ink-3">{t("goalPlan.replaceHint")}</p>}
          <Button block className="mt-3" loading={create.isPending} onClick={() => void onAgree()} data-testid="goal-agree">
            {t("goalPlan.agree")}
          </Button>
        </>
      )}
    </Screen>
  );
}
