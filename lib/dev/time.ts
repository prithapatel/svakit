// Timestamp parsing and calendar facts in any time zone.

/** Reads seconds, milliseconds, microseconds, or nanoseconds (by digit count), or any date text. */
export function parseMoment(input: string): Date | null {
  const text = input.trim();
  if (!text) return null;
  if (/^-?\d+(\.\d+)?$/.test(text)) {
    const value = Number(text), digits = text.replace(/^-/, "").split(".")[0].length;
    const ms = digits > 16 ? value / 1e6 : digits > 13 ? value / 1e3 : digits > 10 ? value : value * 1000;
    return new Date(ms);
  }
  const date = new Date(text);
  return isNaN(date.getTime()) ? null : date;
}

/** The calendar date (year, month, day) of a moment in a time zone. */
export function zoned(date: Date, timeZone?: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(date).map((part) => [part.type, part.value]));
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day) };
}
export type Ymd = ReturnType<typeof zoned>;
export const ymd = ({ year, month, day }: Ymd) => `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
export const dayOfYear = ({ year, month, day }: Ymd) => Math.round((Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 0)) / 86400000);
export function isoWeek({ year, month, day: date }: Ymd) {
  const day = new Date(Date.UTC(year, month - 1, date));
  const weekday = day.getUTCDay() || 7;
  day.setUTCDate(day.getUTCDate() + 4 - weekday);
  const yearStart = new Date(Date.UTC(day.getUTCFullYear(), 0, 1));
  return `${day.getUTCFullYear()}-W${String(Math.ceil(((day.getTime() - yearStart.getTime()) / 86400000 + 1) / 7)).padStart(2, "0")}`;
}

