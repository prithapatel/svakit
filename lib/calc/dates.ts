// Calendar math on whole days. Dates are handled as UTC midnight so daylight-saving
// changes never shift a day.
import { CalcError } from "./engine.ts";

const DAY = 86400000;
export const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function parseDate(text: string) {
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) throw new CalcError("Enter a full date.");
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (date.getUTCDate() !== Number(match[3])) throw new CalcError(`${text} isn’t a real date.`);
  return date;
}
export const isoDate = (date: Date) => date.toISOString().slice(0, 10);
export const longDate = (date: Date) => date.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
export const daysBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / DAY);
export const addDays = (date: Date, days: number) => new Date(date.getTime() + days * DAY);

/** Adds months, clamping to the last day (Jan 31 + 1 month = Feb 28/29). */
export function addMonths(date: Date, months: number) {
  const year = date.getUTCFullYear(), month = date.getUTCMonth() + months, day = date.getUTCDate();
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(day, last)));
}

const isWeekend = (date: Date) => date.getUTCDay() === 0 || date.getUTCDay() === 6;

/** Moves by business days (Monday–Friday), skipping any listed holidays. */
export function addBusinessDays(date: Date, days: number, holidays: Set<string> = new Set()) {
  const step = days < 0 ? -1 : 1;
  let current = date, left = Math.abs(days);
  while (left > 0) {
    current = addDays(current, step);
    if (!isWeekend(current) && !holidays.has(isoDate(current))) left--;
  }
  return current;
}

/** Calendar difference in years, months, and days (from earlier to later). */
export function calendarDiff(from: Date, to: Date) {
  const sign = to < from ? -1 : 1;
  const [a, b] = sign < 0 ? [to, from] : [from, to];
  let years = b.getUTCFullYear() - a.getUTCFullYear();
  let months = b.getUTCMonth() - a.getUTCMonth();
  let days = b.getUTCDate() - a.getUTCDate();
  if (days < 0) { months--; days += new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), 0)).getUTCDate(); }
  if (months < 0) { years--; months += 12; }
  return { years, months, days, sign };
}

export function countWorkingDays(from: Date, to: Date, options: { includeEnd: boolean; holidays: Set<string>; saturday?: boolean }) {
  const [a, b] = from <= to ? [from, to] : [to, from];
  const last = options.includeEnd ? b : addDays(b, -1);
  let working = 0, weekend = 0, holidays = 0;
  for (let day = a; day <= last; day = addDays(day, 1)) {
    const dow = day.getUTCDay();
    const off = dow === 0 || (dow === 6 && !options.saturday);
    if (off) weekend++;
    else if (options.holidays.has(isoDate(day))) holidays++;
    else working++;
  }
  return { working, weekend, holidays, total: working + weekend + holidays };
}

export function parseHolidays(text: string) {
  const set = new Set<string>();
  for (const line of text.split(/[\n,;]+/).map((l) => l.trim()).filter(Boolean)) {
    const match = line.match(/\d{4}-\d{2}-\d{2}/);
    if (!match) throw new CalcError(`“${line}” isn’t a date. Write holidays as YYYY-MM-DD, one per line.`);
    set.add(isoDate(parseDate(match[0])));
  }
  return set;
}

/** ISO 8601 week (weeks start Monday; week 1 holds the first Thursday). */
export function isoWeekOf(date: Date) {
  const thursday = addDays(date, 3 - ((date.getUTCDay() + 6) % 7));
  const year = thursday.getUTCFullYear();
  const week = 1 + Math.floor(daysBetween(new Date(Date.UTC(year, 0, 1)), thursday) / 7);
  return { year, week, weekday: ((date.getUTCDay() + 6) % 7) + 1 };
}
export const isoWeeksInYear = (year: number) => isoWeekOf(new Date(Date.UTC(year, 11, 28))).week;
/** US-style week number: weeks start Sunday and week 1 contains January 1. */
export function usWeekOf(date: Date) {
  const jan1 = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  return Math.floor((daysBetween(jan1, date) + jan1.getUTCDay()) / 7) + 1;
}
export const dayOfYearOf = (date: Date) => daysBetween(new Date(Date.UTC(date.getUTCFullYear(), 0, 1)), date) + 1;
export const isLeap = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** "2h 30m + 45m - 1:15:00" → seconds. Accepts h/m/s units, h:mm, and h:mm:ss. */
export function parseDurations(text: string) {
  const tokens = text.replace(/−/g, "-").match(/[+-]|[^+-]+/g) ?? [];
  let total = 0, sign = 1, terms = 0;
  for (const raw of tokens) {
    const token = raw.trim();
    if (!token) continue;
    if (token === "+" || token === "-") { sign = token === "-" ? -1 : 1; continue; }
    total += sign * durationSeconds(token);
    sign = 1; terms++;
  }
  if (!terms) throw new CalcError("Enter times like 1:30 + 45m or 2h 15m - 20m.");
  return { total, terms };
}
function durationSeconds(token: string) {
  if (/^\d+(?::\d{1,2}){1,2}(?:\.\d+)?$/.test(token)) {
    const parts = token.split(":").map(Number);
    return parts.length === 2 ? parts[0] * 3600 + parts[1] * 60 : parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  const units: Record<string, number> = { d: 86400, day: 86400, days: 86400, h: 3600, hr: 3600, hrs: 3600, hour: 3600, hours: 3600, m: 60, min: 60, mins: 60, minute: 60, minutes: 60, s: 1, sec: 1, secs: 1, second: 1, seconds: 1 };
  const parts = [...token.matchAll(/(\d+(?:\.\d+)?)\s*([a-z]+)/gi)];
  const rest = token.replace(/(\d+(?:\.\d+)?)\s*([a-z]+)/gi, "").trim();
  if (parts.length && !rest) {
    return parts.reduce((sum, [, value, unit]) => {
      const factor = units[unit.toLowerCase()];
      if (factor === undefined) throw new CalcError(`“${unit}” isn’t a time unit. Use d, h, m, or s.`);
      return sum + Number(value) * factor;
    }, 0);
  }
  if (/^\d+(?:\.\d+)?$/.test(token)) return Number(token) * 60; // a bare number means minutes
  throw new CalcError(`“${token}” isn’t a time. Use 1:30, 1h 30m, or 90m.`);
}

export function spelledDuration(seconds: number) {
  const s = Math.round(Math.abs(seconds));
  const parts: string[] = [];
  const add = (n: number, unit: string) => { if (n) parts.push(`${n} ${unit}${n === 1 ? "" : "s"}`); };
  add(Math.floor(s / 86400), "day"); add(Math.floor(s % 86400 / 3600), "hour"); add(Math.floor(s % 3600 / 60), "minute"); add(s % 60, "second");
  return (seconds < 0 ? "minus " : "") + (parts.join(", ") || "0 seconds");
}
