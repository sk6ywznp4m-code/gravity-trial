import type { GoalDto } from "@form/shared";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

/**
 * Главный экран: путь к долгосрочной цели — тропа к вершине горы (сцена рисуется кодом, SVG).
 * Огонёк-путник стоит там, где вы сейчас (прогресс цели), пустое кольцо — где по плану, флажки — этапы плана,
 * флаг на вершине — цель. При появлении — «камера» наезжает, путник поднимается по тропе, тропа подсвечивается.
 * Позже фон/путника можно заменить готовыми картинками (этап 4в, промты Г1–Г3 в docs/exercise-image-prompts.md).
 */

const W = 360;
const H = 240;

// Опорные точки тропы (серпантин по склону) → гладкая кривая Catmull-Rom.
const TRAIL: [number, number][] = [
  [26, 200],
  [95, 197],
  [160, 189],
  [210, 171],
  [175, 151],
  [205, 129],
  [245, 112],
  [232, 97],
  [262, 78],
  [275, 56],
  [285, 38],
];

function catmullRom(pts: [number, number][]): string {
  let d = `M ${pts[0]![0]} ${pts[0]![1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[i + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C ${c1[0]!.toFixed(1)} ${c1[1]!.toFixed(1)}, ${c2[0]!.toFixed(1)} ${c2[1]!.toFixed(1)}, ${p2[0]} ${p2[1]}`;
  }
  return d;
}
const TRAIL_D = catmullRom(TRAIL);

