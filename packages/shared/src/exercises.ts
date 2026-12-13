/**
 * Каталог упражнений FORM AI (этап 3).
 * Метаданные нагрузки используются правилами безопасности (не ИИ): по флагам здоровья упражнения
 * с осевой нагрузкой на позвоночник, высокой нагрузкой на поясницу / колени / плечи, натуживанием
 * или ударной нагрузкой автоматически не назначаются.
 */
import type { Equipment } from "./enums.js";

export const MOVEMENT_PATTERNS = [
  "squat", // присед (колено-доминантное)
  "lunge", // выпады и шаги, одна нога
  "hinge", // задняя цепь: тазобедренный шарнир, ягодицы, бицепс бедра
  "h_push", // горизонтальный жим
  "v_push", // вертикальный жим, плечи
  "h_pull", // горизонтальная тяга
  "v_pull", // вертикальная тяга
  "core", // корпус
  "calves",
  "biceps",
  "triceps",
  "conditioning", // выносливость, «финишер»
] as const;
export type MovementPattern = (typeof MOVEMENT_PATTERNS)[number];

export const EXERCISE_LEVELS = ["beginner", "intermediate", "advanced"] as const;
export type ExerciseLevel = (typeof EXERCISE_LEVELS)[number];

/** 0 — минимальная, 1 — умеренная, 2 — высокая нагрузка на зону. */
export type StressLevel = 0 | 1 | 2;

export interface ExerciseLoad {
  /** Осевая (вертикальная) нагрузка на позвоночник: штанга на плечах, груз над головой стоя, тяжёлые тяги. */
  spinalAxial: boolean;
  lumbar: StressLevel;
  knee: StressLevel;
  shoulder: StressLevel;
  /** Тяжёлое натуживание (задержка дыхания под большим весом) — нежелательно при давлении, сердце, грыже, беременности. */
  highStrain: boolean;
  /** Прыжки и удары о пол. */
  impact: boolean;
}

export interface ExerciseDef {
  id: string;
  nameRu: string;
  nameEn: string;
  pattern: MovementPattern;
  /** Базовое многосуставное упражнение (больше подходов, дольше отдых). */
  compound: boolean;
  /**
   * Варианты необходимого оборудования: подходит любой вариант, внутри варианта нужно всё.
   * [[]] — без оборудования. "full_gym" у пользователя покрывает всё.
   */
  needs: Equipment[][];
  level: ExerciseLevel;
  /** reps — подходы на повторы; time — на время (секунды). */
  mode: "reps" | "time";
  /** Вес вводится (штанга/гантели/тренажёр). Для собственного веса — false. */
  weighted: boolean;
  /** Шаг увеличения веса, кг. */
  incrementKg: number;
  load: ExerciseLoad;
  /** Короткие подсказки по технике. */
  cuesRu: string;
  cuesEn: string;
}

const L = (p: Partial<ExerciseLoad> = {}): ExerciseLoad => ({
  spinalAxial: false,
  lumbar: 0,
  knee: 0,
  shoulder: 0,
  highStrain: false,
  impact: false,
  ...p,
});

const BW: Equipment[][] = [[]];

