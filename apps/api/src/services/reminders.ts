/**
 * Напоминания (этап 3б).
 *
 * Бот раз в минуту спрашивает у API «что отправить сейчас» (`collectDueReminders`). API по часовому поясу каждого
 * пользователя решает, какие напоминания наступили, и «забирает» их записью в notification_deliveries
 * (уникально: пользователь + тип + локальный день + канал) — повторный запрос или второй экземпляр бота дубля не получат.
 * Тексты собирает код из packages/shared (цифры считает код, не ИИ). Бот отправляет и сообщает результат.
 */
import {
  addDays,
  currentStreak,
  defaultReminderSettings,
  dueReminderTypes,
  localClock,
  minutesToTime,
  motivationMessage,
  nutritionMessage,
  reminderSettingsSchema,
  seedOf,
  timeToMinutes,
  weighInMessage,
  workoutMessage,
  type ReminderLocale,
  type ReminderMessage,
  type ReminderSettings,
  type ReminderSettingsDto,
  type ReminderType,
  type TodayPlan,
  type TrainingTime,
  type Weekday,
} from "@form/shared";
import type { Db } from "../db.js";
import { Prisma } from "../generated/prisma/client.js";
import { getDiaryDay } from "./diary.js";
import { fromDbDate, toDbDate } from "./time.js";
import { hasConsent } from "./users.js";
import { getActiveProgram } from "./workouts.js";

type SettingsRow = Prisma.ReminderSettingsGetPayload<object>;

function fromRow(r: SettingsRow): ReminderSettings {
  return {
    enabled: r.enabled,
    quietStart: minutesToTime(r.quietStart),
    quietEnd: minutesToTime(r.quietEnd),
    motivationEnabled: r.motivationEnabled,
    motivationTime: minutesToTime(r.motivationTime),
    workoutEnabled: r.workoutEnabled,
    workoutTime: minutesToTime(r.workoutTime),
    nutritionEnabled: r.nutritionEnabled,
    nutritionTime: minutesToTime(r.nutritionTime),
    weighInEnabled: r.weighInEnabled,
    weighInTime: minutesToTime(r.weighInTime),
    weighInDay: r.weighInDay as Weekday,
  };
}

function toRow(s: ReminderSettings) {
  return {
    enabled: s.enabled,
    quietStart: timeToMinutes(s.quietStart),
    quietEnd: timeToMinutes(s.quietEnd),
    motivationEnabled: s.motivationEnabled,
    motivationTime: timeToMinutes(s.motivationTime),
    workoutEnabled: s.workoutEnabled,
    workoutTime: timeToMinutes(s.workoutTime),
    nutritionEnabled: s.nutritionEnabled,
    nutritionTime: timeToMinutes(s.nutritionTime),
    weighInEnabled: s.weighInEnabled,
    weighInTime: timeToMinutes(s.weighInTime),
    weighInDay: s.weighInDay,
  };
}

/** РПП в анамнезе — учитывается только при согласии на данные о здоровье. */
async function eatingDisorderHistory(db: Db, userId: string): Promise<boolean> {
  if (!(await hasConsent(db, userId, "health_data"))) return false;
  const h = await db.healthConstraint.findUnique({ where: { userId }, select: { flags: true } });
  return Boolean(h?.flags.includes("eating_disorder_history"));
}

async function defaultsFor(db: Db, userId: string, trainingTime: TrainingTime | null | undefined): Promise<ReminderSettings> {
  return defaultReminderSettings({ trainingTime, eatingDisorderHistory: await eatingDisorderHistory(db, userId) });
}

export async function getReminderSettings(db: Db, userId: string): Promise<ReminderSettingsDto> {
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { timeZone: true, botStartedAt: true, botBlockedAt: true, reminderSettings: true, profile: { select: { trainingTime: true } } },
  });
  const settings = user.reminderSettings
    ? fromRow(user.reminderSettings)
    : await defaultsFor(db, userId, user.profile?.trainingTime as TrainingTime | undefined);
  return {
    ...settings,
    botConnected: Boolean(user.botStartedAt && !user.botBlockedAt),
    timeZone: user.timeZone,
    isDefault: !user.reminderSettings,
  };
}

export async function saveReminderSettings(db: Db, userId: string, input: ReminderSettings): Promise<ReminderSettingsDto> {
  const data = toRow(reminderSettingsSchema.parse(input));
  await db.reminderSettings.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  return getReminderSettings(db, userId);
}

// ───────────────────────────── Отправка ─────────────────────────────

export interface DueReminderItem {
  deliveryId: string;
  telegramId: number;
  type: ReminderType;
  text: string;
  buttonText: string;
  route: string;
}

async function todayPlan(db: Db, userId: string, today: string): Promise<TodayPlan> {
  const { program } = await getActiveProgram(db, userId, { today });
  if (!program) return { workoutTitleKey: null, exerciseCount: 0, inProgress: false, hasProgram: false };
  const n = program.next;
  const isToday = Boolean(n?.isToday);
  return {
    workoutTitleKey: isToday ? n!.titleKey : null,
    exerciseCount: isToday ? n!.exerciseCount : 0,
    // Незавершённую тренировку напоминаем продолжить только в тренировочный день — без ежедневных повторов.
    inProgress: isToday && Boolean(n?.inProgressSessionId),
    hasProgram: true,
  };
}

