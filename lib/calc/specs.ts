import { CalcError, clean, money, num, numberList, percent } from "./engine.ts";
import type { CalcField, CalcOutput, CalcSpec, Inputs } from "./engine.ts";
import * as m from "./math.ts";
import * as f from "./finance.ts";
import * as d from "./dates.ts";
import { zoned, dayOfYear } from "../dev/time.ts";
import { statsSpecs } from "./stats-specs.ts";
import { designSpecs } from "./design-specs.ts";
import { businessSpecs } from "./business-specs.ts";

const n = (id: string, label: string, value: number | "", extra: Partial<Extract<CalcField, { type: "number" }>> = {}): CalcField => ({ id, label, type: "number", default: value, ...extra });
const cash = (id: string, label: string, value: number | "", extra: Partial<Extract<CalcField, { type: "money" }>> = {}): CalcField => ({ id, label, type: "money", default: value, min: 0, ...extra });
const pick = (id: string, label: string, options: [string, string][], value = options[0][0]): CalcField => ({ id, label, type: "select", options, default: value });
const seg = (id: string, label: string, options: [string, string][], value = options[0][0]): CalcField => ({ id, label, type: "segmented", options, default: value });
const currency = (value = "USD"): CalcField => ({ id: "currency", label: "Currency", type: "currency", default: value });
const rate = (id = "rate", label = "Annual interest rate", value = 7): CalcField => n(id, label, value, { unit: "%", min: 0, max: 100, step: 0.1 });
const years = (value: number, label = "Years"): CalcField => n("years", label, value, { unit: "years", min: 0, max: 100, step: 1 });
const table = (caption: string, columns: string[], rows: string[][]) => ({ caption, columns, rows });

const weekdayName = (date: Date) => d.weekdays[date.getUTCDay()];

const dateSpecs: Record<string, CalcSpec> = {
  "add-days": {
    fields: [
      { id: "start", label: "Start date", type: "date", default: "today" },
      seg("op", "Do", [["add", "Add"], ["subtract", "Subtract"]]),
      n("amount", "Amount", 30, { min: 0, max: 100000, integer: true }),
      pick("unit", "Unit", [["days", "Days"], ["business", "Business days (Mon–Fri)"], ["weeks", "Weeks"], ["months", "Months"], ["years", "Years"]]),
    ],
    compute: (v) => {
      const start = d.parseDate(v.s("start")), amount = v.n("amount") * (v.s("op") === "subtract" ? -1 : 1), unit = v.s("unit");
      const end = unit === "days" ? d.addDays(start, amount) : unit === "weeks" ? d.addDays(start, amount * 7) : unit === "business" ? d.addBusinessDays(start, amount)
        : d.addMonths(start, unit === "years" ? amount * 12 : amount);
      const days = d.daysBetween(start, end);
      return { results: [
        { label: "Result", value: d.longDate(end), primary: true },
        { label: "ISO date", value: d.isoDate(end) },
        { label: "Calendar days", value: num(Math.abs(days)) + (days < 0 ? " before" : " after") },
        { label: "Week number (ISO)", value: "Week " + d.isoWeekOf(end).week },
      ], note: unit === "months" || unit === "years" ? "Adding months keeps the day of the month, or uses the last day when that month is shorter (Jan 31 + 1 month = Feb 28)." : undefined };
    },
  },
  "age-calculator": {
    fields: [{ id: "birth", label: "Date of birth", type: "date", default: "2000-01-01" }, { id: "on", label: "Age on", type: "date", default: "today" }],
    compute: (v) => {
      const birth = d.parseDate(v.s("birth")), on = d.parseDate(v.s("on"));
      if (on < birth) throw new CalcError("The date of birth is after the “age on” date.");
      const diff = d.calendarDiff(birth, on), days = d.daysBetween(birth, on);
      let next = new Date(Date.UTC(on.getUTCFullYear(), birth.getUTCMonth(), birth.getUTCDate()));
      if (next.getUTCMonth() !== birth.getUTCMonth()) next = new Date(Date.UTC(on.getUTCFullYear(), 2, 1)); // Feb 29 birthdays fall on Mar 1
      if (next < on) next = d.addMonths(next, 12);
      const until = d.daysBetween(on, next);
      return { results: [
        { label: "Age", value: `${diff.years} years, ${diff.months} months, ${diff.days} days`, primary: true },
        { label: "Total months", value: num(diff.years * 12 + diff.months) },
        { label: "Total weeks", value: num(Math.floor(days / 7)) + (days % 7 ? ` and ${days % 7} days` : "") },
        { label: "Total days", value: num(days) },
        { label: "Next birthday", value: until === 0 ? "Today 🎉" : `In ${num(until)} days, ${weekdayName(next)}`, hint: `Turning ${diff.years + (until === 0 ? 0 : 1)}` },
        { label: "Born on a", value: weekdayName(birth) },
      ] };
    },
  },
  "date-difference": {
    fields: [{ id: "from", label: "From", type: "date", default: "today" }, { id: "to", label: "To", type: "date", default: "today", offsetDays: 100 }, { id: "end", label: "Include the end date", type: "toggle", default: false }],
    compute: (v) => {
      const from = d.parseDate(v.s("from")), to0 = d.parseDate(v.s("to"));
      const to = v.b("end") ? d.addDays(to0, to0 >= from ? 1 : -1) : to0;
      const days = d.daysBetween(from, to), diff = d.calendarDiff(from, to);
      const work = d.countWorkingDays(from, to0, { includeEnd: v.b("end"), holidays: new Set() });
      return { results: [
        { label: "Difference", value: `${num(Math.abs(days))} days`, primary: true, hint: days < 0 ? "The “to” date is earlier" : undefined },
        { label: "In years, months, days", value: `${diff.years} y, ${diff.months} m, ${diff.days} d` },
        { label: "In weeks", value: `${Math.floor(Math.abs(days) / 7)} weeks, ${Math.abs(days) % 7} days` },
        { label: "Weekdays (Mon–Fri)", value: num(work.working) },
        { label: "Hours", value: num(Math.abs(days) * 24) },
      ] };
    },
  },
  "working-days": {
    fields: [
      { id: "from", label: "Start date", type: "date", default: "today" }, { id: "to", label: "End date", type: "date", default: "today", offsetDays: 30 },
      { id: "end", label: "Include the end date", type: "toggle", default: true }, { id: "saturday", label: "Saturday is a working day", type: "toggle", default: false },
      { id: "holidays", label: "Holidays to skip", type: "text", default: "", rows: 3, placeholder: "2026-12-25\n2027-01-01", hint: "One date per line (YYYY-MM-DD)." },
    ],
    compute: (v) => {
      const from = d.parseDate(v.s("from")), to = d.parseDate(v.s("to"));
      const result = d.countWorkingDays(from, to, { includeEnd: v.b("end"), holidays: d.parseHolidays(v.s("holidays")), saturday: v.b("saturday") });
      return { results: [
        { label: "Working days", value: num(result.working), primary: true },
        { label: "Weekend days", value: num(result.weekend) }, { label: "Holidays skipped", value: num(result.holidays) },
        { label: "Calendar days", value: num(result.total) }, { label: "Working hours (8 h days)", value: num(result.working * 8) },
      ] };
    },
  },
  "duration-calculator": {
    fields: [{ id: "from", label: "Start", type: "datetime", default: "now" }, { id: "to", label: "End", type: "datetime", default: "now", offsetHours: 26.5 }],
    compute: (v) => {
      const from = new Date(v.s("from")), to = new Date(v.s("to"));
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) throw new CalcError("Enter both a start and an end.");
      const seconds = (to.getTime() - from.getTime()) / 1000;
      return { results: [
        { label: "Duration", value: d.spelledDuration(seconds), primary: true },
        { label: "Total hours", value: num(seconds / 3600, 2) }, { label: "Total minutes", value: num(seconds / 60, 0) },
        { label: "Total seconds", value: num(seconds, 0) }, { label: "Days (decimal)", value: num(seconds / 86400, 3) },
      ], note: "Uses your device’s time zone, so a daylight-saving change in between counts as the real hour gained or lost." };
    },
  },
  "time-calculator": {
    fields: [{ id: "expr", label: "Times to add or subtract", type: "text", default: "1:45 + 2h 30m - 20m + 0:12:30", rows: 3, hint: "Use + and −. Write times as 1:30, 1:30:15, 2h 15m, or 90m. A plain number counts as minutes." }],
    compute: (v) => {
      const { total, terms } = d.parseDurations(v.s("expr"));
      return { results: [
        { label: "Total", value: (total < 0 ? "−" : "") + clockLong(Math.abs(total)), primary: true, hint: `${terms} ${terms === 1 ? "time" : "times"}` },
        { label: "In words", value: d.spelledDuration(total) },
        { label: "Decimal hours", value: num(total / 3600, 4) }, { label: "Minutes", value: num(total / 60, 2) }, { label: "Seconds", value: num(total, 0) },
      ] };
    },
  },
  "week-number": {
    fields: [{ id: "date", label: "Date", type: "date", default: "today" }],
    compute: (v) => {
      const date = d.parseDate(v.s("date")), iso = d.isoWeekOf(date);
      const monday = d.addDays(date, -(iso.weekday - 1)), sunday = d.addDays(monday, 6);
      const short = (x: Date) => x.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
      return { results: [
        { label: "ISO week", value: `Week ${iso.week}`, primary: true, hint: `${iso.year}-W${String(iso.week).padStart(2, "0")}-${iso.weekday}` },
        { label: "Week runs", value: `${short(monday)} – ${short(sunday)}` },
        { label: "US week (starts Sunday)", value: `Week ${d.usWeekOf(date)}` },
        { label: "Day of the year", value: `${d.dayOfYearOf(date)} of ${d.isLeap(date.getUTCFullYear()) ? 366 : 365}` },
        { label: `Weeks in ${iso.year}`, value: String(d.isoWeeksInYear(iso.year)) },
      ], note: "ISO weeks (used in Europe and most of Asia) start on Monday, and week 1 is the week with the year’s first Thursday." };
    },
  },
  "iso-8601-formatter": {
    fields: [{ id: "moment", label: "Date and time", type: "datetime", default: "now" }, pick("zone", "Show in", [["local", "My time zone"], ["UTC", "UTC"]])],
    compute: (v) => {
      const date = new Date(v.s("moment"));
      if (Number.isNaN(date.getTime())) throw new CalcError("Enter a date and time.");
      const offsetMinutes = v.s("zone") === "UTC" ? 0 : -date.getTimezoneOffset();
      const sign = offsetMinutes >= 0 ? "+" : "-", oh = String(Math.floor(Math.abs(offsetMinutes) / 60)).padStart(2, "0"), om = String(Math.abs(offsetMinutes) % 60).padStart(2, "0");
      const shifted = new Date(date.getTime() + offsetMinutes * 60000);
      const base = shifted.toISOString().slice(0, 19);
      const parts = zoned(date, v.s("zone") === "UTC" ? "UTC" : undefined);
      const week = d.isoWeekOf(new Date(Date.UTC(parts.year, parts.month - 1, parts.day)));
      return { results: [
        { label: "ISO 8601 with offset", value: base + (offsetMinutes === 0 && v.s("zone") === "UTC" ? "Z" : `${sign}${oh}:${om}`), primary: true },
        { label: "UTC (Z)", value: date.toISOString() },
        { label: "Date only", value: base.slice(0, 10) },
        { label: "Week date", value: `${week.year}-W${String(week.week).padStart(2, "0")}-${week.weekday}` },
        { label: "Ordinal date", value: `${parts.year}-${String(dayOfYear(parts)).padStart(3, "0")}` },
        { label: "Basic format", value: base.replace(/[-:]/g, "") + (offsetMinutes === 0 && v.s("zone") === "UTC" ? "Z" : `${sign}${oh}${om}`) },
        { label: "RFC 2822 (email)", value: date.toUTCString().replace("GMT", "+0000") },
        { label: "Unix timestamp", value: String(Math.floor(date.getTime() / 1000)) },
      ] };
    },
  },
  "relative-time": {
    fields: [{ id: "moment", label: "Date and time", type: "datetime", default: "now", offsetHours: -50 }, pick("locale", "Language", [["en", "English"], ["es", "Spanish"], ["fr", "French"], ["de", "German"], ["pt", "Portuguese"], ["hi", "Hindi"], ["ja", "Japanese"], ["zh", "Chinese"], ["ar", "Arabic"], ["ru", "Russian"]])],
    dynamic: true,
    compute: (v) => {
      const date = new Date(v.s("moment"));
      if (Number.isNaN(date.getTime())) throw new CalcError("Enter a date and time.");
      const seconds = (date.getTime() - v.today.getTime()) / 1000;
      const steps: [Intl.RelativeTimeFormatUnit, number][] = [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60], ["second", 1]];
      const [unit, size] = steps.find(([, s]) => Math.abs(seconds) >= s) ?? ["second", 1];
      const value = Math.round(seconds / size);
      const locale = v.s("locale");
      const fmt = (style: Intl.RelativeTimeFormatStyle, numeric: "auto" | "always") => new Intl.RelativeTimeFormat(locale, { style, numeric }).format(value, unit);
      return { results: [
        { label: "Relative", value: fmt("long", "auto"), primary: true },
        { label: "Always numeric", value: fmt("long", "always") }, { label: "Short", value: fmt("short", "auto") }, { label: "Narrow", value: fmt("narrow", "auto") },
        { label: "Exact difference", value: d.spelledDuration(seconds) },
      ], note: "Updates as time passes. Uses the browser’s built-in Intl.RelativeTimeFormat, the same wording apps show." };
    },
  },
};

