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
