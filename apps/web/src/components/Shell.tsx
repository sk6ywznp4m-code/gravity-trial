import { motion } from "motion/react";
import { Dumbbell, Home, LineChart, Sparkles, UtensilsCrossed } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Route } from "../lib/router";
import { haptic } from "../lib/telegram";
import { cx } from "./ui";

const TABS: { route: Route; icon: typeof Home; key: string }[] = [
  { route: "home", icon: Home, key: "nav.home" },
  { route: "nutrition", icon: UtensilsCrossed, key: "nav.nutrition" },
  { route: "workouts", icon: Dumbbell, key: "nav.workouts" },
  { route: "progress", icon: LineChart, key: "nav.progress" },
  { route: "coach", icon: Sparkles, key: "nav.coach" },
];

export function BottomNav({ route, onNavigate }: { route: Route; onNavigate: (r: Route) => void }) {
  const { t } = useTranslation();
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line/60 bg-bg/85 backdrop-blur-xl"
      style={{ paddingBottom: "var(--safe-bottom)" }}
      aria-label="main"
    >
      <div className="mx-auto flex h-[var(--nav-h)] max-w-[560px] items-stretch px-2">
        {TABS.map(({ route: r, icon: Icon, key }) => {
          const active = route === r;
          return (
            <button
              key={r}
              data-testid={`tab-${r}`}
              aria-current={active ? "page" : undefined}
              onClick={() => {
                if (!active) haptic.select();
                onNavigate(r);
              }}
              className="relative flex flex-1 flex-col items-center justify-center gap-1"
            >
              {active && <motion.span layoutId="tab-pill" className="absolute top-2 h-8 w-14 rounded-full bg-accent/15" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
              <Icon className={cx("relative size-[22px] transition", active ? "text-accent" : "text-ink-3")} strokeWidth={active ? 2.2 : 1.7} />
              <span className={cx("relative text-[10.5px] font-medium", active ? "text-ink" : "text-ink-3")}>{t(key)}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

export function Screen({ children, className, testId }: { children: ReactNode; className?: string; testId?: string }) {
  return (
    <motion.main
      data-testid={testId}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className={cx("pt-safe pb-nav mx-auto min-h-full max-w-[560px] px-4", className)}
    >
      {children}
    </motion.main>
  );
}

export function PageHeader({ title, right, subtitle }: { title: ReactNode; right?: ReactNode; subtitle?: ReactNode }) {
  return (
    <header className="mb-4 flex items-start justify-between gap-3 px-1">
      <div className="min-w-0">
        {subtitle && <div className="mb-0.5 text-[13px] font-medium capitalize text-ink-3">{subtitle}</div>}
        <h1 className="text-[26px] font-bold leading-tight tracking-tight [overflow-wrap:anywhere]">{title}</h1>
      </div>
      {right && <div className="flex shrink-0 items-center gap-2">{right}</div>}
    </header>
  );
}
