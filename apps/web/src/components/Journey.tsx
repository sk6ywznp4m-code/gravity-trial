import { motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Flag } from "lucide-react";

/**
 * «Путь к цели»: оригинальный 2D-персонаж Fit AI идёт по маршруту.
 * Положение отражает ИГРОВОЙ прогресс (XP за регулярность), а не физиологию.
 * Состояния: run — бежит к новой позиции; idle — стоит/дышит. При отключённых анимациях — статично.
 * Архитектура позволяет заменить SVG-персонажа на Lottie/3D-модель (см. ROADMAP, этап 4).
 */
const PATH = "M 16 92 C 70 92, 70 40, 130 44 S 200 96, 250 70 S 300 20, 334 26";

export function Journey({ level, progress, animated }: { level: number; progress: number; animated: boolean }) {
  const { t } = useTranslation();
  const pathRef = useRef<SVGPathElement>(null);
  const [len, setLen] = useState(0);
  const [pos, setPos] = useState({ x: 16, y: 92, angle: 0 });
  const [state, setState] = useState<"run" | "idle">(animated ? "run" : "idle");
  // Персонаж проходит маршрут за уровень; минимальный сдвиг, чтобы было видно старт.
  const target = 0.06 + Math.min(Math.max(progress, 0), 1) * 0.88;

  useLayoutEffect(() => {
    if (pathRef.current) setLen(pathRef.current.getTotalLength());
  }, []);

  useEffect(() => {
    const p = pathRef.current;
    if (!p || !len) return;
    const pointAt = (f: number) => {
      const a = p.getPointAtLength(len * f);
      const b = p.getPointAtLength(Math.min(len, len * f + 1));
      return { x: a.x, y: a.y, angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI };
    };
    if (!animated) {
      setPos(pointAt(target));
      setState("idle");
      return;
    }
    setState("run");
    const start = performance.now();
    const duration = 1600;
    let raf = 0;
    const tick = (now: number) => {
      const k = Math.min((now - start) / duration, 1);
      const eased = 1 - (1 - k) ** 3;
      setPos(pointAt(eased * target));
      if (k < 1) raf = requestAnimationFrame(tick);
      else setState("idle");
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [len, target, animated]);

  return (
    <div className="relative" data-testid="journey">
      <div className="mb-1 flex items-center justify-between">
        <span className="text-[13px] font-semibold text-ink-2">{t("home.journeyTitle")}</span>
        <span className="rounded-full bg-accent/15 px-2.5 py-1 text-[12px] font-bold text-accent">{t("home.journeyLevel", { level })}</span>
      </div>
      <svg viewBox="0 0 350 120" className="w-full overflow-visible" role="img" aria-label={t("home.journeyTitle")}>
        <defs>
          <linearGradient id="road" x1="0" x2="1">
            <stop offset="0" stopColor="var(--c-accent)" stopOpacity="0.9" />
            <stop offset="1" stopColor="var(--c-accent)" stopOpacity="0.25" />
          </linearGradient>
        </defs>
        <path d={PATH} stroke="var(--c-card-2)" strokeWidth="10" fill="none" strokeLinecap="round" />
        <path ref={pathRef} d={PATH} stroke="none" fill="none" />
        {len > 0 && (
          <path
            d={PATH}
            stroke="url(#road)"
            strokeWidth="10"
            fill="none"
            strokeLinecap="round"
            strokeDasharray={len}
            strokeDashoffset={len - len * ((pos.x - 16) / (334 - 16))}
          />
        )}
        {/* вехи маршрута */}
        {[0.25, 0.5, 0.75].map((f) => {
          const pt = pathRef.current && len ? pathRef.current.getPointAtLength(len * f) : null;
          return pt ? <circle key={f} cx={pt.x} cy={pt.y} r="4" fill={pos.x >= pt.x ? "var(--c-accent)" : "var(--c-line)"} /> : null;
        })}
        <g transform="translate(334 26)">
          <foreignObject x="-12" y="-34" width="24" height="24">
            <Flag className="size-5 text-accent" />
          </foreignObject>
        </g>
        <g transform={`translate(${pos.x} ${pos.y - 4})`}>
          <Runner state={state} flip={false} />
        </g>
      </svg>
      <p className="mt-1 text-[11px] leading-snug text-ink-3">{t("home.journeyNote")}</p>
    </div>
  );
}

/** Оригинальный персонаж Fit AI: голова-капля, корпус с акцентной полосой. */
function Runner({ state, flip }: { state: "run" | "idle"; flip: boolean }) {
  const legSwing = state === "run" ? { rotate: [28, -28, 28] } : { rotate: 0 };
  const armSwing = state === "run" ? { rotate: [-30, 30, -30] } : { rotate: [0, 4, 0] };
  const bob = state === "run" ? { y: [0, -2.5, 0] } : { y: [0, -0.8, 0] };
  const dur = state === "run" ? 0.42 : 2.4;
  return (
    <motion.g animate={bob} transition={{ duration: dur / (state === "run" ? 2 : 1), repeat: Infinity, ease: "easeInOut" }} transform={flip ? "scale(-1 1)" : undefined}>
      {/* тень */}
      <ellipse cx="0" cy="4" rx="9" ry="2.2" fill="black" opacity="0.25" />
      {/* задняя нога */}
      <motion.line x1="0" y1="-12" x2="0" y2="2" stroke="var(--c-ink-3)" strokeWidth="4" strokeLinecap="round" style={{ originX: "0px", originY: "-12px" }} animate={legSwing} transition={{ duration: dur, repeat: Infinity, ease: "easeInOut", delay: dur / 2 }} />
      {/* задняя рука */}
      <motion.line x1="0" y1="-24" x2="0" y2="-14" stroke="var(--c-ink-3)" strokeWidth="3.5" strokeLinecap="round" style={{ originX: "0px", originY: "-24px" }} animate={armSwing} transition={{ duration: dur, repeat: Infinity, ease: "easeInOut", delay: dur / 2 }} />
      {/* корпус */}
      <rect x="-5.5" y="-27" width="11" height="17" rx="5.5" fill="var(--c-ink)" />
      <rect x="-5.5" y="-20" width="11" height="3.2" fill="var(--c-accent)" />
      {/* передняя нога */}
      <motion.line x1="0" y1="-12" x2="0" y2="2" stroke="var(--c-ink)" strokeWidth="4" strokeLinecap="round" style={{ originX: "0px", originY: "-12px" }} animate={legSwing} transition={{ duration: dur, repeat: Infinity, ease: "easeInOut" }} />
      {/* передняя рука */}
      <motion.line x1="0" y1="-24" x2="0" y2="-14" stroke="var(--c-ink)" strokeWidth="3.5" strokeLinecap="round" style={{ originX: "0px", originY: "-24px" }} animate={armSwing} transition={{ duration: dur, repeat: Infinity, ease: "easeInOut" }} />
      {/* голова */}
      <circle cx="1" cy="-33" r="6" fill="var(--c-ink)" />
      <path d="M -5 -35 Q 1 -42 7 -35" stroke="var(--c-accent)" strokeWidth="2.4" fill="none" strokeLinecap="round" />
    </motion.g>
  );
}
