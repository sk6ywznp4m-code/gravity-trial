/**
 * Этап 4е: обучение по кнопкам при первом запуске и окно «Что нового» после обновлений.
 * Что показать — решает `introToShow` из @form/shared; отметки хранятся в настройках пользователя на сервере.
 */
import { introToShow, LATEST_RELEASE, RELEASES, unseenReleases, type MeDto, type PreferencesInput, type ReleaseId } from "@form/shared";
import { AnimatePresence, motion } from "motion/react";
import { Sparkles } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../lib/api";
import { formatDate } from "../lib/format";
import { useMe, useSession } from "../lib/session";
import { Button, Sheet } from "./ui";

/** Шаги обучения: селектор подсвечиваемой кнопки (null — карточка по центру). */
const TOUR_STEPS: { key: string; target: string | null }[] = [
  { key: "welcome", target: null },
  { key: "calories", target: '[data-testid="calorie-ring"]' },
  { key: "nutrition", target: '[data-testid="tab-nutrition"]' },
  { key: "workouts", target: '[data-testid="tab-workouts"]' },
  { key: "progress", target: '[data-testid="tab-progress"]' },
  { key: "coach", target: '[data-testid="tab-coach"]' },
  { key: "settings", target: '[data-testid="open-settings"]' },
  { key: "done", target: null },
];

/** Сохранить отметки обучения / «Что нового» (оптимистично, без всплывающих ошибок: в худшем случае окно покажется ещё раз). */
export function useSaveIntro() {
  const me = useMe();
  const { setMe } = useSession();
  return useCallback(
    async (p: Pick<PreferencesInput, "tourDone" | "seenRelease">) => {
      setMe({ ...me, preferences: { ...me.preferences, ...p } });
      try {
        setMe(await api<MeDto>("/me/preferences", { method: "PATCH", body: p }));
      } catch {
        /* повторим при следующем открытии */
      }
    },
    [me, setMe],
  );
}

type Rect = { x: number; y: number; w: number; h: number };

function useTargetRect(selector: string | null): Rect | null {
  const [rect, setRect] = useState<Rect | null>(null);
  useLayoutEffect(() => {
    if (!selector) {
      setRect(null);
      return;
    }
    let scrolled = false;
    const measure = () => {
      const el = document.querySelector(selector);
      if (!el) return setRect(null);
      if (!scrolled) {
        scrolled = true;
        el.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior });
      }
      const r = el.getBoundingClientRect();
      setRect((prev) => (prev && prev.x === r.x && prev.y === r.y && prev.w === r.width && prev.h === r.height ? prev : { x: r.x, y: r.y, w: r.width, h: r.height }));
    };
    measure();
    // Экран может ещё анимироваться и догружаться — перемеряем, пока шаг открыт.
    const id = window.setInterval(measure, 250);
    window.addEventListener("resize", measure);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("resize", measure);
    };
  }, [selector]);
  return rect;
}

