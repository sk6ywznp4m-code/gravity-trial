import type { GoalDto } from "@form/shared";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

/**
 * Главный экран: путь к долгосрочной цели — тропа к вершине горы.
 * Фон, бегун (4 кадра) и фигура победителя — картинки Г1–Г3 (public/hero, промты в docs/exercise-image-prompts.md);
 * тропа поверх фона — кривая по точкам, снятым с картинки. Бегун стоит там, где вы сейчас (прогресс цели),
 * пустое кольцо — где по плану, флажки — этапы плана. При выполненной цели на вершине — фигура с поднятыми руками.
 */

const W = 360;
const H = 240;

// Точки тропы, снятые с картинки фона (1536×1024 → 360×240), → гладкая кривая Catmull-Rom.
const TRAIL: [number, number][] = [
  [70.3, 239.1],
  [80.0, 231.7],
  [80.2, 228.2],
  [82.6, 224.5],
  [87.7, 219.9],
  [93.5, 215.1],
  [99.2, 210.9],
  [105.6, 207.4],
  [112.6, 204.7],
  [119.0, 202.7],
  [124.1, 200.3],
  [128.8, 197.2],
  [133.5, 194.2],
  [138.2, 191.6],
  [142.9, 189.2],
  [147.6, 187.6],
  [152.3, 186.2],
  [157.0, 184.3],
  [161.4, 182.5],
  [165.8, 180.7],
  [170.7, 179.0],
  [175.7, 177.8],
  [180.5, 177.0],
  [185.1, 176.2],
  [189.8, 175.3],
  [194.6, 174.3],
  [199.2, 173.3],
  [203.9, 172.1],
  [208.1, 169.5],
  [210.0, 165.3],
  [210.0, 160.4],
  [212.5, 155.4],
  [218.6, 151.5],
  [224.5, 149.4],
  [229.3, 147.8],
  [234.0, 145.4],
  [237.5, 141.8],
  [236.3, 136.9],
  [230.9, 131.4],
  [228.0, 127.2],
  [231.7, 124.6],
  [239.0, 122.2],
  [244.5, 119.7],
  [246.1, 117.4],
  [242.9, 114.4],
  [238.0, 110.2],
  [239.2, 106.3],
  [244.8, 103.2],
  [248.6, 100.4],
  [242.8, 97.5],
  [234.1, 93.8],
  [244.2, 90.7],
  [252.4, 88.4],
  [244.2, 85.5],
  [239.5, 83.0],
  [248.4, 79.0],
  [254.3, 76.6],
  [258.3, 74.8],
  [253.1, 71.7],
  [246.6, 69.8],
  [254.3, 66.1],
  [260.2, 62.8],
  [264.8, 60.0],
  [257.8, 56.7],
  [249.6, 54.8],
  [246.1, 55.8],
  [249.6, 52.0],
  [253.1, 46.9],
  [255.9, 43.4],
  [257.8, 39.4],
  [259.0, 35.2],
  [258.8, 30.0],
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
  return { x: r(1) * W, y: r(2) * 70, s: 0.4 + r(3) * 0.9, d: r(4) * 4, k: 2.5 + r(5) * 3 };
}).filter((st) => st.x < 205 || st.x > 300); // не поверх вершины

const SUMMIT = { x: 258.8, y: 30 };

// Спрайт бегуна: 4 кадра в ряд (550×180 → кадр 137,5×180).
const RUN = { src: "/hero/runner.webp", w: 550, h: 180, frames: 4 };
const WIN = { src: "/hero/victory.webp", w: 111, h: 200 };
/** Перспектива: у подножия бегун крупнее, у вершины мельче. */
const runnerH = (y: number) => 18 + (y / H) * 18;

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

  // Кадр бега идёт вместе с подъёмом; направление — по ходу тропы (серпантин то влево, то вправо).
  const frame = Math.floor(shown * 90) % RUN.frames;
  const ahead = at(Math.min(1, shown + 0.006));
  const dir = ahead.x < me.x - 0.05 ? -1 : 1;
  const rh = runnerH(me.y);
  const fw = (rh * (RUN.w / RUN.frames)) / RUN.h;
  const winH = 27;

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

        {/* Фон — картинка Г1; поверх — мерцающие звёзды и дымка */}
        <image href="/hero/mountain.webp" x="0" y="0" width={W} height={H} preserveAspectRatio="xMidYMid slice" />
        {STARS.map((st, i) => (
          <circle
            key={i}
            cx={st.x}
            cy={st.y}
            r={st.s}
            fill="#fff"
            className={animated ? "hero-twinkle" : undefined}
            style={animated ? { animationDelay: `${st.d}s`, animationDuration: `${st.k}s` } : { opacity: 0.5 }}
          />
        ))}
        <ellipse cx="90" cy="170" rx="120" ry="10" fill="#bdeefa" opacity="0.08" filter="url(#gh-blur)" className={animated ? "hero-fog" : undefined} />
        <ellipse cx="300" cy="205" rx="140" ry="12" fill="#bdeefa" opacity="0.07" filter="url(#gh-blur)" className={animated ? "hero-fog2" : undefined} />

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

        {/* Вершина — цель (флаг нарисован на фоне) */}
        {done && animated && <circle cx={SUMMIT.x} cy={SUMMIT.y - 6} r="16" fill="#ffd166" opacity="0.35" className="hero-pulse" />}

        {/* План: где должны быть */}
        {goal && len > 0 && planned > 0.01 && Math.abs(planned - shown) > 0.015 && (
          <circle cx={ghost.x} cy={ghost.y} r="5" fill="none" stroke="#ffffff" strokeOpacity="0.75" strokeWidth="1.3" strokeDasharray="2 2" data-testid="hero-planned" />
        )}

        {/* Бегун (кадр меняется по мере подъёма) или победитель на вершине */}
        {tail.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r={p.r} fill="#8ff3ff" opacity={p.o} />
        ))}
        <g transform={`translate(${me.x} ${me.y})`} data-testid="hero-me" data-frame={done ? "win" : frame}>
          {animated && !done && <ellipse rx="7" ry="2.4" fill="none" stroke="#22d8f0" strokeWidth="1.2" className="hero-ring" />}
          <ellipse rx="6" ry="2" fill="#22d8f0" opacity="0.45" filter="url(#gh-glow)" />
          {done ? (
            <image href={WIN.src} x={(-WIN.w / WIN.h) * winH / 2} y={-winH + 2} width={(WIN.w / WIN.h) * winH} height={winH} />
          ) : (
            <g transform={dir < 0 ? "scale(-1 1)" : undefined}>
              <svg x={-fw / 2} y={-rh} width={fw} height={rh} viewBox={`${frame * (RUN.w / RUN.frames)} 0 ${RUN.w / RUN.frames} ${RUN.h}`} overflow="hidden">
                <image href={RUN.src} width={RUN.w} height={RUN.h} />
              </svg>
            </g>
          )}
        </g>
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
