import type { GoalDto, GoalPace, PendingReward, ShortGoal } from "@form/shared";
import { Check, ChevronLeft, Circle, Dumbbell, Flag, Gift, Scale, Target, Trophy } from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Celebration } from "../../components/Celebration";
import { PageHeader, Screen } from "../../components/Shell";
import { Badge, Button, Card, CenterSpinner, cx, ErrorState, IconButton, SectionTitle, useToast } from "../../components/ui";
import { ApiError } from "../../lib/api";
import { exerciseName } from "../../lib/exercises";
import { fmt, formatDate } from "../../lib/format";
import { useAbandonGoal, useClaimReward, useGoals } from "../../lib/queries";
import type { Route } from "../../lib/router";
import { useMe } from "../../lib/session";
import { bindBackButton, haptic } from "../../lib/telegram";

const PACE_TONE: Record<GoalPace, string> = { ahead: "text-emerald-400", on_track: "text-accent", behind: "text-warn" };
const pct = (v: number) => Math.round(v * 100);

/** Полоса прогресса с отметкой «где должны быть по плану». */
export function GoalBar({ progress, planned, className }: { progress: number; planned: number; className?: string }) {
  return (
    <div className={cx("relative h-2.5 rounded-full bg-card-2", className)}>
      <motion.div className="h-full rounded-full bg-accent" initial={{ width: 0 }} animate={{ width: `${Math.min(100, pct(progress))}%` }} transition={{ duration: 0.8 }} />
      <div className="absolute -top-1 h-[18px] w-0.5 rounded-full bg-ink/70" style={{ left: `calc(${Math.min(100, pct(planned))}% - 1px)` }} aria-hidden />
    </div>
  );
}

export function ShortGoalRow({ g }: { g: ShortGoal }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-3 py-2" data-testid={`short-${g.id}`} data-done={g.done}>
      <span className={cx("grid size-6 shrink-0 place-items-center rounded-full", g.done ? "bg-accent text-accent-ink" : "border border-line text-ink-3")}>
        {g.done ? <Check className="size-3.5" strokeWidth={3} /> : <Circle className="size-2 fill-current opacity-0" />}
      </span>
      <span className={cx("flex-1 text-[14px]", g.done ? "text-ink-3 line-through" : "text-ink")}>{t(`goalPlan.short.${g.id}`, { target: g.target })}</span>
      {g.target > 1 && (
        <span className="num text-[13px] font-semibold text-ink-2">
          {g.value}/{g.target}
        </span>
      )}
    </div>
  );
}

function Stat({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 py-2.5">
      <span className="mt-0.5 text-accent">{icon}</span>
      <div className="min-w-0 flex-1">
        <div className="text-[12px] text-ink-3">{label}</div>
        {children}
      </div>
    </div>
  );
}

