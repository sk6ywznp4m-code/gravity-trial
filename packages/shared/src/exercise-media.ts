/**
 * Медиа упражнений (этап 4а): иллюстрации техники и мышцы.
 * Картинки — два кадра (начало и конец движения) для мужской и женской фигуры:
 * /exercises/<id>_<m|f>_<0|1>.webp в apps/web/public. Мышцы совпадают с подсветкой на картинках.
 */
import type { Sex } from "./enums.js";

export const MUSCLES = [
  "quads", "glutes", "hamstrings", "adductors", "calves", "hip_flexors", "lower_back", "abs", "obliques",
  "chest", "front_delts", "side_delts", "rear_delts", "triceps", "biceps", "forearms", "lats", "upper_back", "traps",
] as const;
export type Muscle = (typeof MUSCLES)[number];

export const EXERCISE_FIGURES = ["auto", "male", "female"] as const;
export type ExerciseFigure = (typeof EXERCISE_FIGURES)[number];

/** Какую фигуру показывать: выбор пользователя или пол из профиля (по умолчанию — мужская). */
export function resolveExerciseFigure(pref: ExerciseFigure | null | undefined, sex: Sex | null | undefined): Sex {
  if (pref === "male" || pref === "female") return pref;
  return sex ?? "male";
}

/** Адреса двух кадров анимации упражнения. */
export function exerciseFrames(id: string, figure: Sex): [string, string] {
  const s = figure === "female" ? "f" : "m";
  return [`/exercises/${id}_${s}_0.webp`, `/exercises/${id}_${s}_1.webp`];
}