export function Tour({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const [i, setI] = useState(0);
  const step = TOUR_STEPS[i]!;
  const rect = useTargetRect(step.target);
  const last = i === TOUR_STEPS.length - 1;

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const pad = 6;
  const vh = typeof window === "undefined" ? 800 : window.innerHeight;
  // Рамка не выходит за края экрана (нижняя панель вкладок прижата к краю).
  const hole = rect && (() => {
    const y = Math.max(2, rect.y - pad);
    const bottom = Math.min(vh - 2, rect.y + rect.h + pad);
    return { x: rect.x - pad, y, w: rect.w + pad * 2, h: bottom - y };
  })();
  // Карточка — с той стороны, где больше места.
  const below = hole ? hole.y + hole.h / 2 < vh / 2 : false;

  return (
    <div className="fixed inset-0 z-[70]" data-testid="tour" role="dialog" aria-modal="true" aria-label={t("intro.tour.aria")}>
      {hole ? (
        <motion.div
          className="pointer-events-none absolute rounded-[18px] border-2 border-accent"
          style={{ boxShadow: "0 0 0 9999px rgba(2,6,23,0.74)" }}
          initial={false}
          animate={{ left: hole.x, top: hole.y, width: hole.w, height: hole.h }}
          transition={{ type: "spring", stiffness: 380, damping: 36 }}
        />
      ) : (
        <div className="absolute inset-0 bg-[rgba(2,6,23,0.74)]" />
      )}
      {/* Подложка ловит нажатия: во время обучения приложение не реагирует на случайные касания. */}
      <div className="absolute inset-0" />
      <AnimatePresence mode="wait">
        <motion.div
          key={step.key}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="absolute inset-x-4 mx-auto max-w-[420px] rounded-[24px] bg-card p-5 shadow-2xl"
          style={
            hole
              ? below
                ? { top: Math.min(hole.y + hole.h + 14, vh - 230) }
                : { bottom: Math.max(vh - hole.y + 14, 16) }
              : { top: Math.max(16, vh / 2 - 130) }
          }
          data-testid={`tour-step-${step.key}`}
        >
          <div className="mb-1 flex items-center justify-between text-[12px] font-semibold text-ink-3">
            <span className="num">
              {i + 1} / {TOUR_STEPS.length}
            </span>
            {!last && (
              <button className="text-ink-3" onClick={onDone} data-testid="tour-skip">
                {t("intro.tour.skip")}
              </button>
            )}
          </div>
          <h2 className="text-[19px] font-bold tracking-tight">{t(`intro.tour.steps.${step.key}.title`)}</h2>
          <p className="mt-1.5 text-[14.5px] leading-snug text-ink-2">{t(`intro.tour.steps.${step.key}.text`)}</p>
          <div className="mt-4 flex gap-2">
            {i > 0 && !last && (
              <Button variant="secondary" className="h-11" onClick={() => setI(i - 1)} data-testid="tour-back">
                {t("intro.tour.back")}
              </Button>
            )}
            <Button block className="h-11" onClick={() => (last ? onDone() : setI(i + 1))} data-testid="tour-next">
              {last ? t("intro.tour.finish") : i === 0 ? t("intro.tour.start") : t("intro.tour.next")}
            </Button>
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

export function WhatsNewSheet({ open, ids, onClose }: { open: boolean; ids: readonly ReleaseId[]; onClose: () => void }) {
  const { t } = useTranslation();
  const dates = new Map(RELEASES.map((r) => [r.id, r.date]));
  return (
    <Sheet open={open} onClose={onClose} title={t("intro.whatsNew.title")} testId="whats-new">
      <ul className="space-y-3">
        {ids.map((id) => (
          <li key={id} className="flex gap-3 rounded-2xl bg-card p-4" data-testid={`whats-new-${id}`}>
            <Sparkles className="mt-0.5 size-5 shrink-0 text-accent" />
            <div className="min-w-0">
              <div className="text-[15px] font-semibold">{t(`intro.whatsNew.items.${id}.title`)}</div>
              <p className="mt-1 text-[13.5px] leading-snug text-ink-2">{t(`intro.whatsNew.items.${id}.text`)}</p>
              <div className="mt-1 text-[11.5px] text-ink-3">{formatDate(dates.get(id)!, { day: "numeric", month: "long" })}</div>
            </div>
          </li>
        ))}
      </ul>
      <Button block className="mt-4" onClick={onClose} data-testid="whats-new-close">
        {t("intro.whatsNew.ok")}
      </Button>
    </Sheet>
  );
}

/** Показывает обучение или «Что нового» на главной — один раз, с отметкой на сервере. */
export function IntroHost() {
  const me = useMe();
  const save = useSaveIntro();
  const mode = introToShow(me.preferences);
  // Список фиксируется при открытии, чтобы шторка не опустела во время закрытия.
  const [ids] = useState(() => unseenReleases(me.preferences.seenRelease));
  // Небольшая задержка: даём главной отрисоваться, чтобы было что подсвечивать.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setReady(true), 600);
    return () => window.clearTimeout(id);
  }, []);
  if (!ready) return null;
  if (mode === "tour") return <Tour onDone={() => void save({ tourDone: true, seenRelease: LATEST_RELEASE })} />;
  return <WhatsNewSheet open={mode === "whatsNew"} ids={ids} onClose={() => void save({ seenRelease: LATEST_RELEASE })} />;
}
