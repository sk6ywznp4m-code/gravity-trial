import { animate, motion, useMotionValue, useTransform } from "motion/react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { fmt } from "../lib/format";
import { cx } from "./ui";

/** Анимированное число. */
export function AnimatedNumber({ value, className, digits = 0 }: { value: number; className?: string; digits?: number }) {
  const mv = useMotionValue(value);
  const [shown, setShown] = useState(value);
  useEffect(() => {
    const ctrl = animate(mv, value, { duration: 0.6, ease: [0.22, 1, 0.36, 1] });
    const unsub = mv.on("change", (v) => setShown(v));
    return () => {
      ctrl.stop();
      unsub();
    };
  }, [value, mv]);
  return <span className={cx("num", className)}>{fmt(shown, digits)}</span>;
}

/**
 * Большое кольцо калорий. Превышение нормы показывается спокойным цветом,
 * без «штрафных» красных сигналов — переедание не наказывается.
 */
export function CalorieRing({ eaten, target, size = 200 }: { eaten: number; target: number; size?: number }) {
  const { t } = useTranslation();
  const stroke = 16;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const progress = target > 0 ? Math.min(eaten / target, 1) : 0;
  const over = target > 0 && eaten > target;
  const mv = useMotionValue(0);
  const dash = useTransform(mv, (p) => c * (1 - p));
  useEffect(() => {
    const ctrl = animate(mv, progress, { duration: 1, ease: [0.22, 1, 0.36, 1] });
    return () => ctrl.stop();
  }, [progress, mv]);
  const left = Math.round(target - eaten);

  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }} data-testid="calorie-ring">
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--c-card-2)" strokeWidth={stroke} fill="none" />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={over ? "var(--c-warn)" : "var(--c-accent)"}
          strokeWidth={stroke}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={c}
          style={{ strokeDashoffset: dash }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[12px] font-medium uppercase tracking-wider text-ink-3">{over ? t("home.over") : t("home.left")}</span>
        <AnimatedNumber value={Math.abs(left)} className="text-[44px] font-bold leading-none" />
        <span className="mt-1 text-[13px] text-ink-3">
          {fmt(eaten)} / {fmt(target)} {t("common.kcal")}
        </span>
      </div>
    </div>
  );
}

export function MacroBar({
  label,
  eaten,
  target,
  color,
  testId,
}: {
  label: string;
  eaten: number;
  target: number;
  color: string;
  testId?: string;
}) {
  const { t } = useTranslation();
  const p = target > 0 ? Math.min(eaten / target, 1) : 0;
  return (
    <div className="min-w-0 flex-1" data-testid={testId}>
      <div className="flex items-baseline justify-between gap-1">
        <span className="truncate text-[12px] font-medium text-ink-3">{label}</span>
      </div>
      <div className="num mt-1 text-[15px] font-semibold">
        {fmt(eaten)}
        <span className="text-[12px] font-normal text-ink-3">
          /{fmt(target)} {t("common.g")}
        </span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-card-2">
        <motion.div className="h-full rounded-full" style={{ background: color }} initial={{ width: 0 }} animate={{ width: `${p * 100}%` }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }} />
      </div>
    </div>
  );
}

export function MacroLine({ p, f, c, className }: { p: number; f: number; c: number; className?: string }) {
  const { t } = useTranslation();
  return (
    <span className={cx("num text-[12px] text-ink-3", className)}>
      <span className="text-protein">{t("macros.p")}</span> {fmt(p, 1)} · <span className="text-fat">{t("macros.f")}</span> {fmt(f, 1)} ·{" "}
      <span className="text-carbs">{t("macros.c")}</span> {fmt(c, 1)}
    </span>
  );
}