/** Основные (ярко-красные на картинке) и вспомогательные (светло-красные) мышцы. */
export const EXERCISE_MUSCLES: Record<string, { primary: Muscle[]; secondary: Muscle[] }> = {
  back_squat: { primary: ["quads", "glutes"], secondary: ["adductors", "hamstrings", "lower_back", "calves"] },
  front_squat: { primary: ["quads", "glutes"], secondary: ["upper_back", "abs", "adductors"] },
  leg_press: { primary: ["quads", "glutes"], secondary: ["hamstrings", "adductors"] },
  goblet_squat: { primary: ["quads", "glutes"], secondary: ["adductors", "abs", "upper_back"] },
  box_squat_bw: { primary: ["quads", "glutes"], secondary: ["hamstrings", "adductors"] },
  jump_squat: { primary: ["quads", "glutes", "calves"], secondary: ["hamstrings", "abs"] },
  reverse_lunge: { primary: ["quads", "glutes"], secondary: ["hamstrings", "adductors", "calves"] },
  dumbbell_reverse_lunge: { primary: ["quads", "glutes"], secondary: ["hamstrings", "adductors", "forearms"] },
  step_up: { primary: ["quads", "glutes"], secondary: ["hamstrings", "calves"] },
  bulgarian_split_squat: { primary: ["quads", "glutes"], secondary: ["adductors", "hamstrings"] },
  deadlift: { primary: ["glutes", "hamstrings", "lower_back"], secondary: ["quads", "traps", "forearms", "lats"] },
  romanian_deadlift: { primary: ["hamstrings", "glutes"], secondary: ["lower_back", "forearms"] },
  dumbbell_rdl: { primary: ["hamstrings", "glutes"], secondary: ["lower_back", "forearms"] },
  kettlebell_swing: { primary: ["glutes", "hamstrings"], secondary: ["lower_back", "abs", "front_delts", "side_delts", "forearms"] },
  hip_thrust: { primary: ["glutes"], secondary: ["hamstrings", "quads"] },
  glute_bridge: { primary: ["glutes"], secondary: ["hamstrings", "abs"] },
  leg_curl: { primary: ["hamstrings"], secondary: ["calves"] },
  back_extension: { primary: ["lower_back", "glutes"], secondary: ["hamstrings"] },
  bench_press: { primary: ["chest"], secondary: ["front_delts", "triceps"] },
  dumbbell_bench_press: { primary: ["chest"], secondary: ["front_delts", "triceps"] },
  chest_press_machine: { primary: ["chest"], secondary: ["front_delts", "triceps"] },
  dumbbell_floor_press: { primary: ["chest", "triceps"], secondary: ["front_delts"] },
  push_up: { primary: ["chest", "triceps"], secondary: ["front_delts", "abs"] },
  band_chest_press: { primary: ["chest"], secondary: ["front_delts", "triceps"] },
  dips: { primary: ["chest", "triceps"], secondary: ["front_delts"] },
  overhead_press: { primary: ["front_delts", "side_delts", "triceps"], secondary: ["chest", "traps", "abs"] },
  dumbbell_shoulder_press: { primary: ["front_delts", "side_delts", "triceps"], secondary: ["chest", "traps"] },
  shoulder_press_machine: { primary: ["front_delts", "side_delts", "triceps"], secondary: ["chest"] },
  pike_push_up: { primary: ["front_delts", "triceps"], secondary: ["chest", "traps"] },
  lateral_raise: { primary: ["side_delts"], secondary: ["front_delts", "traps"] },
  barbell_row: { primary: ["lats", "upper_back"], secondary: ["rear_delts", "biceps", "lower_back"] },
  chest_supported_row: { primary: ["lats", "upper_back"], secondary: ["rear_delts", "biceps"] },
  one_arm_dumbbell_row: { primary: ["lats"], secondary: ["upper_back", "rear_delts", "biceps"] },
  seated_cable_row: { primary: ["lats", "upper_back"], secondary: ["rear_delts", "biceps"] },
  band_row: { primary: ["upper_back", "lats"], secondary: ["rear_delts", "biceps"] },
  prone_y_raise: { primary: ["traps", "rear_delts"], secondary: ["upper_back"] },
  pull_up: { primary: ["lats"], secondary: ["biceps", "upper_back", "rear_delts", "forearms"] },
  negative_pull_up: { primary: ["lats"], secondary: ["biceps", "upper_back", "forearms"] },
  lat_pulldown: { primary: ["lats"], secondary: ["biceps", "upper_back", "rear_delts"] },
  band_pulldown: { primary: ["lats"], secondary: ["biceps", "upper_back"] },
  dead_bug: { primary: ["abs"], secondary: ["obliques", "hip_flexors"] },
  bird_dog: { primary: ["lower_back", "glutes"], secondary: ["abs", "front_delts", "side_delts"] },
  plank: { primary: ["abs"], secondary: ["obliques", "front_delts", "side_delts", "glutes", "quads"] },
  side_plank: { primary: ["obliques"], secondary: ["abs", "glutes", "front_delts", "side_delts"] },
  pallof_press: { primary: ["obliques", "abs"], secondary: ["front_delts", "side_delts", "glutes"] },
  hanging_knee_raise: { primary: ["abs", "hip_flexors"], secondary: ["obliques", "forearms"] },
  calf_raise: { primary: ["calves"], secondary: [] },
  biceps_curl: { primary: ["biceps"], secondary: ["forearms"] },
  triceps_extension: { primary: ["triceps"], secondary: [] },
  close_push_up: { primary: ["triceps", "chest"], secondary: ["front_delts", "abs"] },
  shadow_boxing: { primary: ["front_delts", "side_delts", "abs", "obliques"], secondary: ["chest", "triceps", "calves"] },
  mountain_climber: { primary: ["abs", "hip_flexors"], secondary: ["front_delts", "side_delts", "quads", "chest"] },
  burpee: { primary: ["quads", "glutes", "chest"], secondary: ["front_delts", "side_delts", "triceps", "abs", "calves"] },
  jumping_jacks: { primary: ["side_delts", "calves"], secondary: ["glutes", "adductors"] },
};
