import type { ShortGoal } from "@form/shared";
import { Check } from "lucide-react";
import { motion } from "motion/react";
import { useTranslation } from "react-i18next";
import { cx } from "./ui";

/** Кольцо прогресса краткосрочных целей: заполняется при появлении, светится и показывает галочку, когда всё выполнено. */
function Ring({ goals, label, animated, testId }: { goals: ShortGoal[]; label: string; animated: boolean; testId: string }) {
  const done = goals.filter((g) => g.done).length;
  const total = goals.length;
  const f = total ? done / total : 0;
  const complete = total > 0 && done === total;
  const R = 26;
  const C = 2 * Math.PI * R;
  return (
    <div className="flex items-center gap-3" data-testid={testId} data-complete={complete}>
      <div className="relative size-[64px] shrink-0">
        {complete && animated && (
          <motion.span
            className="absolute inset-0 rounded-full bg-accent/30 blur-md"
            animate={{ opacity: [0.4, 0.9, 0.4], scale: [0.95, 1.08, 0.95] }}
            transition={{ duration: 2.2, repeat: Infinity }}
          />
        )}
        <svg viewBox="0 0 64 64" className="relative size-full -rotate-90">
          <circle cx="32" cy="32" r={R} fill="none" stroke="var(--c-card-2)" strokeWidth="7" />
          <motion.circle
            cx="32"
            cy="32"
            r={R}
            fill="none"
            stroke="var(--c-accent)"
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={C}
            initial={{ strokeDashoffset: animated ? C : C * (1 - f) }}
            animate={{ strokeDashoffset: C * (1 - f) }}
            transition={{ duration: 1.1, delay: 0.3, ease: "easeOut" }}
          />
        </svg>
        <div className="absolute inset-0 grid place-items-center">
          {complete ? (
            <motion.span initial={animated ? { scale: 0 } : false} animate={{ scale: 1 }} transition={{ type: "spring", delay: 1.2, stiffness: 400, damping: 14 }}>
              <Check className="size-6 text-accent" strokeWidth={3} />
            </motion.span>
          ) : (
            <span className="num text-[15px] font-bold">
              {done}
              <span className="text-[11px] text-ink-3">/{total}</span>
            </span>
          )}
        </div>
      </div>
      <div className="min-w-0">
        <div className="text-[14px] font-semibold">{label}</div>
        <div className={cx("mt-0.5 text-[12px] leading-snug", complete ? "text-accent" : "text-ink-3")}>
          {goals.find((g) => !g.done) ? <NextHint g={goals.find((g) => !g.done)!} /> : complete ? "✓" : ""}
        </div>
      </div>
    </div>
  );
}

function NextHint({ g }: { g: ShortGoal }) {
  const { t } = useTranslation();
  return <>{t(`goalPlan.short.${g.id}`, { target: g.target })}</>;
}

export function ShortGoalRings({ daily, weekly, animated }: { daily: ShortGoal[]; weekly: ShortGoal[]; animated: boolean }) {
  const { t } = useTranslation();
  if (!daily.length && !weekly.length) return null;
  return (
    <div className="grid grid-cols-2 gap-3" data-testid="home-short-goals">
      {daily.length > 0 && <Ring goals={daily} label={t("goalPlan.today")} animated={animated} testId="ring-day" />}
      {weekly.length > 0 && <Ring goals={weekly} label={t("goalPlan.thisWeek")} animated={animated} testId="ring-week" />}
    </div>
  );
}
