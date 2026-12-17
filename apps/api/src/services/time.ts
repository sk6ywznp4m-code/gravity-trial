import { localDateInTz, zonedTimeToUtc } from "@form/shared";

/** Колонки @db.Date хранятся как полночь UTC. */
export function toDbDate(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000Z`);
}

export function fromDbDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function todayFor(tz: string, now = new Date()): string {
  return localDateInTz(now, tz);
}

/** Момент приёма пищи: дата + время по часовому поясу пользователя → UTC. */
export function eatenAtUtc(date: string, time: string | undefined, tz: string, now = new Date()): Date {
  if (time) return zonedTimeToUtc(date, time, tz);
  // Если время не указано: для сегодняшней даты — текущий момент, иначе полдень того дня.
  if (localDateInTz(now, tz) === date) return now;
  return zonedTimeToUtc(date, "12:00", tz);
}

export function localTimeHHMM(instant: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(instant);
}