function clockLong(seconds: number) {
  const s = Math.round(seconds), h = Math.floor(s / 3600), mm = Math.floor(s % 3600 / 60), ss = s % 60;
  return `${h}:${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}

const bigText = (value: string, limit = 400) => value.length > limit ? value.slice(0, limit) + "…" : value;

const mathSpecs: Record<string, CalcSpec> = {
  "average-calculator": {
    fields: [{ id: "list", label: "Numbers", type: "text", default: "12, 15, 15, 18, 21, 24, 30", rows: 4, hint: "Separate with commas, spaces, or new lines." }],
    compute: (v) => {
      const s = m.statistics(numberList(v.s("list")));
      return { results: [
        { label: "Average (mean)", value: num(clean(s.mean), 6), primary: true }, { label: "Median", value: num(s.median, 6) },
        { label: "Mode", value: s.mode.length ? s.mode.map((x) => num(x, 6)).join(", ") : "None (no repeats)" },
        { label: "Count", value: num(s.count) }, { label: "Sum", value: num(clean(s.sum), 6) }, { label: "Range", value: `${num(s.min, 6)} to ${num(s.max, 6)} (${num(clean(s.range), 6)})` },
        { label: "Standard deviation (population)", value: num(s.populationSd, 6) }, { label: "Standard deviation (sample)", value: Number.isNaN(s.sampleSd) ? "Needs 2+ numbers" : num(s.sampleSd, 6) },
        { label: "Geometric mean", value: Number.isNaN(s.geometric) ? "Positive numbers only" : num(s.geometric, 6) },
      ] };
    },
  },
  "weighted-average": {
    fields: [{ id: "pairs", label: "Value and weight, one pair per line", type: "text", default: "Homework 92, 20\nMidterm 78, 30\nFinal 85, 50", rows: 5, hint: "Labels are optional. Weights can be percentages, credits, or counts." }],
    compute: (v) => {
      const pairs = m.weightedPairs(v.s("pairs"));
      const weight = pairs.reduce((sum, p) => sum + p.weight, 0);
      if (weight === 0) throw new CalcError("The weights add up to zero.");
      const avg = pairs.reduce((sum, p) => sum + p.value * p.weight, 0) / weight;
      const plain = pairs.reduce((sum, p) => sum + p.value, 0) / pairs.length;
      return { results: [
        { label: "Weighted average", value: num(clean(avg), 4), primary: true }, { label: "Total weight", value: num(weight, 4) },
        { label: "Unweighted average", value: num(clean(plain), 4) }, { label: "Pairs", value: String(pairs.length) },
      ], table: table("Contribution of each value", ["Value", "Weight", "Share of weight", "Contributes"], pairs.map((p) => [num(p.value, 4), num(p.weight, 4), percent(p.weight / weight * 100, 1), num(p.value * p.weight / weight, 4)])) };
    },
  },
  "exponent-calculator": {
    fields: [seg("mode", "Calculate", [["power", "Power xʸ"], ["root", "Root ʸ√x"]]), n("x", "Base (x)", 2), n("y", "Exponent / root (y)", 10)],
    compute: (v) => {
      const x = v.n("x"), y = v.n("y");
      if (v.s("mode") === "root") {
        if (y === 0) throw new CalcError("A zeroth root doesn’t exist.");
        const odd = Number.isInteger(y) && Math.abs(y) % 2 === 1;
        if (x < 0 && !odd) throw new CalcError("Even roots of negative numbers aren’t real numbers.");
        const value = x < 0 ? -(Math.abs(x) ** (1 / y)) : x ** (1 / y);
        return { results: [{ label: `${y}√${x}`, value: num(clean(value), 10), primary: true }, { label: "Check", value: `${num(clean(value), 10)}^${y} = ${num(clean(value ** y), 8)}` }, { label: "As a power", value: `${x}^(1/${y})` }] };
      }
      const value = x ** y;
      const exact = Number.isInteger(x) && Number.isInteger(y) && y >= 0 && y <= 4000 ? (BigInt(x) ** BigInt(y)).toString() : null;
      return { results: [
        { label: `${x}^${y}`, value: exact && exact.length <= 22 ? Number(exact).toLocaleString("en-US") : num(clean(value), 10), primary: true },
        ...(exact && exact.length > 15 ? [{ label: "Exact value", value: bigText(exact), hint: `${exact.replace("-", "").length} digits` }] : []),
        { label: "Scientific notation", value: Number.isFinite(value) ? value.toExponential(8) : "Too large" },
        ...(y !== 0 ? [{ label: "Reciprocal power", value: `${x}^${-y} = ${num(clean(x ** -y), 10)}` }] : []),
      ] };
    },
  },
  "factorial-calculator": {
    fields: [n("n", "n", 20, { min: 0, max: 10000, integer: true })],
    compute: (v) => {
      const k = v.n("n"), value = m.factorial(k), text = value.toString();
      const zeros = text.length - text.replace(/0+$/, "").length;
      return { results: [
        { label: `${k}!`, value: text.length <= 22 ? BigInt(text).toLocaleString("en-US") : bigText(text, 600), primary: true },
        { label: "Digits", value: num(text.length) }, { label: "Trailing zeros", value: num(zeros) },
        { label: "Scientific notation", value: text.length > 1 ? `${text[0]}.${text.slice(1, 9)} × 10^${text.length - 1}` : text },
      ], note: text.length > 600 ? "The full number is longer than shown here. Copy the result to get every digit." : undefined };
    },
  },
  "fraction-calculator": {
    fields: [{ id: "a", label: "First fraction", type: "text", default: "3/4" }, seg("op", "Operation", [["+", "+"], ["-", "−"], ["*", "×"], ["/", "÷"]]), { id: "b", label: "Second fraction", type: "text", default: "1 1/2" }],
    compute: (v) => {
      const a = m.parseFraction(v.s("a")), b = m.parseFraction(v.s("b")), r = m.fractionOp(a, b, v.s("op"));
      return { results: [
        { label: "Result", value: m.formatFraction(r), primary: true }, { label: "Mixed number", value: m.mixedNumber(r) },
        { label: "Decimal", value: num(clean(m.fractionValue(r)), 10) }, { label: "Percent", value: percent(clean(m.fractionValue(r) * 100), 6) },
      ] };
    },
  },
  "gcd-lcm": {
    fields: [{ id: "list", label: "Whole numbers", type: "text", default: "84, 126, 210", hint: "Two or more, separated by commas or spaces." }],
    compute: (v) => {
      const values = v.s("list").split(/[\s,;]+/).filter(Boolean).map((x) => m.parseBigInt(x));
      if (values.length < 2) throw new CalcError("Enter at least two numbers.");
      const g = values.reduce(m.gcd), l = values.reduce(m.lcm);
      return { results: [
        { label: "Greatest common divisor (GCD)", value: g.toLocaleString("en-US"), primary: true }, { label: "Least common multiple (LCM)", value: bigText(l.toLocaleString("en-US")) },
        { label: "Coprime?", value: g === 1n ? "Yes, they share no factor but 1" : "No" },
      ], table: table("Prime factors", ["Number", "Factors"], values.map((x) => [x.toLocaleString("en-US"), x === 0n ? "—" : m.formatFactors(m.factorize(x)) || "1"])) };
    },
  },
  "logarithm-calculator": {
    fields: [n("x", "Number (x)", 1000, { min: 0 }), pick("base", "Base", [["10", "10 (common log)"], ["e", "e (natural log, ln)"], ["2", "2 (binary log)"], ["custom", "Other…"]]), n("custom", "Custom base", 5, { min: 0, showIf: (v) => v.s("base") === "custom" })],
    compute: (v) => {
      const x = v.n("x");
      if (x <= 0) throw new CalcError("Logarithms are defined only for positive numbers.");
      const base = v.s("base") === "e" ? Math.E : v.s("base") === "custom" ? v.n("custom") : Number(v.s("base"));
      if (base <= 0 || base === 1) throw new CalcError("The base must be positive and not 1.");
      const value = Math.log(x) / Math.log(base), label = v.s("base") === "e" ? "ln" : `log${v.s("base") === "custom" ? base : v.s("base")}`;
      return { results: [
        { label: `${label}(${x})`, value: num(clean(value), 10), primary: true }, { label: "Check", value: `${num(base === Math.E ? Math.E : base, 6)}^${num(clean(value), 6)} = ${num(clean(base ** value), 6)}` },
        { label: "log₁₀", value: num(clean(Math.log10(x)), 10) }, { label: "ln", value: num(clean(Math.log(x)), 10) }, { label: "log₂", value: num(clean(Math.log2(x)), 10) },
      ] };
    },
  },
  "modulo-calculator": {
    fields: [{ id: "a", label: "Dividend (a)", type: "text", default: "-17" }, { id: "b", label: "Divisor (n)", type: "text", default: "5" }],
    compute: (v) => {
      const a = m.parseBigInt(v.s("a"), "dividend"), b = m.parseBigInt(v.s("b"), "divisor"), r = m.modulo(a, b);
      return { results: [
        { label: `${a} mod ${b}`, value: r.floored.toString(), primary: true, hint: "Mathematical modulo (Python, Excel MOD)" },
        { label: "Remainder (JavaScript, C, Java %)", value: r.truncated.toString() },
        { label: "Quotient (floored)", value: r.quotient.toString() }, { label: "Check", value: `${b} × ${r.quotient} + ${r.floored} = ${a}` },
      ], note: r.floored !== r.truncated ? "With a negative number, programming languages disagree: some keep the sign of the dividend (%), others the sign of the divisor (mod). Both are shown." : undefined };
    },
  },
  "percentage-calculator": {
    fields: [seg("mode", "Question", [["of", "X% of Y"], ["what", "X is what % of Y"], ["whole", "X is Y% of what"]]), n("x", "X", 15), n("y", "Y", 200)],
    compute: (v) => {
      const x = v.n("x"), y = v.n("y"), mode = v.s("mode");
      if (mode === "of") return { results: [{ label: `${num(x, 6)}% of ${num(y, 6)}`, value: num(clean(x / 100 * y), 6), primary: true }, { label: `${num(y, 6)} + ${num(x, 6)}%`, value: num(clean(y * (1 + x / 100)), 6) }, { label: `${num(y, 6)} − ${num(x, 6)}%`, value: num(clean(y * (1 - x / 100)), 6) }] };
      if (y === 0) throw new CalcError("Y can’t be zero here.");
      if (mode === "what") return { results: [{ label: `${num(x, 6)} is`, value: percent(clean(x / y * 100), 6) + ` of ${num(y, 6)}`, primary: true }, { label: "As a fraction", value: m.formatFraction(m.parseFraction(`${clean(x / y, 12)}`)) }] };
      return { results: [{ label: `${num(x, 6)} is ${num(y, 6)}% of`, value: num(clean(x / (y / 100)), 6), primary: true }] };
    },
  },
  "percentage-change": {
    fields: [n("from", "From (old value)", 80), n("to", "To (new value)", 92)],
    compute: (v) => {
      const a = v.n("from"), b = v.n("to");
      if (a === 0) throw new CalcError("The old value can’t be zero: any change from zero is infinite.");
      const change = (b - a) / Math.abs(a) * 100, mean = (Math.abs(a) + Math.abs(b)) / 2;
      return { results: [
        { label: change >= 0 ? "Increase" : "Decrease", value: percent(clean(Math.abs(change)), 4), primary: true },
        { label: "Difference", value: (b - a >= 0 ? "+" : "−") + num(clean(Math.abs(b - a)), 6) },
        { label: "Multiplier", value: "× " + num(clean(b / a), 6) },
        { label: "Percentage difference", value: mean ? percent(clean(Math.abs(b - a) / mean * 100), 4) : "—", hint: "Symmetric: compares to the average of both values" },
        { label: "To go back", value: (a - b >= 0 ? "+" : "−") + percent(clean(Math.abs((a - b) / b * 100)), 4), hint: "From the new value to the old one" },
      ] };
    },
  },
  "prime-checker": {
    fields: [{ id: "n", label: "Whole number", type: "text", default: "2147483647" }],
    compute: (v) => {
      const value = m.parseBigInt(v.s("n"));
      if (value < 0n) throw new CalcError("Enter a positive number.");
      if (value.toString().length > 40) throw new CalcError("Use numbers up to 40 digits.");
      const prime = m.isPrime(value);
      const factors = value > 1n ? m.factorize(value) : [];
      const divisors = factors.reduce((count, [, e]) => count * (e + 1), 1);
      return { results: [
        { label: value.toLocaleString("en-US"), value: value < 2n ? "Neither prime nor composite" : prime ? "Prime" : "Not prime", primary: true },
        ...(value > 1n && !prime ? [{ label: "Prime factors", value: m.formatFactors(factors) }, { label: "Smallest divisor (besides 1)", value: factors[0][0].toLocaleString("en-US") }] : []),
        ...(value > 1n ? [{ label: "Number of divisors", value: num(divisors) }] : []),
        { label: "Next prime", value: m.nextPrime(value).toLocaleString("en-US") },
        { label: "Previous prime", value: m.previousPrime(value)?.toLocaleString("en-US") ?? "None" },
      ] };
    },
  },
  "proportion-calculator": {
    fields: [n("a", "A", 3), n("b", "B", 4), n("c", "C", 15)],
    compute: (v) => {
      const a = v.n("a"), b = v.n("b"), c = v.n("c");
      if (a === 0) throw new CalcError("A can’t be zero.");
      const x = b * c / a;
      return { results: [{ label: `${num(a, 6)} : ${num(b, 6)} = ${num(c, 6)} : x`, value: "x = " + num(clean(x), 8), primary: true }, { label: "Cross-multiplication", value: `x = ${num(b, 6)} × ${num(c, 6)} ÷ ${num(a, 6)}` }, { label: "Ratio", value: num(clean(b / a), 8) }] };
    },
  },
  "quadratic-solver": {
    fields: [n("a", "a", 1), n("b", "b", -3), n("c", "c", -10)],
    compute: (v) => {
      const a = v.n("a"), b = v.n("b"), c = v.n("c");
      if (a === 0) {
        if (b === 0) throw new CalcError(c === 0 ? "Every x works (0 = 0)." : "No x works: this says a non-zero number equals 0.");
        return { results: [{ label: "Linear equation", value: "x = " + num(clean(-c / b), 8), primary: true }], note: "With a = 0 this is a linear equation, not a quadratic." };
      }
      const disc = b * b - 4 * a * c, vx = -b / (2 * a), vy = a * vx * vx + b * vx + c;
      const eq = `${num(a, 6)}x² ${b < 0 ? "−" : "+"} ${num(Math.abs(b), 6)}x ${c < 0 ? "−" : "+"} ${num(Math.abs(c), 6)} = 0`;
      let roots: string;
      if (disc > 0) { const r1 = (-b + Math.sqrt(disc)) / (2 * a), r2 = (-b - Math.sqrt(disc)) / (2 * a); roots = `x₁ = ${num(clean(Math.max(r1, r2)), 8)}, x₂ = ${num(clean(Math.min(r1, r2)), 8)}`; }
      else if (disc === 0) roots = `x = ${num(clean(vx), 8)} (double root)`;
      else { const im = Math.sqrt(-disc) / (2 * Math.abs(a)); roots = `x = ${num(clean(vx), 8)} ± ${num(clean(im), 8)}i`; }
      return { results: [
        { label: eq, value: roots, primary: true },
        { label: "Discriminant (b² − 4ac)", value: num(clean(disc), 8), hint: disc > 0 ? "Two real roots" : disc === 0 ? "One real root" : "Two complex roots" },
        { label: "Vertex", value: `(${num(clean(vx), 6)}, ${num(clean(vy), 6)})`, hint: a > 0 ? "Minimum" : "Maximum" },
        { label: "Sum and product of roots", value: `${num(clean(-b / a), 6)} and ${num(clean(c / a), 6)}` },
      ] };
    },
  },
  "ratio-calculator": {
    fields: [n("a", "A", 1920, { min: 0 }), n("b", "B", 1080, { min: 0 }), n("scale", "Scale A to (optional)", "", { min: 0, optional: true })],
    compute: (v) => {
      const a = v.n("a"), b = v.n("b");
      if (!a || !b) throw new CalcError("Both parts must be more than zero.");
      // Simplify via integers when the inputs have few decimals.
      const k = 10 ** Math.min(6, Math.max(...[a, b].map((x) => (String(x).split(".")[1] ?? "").length)));
      const g = m.gcd(BigInt(Math.round(a * k)), BigInt(Math.round(b * k)));
      const ra = BigInt(Math.round(a * k)) / g, rb = BigInt(Math.round(b * k)) / g;
      const scale = v.n("scale");
      return { results: [
        { label: "Simplified ratio", value: `${ra} : ${rb}`, primary: true }, { label: "As 1 : x", value: `1 : ${num(clean(b / a), 6)}` }, { label: "As x : 1", value: `${num(clean(a / b), 6)} : 1` },
        { label: "Parts of the total", value: `${percent(a / (a + b) * 100, 2)} and ${percent(b / (a + b) * 100, 2)}` },
        ...(Number.isFinite(scale) && scale > 0 ? [{ label: `Scaled: ${num(scale, 6)} : ?`, value: num(clean(scale * b / a), 6) }] : []),
      ] };
    },
  },
  "roman-numerals": {
    fields: [{ id: "input", label: "Number or Roman numeral", type: "text", default: "2026", hint: "Type 1987 or MCMLXXXVII. Converts either way." }],
    compute: (v) => {
      const input = v.s("input").trim();
      if (/^\d+$/.test(input.replace(/,/g, ""))) {
        const value = Number(input.replace(/,/g, "")), roman = m.toRoman(value);
        return { results: [{ label: num(value), value: roman, primary: true }, { label: "Breakdown", value: breakdown(value) }] };
      }
      const value = m.fromRoman(input);
      return { results: [{ label: input.toUpperCase(), value: num(value), primary: true }, { label: "Breakdown", value: breakdown(value) }] };
    },
  },
  "number-to-words": {
    fields: [{ id: "n", label: "Number", type: "text", default: "1234567.89" }, seg("style", "Style", [["words", "Cardinal"], ["ordinal", "Ordinal"]]), pick("system", "Number system", [["intl", "International (million)"], ["indian", "Indian (lakh, crore)"]]), { id: "and", label: "British “and” (one hundred and five)", type: "toggle", default: false }],
    compute: (v) => {
      const words = m.numberWords(v.s("n"), { style: v.s("style") as "words", indian: v.s("system") === "indian", and: v.b("and") });
      const whole = m.parseDecimal(v.s("n")).whole;
      return { results: [
        { label: "In words", value: m.sentence(words), primary: true }, { label: "Lowercase", value: words }, { label: "UPPERCASE", value: words.toUpperCase() },
        ...(v.s("style") === "ordinal" ? [{ label: "Short ordinal", value: m.ordinalSuffix(whole) }] : []),
      ] };
    },
  },
  "amount-in-words": {
    fields: [{ id: "n", label: "Amount", type: "text", default: "1250.75" }, currency("USD"), seg("style", "Cents as", [["cheque", "Fraction (75/100)"], ["words", "Words"]]), { id: "only", label: "End with “only”", type: "toggle", default: false }],
    compute: (v) => {
      const indian = ["INR", "PKR", "BDT"].includes(v.currency);
      const words = m.amountWords(v.s("n"), v.currency, { style: v.s("style") as "cheque", indian, only: v.b("only") });
      const value = Number(v.s("n").replace(/[\s,]/g, ""));
      return { results: [{ label: "On the cheque", value: words, primary: true }, { label: "In figures", value: money(value, v.currency) }, { label: "UPPERCASE", value: words.toUpperCase() }],
        note: indian ? "Uses lakh and crore, as cheques in South Asia do." : "Draw a line after the words so nothing can be added." };
    },
  },
};

function breakdown(value: number) {
  const parts: string[] = [];
  const table: [number, string][] = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
  for (const [k, symbol] of table) while (value >= k) { parts.push(`${symbol} (${k})`); value -= k; }
  return parts.join(" + ");
}

const yearsLabel = (months: number) => { const y = Math.floor(months / 12), mo = months % 12; return [y && `${y} yr`, mo && `${mo} mo`].filter(Boolean).join(" ") || "0 mo"; };

function loanOutput(v: Inputs, principal: number, months: number, extra = 0): CalcOutput {
  const plan = f.amortize(principal, v.n("rate"), months, extra);
  const base = extra ? f.amortize(principal, v.n("rate"), months) : plan;
  const c = v.currency;
  return {
    results: [
      { label: "Monthly payment", value: money(plan.payment + extra, c), primary: true, hint: extra ? `${money(plan.payment, c)} + ${money(extra, c)} extra` : undefined },
      { label: "Total interest", value: money(plan.totalInterest, c) }, { label: "Total paid", value: money(plan.totalPaid, c) },
      ...(extra ? [{ label: "Paid off in", value: yearsLabel(plan.rows.length), hint: `${yearsLabel(months - plan.rows.length)} sooner` }, { label: "Interest saved", value: money(base.totalInterest - plan.totalInterest, c) }] : []),
    ],
    bars: [{ label: "Principal", value: principal, display: money(principal, c, 0) }, { label: "Interest", value: plan.totalInterest, display: money(plan.totalInterest, c, 0) }],
    table: table("Balance by year", ["Year", "Principal paid", "Interest paid", "Balance"], f.yearly(plan.rows).map((row) => [String(row.year), money(row.principal, c, 0), money(row.interest, c, 0), money(row.balance, c, 0)])),
  };
}

const financeSpecs: Record<string, CalcSpec> = {
  "emi-calculator": {
    fields: [currency("INR"), cash("principal", "Loan amount", 1000000), rate("rate", "Interest rate (per year)", 8.5), n("tenure", "Tenure", 20, { min: 1, max: 40, unit: "years" })],
    compute: (v) => { const out = loanOutput(v, v.n("principal"), Math.round(v.n("tenure") * 12)); out.results[0].label = "EMI (monthly)"; return out; },
  },
  "loan-calculator": {
    fields: [currency(), cash("principal", "Loan amount", 25000), rate("rate", "Interest rate (APR)", 6.5), n("term", "Term", 5, { min: 0.1, max: 50, unit: "years", step: 0.5 }), cash("extra", "Extra payment each month", 0, { optional: true })],
    compute: (v) => loanOutput(v, v.n("principal"), Math.round(v.n("term") * 12), Number.isFinite(v.n("extra")) ? v.n("extra") : 0),
  },
  "mortgage-calculator": {
    fields: [currency(), cash("price", "Home price", 400000), n("down", "Down payment", 20, { unit: "%", min: 0, max: 100 }), rate("rate", "Interest rate", 6.75), pick("term", "Term", [["30", "30 years"], ["20", "20 years"], ["15", "15 years"], ["10", "10 years"]]),
      cash("tax", "Property tax per year", 4800, { optional: true }), cash("insurance", "Home insurance per year", 1500, { optional: true }), cash("hoa", "HOA per month", 0, { optional: true }), n("pmi", "PMI (if down < 20%)", 0.5, { unit: "%/yr", min: 0, max: 5, step: 0.05 })],
    compute: (v) => {
      const c = v.currency, price = v.n("price"), downPayment = price * v.n("down") / 100, loan = price - downPayment, months = Number(v.s("term")) * 12;
      const plan = f.amortize(loan, v.n("rate"), months);
      const or0 = (x: number) => Number.isFinite(x) ? x : 0;
      const tax = or0(v.n("tax")) / 12, insurance = or0(v.n("insurance")) / 12, hoa = or0(v.n("hoa")), pmi = v.n("down") < 20 ? loan * v.n("pmi") / 100 / 12 : 0;
      const total = plan.payment + tax + insurance + hoa + pmi;
      return {
        results: [
          { label: "Monthly payment", value: money(total, c), primary: true }, { label: "Principal & interest", value: money(plan.payment, c) },
          { label: "Loan amount", value: money(loan, c), hint: `${money(downPayment, c)} down` }, { label: "Total interest", value: money(plan.totalInterest, c) },
          ...(pmi ? [{ label: "PMI", value: money(pmi, c) + "/mo", hint: "Usually removed once you reach 20% equity" }] : []),
        ],
        bars: [["Principal & interest", plan.payment], ["Property tax", tax], ["Insurance", insurance], ["HOA", hoa], ["PMI", pmi]].filter(([, x]) => (x as number) > 0).map(([label, x]) => ({ label: label as string, value: x as number, display: money(x as number, c) })),
        table: table("Balance by year", ["Year", "Principal paid", "Interest paid", "Balance"], f.yearly(plan.rows).map((row) => [String(row.year), money(row.principal, c, 0), money(row.interest, c, 0), money(row.balance, c, 0)])),
      };
    },
  },
  "compound-interest": {
    fields: [currency(), cash("principal", "Starting amount", 10000), cash("monthly", "Monthly contribution", 200, { optional: true }), rate("rate", "Annual interest rate", 7), years(10), pick("freq", "Compounding", [["annually", "Yearly"], ["semiannually", "Every 6 months"], ["quarterly", "Quarterly"], ["monthly", "Monthly"], ["daily", "Daily"]], "monthly")],
    compute: (v) => {
      const c = v.currency, r = f.compound(v.n("principal"), v.n("rate"), v.n("years"), f.frequencies[v.s("freq")], Number.isFinite(v.n("monthly")) ? v.n("monthly") : 0);
      return {
        results: [{ label: "Final balance", value: money(r.balance, c), primary: true }, { label: "Total contributions", value: money(r.contributed, c) }, { label: "Interest earned", value: money(r.interest, c) },
          { label: "Effective annual rate", value: percent(((1 + v.n("rate") / 100 / f.frequencies[v.s("freq")]) ** f.frequencies[v.s("freq")] - 1) * 100, 3) }],
        bars: [{ label: "Contributions", value: r.contributed, display: money(r.contributed, c, 0) }, { label: "Interest", value: Math.max(0, r.interest), display: money(r.interest, c, 0) }],
        table: table("Growth by year", ["Year", "Contributed", "Interest", "Balance"], r.rows.map((row) => [String(row.year), money(row.contributed, c, 0), money(row.interest, c, 0), money(row.balance, c, 0)])),
      };
    },
  },
  "simple-interest": {
    fields: [currency(), cash("principal", "Principal", 5000), rate("rate", "Annual rate", 5), n("time", "Time", 3, { min: 0, max: 100, step: 0.5 }), seg("unit", "In", [["years", "Years"], ["months", "Months"], ["days", "Days"]])],
    compute: (v) => {
      const t = v.s("unit") === "years" ? v.n("time") : v.s("unit") === "months" ? v.n("time") / 12 : v.n("time") / 365;
      const interest = v.n("principal") * v.n("rate") / 100 * t;
      return { results: [{ label: "Interest", value: money(interest, v.currency), primary: true }, { label: "Total amount", value: money(v.n("principal") + interest, v.currency) }, { label: "Interest per year", value: money(v.n("principal") * v.n("rate") / 100, v.currency) }], note: "Simple interest is charged on the principal only, never on earlier interest. I = P × R × T." };
    },
  },
  "sip-calculator": {
    fields: [currency("INR"), cash("monthly", "Monthly investment", 10000), rate("rate", "Expected return (per year)", 12), years(15, "Time period"), n("step", "Increase each year (step-up)", 0, { unit: "%", min: 0, max: 50 })],
    compute: (v) => {
      const c = v.currency, r = f.sip(v.n("monthly"), v.n("rate"), v.n("years"), v.n("step"));
      return {
        results: [{ label: "Estimated value", value: money(r.value, c, 0), primary: true }, { label: "Amount invested", value: money(r.invested, c, 0) }, { label: "Estimated returns", value: money(r.gains, c, 0) }],
        bars: [{ label: "Invested", value: r.invested, display: money(r.invested, c, 0) }, { label: "Returns", value: Math.max(0, r.gains), display: money(r.gains, c, 0) }],
        table: table("Value by year", ["Year", "Invested", "Value"], r.rows.map((row) => [String(row.year), money(row.invested, c, 0), money(row.value, c, 0)])),
        note: "Returns are not guaranteed. Assumes each installment is invested at the start of the month at a constant rate.",
      };
    },
  },
  "cagr-calculator": {
    fields: [currency(), cash("start", "Starting value", 10000), cash("end", "Ending value", 19500), n("years", "Years", 5, { min: 0.1, max: 100, step: 0.5 })],
    compute: (v) => {
      if (v.n("start") <= 0) throw new CalcError("The starting value must be more than zero.");
      const value = f.cagr(v.n("start"), v.n("end"), v.n("years"));
      return { results: [{ label: "CAGR", value: percent(value, 2), primary: true }, { label: "Total growth", value: percent((v.n("end") / v.n("start") - 1) * 100, 2) }, { label: "Multiplier", value: "× " + num(v.n("end") / v.n("start"), 3) }], note: "Compound annual growth rate: the steady yearly rate that turns the start value into the end value." };
    },
  },
  "inflation-calculator": {
    fields: [currency(), cash("amount", "Amount", 100), rate("rate", "Inflation rate (per year)", 3), years(10), seg("dir", "Find", [["future", "Future cost"], ["past", "Today’s value of a future amount"]])],
    compute: (v) => {
      const factor = (1 + v.n("rate") / 100) ** v.n("years"), c = v.currency, a = v.n("amount");
      return v.s("dir") === "future"
        ? { results: [{ label: `Cost in ${v.n("years")} years`, value: money(a * factor, c), primary: true }, { label: "Price increase", value: percent((factor - 1) * 100, 1) }, { label: "Buying power of the same amount", value: money(a / factor, c) }] }
        : { results: [{ label: "Worth today", value: money(a / factor, c), primary: true }, { label: "Lost to inflation", value: money(a - a / factor, c) }] };
    },
  },
  "roi-calculator": {
    fields: [currency(), cash("cost", "Amount invested", 5000), cash("value", "Amount returned", 7200), n("years", "Holding period (optional)", 3, { unit: "years", min: 0, optional: true })],
    compute: (v) => {
      if (v.n("cost") <= 0) throw new CalcError("The amount invested must be more than zero.");
      const gain = v.n("value") - v.n("cost"), roi = gain / v.n("cost") * 100, y = v.n("years");
      return { results: [{ label: "Return on investment", value: percent(roi, 2), primary: true }, { label: gain >= 0 ? "Profit" : "Loss", value: money(Math.abs(gain), v.currency) },
        ...(Number.isFinite(y) && y > 0 ? [{ label: "Annualized ROI", value: percent(f.cagr(v.n("cost"), v.n("value"), y), 2), hint: "Same as CAGR" }] : [])] };
    },
  },
  "rule-of-72": {
    fields: [seg("mode", "Find", [["years", "Years to double"], ["rate", "Rate needed"]]), n("rate", "Annual return", 8, { unit: "%", min: 0.01, max: 100, showIf: (v) => v.s("mode") === "years" }), n("years", "Years", 9, { unit: "years", min: 0.1, max: 200, showIf: (v) => v.s("mode") === "rate" })],
    compute: (v) => {
      if (v.s("mode") === "years") {
        const r = v.n("rate");
        return { results: [{ label: "Doubles in about", value: `${num(72 / r, 1)} years`, primary: true, hint: "Rule of 72" }, { label: "Exact", value: `${num(Math.log(2) / Math.log(1 + r / 100), 2)} years` }, { label: "Rule of 70", value: `${num(70 / r, 1)} years` }, { label: "Triples in (rule of 114)", value: `${num(114 / r, 1)} years` }] };
      }
      const y = v.n("years");
      return { results: [{ label: "Rate needed", value: percent(72 / y, 2), primary: true, hint: "Rule of 72" }, { label: "Exact", value: percent((2 ** (1 / y) - 1) * 100, 2) }] };
    },
  },
  "savings-goal": {
    fields: [currency(), cash("goal", "Savings goal", 20000), cash("current", "Saved so far", 2000, { optional: true }), rate("rate", "Interest rate (per year)", 4), n("months", "Time to reach it", 36, { unit: "months", min: 1, max: 600, integer: true })],
    compute: (v) => {
      const current = Number.isFinite(v.n("current")) ? v.n("current") : 0, monthly = f.savingsNeeded(v.n("goal"), current, v.n("rate"), v.n("months"));
      const deposits = monthly * v.n("months");
      return { results: [
        { label: "Save each month", value: money(monthly, v.currency), primary: true, hint: monthly === 0 ? "Your current savings already get there with interest" : undefined },
        { label: "Each week", value: money(monthly * 12 / 52, v.currency) }, { label: "Total deposits", value: money(deposits, v.currency) },
        { label: "Interest earned", value: money(Math.max(0, v.n("goal") - current - deposits), v.currency) },
      ] };
    },
  },
  "salary-calculator": {
    fields: [currency(), cash("amount", "Pay", 25), pick("period", "Per", [["hour", "Hour"], ["day", "Day"], ["week", "Week"], ["biweek", "2 weeks"], ["semimonth", "Half month"], ["month", "Month"], ["year", "Year"]]), n("hours", "Hours per week", 40, { min: 1, max: 168 }), n("weeks", "Paid weeks per year", 52, { min: 1, max: 52 })],
    compute: (v) => {
      const hours = v.n("hours"), weeks = v.n("weeks"), perHour: Record<string, number> = { hour: 1, day: hours / 5, week: hours, biweek: hours * 2, semimonth: hours * weeks / 24, month: hours * weeks / 12, year: hours * weeks };
      const hourly = v.n("amount") / perHour[v.s("period")], c = v.currency;
      const row = (label: string, key: string) => ({ label, value: money(hourly * perHour[key], c), primary: key === "year" && v.s("period") !== "year" || key === "hour" && v.s("period") === "year" });
      return { results: [row("Hourly", "hour"), row("Daily (5-day week)", "day"), row("Weekly", "week"), row("Every 2 weeks", "biweek"), row("Twice a month", "semimonth"), row("Monthly", "month"), row("Yearly", "year")], note: "Before tax. Change paid weeks to account for unpaid time off." };
    },
  },
  "discount-calculator": {
    fields: [currency(), cash("price", "Original price", 80), n("off", "Discount", 25, { unit: "%", min: 0, max: 100 }), n("extra", "Extra discount (optional)", "", { unit: "%", min: 0, max: 100, optional: true }), n("tax", "Sales tax (optional)", "", { unit: "%", min: 0, max: 100, optional: true })],
    compute: (v) => {
      const extra = Number.isFinite(v.n("extra")) ? v.n("extra") : 0, tax = Number.isFinite(v.n("tax")) ? v.n("tax") : 0;
      const after = v.n("price") * (1 - v.n("off") / 100) * (1 - extra / 100), total = after * (1 + tax / 100), saved = v.n("price") - after;
      return { results: [
        { label: tax ? "You pay (with tax)" : "Sale price", value: money(total, v.currency), primary: true }, { label: "You save", value: money(saved, v.currency) },
        ...(extra ? [{ label: "Combined discount", value: percent(saved / v.n("price") * 100, 2), hint: `Not ${num(v.n("off") + extra)}%: the second discount applies to the reduced price` }] : []),
        ...(tax ? [{ label: "Tax", value: money(total - after, v.currency) }] : []),
      ] };
    },
  },
  "tip-calculator": {
    fields: [currency(), cash("bill", "Bill", 64.5), seg("tip", "Tip", [["10", "10%"], ["15", "15%"], ["18", "18%"], ["20", "20%"], ["custom", "Other"]], "18"), n("custom", "Tip percent", 22, { unit: "%", min: 0, max: 100, showIf: (v) => v.s("tip") === "custom" }), n("people", "People", 2, { min: 1, max: 100, integer: true }), { id: "round", label: "Round each share up", type: "toggle", default: false }],
    compute: (v) => {
      const pct = v.s("tip") === "custom" ? v.n("custom") : Number(v.s("tip")), bill = v.n("bill"), people = v.n("people");
      let each = bill * (1 + pct / 100) / people;
      if (v.b("round")) each = Math.ceil(each);
      const total = each * people, tip = total - bill, c = v.currency;
      return { results: [{ label: people > 1 ? "Each person pays" : "Total", value: money(each, c), primary: true }, { label: "Tip", value: money(tip, c), hint: v.b("round") ? `${num(tip / bill * 100, 1)}% after rounding` : undefined }, { label: "Total with tip", value: money(total, c) }, ...(people > 1 ? [{ label: "Tip per person", value: money(tip / people, c) }] : [])] };
    },
  },
  "split-bill": {
    fields: [currency(), { id: "items", label: "What each person had", type: "text", default: "Ana 24.50\nBen 18\nChloé 31.25\nShared 22", rows: 5, hint: "One person per line with their amount. A line called “Shared” is split evenly." }, n("tax", "Tax", 8, { unit: "%", min: 0, max: 100 }), n("tip", "Tip", 18, { unit: "%", min: 0, max: 100 })],
    compute: (v) => {
      const lines = v.s("items").split("\n").map((l) => l.trim()).filter(Boolean);
      const people: { name: string; amount: number }[] = []; let shared = 0;
      for (const line of lines) {
        const match = line.match(/^(.*?)[\s:=,-]+\$?(-?\d+(?:\.\d+)?)\s*$/);
        if (!match) throw new CalcError(`“${line}” needs a name and an amount, like Ana 24.50.`);
        if (/^shared?$/i.test(match[1].trim())) shared += Number(match[2]); else people.push({ name: match[1].trim() || "Person", amount: Number(match[2]) });
      }
      if (!people.length) throw new CalcError("Add at least one person.");
      const factor = 1 + v.n("tax") / 100 + v.n("tip") / 100, c = v.currency;
      const owed = people.map((p) => ({ ...p, total: (p.amount + shared / people.length) * factor }));
      const total = owed.reduce((sum, p) => sum + p.total, 0);
      return { results: [{ label: "Bill total", value: money(total, c), primary: true }, { label: "Subtotal", value: money(people.reduce((s, p) => s + p.amount, 0) + shared, c) }, { label: "Shared items per person", value: money(shared / people.length, c) }],
        table: table("Who owes what", ["Person", "Their items", "With shared, tax, tip"], owed.map((p) => [p.name, money(p.amount, c), money(p.total, c)])), note: "Tax and tip are split in proportion to what each person ordered." };
    },
  },
  "unit-price": {
    fields: [currency(), { id: "items", label: "Items to compare", type: "text", default: "Small, 3.49, 500 g\nMedium, 5.99, 1 kg\nFamily, 9.49, 1.8 kg", rows: 5, hint: "One per line: name, price, size with unit (g, kg, oz, lb, ml, l, fl oz, or a count)." }],
    compute: (v) => {
      const toBase: Record<string, [string, number]> = { g: ["g", 1], kg: ["g", 1000], mg: ["g", 0.001], oz: ["g", 28.349523125], lb: ["g", 453.59237], ml: ["ml", 1], l: ["ml", 1000], cl: ["ml", 10], "fl oz": ["ml", 29.5735295625], gal: ["ml", 3785.411784], ct: ["item", 1], pcs: ["item", 1], "": ["item", 1] };
      const items = v.s("items").split("\n").map((l) => l.trim()).filter(Boolean).map((line) => {
        const parts = line.split(",").map((p) => p.trim());
        if (parts.length < 3) throw new CalcError(`“${line}” needs a name, a price, and a size.`);
        const price = Number(parts[1].replace(/[^\d.]/g, "")), size = parts[2].toLowerCase().match(/^(\d+(?:\.\d+)?)\s*(fl oz|[a-z]*)$/);
        if (!Number.isFinite(price) || !size || !toBase[size[2]]) throw new CalcError(`Couldn’t read the price or size in “${line}”.`);
        const [unit, factor] = toBase[size[2]];
        return { name: parts[0], price, unit, amount: Number(size[1]) * factor, label: parts[2] };
      });
      if (new Set(items.map((i) => i.unit)).size > 1) throw new CalcError("Compare items measured the same way: all by weight, all by volume, or all by count.");
      const unit = items[0].unit, per = unit === "item" ? 1 : unit === "g" ? 100 : 100;
      const ranked = items.map((i) => ({ ...i, each: i.price / i.amount * per })).sort((a, b) => a.each - b.each);
      const best = ranked[0], c = v.currency, perLabel = unit === "item" ? "each" : `per 100 ${unit}`;
      return { results: [{ label: "Best value", value: best.name, primary: true, hint: `${money(best.each, c)} ${perLabel}` }, ...(ranked.length > 1 ? [{ label: `Saving vs. ${ranked.at(-1)!.name}`, value: percent((1 - best.each / ranked.at(-1)!.each) * 100, 1) }] : [])],
        table: table("Price per unit, cheapest first", ["Item", "Price", "Size", perLabel], ranked.map((i) => [i.name, money(i.price, c), i.label, money(i.each, c, 3)])) };
    },
  },
  "vat-calculator": {
    fields: [currency("EUR"), cash("amount", "Amount", 100), n("rate", "Tax rate", 20, { unit: "%", min: 0, max: 100, step: 0.5 }), seg("mode", "The amount", [["add", "Excludes tax (add)"], ["remove", "Includes tax (remove)"]])],
    compute: (v) => {
      const a = v.n("amount"), r = v.n("rate") / 100, c = v.currency;
      const net = v.s("mode") === "add" ? a : a / (1 + r), gross = net * (1 + r);
      return { results: [{ label: v.s("mode") === "add" ? "Total with tax" : "Amount before tax", value: money(v.s("mode") === "add" ? gross : net, c), primary: true }, { label: "Tax", value: money(gross - net, c) }, { label: "Net", value: money(net, c) }, { label: "Gross", value: money(gross, c) }],
        note: "Works for VAT, GST, and US sales tax. To remove tax, divide by (1 + rate), don’t subtract the rate." };
    },
  },
  "freelance-rate-calculator": {
    fields: [currency(), cash("income", "Take-home pay you want per year", 80000), cash("costs", "Business costs per year", 6000, { optional: true }), n("tax", "Tax rate", 25, { unit: "%", min: 0, max: 80 }),
      n("hours", "Billable hours per week", 25, { min: 1, max: 80 }), n("off", "Weeks off per year", 6, { min: 0, max: 40, hint: "Holidays, sick days, and quiet periods." })],
    compute: (v) => {
      const costs = Number.isFinite(v.n("costs")) ? v.n("costs") : 0, gross = v.n("income") / (1 - v.n("tax") / 100) + costs;
      const hours = v.n("hours") * (52 - v.n("off"));
      if (hours <= 0) throw new CalcError("There are no billable hours left after time off.");
      const hourly = gross / hours, c = v.currency;
      return { results: [{ label: "Hourly rate", value: money(hourly, c), primary: true }, { label: "Day rate (8 h)", value: money(hourly * 8, c) }, { label: "Revenue needed per year", value: money(gross, c) }, { label: "Billable hours per year", value: num(hours) }, { label: "Per month", value: money(gross / 12, c) }], note: "Most freelancers bill 50–70% of their working hours; the rest goes to admin, sales, and learning." };
    },
  },
  "electricity-cost-calculator": {
    fields: [currency(), n("watts", "Power", 1500, { unit: "W", min: 0 }), n("hours", "Use per day", 3, { unit: "hours", min: 0, max: 24, step: 0.25 }), n("price", "Electricity price", 0.17, { unit: "per kWh", min: 0, step: 0.01 }), n("quantity", "How many devices", 1, { min: 1, integer: true })],
    compute: (v) => {
      const kwhDay = v.n("watts") * v.n("hours") * v.n("quantity") / 1000, c = v.currency, p = v.n("price");
      return { results: [{ label: "Per month", value: money(kwhDay * 30.44 * p, c), primary: true }, { label: "Per day", value: money(kwhDay * p, c) }, { label: "Per year", value: money(kwhDay * 365 * p, c) }, { label: "Energy per day", value: num(kwhDay, 3) + " kWh" }, { label: "Energy per year", value: num(kwhDay * 365, 1) + " kWh" }] };
    },
  },
  "fuel-cost-calculator": {
    fields: [currency(), n("distance", "Distance", 350, { min: 0 }), seg("units", "Units", [["metric", "km, L/100 km"], ["us", "miles, mpg (US)"], ["uk", "miles, mpg (UK)"]]), n("economy", "Fuel economy", 7, { min: 0.1, hint: "L/100 km for metric, miles per gallon otherwise." }), n("price", "Fuel price", 1.75, { min: 0, step: 0.01, hint: "Per liter for metric and UK, per gallon for US." }), { id: "round", label: "Round trip", type: "toggle", default: false }, n("people", "Split between", 1, { min: 1, integer: true })],
    compute: (v) => {
      const distance = v.n("distance") * (v.b("round") ? 2 : 1), units = v.s("units");
      const fuel = units === "metric" ? distance * v.n("economy") / 100 : units === "us" ? distance / v.n("economy") : distance / v.n("economy") * 4.54609;
      const cost = fuel * v.n("price"), c = v.currency, fuelUnit = units === "us" ? "gal" : "L";
      return { results: [{ label: "Fuel cost", value: money(cost, c), primary: true }, { label: "Fuel needed", value: `${num(fuel, 2)} ${fuelUnit}` }, { label: `Cost per ${units === "metric" ? "km" : "mile"}`, value: money(cost / distance, c, 3) }, ...(v.n("people") > 1 ? [{ label: "Per person", value: money(cost / v.n("people"), c) }] : [])] };
    },
  },
};

const otherSpecs: Record<string, CalcSpec> = {
  "bmi-calculator": {
    fields: [seg("units", "Units", [["metric", "Metric"], ["imperial", "US / imperial"]]),
      n("cm", "Height", 175, { unit: "cm", min: 50, max: 272, showIf: (v) => v.s("units") === "metric" }), n("kg", "Weight", 70, { unit: "kg", min: 2, max: 650, showIf: (v) => v.s("units") === "metric" }),
      n("ft", "Height (feet)", 5, { unit: "ft", min: 1, max: 8, integer: true, showIf: (v) => v.s("units") === "imperial" }), n("in", "and inches", 9, { unit: "in", min: 0, max: 11.9, showIf: (v) => v.s("units") === "imperial" }), n("lb", "Weight", 154, { unit: "lb", min: 5, max: 1400, showIf: (v) => v.s("units") === "imperial" })],
    compute: (v) => {
      const metric = v.s("units") === "metric", meters = metric ? v.n("cm") / 100 : (v.n("ft") * 12 + v.n("in")) * 0.0254, kg = metric ? v.n("kg") : v.n("lb") * 0.45359237;
      const value = f.bmi(kg, meters), low = 18.5 * meters * meters, high = 24.9 * meters * meters;
      const w = (x: number) => metric ? `${num(x, 1)} kg` : `${num(x / 0.45359237, 0)} lb`;
      return { results: [{ label: "BMI", value: num(value, 1), primary: true, hint: f.bmiCategory(value) }, { label: "Healthy weight for your height", value: `${w(low)} – ${w(high)}` }, { label: value < 18.5 ? "To reach a healthy BMI" : value >= 25 ? "To reach a healthy BMI" : "Status", value: value < 18.5 ? "Gain " + w(low - kg) : value >= 25 ? "Lose " + w(kg - high) : "In the healthy range" }],
        note: "BMI is a screening measure for adults. It doesn’t account for muscle, age, sex, or ethnicity, so talk to a doctor about your health." };
    },
  },
  "calorie-calculator": {
    fields: [seg("sex", "Sex", [["female", "Female"], ["male", "Male"]]), n("age", "Age", 30, { unit: "years", min: 15, max: 100, integer: true }), n("cm", "Height", 170, { unit: "cm", min: 100, max: 250 }), n("kg", "Weight", 68, { unit: "kg", min: 30, max: 300 }),
      pick("activity", "Activity", f.activityLevels.map(([id, label]) => [id, label]), "1.375")],
    compute: (v) => {
      const base = f.bmr(v.s("sex") as "male", v.n("kg"), v.n("cm"), v.n("age")), tdee = base * Number(v.s("activity"));
      const k = (x: number) => num(Math.round(x / 10) * 10) + " kcal/day";
      return { results: [{ label: "Maintain weight (TDEE)", value: k(tdee), primary: true }, { label: "Basal metabolic rate", value: k(base), hint: "Calories burned at complete rest" }, { label: "Lose ~0.5 kg (1 lb) a week", value: k(Math.max(tdee - 500, v.s("sex") === "male" ? 1500 : 1200)) }, { label: "Lose ~0.25 kg a week", value: k(tdee - 250) }, { label: "Gain ~0.25 kg a week", value: k(tdee + 250) }],
        note: "Uses the Mifflin–St Jeor equation, the most accurate common estimate for healthy adults. Treat it as a starting point and adjust to real results." };
    },
  },
  "pace-calculator": {
    fields: [n("distance", "Distance", 10, { min: 0.01, step: 0.1 }), seg("unit", "Unit", [["km", "Kilometers"], ["mi", "Miles"]]), { id: "time", label: "Finish time", type: "text", default: "52:30", placeholder: "h:mm:ss or mm:ss" }],
    compute: (v) => {
      const seconds = f.parseClock(v.s("time"));
      if (!Number.isFinite(seconds) || seconds <= 0) throw new CalcError("Enter the time like 52:30 or 1:45:00.");
      const km = v.n("distance") * (v.s("unit") === "mi" ? 1.609344 : 1);
      const races: [string, number][] = [["5K", 5], ["10K", 10], ["Half marathon", 21.0975], ["Marathon", 42.195]];
      return { results: [{ label: "Pace per km", value: f.clock(seconds / km) + " /km", primary: v.s("unit") === "km" }, { label: "Pace per mile", value: f.clock(seconds / (km / 1.609344)) + " /mi", primary: v.s("unit") === "mi" }, { label: "Speed", value: `${num(km / (seconds / 3600), 2)} km/h · ${num(km / 1.609344 / (seconds / 3600), 2)} mph` }],
        table: table("Predicted race times (Riegel)", ["Race", "Time", "Pace /km"], races.map(([name, dist]) => { const t = f.riegel(seconds, km, dist); return [name, f.clock(t, true), f.clock(t / dist)]; })) };
    },
  },
  "resolution-calculator": {
    fields: [n("w", "Width", 1920, { unit: "px", min: 1, integer: true }), n("h", "Height", 1080, { unit: "px", min: 1, integer: true }), n("newW", "Resize to width (optional)", 1280, { unit: "px", min: 1, optional: true }), n("dpi", "Print resolution", 300, { unit: "DPI", min: 1 }), n("diagonal", "Screen size (optional)", 24, { unit: "in", min: 1, optional: true })],
    compute: (v) => {
      const w = v.n("w"), h = v.n("h"), g = Number(m.gcd(BigInt(w), BigInt(h))), dpi = v.n("dpi");
      const names: Record<string, string> = { "1280x720": "HD (720p)", "1920x1080": "Full HD (1080p)", "2560x1440": "QHD (1440p)", "3840x2160": "4K UHD", "7680x4320": "8K UHD", "1080x1920": "Vertical Full HD (Stories, Reels)", "1080x1080": "Square (Instagram)", "1200x630": "Social share image", "2048x1536": "iPad (QXGA)" };
      const newW = v.n("newW"), diagonal = v.n("diagonal");
      return { results: [
        { label: "Aspect ratio", value: `${w / g}:${h / g}`, primary: true, hint: names[`${w}x${h}`] ?? `${num(w / h, 3)}:1` },
        { label: "Megapixels", value: num(w * h / 1e6, 2) + " MP", hint: num(w * h) + " pixels" },
        ...(Number.isFinite(newW) ? [{ label: `At ${num(newW)} px wide`, value: `${num(newW)} × ${num(Math.round(newW * h / w))} px` }] : []),
        { label: `Print size at ${num(dpi)} DPI`, value: `${num(w / dpi, 2)} × ${num(h / dpi, 2)} in · ${num(w / dpi * 2.54, 1)} × ${num(h / dpi * 2.54, 1)} cm` },
        ...(Number.isFinite(diagonal) ? [{ label: "Pixel density", value: num(Math.hypot(w, h) / diagonal, 0) + " PPI" }] : []),
      ] };
    },
  },
};

export const calcSpecs: Record<string, CalcSpec> = { ...dateSpecs, ...mathSpecs, ...financeSpecs, ...otherSpecs, ...statsSpecs, ...designSpecs, ...businessSpecs };
