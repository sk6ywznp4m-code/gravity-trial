import { getExercise, type ExerciseDef } from "@form/shared";
import i18n from "./i18n";

/** Справочник упражнений — общий с API (packages/shared), названия на языке интерфейса. */
export function exerciseName(id: string): string {
  const ex = getExercise(id);
  if (!ex) return id;
  return i18n.language === "en" ? ex.nameEn : ex.nameRu;
}

export function exerciseCues(ex: ExerciseDef): string {
  return i18n.language === "en" ? ex.cuesEn : ex.cuesRu;
}

/** Формат цели подхода: «8–12» повторов или «30–45 с». */
export function repsRange(min: number, max: number): string {
  return min === max ? String(min) : `${min}–${max}`;
}

export function formatRest(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}