// Детерминированные «звёзды».
const STARS = Array.from({ length: 46 }, (_, i) => {
  const r = (n: number) => ((Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1 + 1) % 1;
  return { x: r(1) * W, y: r(2) * 120, s: 0.4 + r(3) * 1.1, d: r(4) * 4, k: 2.5 + r(5) * 3 };
});

const MAIN = "M 30 240 L 110 175 L 150 150 L 190 118 L 225 92 L 255 62 L 285 34 L 305 54 L 330 80 L 360 96 L 360 240 Z";
const SHADE = "M 285 34 L 305 54 L 330 80 L 360 96 L 360 240 L 262 240 L 270 150 L 278 90 Z";
const SNOW = "M 285 34 L 255 62 L 262 64 L 270 58 L 276 66 L 284 56 L 292 64 L 300 58 L 305 54 Z";
const FAR = "M 0 150 L 40 118 L 72 132 L 110 96 L 150 128 L 185 108 L 215 126 L 250 100 L 300 130 L 360 104 L 360 240 L 0 240 Z";
const MID = "M 0 186 L 36 160 L 70 176 L 104 150 L 132 170 L 150 162 L 150 240 L 0 240 Z";
const FRONT = "M 0 230 C 60 222, 110 236, 170 234 S 280 238, 360 228 L 360 240 L 0 240 Z";

interface Pt {
  x: number;
  y: number;
}

export interface GoalHeroProps {
  goal: GoalDto | null;
  animated: boolean;
}

export function GoalHero({ goal, animated }: GoalHeroProps) {
  const { t } = useTranslation();
  const pathRef = useRef<SVGPathElement>(null);
  const [len, setLen] = useState(0);
  const target = goal ? Math.min(1, Math.max(0, goal.progress.overall)) : 0;
  const planned = goal ? Math.min(1, Math.max(0, goal.plannedProgress)) : 0;
  const [shown, setShown] = useState(animated ? 0 : target);

  useLayoutEffect(() => {
    if (pathRef.current) setLen(pathRef.current.getTotalLength());
  }, []);

  // Подъём путника по тропе.
  useEffect(() => {
    if (!animated) {
      setShown(target);
      return;
    }
    const from = 0;
    const start = performance.now();
    const duration = 1400 + target * 1400;
    let raf = 0;
    const tick = (now: number) => {
      const k = Math.min((now - start) / duration, 1);
      const e = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
      setShown(from + (target - from) * e);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    const delay = window.setTimeout(() => (raf = requestAnimationFrame(tick)), 350);
    return () => {
      window.clearTimeout(delay);
      cancelAnimationFrame(raf);
    };
  }, [target, animated]);

  const at = useMemo(() => {
    const p = pathRef.current;
    return (f: number): Pt => {
      if (!p || !len) return { x: TRAIL[0]![0], y: TRAIL[0]![1] };
      const q = p.getPointAtLength(len * Math.min(1, Math.max(0, f)));
      return { x: q.x, y: q.y };
    };
  }, [len]);

  const me = at(shown);
  const ghost = at(planned);
  const milestones = goal?.milestones ?? [];
  const done = goal?.status === "completed" || target >= 1;
  const trailLit = len * shown;

  // «Хвост» искр за путником.
  const tail = animated && shown > 0.01 ? [0.012, 0.024, 0.036, 0.05].map((dt, i) => ({ ...at(Math.max(0, shown - dt)), o: 0.55 - i * 0.12, r: 2.6 - i * 0.45 })) : [];

  return (
    <div className="relative overflow-hidden rounded-[var(--radius-card)]" data-testid="goal-hero">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={animated ? "hero-zoom block w-full" : "block w-full"}
        role="img"
        aria-label={goal ? t(`goalPlan.horizonLong.${goal.horizon}`) : t("goalPlan.homeTitle")}
      >
        <defs>
          <linearGradient id="gh-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#040a12" />
            <stop offset="0.55" stopColor="#0a2233" />
            <stop offset="1" stopColor="#11506a" />
          </linearGradient>
          <radialGradient id="gh-moon" cx="0.18" cy="0.2" r="0.35">
            <stop offset="0" stopColor="#bdf6ff" stopOpacity="0.55" />
            <stop offset="0.25" stopColor="#22d8f0" stopOpacity="0.12" />
            <stop offset="1" stopColor="#22d8f0" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="gh-aurora" x1="0" x2="1">
            <stop offset="0" stopColor="#22d8f0" stopOpacity="0" />
            <stop offset="0.35" stopColor="#22d8f0" stopOpacity="0.55" />
            <stop offset="0.7" stopColor="#9b7bff" stopOpacity="0.45" />
            <stop offset="1" stopColor="#9b7bff" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="gh-main" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#2a6b88" />
            <stop offset="0.45" stopColor="#153c52" />
            <stop offset="1" stopColor="#0a1d2a" />
          </linearGradient>
          <linearGradient id="gh-snow" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="1" stopColor="#bdeefa" />
          </linearGradient>
          <linearGradient id="gh-trail" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0" stopColor="#22d8f0" />
            <stop offset="1" stopColor="#8ff3ff" />
          </linearGradient>
          <filter id="gh-glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id="gh-blur" x="-20%" y="-50%" width="140%" height="200%">
            <feGaussianBlur stdDeviation="8" />
          </filter>
        </defs>

        {/* Небо, свечение, звёзды, сияние */}
        <rect width={W} height={H} fill="url(#gh-sky)" />
        <rect width={W} height={H} fill="url(#gh-moon)" />
        {STARS.map((s, i) => (
          <circle
            key={i}
            cx={s.x}
            cy={s.y}
            r={s.s}
            fill="#fff"
            className={animated ? "hero-twinkle" : undefined}
            style={animated ? { animationDelay: `${s.d}s`, animationDuration: `${s.k}s` } : { opacity: 0.6 }}
          />
        ))}
        <g className={animated ? "hero-aurora" : undefined} opacity="0.5" filter="url(#gh-blur)">
          <path d="M -20 70 C 60 30, 120 90, 200 50 S 330 40, 380 60 L 380 80 C 300 70, 240 100, 180 80 S 40 70, -20 95 Z" fill="url(#gh-aurora)" />
        </g>

        {/* Горы */}
        <path d={FAR} fill="#0d2738" opacity="0.9" />
        <ellipse cx="120" cy="150" rx="120" ry="10" fill="#bdeefa" opacity="0.07" filter="url(#gh-blur)" className={animated ? "hero-fog" : undefined} />
        <path d={MAIN} fill="url(#gh-main)" />
        <path d={SHADE} fill="#06131c" opacity="0.45" />
        <path d={SNOW} fill="url(#gh-snow)" />
        <path d="M 285 34 L 305 54 L 300 58 L 292 64 L 289 50 Z" fill="#7fb6c9" opacity="0.6" />
        <path d={MID} fill="#0b2232" />
        <ellipse cx="250" cy="196" rx="150" ry="12" fill="#bdeefa" opacity="0.06" filter="url(#gh-blur)" className={animated ? "hero-fog2" : undefined} />

        {/* Тропа: вся (пунктир) и пройденная (свечение) */}
        <path ref={pathRef} d={TRAIL_D} fill="none" stroke="#ffffff" strokeOpacity="0.28" strokeWidth="1.6" strokeDasharray="3 5" strokeLinecap="round" />
        {len > 0 && (
          <path
            d={TRAIL_D}
            fill="none"
            stroke="url(#gh-trail)"
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray={`${trailLit} ${len}`}
            filter="url(#gh-glow)"
            data-testid="hero-trail"
          />
        )}

        {/* Этапы плана */}
        {len > 0 &&
          milestones.map((m) => {
            const p = at((m.index + 1) / milestones.length);
            const last = m.index === milestones.length - 1;
            if (last) return null;
            const lit = m.reached;
            return (
              <g key={m.index} transform={`translate(${p.x} ${p.y})`} data-testid={`hero-flag-${m.index}`}>
                <line x1="0" y1="0" x2="0" y2="-13" stroke={lit ? "#bff8ff" : "#7d8f9c"} strokeWidth="1.2" />
                <path d="M 0 -13 L 9 -10 L 0 -7 Z" fill={lit ? "#22d8f0" : "#41525f"} filter={lit ? "url(#gh-glow)" : undefined} />
                <circle r="1.8" fill={lit ? "#22d8f0" : "#41525f"} />
              </g>
            );
          })}

        {/* Вершина — цель */}
        <g transform="translate(285 34)">
          {done && animated && <circle r="16" fill="#ffd166" opacity="0.35" className="hero-pulse" />}
          <line x1="0" y1="0" x2="0" y2="-24" stroke="#fff4d6" strokeWidth="1.6" />
          <path d="M 0 -24 L 16 -19 L 0 -14 Z" fill="#ffd166" filter="url(#gh-glow)" className={animated ? "hero-wave" : undefined} />
        </g>

        {/* План: где должны быть */}
        {goal && len > 0 && planned > 0.01 && Math.abs(planned - shown) > 0.015 && (
          <circle cx={ghost.x} cy={ghost.y} r="5" fill="none" stroke="#ffffff" strokeOpacity="0.75" strokeWidth="1.3" strokeDasharray="2 2" data-testid="hero-planned" />
        )}

        {/* Путник */}
        {tail.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r={p.r} fill="#8ff3ff" opacity={p.o} />
        ))}
        <g transform={`translate(${me.x} ${me.y})`} data-testid="hero-me">
          {animated && <circle r="7" fill="none" stroke="#22d8f0" strokeWidth="1.4" className="hero-ring" />}
          <circle r="6.5" fill="#22d8f0" opacity="0.35" filter="url(#gh-glow)" />
          <circle r="4" fill="#22d8f0" filter="url(#gh-glow)" />
          <circle r="1.8" fill="#ffffff" />
        </g>

        {/* Передний план */}
        <path d={FRONT} fill="#050e15" />
      </svg>

      {/* Подписи поверх сцены */}
      <div className="pointer-events-none absolute left-0 top-0 p-3.5">
        <span className="rounded-full bg-black/35 px-3 py-1 text-[12px] font-semibold text-white backdrop-blur-sm">
          {goal ? t(`goalPlan.horizonLong.${goal.horizon}`) : t("goalPlan.homeTitle")}
        </span>
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent px-3.5 pb-3 pt-6 text-white">
        {goal ? (
          <div className="flex items-end justify-between gap-2">
            <div className="flex items-baseline gap-2">
              <span className="num text-[26px] font-bold leading-none" data-testid="hero-progress">
                {Math.round(shown * 100)}%
              </span>
              <span className="text-[12px] text-white/75">{t("goalPlan.daysLeft", { n: goal.daysLeft })}</span>
            </div>
            <span className="text-[12px] font-semibold" style={{ color: goal.pace === "behind" ? "#ffcf5c" : goal.pace === "ahead" ? "#5ee3a1" : "#8ff3ff" }}>
              {t(`goalPlan.pace.${goal.pace}`)}
            </span>
          </div>
        ) : (
          <div className="flex items-end justify-between gap-3">
            <div className="text-[13px] leading-snug text-white/85">{t("goalPlan.homeEmpty")}</div>
            <span className="shrink-0 rounded-full bg-accent px-3 py-1.5 text-[13px] font-semibold text-accent-ink">{t("goalPlan.homeCta")}</span>
          </div>
        )}
      </div>
    </div>
  );
}
