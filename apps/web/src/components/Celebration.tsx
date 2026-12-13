import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

/**
 * Праздник за награду: вспышка, залпы салюта и фонтаны искр (рисуется кодом на canvas), крупная надпись.
 * Без анимаций (настройка) — только надпись.
 */

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
  size: number;
  trail: { x: number; y: number }[];
}

const COLORS = ["#4FC3FF", "#8BE9FF", "#FFD166", "#FF6B9A", "#B388FF", "#7CF29A", "#FFFFFF"];
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)]!;

function runFireworks(canvas: HTMLCanvasElement, intensity: number, durationMs: number) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const resize = () => {
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  const W = () => window.innerWidth;
  const H = () => window.innerHeight;
  const parts: Particle[] = [];
  const rockets: { x: number; y: number; vy: number; tx: number; ty: number; color: string }[] = [];

  const burst = (x: number, y: number, color: string, n: number) => {
    for (let i = 0; i < n; i++) {
      const a = (Math.PI * 2 * i) / n + rnd(-0.08, 0.08);
      const sp = rnd(2.2, 5.2);
      parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: rnd(55, 85), color: Math.random() < 0.25 ? "#FFFFFF" : color, size: rnd(1.6, 2.8), trail: [] });
    }
  };
  const fountain = (x: number) => {
    for (let i = 0; i < 4; i++)
      parts.push({ x, y: H(), vx: rnd(-1.6, 1.6), vy: rnd(-11, -7.5), life: 0, max: rnd(60, 90), color: pick(COLORS), size: rnd(1.4, 2.4), trail: [] });
  };
  const launch = () =>
    rockets.push({ x: rnd(W() * 0.15, W() * 0.85), y: H(), vy: rnd(-13, -10), tx: 0, ty: rnd(H() * 0.12, H() * 0.42), color: pick(COLORS) });

  let frame = 0;
  let raf = 0;
  const totalFrames = (durationMs / 1000) * 60;
  const tick = () => {
    frame++;
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, W(), H());
    ctx.globalCompositeOperation = "lighter";

    if (frame < totalFrames * 0.75) {
      if (frame % Math.max(6, Math.round(22 / intensity)) === 1) launch();
      if (intensity >= 2 && frame % 3 === 0) {
        fountain(W() * 0.08);
        fountain(W() * 0.92);
      }
    }
    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i]!;
      r.y += r.vy;
      r.vy += 0.16;
      ctx.fillStyle = r.color;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 2.2, 0, Math.PI * 2);
      ctx.fill();
      if (r.y <= r.ty || r.vy >= -1.5) {
        burst(r.x, r.y, r.color, Math.round(46 + 18 * intensity));
        rockets.splice(i, 1);
      }
    }
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i]!;
      p.trail.push({ x: p.x, y: p.y });
      if (p.trail.length > 6) p.trail.shift();
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= 0.985;
      p.vy = p.vy * 0.985 + 0.07;
      p.life++;
      const alpha = Math.max(0, 1 - p.life / p.max);
      ctx.strokeStyle = p.color;
      ctx.globalAlpha = alpha * 0.55;
      ctx.lineWidth = p.size;
      ctx.beginPath();
      const t0 = p.trail[0]!;
      ctx.moveTo(t0.x, t0.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (Math.random() < 0.1 ? 1.8 : 1), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      if (p.life >= p.max || p.y > H() + 20) parts.splice(i, 1);
    }
    if (frame < totalFrames || parts.length || rockets.length) raf = requestAnimationFrame(tick);
  };
  // Первый залп — сразу, по центру.
  burst(W() / 2, H() * 0.32, pick(COLORS), 90);
  raf = requestAnimationFrame(tick);
  window.addEventListener("resize", resize);
  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener("resize", resize);
  };
}

export interface CelebrationProps {
  open: boolean;
  title: string;
  subtitle?: string;
  /** 1 — дневная награда, 2 — недельная/этап, 3 — цель (с фонтанами). */
  intensity?: 1 | 2 | 3;
  animated: boolean;
  onClose: () => void;
}

export function Celebration({ open, title, subtitle, intensity = 2, animated, onClose }: CelebrationProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const duration = 1800 + intensity * 900;

  useEffect(() => {
    if (!open) return;
    const stop = animated && ref.current ? runFireworks(ref.current, intensity, duration) : () => {};
    const timer = window.setTimeout(onClose, duration + 1400);
    return () => {
      stop();
      window.clearTimeout(timer);
    };
  }, [open, animated, intensity, duration, onClose]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[100] flex items-center justify-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          data-testid="celebration"
        >
          <div className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" />
          {animated && (
            <motion.div
              className="pointer-events-none absolute inset-0"
              style={{ background: "radial-gradient(circle at 50% 38%, rgba(255,255,255,0.95), rgba(79,195,255,0.45) 30%, transparent 65%)" }}
              initial={{ opacity: 0.95 }}
              animate={{ opacity: 0 }}
              transition={{ duration: 0.7, ease: "easeOut" }}
            />
          )}
          <canvas ref={ref} className="pointer-events-none absolute inset-0 size-full" />
          <motion.div
            className="relative px-8 text-center"
            initial={animated ? { scale: 0.4, opacity: 0 } : { opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 260, damping: 16, delay: animated ? 0.12 : 0 }}
          >
            <div className="num text-[56px] font-black leading-none tracking-tight text-white drop-shadow-[0_0_24px_rgba(79,195,255,0.9)]">{title}</div>
            {subtitle && <div className="mt-3 text-[17px] font-semibold text-white/90">{subtitle}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
