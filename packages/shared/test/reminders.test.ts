import { describe, expect, it } from "vitest";
import {
  MOTIVATION_PHRASES,
  defaultReminderSettings,
  dueReminderTypes,
  isQuietTime,
  localClock,
  motivationMessage,
  nutritionMessage,
  phraseOfDay,
  reminderSettingsSchema,
  remindersInQuietHours,
  seedOf,
  timeToMinutes,
  workoutMessage,
  type LocalClock,
} from "../src/index.js";

const clock = (date: string, time: string, weekday: LocalClock["weekday"] = "mon"): LocalClock => ({ date, minutes: timeToMinutes(time), weekday });

describe("напоминания: время и часовой пояс", () => {
  it("локальное время считается в часовом поясе пользователя", () => {
    const at = new Date("2026-12-14T05:00:00Z"); // понедельник
    expect(localClock(at, "Europe/Moscow")).toEqual({ date: "2026-12-14", minutes: 8 * 60, weekday: "mon" });
    expect(localClock(at, "Asia/Vladivostok")).toEqual({ date: "2026-12-14", minutes: 15 * 60, weekday: "mon" });
    expect(localClock(at, "America/New_York")).toEqual({ date: "2026-12-14", minutes: 0, weekday: "mon" });
    expect(localClock(at, "America/Los_Angeles")).toMatchObject({ date: "2026-12-13", weekday: "sun" });
  });

  it("тихие часы, в том числе через полночь", () => {
    expect(isQuietTime(timeToMinutes("23:00"), "22:30", "07:00")).toBe(true);
    expect(isQuietTime(timeToMinutes("06:59"), "22:30", "07:00")).toBe(true);
    expect(isQuietTime(timeToMinutes("07:00"), "22:30", "07:00")).toBe(false);
    expect(isQuietTime(timeToMinutes("13:30"), "13:00", "15:00")).toBe(true);
    expect(isQuietTime(timeToMinutes("03:00"), "00:00", "00:00")).toBe(false);
  });

  it("напоминание приходит в выбранное время и в течение 30 минут после, но не раньше", () => {
    const s = defaultReminderSettings({ trainingTime: "evening" });
    expect(dueReminderTypes(s, clock("2026-12-15", "07:59", "tue"))).toEqual([]);
    expect(dueReminderTypes(s, clock("2026-12-15", "08:00", "tue"))).toEqual(["motivation"]);
    expect(dueReminderTypes(s, clock("2026-12-15", "08:29", "tue"))).toEqual(["motivation"]);
    expect(dueReminderTypes(s, clock("2026-12-15", "08:30", "tue"))).toEqual([]);
    expect(dueReminderTypes(s, clock("2026-12-15", "18:35", "tue"))).toEqual(["workout"]);
    expect(dueReminderTypes(s, clock("2026-12-15", "20:10", "tue"))).toEqual(["nutrition"]);
  });

  it("взвешивание — только в выбранный день недели", () => {
    const s = { ...defaultReminderSettings(), weighInDay: "wed" as const };
    expect(dueReminderTypes(s, clock("2026-12-15", "07:35", "tue"))).not.toContain("weigh_in");
    expect(dueReminderTypes(s, clock("2026-12-16", "07:35", "wed"))).toContain("weigh_in");
  });

  it("общий выключатель, отдельные выключатели и тихие часы отключают отправку", () => {
    const s = defaultReminderSettings();
    expect(dueReminderTypes({ ...s, enabled: false }, clock("2026-12-15", "08:00"))).toEqual([]);
    expect(dueReminderTypes({ ...s, motivationEnabled: false }, clock("2026-12-15", "08:00"))).toEqual([]);
    const late = { ...s, motivationTime: "23:00" };
    expect(dueReminderTypes(late, clock("2026-12-15", "23:05"))).toEqual([]);
    expect(remindersInQuietHours(late)).toEqual(["motivation"]);
  });

  it("время по умолчанию для тренировки берётся из анкеты; при РПП в анамнезе вечерние подсказки о еде выключены", () => {
    expect(defaultReminderSettings({ trainingTime: "morning" }).workoutTime).toBe("07:30");
    expect(defaultReminderSettings({ trainingTime: "evening" }).workoutTime).toBe("18:30");
    expect(defaultReminderSettings().nutritionEnabled).toBe(true);
    expect(defaultReminderSettings({ eatingDisorderHistory: true }).nutritionEnabled).toBe(false);
  });

  it("схема настроек проверяет формат времени", () => {
    const s = defaultReminderSettings();
    expect(reminderSettingsSchema.safeParse(s).success).toBe(true);
    expect(reminderSettingsSchema.safeParse({ ...s, workoutTime: "25:00" }).success).toBe(false);
    expect(reminderSettingsSchema.safeParse({ ...s, workoutTime: "7:00" }).success).toBe(false);
    expect(reminderSettingsSchema.safeParse({ ...s, weighInDay: "monday" }).success).toBe(false);
  });
});

