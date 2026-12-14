import i18n from "./i18n";

const loc = () => (i18n.language === "en" ? "en-US" : "ru-RU");

export function fmt(n: number | null | undefined, digits = 0): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return new Intl.NumberFormat(loc(), { maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(n);
}

export function signed(n: number | null | undefined, digits = 1): string {
  if (n == null) return "";
  const s = fmt(Math.abs(n), digits);
  return n > 0 ? `+${s}` : n < 0 ? `−${s}` : s;
}

export function formatDate(iso: string, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }): string {
  return new Intl.DateTimeFormat(loc(), { ...opts, timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}

export function longToday(iso: string): string {
  return formatDate(iso, { weekday: "long", day: "numeric", month: "long" });
}

export function greetingKey(date = new Date()): "morning" | "day" | "evening" | "night" {
  const h = date.getHours();
  if (h < 5) return "night";
  if (h < 12) return "morning";
  if (h < 18) return "day";
  return "evening";
}

/** «5 минут назад», «3 часа назад», «вчера»; старше недели — дата. */
export function timeAgo(isoDateTime: string, now = Date.now()): string {
  const diff = Math.max(0, now - new Date(isoDateTime).getTime());
  const rtf = new Intl.RelativeTimeFormat(loc(), { numeric: "auto" });
  const min = Math.round(diff / 60_000);
  if (min < 60) return rtf.format(-Math.max(1, min), "minute");
  const h = Math.round(min / 60);
  if (h < 24) return rtf.format(-h, "hour");
  const d = Math.round(h / 24);
  if (d < 7) return rtf.format(-d, "day");
  return new Intl.DateTimeFormat(loc(), { day: "numeric", month: "short" }).format(new Date(isoDateTime));
}

/** Локальные дата и время события: «14 дек., 17:51» (withTime=false — только дата). */
export function dateTime(at: string | number, withTime = true): string {
  const opts: Intl.DateTimeFormatOptions = withTime
    ? { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }
    : { day: "numeric", month: "short", year: "numeric" };
  return new Intl.DateTimeFormat(loc(), opts).format(new Date(at));
}
