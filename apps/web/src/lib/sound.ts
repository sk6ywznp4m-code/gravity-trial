/**
 * Звонок окончания отдыха — синтезируется Web Audio (без звуковых файлов).
 * Браузеры разрешают звук только после касания: `unlockAudio()` вызывается при отметке подхода.
 */
let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx ??= new Ctor();
  return ctx;
}

export function unlockAudio(): void {
  const c = audio();
  if (c && c.state === "suspended") void c.resume().catch(() => undefined);
}

/** Колокольчик: два удара с обертонами и плавным затуханием (~1,6 с). */
export function playBell(): void {
  const c = audio();
  if (!c) return;
  if (c.state === "suspended") void c.resume().catch(() => undefined);
  const strike = (at: number) => {
    const master = c.createGain();
    master.gain.setValueAtTime(0.0001, at);
    master.gain.exponentialRampToValueAtTime(0.5, at + 0.01);
    master.gain.exponentialRampToValueAtTime(0.0001, at + 1.4);
    master.connect(c.destination);
    // Обертоны колокола (неравные кратности дают «металлический» тембр).
    for (const [mult, vol] of [
      [1, 0.6],
      [2.76, 0.25],
      [5.4, 0.12],
      [8.93, 0.05],
    ] as const) {
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = "sine";
      o.frequency.value = 880 * mult;
      g.gain.value = vol;
      o.connect(g).connect(master);
      o.start(at);
      o.stop(at + 1.5);
    }
  };
  const now = c.currentTime + 0.02;
  strike(now);
  strike(now + 0.35);
}