describe("напоминания: тексты", () => {
  it("фраза дня не повторяется, пока не пройдёт полный круг; у разных людей — разные фразы", () => {
    const seed = seedOf("user-1");
    const seen = new Set<string>();
    for (let i = 0; i < MOTIVATION_PHRASES.length; i++) {
      const d = new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10);
      seen.add(phraseOfDay(d, seed).phrase.ru);
    }
    expect(seen.size).toBe(MOTIVATION_PHRASES.length);
    const others = ["a", "b", "c", "d", "e"].map((u) => phraseOfDay("2026-12-14", seedOf(u)).phrase.ru);
    expect(new Set(others).size).toBeGreaterThan(1);
  });

  it("утреннее сообщение: фраза, план дня, серия, имя экранировано", () => {
    const m = motivationMessage({
      locale: "ru",
      name: "Иван <b>",
      date: "2026-12-14",
      seed: 1,
      plan: { workoutTitleKey: "full_a", exerciseCount: 6, inProgress: false, hasProgram: true },
      streakDays: 5,
    });
    expect(m.text).toContain("Доброе утро, Иван &lt;b&gt;!");
    expect(m.text).toContain("«Всё тело · A»");
    expect(m.text).toContain("Серия: 5");
    expect(m.route).toBe("workouts");
    const rest = motivationMessage({ locale: "en", name: null, date: "2026-12-14", seed: 1, plan: { workoutTitleKey: null, exerciseCount: 0, inProgress: false, hasProgram: true }, streakDays: 0 });
    expect(rest.text).toContain("Rest day");
  });

  it("тренировка: не напоминаем, если сегодня её нет или она сделана; незавершённую — предлагаем продолжить", () => {
    expect(workoutMessage({ locale: "ru", plan: { workoutTitleKey: null, exerciseCount: 0, inProgress: false, hasProgram: true } })).toBeNull();
    expect(workoutMessage({ locale: "ru", plan: { workoutTitleKey: "upper_a", exerciseCount: 7, inProgress: false, hasProgram: true } })?.text).toContain("Верх тела · A");
    expect(workoutMessage({ locale: "ru", plan: { workoutTitleKey: null, exerciseCount: 0, inProgress: true, hasProgram: true } })?.route).toBe("workouts/active");
  });

  it("вечер: недобор белка с советом; сильный недобор и перебор калорий — без осуждения", () => {
    const target = { kcal: 2700, proteinG: 160 };
    const low = nutritionMessage({ locale: "ru", day: { eaten: { kcal: 1500, proteinG: 90 }, target, itemsLogged: 4, neutral: false } });
    expect(low.text).toContain("Белок: 90 из 160 г");
    expect(low.text).toContain("До нормы белка ~70 г");
    expect(low.text).toContain("не забудьте поужинать");
    const ok = nutritionMessage({ locale: "ru", day: { eaten: { kcal: 2600, proteinG: 150 }, target, itemsLogged: 5, neutral: false } });
    expect(ok.text).toContain("Белок в норме");
    const over = nutritionMessage({ locale: "ru", day: { eaten: { kcal: 3300, proteinG: 170 }, target, itemsLogged: 6, neutral: false } });
    expect(over.text).toContain("ничего страшного");
    const empty = nutritionMessage({ locale: "ru", day: { eaten: { kcal: 0, proteinG: 0 }, target, itemsLogged: 0, neutral: false } });
    expect(empty.text).toContain("пока пусто");
  });

  it("при РПП в анамнезе вечернее сообщение без цифр и оценок", () => {
    const m = nutritionMessage({ locale: "ru", day: { eaten: { kcal: 900, proteinG: 30 }, target: { kcal: 2000, proteinG: 120 }, itemsLogged: 2, neutral: true } });
    expect(m.text).not.toMatch(/\d/);
    expect(m.text).not.toMatch(/недобор|больше нормы|белк/i);
  });
});
