/**
 * Напоминания (этап 3б): настройки пользователя, расчёт «пора ли отправлять» и тексты сообщений.
 *
 * Логика общая для всех каналов: сегодня — Telegram-бот, в будущем — push в iOS/Android.
 * Время — локальное время пользователя (часовой пояс из профиля); защита от дублей — в API
 * (одна отправка каждого типа в локальный день).
 */
import { z } from "zod";
import { WEEKDAYS, type TrainingTime, type Weekday } from "./enums.js";

export const REMINDER_TYPES = ["motivation", "workout", "nutrition", "weigh_in"] as const;
export type ReminderType = (typeof REMINDER_TYPES)[number];

/** Окно доставки: если бот был недоступен в нужную минуту, напоминание уйдёт в течение 30 минут, но не позже. */
export const REMINDER_WINDOW_MIN = 30;

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Время в формате ЧЧ:ММ");

export const reminderSettingsSchema = z.object({
  /** Общий выключатель всех напоминаний. */
  enabled: z.boolean(),
  /** Тихие часы: в это время напоминания не приходят (совпадающие начало и конец — без тихих часов). */
  quietStart: hhmm,
  quietEnd: hhmm,
  /** Утренняя мотивация и слова поддержки. */
  motivationEnabled: z.boolean(),
  motivationTime: hhmm,
  /** Тренировка — только в тренировочные дни программы. */
  workoutEnabled: z.boolean(),
  workoutTime: hhmm,
  /** Вечерний итог питания: недобор белка, калории. */
  nutritionEnabled: z.boolean(),
  nutritionTime: hhmm,
  /** Взвешивание — раз в неделю. */
  weighInEnabled: z.boolean(),
  weighInTime: hhmm,
  weighInDay: z.enum(WEEKDAYS),
});
export type ReminderSettings = z.infer<typeof reminderSettingsSchema>;

export interface ReminderSettingsDto extends ReminderSettings {
  /** Пользователь запустил бота и не заблокировал его — сообщения могут дойти. */
  botConnected: boolean;
  timeZone: string;
  /** Настройки ещё не сохранялись — показаны значения по умолчанию. */
  isDefault: boolean;
}

/** Время тренировки по умолчанию — из анкеты («утро/день/вечер»); пользователь меняет его сам. */
const WORKOUT_TIME_BY_PREF: Record<TrainingTime, string> = { morning: "07:30", day: "12:30", evening: "18:30", flexible: "18:00" };

export function defaultReminderSettings(opts: { trainingTime?: TrainingTime | null; eatingDisorderHistory?: boolean } = {}): ReminderSettings {
  return {
    enabled: true,
    quietStart: "22:30",
    quietEnd: "07:00",
    motivationEnabled: true,
    motivationTime: "08:00",
    workoutEnabled: true,
    workoutTime: WORKOUT_TIME_BY_PREF[opts.trainingTime ?? "flexible"],
    // При РПП в анамнезе (с согласием на данные о здоровье) вечерние подсказки о еде по умолчанию выключены.
    nutritionEnabled: !opts.eatingDisorderHistory,
    nutritionTime: "20:00",
    weighInEnabled: true,
    // Взвешивание — утром натощак, до завтрака.
    weighInTime: "07:30",
    weighInDay: "mon",
  };
}