async function streakDays(db: Db, userId: string, today: string): Promise<number> {
  const days = await db.activityDay.findMany({
    where: { userId, localDate: { gte: toDbDate(addDays(today, -400)) } },
    select: { localDate: true },
  });
  return currentStreak(
    days.map((d) => fromDbDate(d.localDate)),
    today,
  );
}

async function compose(
  db: Db,
  type: ReminderType,
  u: { id: string; name: string | null; locale: ReminderLocale; date: string },
): Promise<ReminderMessage | null> {
  switch (type) {
    case "motivation":
      return motivationMessage({
        locale: u.locale,
        name: u.name,
        date: u.date,
        seed: seedOf(u.id),
        plan: await todayPlan(db, u.id, u.date),
        streakDays: await streakDays(db, u.id, u.date),
      });
    case "workout":
      return workoutMessage({ locale: u.locale, plan: await todayPlan(db, u.id, u.date) });
    case "nutrition": {
      const day = await getDiaryDay(db, u.id, u.date);
      return nutritionMessage({
        locale: u.locale,
        day: {
          eaten: { kcal: day.totals.kcal, proteinG: day.totals.proteinG },
          target: day.target ? { kcal: day.target.kcal, proteinG: day.target.proteinG } : null,
          itemsLogged: day.items.length,
          neutral: await eatingDisorderHistory(db, u.id),
        },
      });
    }
    case "weigh_in":
      return weighInMessage({ locale: u.locale });
  }
}

const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

/**
 * Напоминания, которые пора отправить сейчас. Каждое возвращается не более одного раза в локальный день.
 * Получатели — только те, кто запустил бота, не заблокировал его и прошёл анкету.
 */
export async function collectDueReminders(db: Db, now = new Date(), log?: (msg: string, err: unknown) => void): Promise<DueReminderItem[]> {
  const users = await db.user.findMany({
    where: {
      telegramId: { not: null },
      botStartedAt: { not: null },
      botBlockedAt: null,
      profile: { onboardingCompletedAt: { not: null } },
      OR: [{ reminderSettings: { is: null } }, { reminderSettings: { is: { enabled: true } } }],
    },
    select: {
      id: true,
      telegramId: true,
      timeZone: true,
      firstName: true,
      languageCode: true,
      preferences: { select: { locale: true } },
      profile: { select: { displayName: true, trainingTime: true } },
      reminderSettings: true,
    },
  });

  const items: DueReminderItem[] = [];
  for (const u of users) {
    try {
      const clock = localClock(now, u.timeZone);
      const trainingTime = u.profile?.trainingTime as TrainingTime | undefined;
      // Без сохранённых настроек — значения по умолчанию; признак РПП читаем, только если подошло время вечернего сообщения.
      let settings = u.reminderSettings ? fromRow(u.reminderSettings) : defaultReminderSettings({ trainingTime });
      let due = dueReminderTypes(settings, clock);
      if (!due.length) continue;
      if (!u.reminderSettings && due.includes("nutrition")) {
        settings = await defaultsFor(db, u.id, trainingTime);
        due = dueReminderTypes(settings, clock);
      }
      const locale: ReminderLocale = (u.preferences?.locale ?? (u.languageCode?.startsWith("en") ? "en" : "ru")) === "en" ? "en" : "ru";
      const name = u.profile?.displayName?.split(" ")[0] ?? u.firstName ?? null;

      for (const type of due) {
        let deliveryId: string;
        try {
          const d = await db.notificationDelivery.create({ data: { userId: u.id, type, localDate: toDbDate(clock.date) }, select: { id: true } });
          deliveryId = d.id;
        } catch (e) {
          if (isUniqueViolation(e)) continue; // уже отправлено (или отправляется) сегодня
          throw e;
        }
        try {
          const msg = await compose(db, type, { id: u.id, name, locale, date: clock.date });
          if (!msg) {
            await db.notificationDelivery.update({ where: { id: deliveryId }, data: { status: "skipped" } });
            continue;
          }
          items.push({ deliveryId, telegramId: Number(u.telegramId), type, ...msg });
        } catch (e) {
          await db.notificationDelivery.update({ where: { id: deliveryId }, data: { status: "failed", error: String((e as Error).message).slice(0, 300) } });
          log?.(`reminder compose failed (${type})`, e);
        }
      }
    } catch (e) {
      log?.("reminders: user skipped", e);
    }
  }
  return items;
}

export type DeliveryResult = "sent" | "failed" | "blocked";

/** Результат отправки от бота. «blocked» — пользователь заблокировал бота: больше не пишем до нового /start. */
export async function reportDelivery(db: Db, deliveryId: string, result: DeliveryResult, error?: string | null): Promise<boolean> {
  const row = await db.notificationDelivery.findUnique({ where: { id: deliveryId }, select: { userId: true, status: true } });
  if (!row) return false;
  if (row.status !== "claimed") return true;
  if (result === "sent") {
    await db.notificationDelivery.update({ where: { id: deliveryId }, data: { status: "sent", sentAt: new Date() } });
    return true;
  }
  await db.notificationDelivery.update({
    where: { id: deliveryId },
    data: { status: "failed", error: (result === "blocked" ? "blocked by user" : (error ?? "send failed")).slice(0, 300) },
  });
  if (result === "blocked") await db.user.update({ where: { id: row.userId }, data: { botBlockedAt: new Date() } });
  return true;
}