function ActiveGoal({ g }: { g: GoalDto }) {
  const { t } = useTranslation();
  return (
    <Card testId="goal-active">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-[17px] font-bold">{t(`goalPlan.horizonLong.${g.horizon}`)}</div>
          <div className="text-[13px] text-ink-3">
            {t("goalPlan.until", { date: formatDate(g.endDate, { day: "numeric", month: "long", year: "numeric" }) })} · {t("goalPlan.daysLeft", { n: g.daysLeft })}
          </div>
        </div>
        <div className="text-right">
          <div className="num text-[26px] font-bold leading-none" data-testid="goal-progress">
            {pct(g.progress.overall)}%
          </div>
          <div className="text-[11px] text-ink-3">{t("goalPlan.planned", { v: pct(g.plannedProgress) })}</div>
        </div>
      </div>
      <GoalBar progress={g.progress.overall} planned={g.plannedProgress} className="mt-3" />
      <div className={cx("mt-2 text-[13px] font-semibold", PACE_TONE[g.pace])} data-testid="goal-pace">
        {t(`goalPlan.pace.${g.pace}`)}
      </div>

      <div className="mt-2 divide-y divide-line/60">
        {g.targetWeightKg != null && g.startWeightKg != null && (
          <Stat icon={<Scale className="size-4" />} label={t("goalPlan.weight")}>
            <div className="num text-[15px] font-semibold">
              {fmt(g.startWeightKg, 1)} → <span className="text-accent">{fmt(g.targetWeightKg, 1)}</span> {t("common.kg")}
            </div>
            <div className="text-[12px] text-ink-3">
              {t("goalPlan.now")}: {g.currentWeightKg != null ? `${fmt(g.currentWeightKg, 1)} ${t("common.kg")}` : "—"}
            </div>
          </Stat>
        )}
        <Stat icon={<Dumbbell className="size-4" />} label={t("goalPlan.workouts")}>
          <div className="num text-[15px] font-semibold">
            {g.workoutsDone} / {g.workoutsTarget}
          </div>
        </Stat>
        {g.lifts.length > 0 && (
          <Stat icon={<Target className="size-4" />} label={t("goalPlan.strength")}>
            {g.lifts.map((l) => (
              <div key={l.exerciseId} className="mt-1">
                <div className="flex items-baseline justify-between gap-2 text-[14px]">
                  <span className="truncate">{exerciseName(l.exerciseId)}</span>
                  <span className="num shrink-0 font-semibold">
                    {fmt(l.currentWorkingKg, 1)} → <span className="text-accent">{fmt(l.targetWorkingKg, 1)}</span> {t("common.kg")} {t("goalPlan.reps", { n: l.reps })}
                  </span>
                </div>
                <div className="text-[11px] text-ink-3">{t("goalPlan.e1rm", { from: fmt(l.currentE1rm ?? l.startE1rm, 1), to: fmt(l.targetE1rm, 1) })}</div>
              </div>
            ))}
          </Stat>
        )}
      </div>
    </Card>
  );
}