export const timeToMinutes = (t: string): number => {
  const [h, m] = t.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
export const minutesToTime = (min: number): string =>
  `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

export interface LocalClock {
  /** Локальная дата YYYY-MM-DD. */
  date: string;
  /** Минуты от локальной полуночи. */
  minutes: number;
  weekday: Weekday;
}

const WD_EN: Record<string, Weekday> = { Mon: "mon", Tue: "tue", Wed: "wed", Thu: "thu", Fri: "fri", Sat: "sat", Sun: "sun" };

/** Локальные дата, время и день недели в часовом поясе пользователя. */
export function localClock(instant: Date, tz: string): LocalClock {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
  }).formatToParts(instant);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    minutes: Number(get("hour")) * 60 + Number(get("minute")),
    weekday: WD_EN[get("weekday")] ?? "mon",
  };
}

/** Попадает ли время (минуты) в тихие часы. Интервал может переходить через полночь. */
export function isQuietTime(minutes: number, quietStart: string, quietEnd: string): boolean {
  const s = timeToMinutes(quietStart);
  const e = timeToMinutes(quietEnd);
  if (s === e) return false;
  return s < e ? minutes >= s && minutes < e : minutes >= s || minutes < e;
}

const TIME_OF: Record<ReminderType, (s: ReminderSettings) => { on: boolean; time: string }> = {
  motivation: (s) => ({ on: s.motivationEnabled, time: s.motivationTime }),
  workout: (s) => ({ on: s.workoutEnabled, time: s.workoutTime }),
  nutrition: (s) => ({ on: s.nutritionEnabled, time: s.nutritionTime }),
  weigh_in: (s) => ({ on: s.weighInEnabled, time: s.weighInTime }),
};

/** Напоминания, которые время отправить сейчас (без проверки «уже отправлено сегодня» — это делает API). */
export function dueReminderTypes(settings: ReminderSettings, clock: LocalClock): ReminderType[] {
  if (!settings.enabled) return [];
  return REMINDER_TYPES.filter((type) => {
    const { on, time } = TIME_OF[type](settings);
    if (!on) return false;
    const at = timeToMinutes(time);
    // Окно не переходит через полночь: сообщение относится к «своему» дню.
    if (clock.minutes < at || clock.minutes - at >= REMINDER_WINDOW_MIN) return false;
    if (isQuietTime(at, settings.quietStart, settings.quietEnd)) return false;
    if (type === "weigh_in" && clock.weekday !== settings.weighInDay) return false;
    return true;
  });
}

/** Включённые напоминания, время которых попадает в тихие часы (для подсказки в настройках). */
export function remindersInQuietHours(settings: ReminderSettings): ReminderType[] {
  return REMINDER_TYPES.filter((type) => {
    const { on, time } = TIME_OF[type](settings);
    return on && isQuietTime(timeToMinutes(time), settings.quietStart, settings.quietEnd);
  });
}

// ───────────────────────────── Тексты ─────────────────────────────

export type ReminderLocale = "ru" | "en";

export interface ReminderMessage {
  /** HTML для Telegram (только <b>, <i>). */
  text: string;
  buttonText: string;
  /** Раздел Mini App: #/<route>. */
  route: string;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Мотивирующие фразы — собственные формулировки Fit AI (без приписывания цитат известным людям,
 * чтобы не ошибиться с авторством).
 */
export const MOTIVATION_PHRASES: readonly { ru: string; en: string }[] = [
  { ru: "Маленькие шаги каждый день дают большие перемены.", en: "Small steps every day add up to big changes." },
  { ru: "Не нужно быть идеальным — нужно не бросать.", en: "You don't have to be perfect — you just have to keep going." },
  { ru: "Сегодняшняя тренировка — подарок себе через месяц.", en: "Today's workout is a gift to yourself a month from now." },
  { ru: "Дисциплина — это помнить, чего ты хочешь больше всего.", en: "Discipline is remembering what you want most." },
  { ru: "Пропущенный день — не провал. Провал — сдаться.", en: "A missed day isn't failure. Quitting is." },
  { ru: "Ты сильнее, чем думаешь. Проверь это сегодня.", en: "You're stronger than you think. Prove it today." },
  { ru: "Прогресс любит регулярность, а не героизм.", en: "Progress loves consistency, not heroics." },
  { ru: "Тело меняется медленно, привычки — быстрее. Начни с привычек.", en: "Bodies change slowly, habits change faster. Start with habits." },
  { ru: "Устал — отдохни. Но не сдавайся.", en: "Tired? Rest. But don't quit." },
  { ru: "Сравнивай себя только с собой вчерашним.", en: "Compare yourself only to who you were yesterday." },
  { ru: "Даже 20 минут движения лучше, чем ноль.", en: "Even 20 minutes of movement beats zero." },
  { ru: "Результат — это сумма обычных дней, в которые ты не сдался.", en: "Results are the sum of ordinary days you didn't give up on." },
  { ru: "Ты уже сделал самое сложное — начал.", en: "You've already done the hardest part — you started." },
  { ru: "Не жди мотивации — начни, и она придёт.", en: "Don't wait for motivation — start, and it will follow." },
  { ru: "Восстановление — тоже часть тренировки.", en: "Recovery is part of training too." },
  { ru: "Еда — это топливо, а не наказание и не награда.", en: "Food is fuel — not a punishment and not a reward." },
  { ru: "Сегодня — ещё один шанс стать немного лучше.", en: "Today is another chance to get a little better." },
  { ru: "Медленно — это тоже вперёд.", en: "Slow is still forward." },
  { ru: "Твоё будущее «я» скажет спасибо за сегодняшний выбор.", en: "Future you will thank you for today's choice." },
  { ru: "Неидеальная тренировка лучше несостоявшейся.", en: "An imperfect workout beats the one that didn't happen." },
  { ru: "Цель без плана — мечта. План у тебя уже есть.", en: "A goal without a plan is a wish. You already have a plan." },
  { ru: "Каждый день — новая страница. Сделай её хорошей.", en: "Every day is a new page. Make it a good one." },
  { ru: "Не обязательно чувствовать себя готовым, чтобы начать.", en: "You don't have to feel ready to begin." },
  { ru: "Привычка сильнее мотивации. Строй привычку.", en: "Habit outlasts motivation. Build the habit." },
  { ru: "Вода, сон, белок, движение — четыре опоры твоей формы.", en: "Water, sleep, protein, movement — the four pillars of your shape." },
  { ru: "Неидеальная неделя — тоже неделя прогресса.", en: "An imperfect week is still a week of progress." },
  { ru: "Гордись тем, что ты делаешь для себя.", en: "Be proud of what you do for yourself." },
  { ru: "Трудно сегодня — легче завтра.", en: "Hard today, easier tomorrow." },
  { ru: "Ты тренируешься не ради цифр, а ради себя.", en: "You don't train for the numbers — you train for yourself." },
  { ru: "Один хороший выбор тянет за собой следующий.", en: "One good choice leads to the next." },
  { ru: "Сделай сегодня то, за что завтра скажешь себе спасибо.", en: "Do something today you'll thank yourself for tomorrow." },
  { ru: "Сомневаешься — сделай хотя бы разминку.", en: "In doubt? Just do the warm-up." },
  { ru: "Твой темп — правильный темп.", en: "Your pace is the right pace." },
  { ru: "Падать можно. Главное — вставать.", en: "Falling is fine. Getting back up is what matters." },
  { ru: "Мышцы растут в отдыхе, характер — в регулярности.", en: "Muscles grow during rest; character grows through consistency." },
  { ru: "Каждый шаг считается. Буквально.", en: "Every step counts. Literally." },
  { ru: "Не опускай руки — лучше подними гантели.", en: "Don't give up — pick up the dumbbells instead." },
  { ru: "Ты здесь, потому что решил измениться. Это уже победа.", en: "You're here because you decided to change. That's already a win." },
  { ru: "Отдыхай, когда нужно, но возвращайся.", en: "Rest when you need to, but come back." },
  { ru: "Сила — в том, чтобы продолжать, когда хочется остановиться.", en: "Strength is keeping going when you want to stop." },
];

export const SUPPORT_PHRASES: readonly { ru: string; en: string }[] = [
  { ru: "Ты справишься — шаг за шагом.", en: "You've got this — one step at a time." },
  { ru: "Не сдавайся — у тебя получается.", en: "Don't give up — you're doing great." },
  { ru: "Верю в тебя 💙", en: "I believe in you 💙" },
  { ru: "Ты на верном пути.", en: "You're on the right track." },
  { ru: "Каждый день ты становишься сильнее.", en: "You get stronger every day." },
  { ru: "Береги себя и двигайся вперёд.", en: "Take care of yourself and keep moving forward." },
  { ru: "Горжусь твоим упорством!", en: "Proud of your persistence!" },
  { ru: "Даже маленький шаг сегодня — это шаг.", en: "Even a small step today is still a step." },
  { ru: "Главное — не останавливаться.", en: "The key is not to stop." },
  { ru: "Если будут вопросы — спроси ИИ-тренера в приложении.", en: "Questions? Ask the AI coach in the app." },
  { ru: "Хорошего дня и бодрого настроения!", en: "Have a great, energetic day!" },
];

/** Стабильный номер пользователя для перемешивания фраз (у разных людей в один день — разные фразы). */
export function seedOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

const epochDay = (isoDate: string) => Math.floor(Date.parse(`${isoDate}T00:00:00Z`) / 86_400_000);

/** Фраза дня: подряд не повторяется, полный круг — через MOTIVATION_PHRASES.length дней. */
export function phraseOfDay(isoDate: string, seed: number) {
  const day = epochDay(isoDate);
  return {
    phrase: MOTIVATION_PHRASES[(day + seed) % MOTIVATION_PHRASES.length]!,
    support: SUPPORT_PHRASES[(day * 7 + (seed >>> 8)) % SUPPORT_PHRASES.length]!,
  };
}

/** Названия тренировочных дней для сообщений (те же, что в Mini App). */
export const WORKOUT_DAY_TITLES: Record<string, { ru: string; en: string }> = {
  full_a: { ru: "Всё тело · A", en: "Full body · A" },
  full_b: { ru: "Всё тело · B", en: "Full body · B" },
  full_c: { ru: "Всё тело · C", en: "Full body · C" },
  upper_a: { ru: "Верх тела · A", en: "Upper body · A" },
  upper_b: { ru: "Верх тела · B", en: "Upper body · B" },
  lower_a: { ru: "Низ тела · A", en: "Lower body · A" },
  lower_b: { ru: "Низ тела · B", en: "Lower body · B" },
};
const dayTitle = (key: string, l: ReminderLocale) => WORKOUT_DAY_TITLES[key]?.[l] ?? key;

export interface TodayPlan {
  /** Ключ названия тренировки, если сегодня тренировка по плану и она ещё не сделана. */
  workoutTitleKey: string | null;
  exerciseCount: number;
  inProgress: boolean;
  hasProgram: boolean;
}

export function motivationMessage(o: { locale: ReminderLocale; name: string | null; date: string; seed: number; plan: TodayPlan; streakDays: number }): ReminderMessage {
  const { phrase, support } = phraseOfDay(o.date, o.seed);
  const ru = o.locale === "ru";
  const hello = ru ? `☀️ Доброе утро${o.name ? `, ${esc(o.name)}` : ""}!` : `☀️ Good morning${o.name ? `, ${esc(o.name)}` : ""}!`;
  const lines = [hello, "", `<i>«${esc(phrase[o.locale])}»</i>`, ""];
  if (o.plan.workoutTitleKey) {
    lines.push(
      ru
        ? `Сегодня по плану тренировка <b>«${esc(dayTitle(o.plan.workoutTitleKey, "ru"))}»</b>.`
        : `Today's plan: <b>${esc(dayTitle(o.plan.workoutTitleKey, "en"))}</b> workout.`,
    );
  } else if (o.plan.hasProgram) {
    lines.push(ru ? "Сегодня день восстановления: прогулка и хороший сон тоже работают на результат." : "Rest day today: a walk and good sleep work for your results too.");
  }
  if (o.streakDays >= 2) lines.push(ru ? `🔥 Серия: ${o.streakDays} дн. подряд — так держать!` : `🔥 Streak: ${o.streakDays} days in a row — keep it up!`);
  lines.push(support[o.locale]);
  return { text: lines.join("\n"), buttonText: ru ? "Открыть Fit AI" : "Open Fit AI", route: o.plan.workoutTitleKey ? "workouts" : "home" };
}

