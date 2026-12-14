import { EXERCISE_MUSCLES, exerciseFrames, getExercise, type ExerciseFigure, type MeDto, type Sex } from "@form/shared";
import { Dumbbell } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../lib/api";
import { exerciseCues, exerciseName } from "../lib/exercises";
import { useSession } from "../lib/session";
import { cx, Segmented, Sheet } from "./ui";

/**
 * Анимация упражнения: два кадра (начало и конец движения) плавно сменяют друг друга.
 * Иллюстрации — 3D-анатомия: работающие мышцы выделены красным. Без картинки — значок гантели.
 */
export function ExerciseAnim({ id, figure, className, still }: { id: string; figure: Sex; className?: string; still?: 0 | 1 }) {
  const [broken, setBroken] = useState(false);
  const [f0, f1] = exerciseFrames(id, figure);
  if (broken) {
    return (
      <div className={cx("grid place-items-center bg-white text-slate-400", className)} data-testid="exercise-anim-missing">
        <Dumbbell className="size-1/3" />
      </div>
    );
  }
  return (
    <div className={cx("relative overflow-hidden bg-white", className)} data-testid="exercise-anim">
      <img src={still === 1 ? f1 : f0} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} className="absolute inset-0 size-full object-contain" />
      {still === undefined && <img src={f1} alt="" loading="lazy" decoding="async" className="ex-f1 absolute inset-0 size-full object-contain" />}
    </div>
  );
}

/** Маленькая анимация в списке упражнений; нажатие открывает технику. */
export function ExerciseThumb({ id, figure, onOpen }: { id: string; figure: Sex; onOpen: () => void }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={t("technique.open")}
      data-testid="exercise-thumb"
      className="shrink-0 overflow-hidden rounded-xl ring-1 ring-line/60 active:scale-95"
    >
      <ExerciseAnim id={id} figure={figure} className="h-12 w-16" />
    </button>
  );
}

/** Шторка «Техника»: крупная анимация, кадры начала и конца, мышцы и подсказки. */
export function TechniqueSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t } = useTranslation();
  const { me, setMe } = useSession();
  const def = id ? getExercise(id) : undefined;
  const muscles = id ? EXERCISE_MUSCLES[id] : undefined;
  const figure: Sex = me?.exerciseFigure ?? "male";

  const setFigure = async (f: Sex) => {
    if (!me) return;
    const pref: ExerciseFigure = f;
    setMe({ ...me, exerciseFigure: f, preferences: { ...me.preferences, exerciseFigure: pref } });
    try {
      setMe(await api<MeDto>("/me/preferences", { method: "PATCH", body: { exerciseFigure: pref } }));
    } catch {
      /* картинка уже сменилась; настройка сохранится при следующем изменении */
    }
  };

  return (
    <Sheet open={!!id} onClose={onClose} title={id ? exerciseName(id) : ""} testId="technique-sheet">
      {id && (
        <div className="space-y-4 pb-2">
          <ExerciseAnim id={id} figure={figure} className="aspect-[4/3] w-full rounded-2xl" />
          <Segmented<Sex>
            value={figure}
            onChange={(v) => void setFigure(v)}
            options={[
              { value: "male", label: t("technique.male") },
              { value: "female", label: t("technique.female") },
            ]}
          />
          <div className="grid grid-cols-2 gap-2">
            {([0, 1] as const).map((i) => (
              <figure key={i} className="overflow-hidden rounded-xl ring-1 ring-line/60">
                <ExerciseAnim id={id} figure={figure} still={i} className="aspect-square w-full" />
                <figcaption className="bg-card-2 py-1 text-center text-[12px] font-medium text-ink-2">{t(i === 0 ? "technique.start" : "technique.end")}</figcaption>
              </figure>
            ))}
          </div>
          {muscles && (
            <div data-testid="technique-muscles">
              <div className="mb-1.5 text-[13px] font-semibold">{t("technique.muscles")}</div>
              <div className="flex flex-wrap gap-1.5">
                {muscles.primary.map((m) => (
                  <span key={m} className="rounded-full bg-red-500/90 px-2.5 py-1 text-[12px] font-medium text-white">
                    {t(`muscle.${m}`)}
                  </span>
                ))}
                {muscles.secondary.map((m) => (
                  <span key={m} className="rounded-full bg-red-500/15 px-2.5 py-1 text-[12px] font-medium text-red-500">
                    {t(`muscle.${m}`)}
                  </span>
                ))}
              </div>
              <p className="mt-1.5 text-[11px] text-ink-3">{t("technique.legend")}</p>
            </div>
          )}
          {def && (
            <div>
              <div className="mb-1 text-[13px] font-semibold">{t("technique.cues")}</div>
              <p className="rounded-xl bg-card-2 p-3 text-[14px] leading-snug text-ink-2">{exerciseCues(def)}</p>
            </div>
          )}
          <p className="text-[11px] leading-snug text-ink-3">{t("technique.note")}</p>
        </div>
      )}
    </Sheet>
  );
}