/** Порядок внутри паттерна — приоритет при выборе (первые — предпочтительнее при прочих равных). */
export const EXERCISES: readonly ExerciseDef[] = [
  // ── Присед ──
  { id: "back_squat", nameRu: "Приседания со штангой на спине", nameEn: "Barbell back squat", pattern: "squat", compound: true, needs: [["barbell"]], level: "intermediate", mode: "reps", weighted: true, incrementKg: 5, load: L({ spinalAxial: true, lumbar: 2, knee: 2, highStrain: true }), cuesRu: "Спина нейтральная, колени по направлению носков, глубина — пока сохраняется положение спины.", cuesEn: "Neutral spine, knees track over toes, go as deep as you can keep your back position." },
  { id: "front_squat", nameRu: "Фронтальные приседания", nameEn: "Front squat", pattern: "squat", compound: true, needs: [["barbell"]], level: "advanced", mode: "reps", weighted: true, incrementKg: 2.5, load: L({ spinalAxial: true, lumbar: 1, knee: 2, highStrain: true }), cuesRu: "Локти высоко, корпус вертикально.", cuesEn: "Elbows high, torso upright." },
  { id: "leg_press", nameRu: "Жим ногами в тренажёре", nameEn: "Leg press", pattern: "squat", compound: true, needs: [["machines"]], level: "beginner", mode: "reps", weighted: true, incrementKg: 10, load: L({ lumbar: 1, knee: 1 }), cuesRu: "Поясница прижата к спинке, не отрывайте таз внизу.", cuesEn: "Keep your lower back on the pad; don't let the hips roll up at the bottom." },
  { id: "goblet_squat", nameRu: "Гоблет-присед", nameEn: "Goblet squat", pattern: "squat", compound: true, needs: [["dumbbells"], ["kettlebell"]], level: "beginner", mode: "reps", weighted: true, incrementKg: 2, load: L({ lumbar: 1, knee: 1 }), cuesRu: "Груз у груди, локти между коленями, спина ровная.", cuesEn: "Weight at chest, elbows inside knees, flat back." },
  { id: "box_squat_bw", nameRu: "Присед на стул (с собственным весом)", nameEn: "Bodyweight box squat", pattern: "squat", compound: true, needs: BW, level: "beginner", mode: "reps", weighted: false, incrementKg: 0, load: L({ knee: 1 }), cuesRu: "Садитесь назад на стул, касание — и встаёте, не плюхаясь.", cuesEn: "Sit back to a chair, touch lightly and stand up." },
  { id: "jump_squat", nameRu: "Приседания с выпрыгиванием", nameEn: "Jump squat", pattern: "squat", compound: true, needs: BW, level: "intermediate", mode: "reps", weighted: false, incrementKg: 0, load: L({ knee: 2, impact: true }), cuesRu: "Мягкое приземление на полную стопу.", cuesEn: "Land softly on the whole foot." },

  // ── Выпады / одна нога ──
  { id: "reverse_lunge", nameRu: "Обратные выпады", nameEn: "Reverse lunge", pattern: "lunge", compound: true, needs: BW, level: "beginner", mode: "reps", weighted: false, incrementKg: 0, load: L({ knee: 1 }), cuesRu: "Шаг назад, колено передней ноги над стопой. Повторы — на каждую ногу.", cuesEn: "Step back, front knee over the foot. Reps per leg." },
  { id: "dumbbell_reverse_lunge", nameRu: "Обратные выпады с гантелями", nameEn: "Dumbbell reverse lunge", pattern: "lunge", compound: true, needs: [["dumbbells"], ["kettlebell"]], level: "beginner", mode: "reps", weighted: true, incrementKg: 2, load: L({ knee: 1 }), cuesRu: "Гантели в опущенных руках, корпус прямо. Повторы — на каждую ногу.", cuesEn: "Dumbbells at your sides, torso tall. Reps per leg." },
  { id: "step_up", nameRu: "Зашагивания на опору", nameEn: "Step-up", pattern: "lunge", compound: true, needs: BW, level: "beginner", mode: "reps", weighted: false, incrementKg: 0, load: L({ knee: 1 }), cuesRu: "Опора до колена, толкайтесь ногой на опоре.", cuesEn: "Knee-high box; drive through the top leg." },
  { id: "bulgarian_split_squat", nameRu: "Болгарские сплит-приседания", nameEn: "Bulgarian split squat", pattern: "lunge", compound: true, needs: [["bench"], ["dumbbells", "bench"]], level: "intermediate", mode: "reps", weighted: true, incrementKg: 2, load: L({ knee: 2 }), cuesRu: "Задняя нога на скамье, опускайтесь вниз, а не вперёд.", cuesEn: "Rear foot on a bench, move down, not forward." },

  // ── Задняя цепь ──
  { id: "deadlift", nameRu: "Становая тяга", nameEn: "Deadlift", pattern: "hinge", compound: true, needs: [["barbell"]], level: "intermediate", mode: "reps", weighted: true, incrementKg: 5, load: L({ spinalAxial: true, lumbar: 2, highStrain: true }), cuesRu: "Штанга у голеней, спина нейтральная, тяните ногами.", cuesEn: "Bar close to shins, neutral spine, push the floor away." },
  { id: "romanian_deadlift", nameRu: "Румынская тяга со штангой", nameEn: "Romanian deadlift", pattern: "hinge", compound: true, needs: [["barbell"]], level: "intermediate", mode: "reps", weighted: true, incrementKg: 5, load: L({ spinalAxial: true, lumbar: 2, highStrain: true }), cuesRu: "Таз назад, колени слегка согнуты, спина не округляется.", cuesEn: "Hips back, soft knees, no rounding." },
  { id: "dumbbell_rdl", nameRu: "Румынская тяга с гантелями", nameEn: "Dumbbell Romanian deadlift", pattern: "hinge", compound: true, needs: [["dumbbells"], ["kettlebell"]], level: "beginner", mode: "reps", weighted: true, incrementKg: 2, load: L({ lumbar: 2 }), cuesRu: "Гантели скользят по бёдрам, таз уходит назад.", cuesEn: "Dumbbells slide down the thighs, hips go back." },
  { id: "kettlebell_swing", nameRu: "Махи гирей", nameEn: "Kettlebell swing", pattern: "hinge", compound: true, needs: [["kettlebell"]], level: "intermediate", mode: "reps", weighted: true, incrementKg: 4, load: L({ lumbar: 2 }), cuesRu: "Движение тазом, а не руками; спина ровная.", cuesEn: "Drive with the hips, not the arms; flat back." },
  { id: "hip_thrust", nameRu: "Ягодичный мост от скамьи", nameEn: "Hip thrust", pattern: "hinge", compound: true, needs: [["barbell", "bench"], ["dumbbells", "bench"], ["bench"]], level: "beginner", mode: "reps", weighted: true, incrementKg: 5, load: L({ lumbar: 1 }), cuesRu: "Лопатки на скамье, вверху — сжать ягодицы, не прогибая поясницу.", cuesEn: "Shoulder blades on bench, squeeze glutes at the top without arching." },
  { id: "glute_bridge", nameRu: "Ягодичный мост с пола", nameEn: "Glute bridge", pattern: "hinge", compound: false, needs: BW, level: "beginner", mode: "reps", weighted: false, incrementKg: 0, load: L(), cuesRu: "Лёжа на спине, поднимайте таз за счёт ягодиц, поясница не прогибается.", cuesEn: "On your back, lift the hips with the glutes, no lower-back arch." },
  { id: "leg_curl", nameRu: "Сгибание ног в тренажёре", nameEn: "Leg curl", pattern: "hinge", compound: false, needs: [["machines"]], level: "beginner", mode: "reps", weighted: true, incrementKg: 5, load: L({ knee: 1 }), cuesRu: "Плавно, без рывков, таз прижат.", cuesEn: "Smooth, no jerking, hips pressed down." },
  { id: "back_extension", nameRu: "Гиперэкстензия", nameEn: "Back extension", pattern: "hinge", compound: false, needs: [["machines"]], level: "intermediate", mode: "reps", weighted: false, incrementKg: 0, load: L({ lumbar: 2 }), cuesRu: "Поднимайтесь до прямой линии, без переразгибания.", cuesEn: "Rise to a straight line, don't hyperextend." },

  // ── Горизонтальный жим ──
  { id: "bench_press", nameRu: "Жим штанги лёжа", nameEn: "Barbell bench press", pattern: "h_push", compound: true, needs: [["barbell", "bench"]], level: "intermediate", mode: "reps", weighted: true, incrementKg: 2.5, load: L({ shoulder: 1, highStrain: true }), cuesRu: "Лопатки сведены, стопы в пол, штанга к низу груди.", cuesEn: "Shoulder blades pinched, feet planted, bar to lower chest." },
  { id: "dumbbell_bench_press", nameRu: "Жим гантелей лёжа", nameEn: "Dumbbell bench press", pattern: "h_push", compound: true, needs: [["dumbbells", "bench"]], level: "beginner", mode: "reps", weighted: true, incrementKg: 2, load: L({ shoulder: 1 }), cuesRu: "Локти под углом ~45° к корпусу.", cuesEn: "Elbows about 45° from the torso." },
  { id: "chest_press_machine", nameRu: "Жим от груди в тренажёре", nameEn: "Machine chest press", pattern: "h_push", compound: true, needs: [["machines"]], level: "beginner", mode: "reps", weighted: true, incrementKg: 5, load: L({ shoulder: 1 }), cuesRu: "Рукояти на уровне середины груди.", cuesEn: "Handles at mid-chest height." },
  { id: "dumbbell_floor_press", nameRu: "Жим гантелей лёжа на полу", nameEn: "Dumbbell floor press", pattern: "h_push", compound: true, needs: [["dumbbells"]], level: "beginner", mode: "reps", weighted: true, incrementKg: 2, load: L(), cuesRu: "Локти касаются пола — щадящая амплитуда для плеч.", cuesEn: "Elbows touch the floor — shoulder-friendly range." },
  { id: "push_up", nameRu: "Отжимания", nameEn: "Push-up", pattern: "h_push", compound: true, needs: BW, level: "beginner", mode: "reps", weighted: false, incrementKg: 0, load: L({ shoulder: 1 }), cuesRu: "Тело прямой линией. Тяжело — с колен или руками на опоре.", cuesEn: "Body in a straight line. Too hard — from knees or hands elevated." },
  { id: "band_chest_press", nameRu: "Жим с резиной от груди", nameEn: "Band chest press", pattern: "h_push", compound: true, needs: [["resistance_bands"]], level: "beginner", mode: "reps", weighted: false, incrementKg: 0, load: L(), cuesRu: "Резина за спиной, жмите вперёд, не поднимая плечи.", cuesEn: "Band behind your back, press forward, shoulders down." },
  { id: "dips", nameRu: "Отжимания на брусьях", nameEn: "Dips", pattern: "h_push", compound: true, needs: [["full_gym"]], level: "intermediate", mode: "reps", weighted: false, incrementKg: 0, load: L({ shoulder: 2 }), cuesRu: "Не опускайтесь глубже, чем плечи комфортно позволяют.", cuesEn: "Don't go deeper than your shoulders comfortably allow." },

  // ── Вертикальный жим / плечи ──
  { id: "overhead_press", nameRu: "Жим штанги стоя", nameEn: "Overhead press", pattern: "v_push", compound: true, needs: [["barbell"]], level: "intermediate", mode: "reps", weighted: true, incrementKg: 2.5, load: L({ spinalAxial: true, lumbar: 1, shoulder: 2, highStrain: true }), cuesRu: "Ягодицы и пресс напряжены, не прогибайтесь в пояснице.", cuesEn: "Squeeze glutes and abs, don't arch your lower back." },
  { id: "dumbbell_shoulder_press", nameRu: "Жим гантелей сидя", nameEn: "Seated dumbbell press", pattern: "v_push", compound: true, needs: [["dumbbells"]], level: "beginner", mode: "reps", weighted: true, incrementKg: 2, load: L({ spinalAxial: true, shoulder: 2 }), cuesRu: "Спина на спинке, гантели над плечами.", cuesEn: "Back against the pad, dumbbells over shoulders." },
  { id: "shoulder_press_machine", nameRu: "Жим вверх в тренажёре", nameEn: "Machine shoulder press", pattern: "v_push", compound: true, needs: [["machines"]], level: "beginner", mode: "reps", weighted: true, incrementKg: 5, load: L({ shoulder: 2 }), cuesRu: "Спина прижата, без рывков.", cuesEn: "Back pressed in, no jerking." },
  { id: "pike_push_up", nameRu: "Отжимания «уголком»", nameEn: "Pike push-up", pattern: "v_push", compound: true, needs: BW, level: "intermediate", mode: "reps", weighted: false, incrementKg: 0, load: L({ shoulder: 2 }), cuesRu: "Таз высоко, голова опускается между руками.", cuesEn: "Hips high, head goes between the hands." },
  { id: "lateral_raise", nameRu: "Махи в стороны", nameEn: "Lateral raise", pattern: "v_push", compound: false, needs: [["dumbbells"], ["resistance_bands"]], level: "beginner", mode: "reps", weighted: true, incrementKg: 1, load: L({ shoulder: 1 }), cuesRu: "До уровня плеч, локти чуть согнуты, без раскачки.", cuesEn: "To shoulder height, slight elbow bend, no swinging." },

  // ── Горизонтальная тяга ──
  { id: "barbell_row", nameRu: "Тяга штанги в наклоне", nameEn: "Barbell row", pattern: "h_pull", compound: true, needs: [["barbell"]], level: "intermediate", mode: "reps", weighted: true, incrementKg: 2.5, load: L({ lumbar: 2, highStrain: true }), cuesRu: "Наклон ~45°, спина ровная, тяните к животу.", cuesEn: "About 45° lean, flat back, pull to the belly." },
  { id: "chest_supported_row", nameRu: "Тяга гантелей с упором грудью", nameEn: "Chest-supported dumbbell row", pattern: "h_pull", compound: true, needs: [["dumbbells", "bench"]], level: "beginner", mode: "reps", weighted: true, incrementKg: 2, load: L(), cuesRu: "Грудь на наклонной скамье — поясница разгружена.", cuesEn: "Chest on an incline bench — lower back unloaded." },
  { id: "one_arm_dumbbell_row", nameRu: "Тяга гантели одной рукой с опорой", nameEn: "One-arm dumbbell row", pattern: "h_pull", compound: true, needs: [["dumbbells"]], level: "beginner", mode: "reps", weighted: true, incrementKg: 2, load: L({ lumbar: 1 }), cuesRu: "Свободной рукой упор в скамью или колено, спина ровная. Повторы — на каждую руку.", cuesEn: "Support with the free hand, flat back. Reps per arm." },
  { id: "seated_cable_row", nameRu: "Горизонтальная тяга в тренажёре", nameEn: "Seated cable row", pattern: "h_pull", compound: true, needs: [["machines"]], level: "beginner", mode: "reps", weighted: true, incrementKg: 5, load: L({ lumbar: 1 }), cuesRu: "Корпус неподвижен, тяните локтями назад.", cuesEn: "Torso still, drive elbows back." },
  { id: "band_row", nameRu: "Тяга резины к поясу", nameEn: "Band row", pattern: "h_pull", compound: true, needs: [["resistance_bands"]], level: "beginner", mode: "reps", weighted: false, incrementKg: 0, load: L(), cuesRu: "Сводите лопатки в конце движения.", cuesEn: "Squeeze the shoulder blades at the end." },
  { id: "prone_y_raise", nameRu: "Подъёмы рук лёжа на животе (Y)", nameEn: "Prone Y raise", pattern: "h_pull", compound: false, needs: BW, level: "beginner", mode: "reps", weighted: false, incrementKg: 0, load: L(), cuesRu: "Лёжа на животе, руки буквой Y поднимаются за счёт лопаток; поясница расслаблена.", cuesEn: "Face down, raise arms in a Y using the shoulder blades; relaxed lower back." },

  // ── Вертикальная тяга ──
  { id: "pull_up", nameRu: "Подтягивания", nameEn: "Pull-up", pattern: "v_pull", compound: true, needs: [["pullup_bar"]], level: "intermediate", mode: "reps", weighted: false, incrementKg: 0, load: L({ shoulder: 1 }), cuesRu: "Из виса, без раскачки, подбородок над перекладиной.", cuesEn: "From a dead hang, no kipping, chin over the bar." },
  { id: "negative_pull_up", nameRu: "Негативные подтягивания", nameEn: "Negative pull-up", pattern: "v_pull", compound: true, needs: [["pullup_bar"]], level: "beginner", mode: "reps", weighted: false, incrementKg: 0, load: L({ shoulder: 1 }), cuesRu: "Запрыгните вверх и опускайтесь медленно, 3–5 секунд.", cuesEn: "Jump to the top and lower slowly, 3–5 seconds." },
  { id: "lat_pulldown", nameRu: "Тяга верхнего блока", nameEn: "Lat pulldown", pattern: "v_pull", compound: true, needs: [["machines"]], level: "beginner", mode: "reps", weighted: true, incrementKg: 5, load: L({ shoulder: 1 }), cuesRu: "К верху груди, без отклонения корпуса назад.", cuesEn: "To upper chest, don't lean back." },
  { id: "band_pulldown", nameRu: "Тяга резины сверху", nameEn: "Band pulldown", pattern: "v_pull", compound: true, needs: [["resistance_bands"]], level: "beginner", mode: "reps", weighted: false, incrementKg: 0, load: L(), cuesRu: "Резина закреплена вверху, тяните локти вниз к рёбрам.", cuesEn: "Band anchored high, pull elbows down to ribs." },

  // ── Корпус ──
  { id: "dead_bug", nameRu: "«Мёртвый жук»", nameEn: "Dead bug", pattern: "core", compound: false, needs: BW, level: "beginner", mode: "reps", weighted: false, incrementKg: 0, load: L(), cuesRu: "Поясница прижата к полу, медленно выпрямляйте противоположные руку и ногу.", cuesEn: "Lower back on the floor, slowly extend opposite arm and leg." },
  { id: "bird_dog", nameRu: "«Птица-собака»", nameEn: "Bird dog", pattern: "core", compound: false, needs: BW, level: "beginner", mode: "reps", weighted: false, incrementKg: 0, load: L(), cuesRu: "На четвереньках, вытяните противоположные руку и ногу, корпус неподвижен.", cuesEn: "On all fours, extend opposite arm and leg, torso still." },
  { id: "plank", nameRu: "Планка", nameEn: "Plank", pattern: "core", compound: false, needs: BW, level: "beginner", mode: "time", weighted: false, incrementKg: 0, load: L(), cuesRu: "Прямая линия от головы до пяток, дышите ровно.", cuesEn: "Straight line head to heels, breathe steadily." },
  { id: "side_plank", nameRu: "Боковая планка", nameEn: "Side plank", pattern: "core", compound: false, needs: BW, level: "beginner", mode: "time", weighted: false, incrementKg: 0, load: L({ shoulder: 1 }), cuesRu: "Таз не провисает. Время — на каждую сторону.", cuesEn: "Don't let the hips sag. Time per side." },
  { id: "pallof_press", nameRu: "Паллоф-пресс", nameEn: "Pallof press", pattern: "core", compound: false, needs: [["resistance_bands"], ["machines"]], level: "beginner", mode: "reps", weighted: false, incrementKg: 0, load: L(), cuesRu: "Резина сбоку, выжимайте вперёд, не давая корпусу повернуться.", cuesEn: "Band from the side, press out without letting the torso rotate." },
  { id: "hanging_knee_raise", nameRu: "Подъём коленей в висе", nameEn: "Hanging knee raise", pattern: "core", compound: false, needs: [["pullup_bar"]], level: "intermediate", mode: "reps", weighted: false, incrementKg: 0, load: L({ lumbar: 1, shoulder: 1 }), cuesRu: "Без раскачки, подкручивайте таз.", cuesEn: "No swinging, curl the pelvis up." },

  // ── Икры и руки ──
  { id: "calf_raise", nameRu: "Подъёмы на носки", nameEn: "Calf raise", pattern: "calves", compound: false, needs: BW, level: "beginner", mode: "reps", weighted: false, incrementKg: 0, load: L(), cuesRu: "Полная амплитуда, пауза вверху.", cuesEn: "Full range, pause at the top." },
  { id: "biceps_curl", nameRu: "Сгибания на бицепс", nameEn: "Biceps curl", pattern: "biceps", compound: false, needs: [["dumbbells"], ["barbell"], ["kettlebell"], ["resistance_bands"]], level: "beginner", mode: "reps", weighted: true, incrementKg: 1, load: L(), cuesRu: "Локти у корпуса, без раскачки.", cuesEn: "Elbows at your sides, no swinging." },
  { id: "triceps_extension", nameRu: "Разгибания на трицепс", nameEn: "Triceps extension", pattern: "triceps", compound: false, needs: [["dumbbells"], ["resistance_bands"], ["machines"]], level: "beginner", mode: "reps", weighted: true, incrementKg: 1, load: L({ shoulder: 1 }), cuesRu: "Двигаются только предплечья, локти неподвижны.", cuesEn: "Only the forearms move, elbows still." },
  { id: "close_push_up", nameRu: "Отжимания узким хватом", nameEn: "Close-grip push-up", pattern: "triceps", compound: false, needs: BW, level: "intermediate", mode: "reps", weighted: false, incrementKg: 0, load: L({ shoulder: 1 }), cuesRu: "Ладони под плечами, локти вдоль корпуса.", cuesEn: "Hands under shoulders, elbows along the body." },

  // ── Выносливость ──
  { id: "shadow_boxing", nameRu: "Бой с тенью", nameEn: "Shadow boxing", pattern: "conditioning", compound: false, needs: BW, level: "beginner", mode: "time", weighted: false, incrementKg: 0, load: L({ shoulder: 1 }), cuesRu: "Лёгкие серии, работа ног, дыхание ровное.", cuesEn: "Light combinations, footwork, steady breathing." },
  { id: "mountain_climber", nameRu: "Скалолаз", nameEn: "Mountain climber", pattern: "conditioning", compound: false, needs: BW, level: "beginner", mode: "time", weighted: false, incrementKg: 0, load: L({ shoulder: 1 }), cuesRu: "Упор лёжа, поочерёдно подтягивайте колени, таз не задирайте.", cuesEn: "Plank position, drive knees in alternately, hips level." },
  { id: "burpee", nameRu: "Бёрпи", nameEn: "Burpee", pattern: "conditioning", compound: false, needs: BW, level: "intermediate", mode: "time", weighted: false, incrementKg: 0, load: L({ knee: 2, impact: true, shoulder: 1 }), cuesRu: "В своём темпе, мягкие приземления.", cuesEn: "Own pace, soft landings." },
  { id: "jumping_jacks", nameRu: "Прыжки «звёздочка»", nameEn: "Jumping jacks", pattern: "conditioning", compound: false, needs: BW, level: "beginner", mode: "time", weighted: false, incrementKg: 0, load: L({ knee: 1, impact: true }), cuesRu: "На носках, мягко.", cuesEn: "On the balls of your feet, softly." },
];

const BY_ID = new Map(EXERCISES.map((e) => [e.id, e]));

export function getExercise(id: string): ExerciseDef | undefined {
  return BY_ID.get(id);
}

export const EXERCISE_IDS = EXERCISES.map((e) => e.id);

/** Хватает ли оборудования пользователя хотя бы для одного варианта упражнения. */
export function hasEquipmentFor(ex: ExerciseDef, equipment: readonly Equipment[]): boolean {
  if (equipment.includes("full_gym")) return true;
  return ex.needs.some((variant) => variant.every((item) => item !== "full_gym" && equipment.includes(item)));
}