/** null — напоминать не нужно (сегодня не тренировочный день или тренировка уже сделана). */
export function workoutMessage(o: { locale: ReminderLocale; plan: TodayPlan }): ReminderMessage | null {
  const ru = o.locale === "ru";
  if (o.plan.inProgress) {
    return {
      text: ru ? "💪 Тренировка начата, но не завершена — продолжим?" : "💪 Your workout is started but not finished — shall we continue?",
      buttonText: ru ? "Продолжить" : "Continue",
      route: "workouts/active",
    };
  }
  if (!o.plan.workoutTitleKey) return null;
  const title = esc(dayTitle(o.plan.workoutTitleKey, o.locale));
  return {
    text: ru
      ? `💪 Время тренировки: <b>«${title}»</b> — ${o.plan.exerciseCount} упр.\nДаже короткая тренировка лучше пропущенной. Начнём?`
      : `💪 Workout time: <b>${title}</b> — ${o.plan.exerciseCount} exercises.\nEven a short workout beats a skipped one. Let's go?`,
    buttonText: ru ? "Начать тренировку" : "Start workout",
    route: "workouts",
  };
}

export interface DayNutrition {
  eaten: { kcal: number; proteinG: number };
  target: { kcal: number; proteinG: number } | null;
  itemsLogged: number;
  /** Без цифр и оценок (РПП в анамнезе) — только мягкое приглашение заполнить дневник. */
  neutral: boolean;
}