/** Таблица «план по этапам» со сверкой план/факт. */
function PlanTable({ g }: { g: GoalDto }) {
  const { t } = useTranslation();
  const currentIdx = g.milestones.findIndex((m) => !m.passed);
  return (
    <div className="space-y-2" data-testid="goal-plan">
      {g.milestones.map((m) => {
        const isCurrent = m.index === currentIdx;
        return (
          <Card key={m.index} className={cx("!p-3.5", isCurrent && "ring-1 ring-accent/60")} testId={`milestone-${m.index}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={cx(
                    "grid size-7 place-items-center rounded-full text-[12px] font-bold",
                    m.reached ? "bg-accent text-accent-ink" : m.passed ? "bg-warn/20 text-warn" : "bg-card-2 text-ink-2",
                  )}
                >
                  {m.reached ? <Check className="size-4" strokeWidth={3} /> : m.index + 1}
                </span>
                <div>
                  <div className="text-[14px] font-semibold">{t("goalPlan.stage", { n: m.index + 1 })}</div>
                  <div className="text-[12px] text-ink-3">{formatDate(m.date, { day: "numeric", month: "long" })}</div>
                </div>
              </div>
              {isCurrent ? (
                <Badge tone="accent">{t("goalPlan.current")}</Badge>
              ) : m.passed ? (
                <Badge tone={m.reached ? "accent" : "warn"}>{m.reached ? t("goalPlan.reached") : t("goalPlan.notReached")}</Badge>
              ) : null}
            </div>
            <table className="mt-2 w-full text-[13px]">
              <thead>
                <tr className="text-[11px] text-ink-3">
                  <th className="py-0.5 text-left font-medium" />
                  <th className="py-0.5 text-right font-medium">{t("goalPlan.plan")}</th>
                  {m.actual && <th className="py-0.5 text-right font-medium">{t("goalPlan.fact")}</th>}
                </tr>
              </thead>
              <tbody className="num">
                {m.weightKg != null && (
                  <tr>
                    <td className="py-0.5 text-ink-2">{t("goalPlan.weight")}</td>
                    <td className="py-0.5 text-right font-semibold">
                      {fmt(m.weightKg, 1)} {t("common.kg")}
                    </td>
                    {m.actual && <td className="py-0.5 text-right">{m.actual.weightKg != null ? `${fmt(m.actual.weightKg, 1)} ${t("common.kg")}` : "—"}</td>}
                  </tr>
                )}
                <tr>
                  <td className="py-0.5 text-ink-2">{t("goalPlan.workouts")}</td>
                  <td className="py-0.5 text-right font-semibold">{m.workouts}</td>
                  {m.actual && <td className="py-0.5 text-right">{m.actual.workouts}</td>}
                </tr>
                {m.lifts.map((l) => {
                  const a = m.actual?.lifts.find((x) => x.exerciseId === l.exerciseId);
                  const lift = g.lifts.find((x) => x.exerciseId === l.exerciseId);
                  return (
                    <tr key={l.exerciseId}>
                      <td className="max-w-0 truncate py-0.5 pr-2 text-ink-2">{exerciseName(l.exerciseId)}</td>
                      <td className="whitespace-nowrap py-0.5 text-right font-semibold">
                        {fmt(l.workingKg, 1)} {t("goalPlan.reps", { n: lift?.reps ?? "" })}
                      </td>
                      {m.actual && <td className="whitespace-nowrap py-0.5 text-right">{a?.e1rm != null ? t("goalPlan.e1rmShort", { v: fmt(a.e1rm, 1) }) : "—"}</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        );
      })}
    </div>
  );
}

function rewardIntensity(r: PendingReward): 1 | 2 | 3 {
  return r.kind === "goal" ? 3 : r.kind === "day" ? 1 : 2;
}

export function RewardList({ rewards }: { rewards: PendingReward[] }) {
  const { t } = useTranslation();
  const me = useMe();
  const toast = useToast();
  const claim = useClaimReward();
  const [show, setShow] = useState<{ title: string; subtitle: string; intensity: 1 | 2 | 3 } | null>(null);
  const close = useCallback(() => setShow(null), []);

  if (!rewards.length && !show) return null;
  const onClaim = async (r: PendingReward) => {
    try {
      const res = await claim.mutateAsync({ kind: r.kind, key: r.key });
      haptic.success();
      setShow({ title: t("goalPlan.claimed", { xp: res.xp }), subtitle: t(`goalPlan.reward.${r.kind}`, { label: r.label ?? "" }), intensity: rewardIntensity(r) });
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t("common.error"), "error");
    }
  };
  return (
    <>
      <div className="space-y-2">
        {rewards.map((r) => (
          <Card key={`${r.kind}:${r.key}`} className="flex items-center gap-3 !py-3" testId={`reward-${r.kind}`}>
            <motion.span
              className="grid size-10 shrink-0 place-items-center rounded-2xl bg-accent/15 text-accent"
              animate={me.preferences.animationsEnabled ? { rotate: [0, -10, 10, 0] } : undefined}
              transition={{ duration: 1.2, repeat: Infinity, repeatDelay: 1.5 }}
            >
              {r.kind === "goal" ? <Trophy className="size-5" /> : <Gift className="size-5" />}
            </motion.span>
            <div className="min-w-0 flex-1 text-[14px] font-semibold">{t(`goalPlan.reward.${r.kind}`, { label: r.label ?? "" })}</div>
            <Button className="!h-9 !px-3 text-[13px]" loading={claim.isPending} onClick={() => void onClaim(r)} data-testid={`claim-${r.kind}`}>
              {t("goalPlan.claim", { xp: r.xp })}
            </Button>
          </Card>
        ))}
      </div>
      <Celebration open={!!show} title={show?.title ?? ""} subtitle={show?.subtitle} intensity={show?.intensity ?? 2} animated={me.preferences.animationsEnabled} onClose={close} />
    </>
  );
}

export function GoalsScreen({ navigate }: { navigate: (r: Route) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const { data, isLoading, error, refetch } = useGoals();
  const abandon = useAbandonGoal();
  useEffect(() => bindBackButton(() => navigate("home")), [navigate]);

  if (isLoading) return <CenterSpinner />;
  if (error || !data)
    return (
      <Screen>
        <ErrorState error={error} onRetry={() => void refetch()} />
      </Screen>
    );

  const onAbandon = async () => {
    if (!window.confirm(t("goalPlan.abandonConfirm"))) return;
    try {
      await abandon.mutateAsync();
      toast(t("goalPlan.abandoned"));
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t("common.error"), "error");
    }
  };

  const g = data.active;
  const last = !g ? data.last : null;

  return (
    <Screen testId="goals-screen" className="!pb-12">
      <div className="mb-2">
        <IconButton label={t("common.back")} onClick={() => navigate("home")} className="size-9">
          <ChevronLeft className="size-5" />
        </IconButton>
      </div>
      <PageHeader title={t("goalPlan.title")} />

      {data.rewards.length > 0 && (
        <>
          <RewardList rewards={data.rewards} />
          <div className="h-3" />
        </>
      )}

      {g ? (
        <ActiveGoal g={g} />
      ) : (
        <Card className="text-center" testId="goal-empty">
          {last ? (
            <>
              <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-accent/15 text-accent">
                {last.status === "completed" ? <Trophy className="size-6" /> : <Flag className="size-6" />}
              </div>
              <div className="mt-3 text-[17px] font-bold">{last.status === "completed" ? t("goalPlan.lastCompleted") : t("goalPlan.lastExpired")}</div>
              <div className="mt-1 text-[13px] text-ink-3">
                {t(`goalPlan.horizonLong.${last.horizon}`)} · {pct(last.progress.overall)}%
              </div>
              {last.status !== "completed" && <p className="mt-2 text-[13px] text-ink-2">{t("goalPlan.lastExpiredHint")}</p>}
            </>
          ) : (
            <>
              <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-card-2 text-ink-2">
                <Target className="size-6" />
              </div>
              <div className="mt-3 text-[16px] font-semibold">{t("goalPlan.noActive")}</div>
              <p className="mt-1 text-[13px] text-ink-3">{t("goalPlan.homeEmpty")}</p>
            </>
          )}
          <Button block className="mt-4" onClick={() => navigate("goals/new")} data-testid="goal-new">
            {t("goalPlan.newCta")}
          </Button>
        </Card>
      )}

      <SectionTitle>{t("goalPlan.shortTitle")}</SectionTitle>
      <Card testId="short-goals">
        {data.shortTerm.daily.length > 0 && (
          <>
            <div className="text-[12px] font-semibold uppercase tracking-wide text-ink-3">{t("goalPlan.daily")}</div>
            {data.shortTerm.daily.map((x) => (
              <ShortGoalRow key={x.id} g={x} />
            ))}
          </>
        )}
        {data.shortTerm.weekly.length > 0 && (
          <>
            <div className={cx("text-[12px] font-semibold uppercase tracking-wide text-ink-3", data.shortTerm.daily.length > 0 && "mt-3")}>{t("goalPlan.weekly")}</div>
            {data.shortTerm.weekly.map((x) => (
              <ShortGoalRow key={x.id} g={x} />
            ))}
          </>
        )}
      </Card>

      {g && (
        <>
          <SectionTitle>{t("goalPlan.planTitle")}</SectionTitle>
          <p className="-mt-1 mb-3 px-1 text-[13px] text-ink-3">{t("goalPlan.planHint")}</p>
          <PlanTable g={g} />
          <div className="mt-6 space-y-2">
            <Button block variant="secondary" onClick={() => navigate("goals/new")} data-testid="goal-change">
              {t("goalPlan.change")}
            </Button>
            <Button block variant="ghost" loading={abandon.isPending} onClick={() => void onAbandon()} data-testid="goal-abandon">
              {t("goalPlan.abandon")}
            </Button>
          </div>
        </>
      )}
    </Screen>
  );
}