/** Вечерний итог питания: недобор белка, сильный недобор или перебор калорий. Без осуждения. */
export function nutritionMessage(o: { locale: ReminderLocale; day: DayNutrition }): ReminderMessage {
  const ru = o.locale === "ru";
  const button = { buttonText: ru ? "Открыть дневник" : "Open food diary", route: "nutrition" };
  const { eaten, target, itemsLogged, neutral } = o.day;
  if (neutral || !target) {
    return {
      ...button,
      text: ru
        ? "🌙 Как прошёл день? Если удобно, отметьте приёмы пищи в дневнике — без спешки."
        : "🌙 How was your day? If you like, log your meals in the diary — no rush.",
    };
  }
  if (itemsLogged === 0) {
    return {
      ...button,
      text: ru
        ? "🌙 Сегодня в дневнике пока пусто. Добавьте, что ели, — это пара минут, и будет видно, хватило ли белка."
        : "🌙 Your diary is empty today. Log what you ate — it takes a couple of minutes and shows whether you got enough protein.",
    };
  }
  const kcal = Math.round(eaten.kcal);
  const prot = Math.round(eaten.proteinG);
  const lines = [
    ru ? "🌙 <b>Итоги дня по питанию</b>" : "🌙 <b>Today's nutrition</b>",
    ru ? `Калории: ${kcal} из ${Math.round(target.kcal)} ккал` : `Calories: ${kcal} of ${Math.round(target.kcal)} kcal`,
    ru ? `Белок: ${prot} из ${Math.round(target.proteinG)} г` : `Protein: ${prot} of ${Math.round(target.proteinG)} g`,
    "",
  ];
  const proteinGap = Math.round(target.proteinG - eaten.proteinG);
  if (eaten.proteinG < target.proteinG * 0.85) {
    lines.push(
      ru
        ? `До нормы белка ~${proteinGap} г. Добрать можно ужином или перекусом: творог, курица, рыба, яйца, греческий йогурт.`
        : `About ${proteinGap} g of protein to go. Dinner or a snack can cover it: cottage cheese, chicken, fish, eggs, Greek yogurt.`,
    );
  } else {
    lines.push(ru ? "Белок в норме 👍" : "Protein is on target 👍");
  }
  if (eaten.kcal < target.kcal * 0.7) {
    lines.push(
      ru
        ? "Калорий пока заметно меньше нормы — не забудьте поужинать: сильный недобор мешает восстановлению."
        : "Calories are well below target so far — don't skip dinner: a big deficit slows recovery.",
    );
  } else if (eaten.kcal > target.kcal * 1.15) {
    lines.push(
      ru
        ? "Калорий сегодня больше нормы — ничего страшного, завтра новый день. Важна регулярность, а не один вечер."
        : "Calories are above target today — no big deal, tomorrow is a new day. Consistency matters more than one evening.",
    );
  }
  return { ...button, text: lines.join("\n") };
}

export function weighInMessage(o: { locale: ReminderLocale }): ReminderMessage {
  const ru = o.locale === "ru";
  return {
    text: ru
      ? "⚖️ Пора взвеситься. Лучше утром, натощак и после туалета — так цифры можно сравнивать между собой. Одно значение не показатель: смотрим на тренд."
      : "⚖️ Time to weigh in. Best in the morning, before eating and after the bathroom — that keeps numbers comparable. One reading isn't the story: we look at the trend.",
    buttonText: ru ? "Записать вес" : "Log weight",
    route: "progress",
  };
}
