import assert from "node:assert/strict";
import test from "node:test";
import { calcSpecs } from "../lib/calc/specs.ts";
import type { Inputs } from "../lib/calc/engine.ts";
import { convert, unitCategories, formatConverted, belowAbsoluteZero } from "../lib/calc/units.ts";
import * as m from "../lib/calc/math.ts";
import * as f from "../lib/calc/finance.ts";
import * as d from "../lib/calc/dates.ts";

const now = new Date(2026, 11, 4, 10, 30);
function inputs(slug: string, overrides: Record<string, string | boolean> = {}): Inputs {
  const values: Record<string, string | boolean> = {};
  for (const field of calcSpecs[slug].fields) {
    if (field.type === "date") values[field.id] = field.default === "today" ? d.isoDate(d.addDays(new Date(Date.UTC(2026, 11, 4)), field.offsetDays ?? 0)) : field.default;
    else if (field.type === "datetime") values[field.id] = field.default === "now" ? new Date(now.getTime() + (field.offsetHours ?? 0) * 3600000 - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : field.default;
    else values[field.id] = field.type === "toggle" ? field.default : String(field.default);
  }
  Object.assign(values, overrides);
  return { n: (id) => (values[id] === "" ? NaN : Number(values[id])), s: (id) => String(values[id] ?? ""), b: (id) => values[id] === true, currency: String(values.currency ?? "USD"), today: now };
}
const run = (slug: string, overrides: Record<string, string | boolean> = {}) => calcSpecs[slug].compute(inputs(slug, overrides));
const value = (slug: string, label: string, overrides: Record<string, string | boolean> = {}) => {
  const result = run(slug, overrides).results.find((r) => r.label === label);
  assert.ok(result, `${slug}: no result “${label}”`);
  return result.value;
};

test("every calculator works on its default values", () => {
  for (const [slug] of Object.entries(calcSpecs)) {
    const output = run(slug);
    assert.ok(output.results.length > 0, slug);
    assert.ok(!output.results.some((r) => /NaN|undefined|Infinity/.test(r.value)), slug + ": " + JSON.stringify(output.results));
  }
});

test("unit conversions match exact definitions", () => {
  const cat = (id: string) => unitCategories.find((c) => c.id === id)!;
  assert.equal(convert(cat("length"), 1, "mi", "km"), 1.609344);
  assert.equal(formatConverted(convert(cat("length"), 12, "in", "ft")), "1");
  assert.equal(formatConverted(convert(cat("weight"), 1, "lb", "kg")), "0.45359237");
  assert.equal(convert(cat("temperature"), 100, "c", "f"), 212);
  assert.equal(formatConverted(convert(cat("temperature"), -40, "f", "c")), "-40");
  assert.equal(formatConverted(convert(cat("temperature"), 0, "k", "c")), "-273.15");
  assert.ok(belowAbsoluteZero(-500, "f") && !belowAbsoluteZero(-459.67, "f"));
  assert.equal(convert(cat("data"), 1, "gib", "mib"), 1024);
  assert.equal(convert(cat("data"), 1, "gb", "mb"), 1000);
  assert.equal(formatConverted(convert(cat("volume"), 1, "gal", "l")), "3.785411784");
  assert.equal(formatConverted(convert(cat("area"), 1, "ac", "ft2")), "43,560");
  assert.equal(formatConverted(convert(cat("speed"), 100, "kmh", "mph")), "62.13711922");
  for (const category of unitCategories) for (const unit of category.units) assert.ok(Math.abs(convert(category, convert(category, 3.7, unit.id, category.units[0].id), category.units[0].id, unit.id) - 3.7) < 1e-9, unit.id);
});

test("loans match published amortization values", () => {
  // $200,000 at 6% for 30 years: $1,199.10 a month (standard mortgage tables).
  assert.equal(f.loanPayment(200000, 6, 360).toFixed(2), "1199.10");
  const plan = f.amortize(200000, 6, 360);
  assert.equal(plan.rows.length, 360);
  assert.ok(plan.rows.at(-1)!.balance < 0.01);
  assert.equal(plan.totalInterest.toFixed(0), "231676");
  // Extra payments shorten the loan and save interest.
  const faster = f.amortize(200000, 6, 360, 200);
  assert.ok(faster.rows.length < 300 && faster.totalInterest < plan.totalInterest - 60000);
  assert.equal(f.loanPayment(12000, 0, 12), 1000, "zero interest");
  assert.equal(value("emi-calculator", "EMI (monthly)", { principal: "1000000", rate: "8.5", tenure: "20" }), "₹8,678.23");
});

test("growth: compound interest, SIP, CAGR, savings", () => {
  // $10,000 at 5% compounded yearly for 10 years = $16,288.95.
  assert.equal(f.compound(10000, 5, 10, 1, 0).balance.toFixed(2), "16288.95");
  // Monthly compounding: 10000 × (1 + 0.05/12)^120 = 16470.09.
  assert.equal(f.compound(10000, 5, 10, 12, 0).balance.toFixed(2), "16470.09");
  // SIP of 10,000/month at 12% for 10 years ≈ 23.23 lakh (annuity due).
  assert.equal(Math.round(f.sip(10000, 12, 10).value), 2323391);
  assert.equal(f.cagr(100, 200, 5).toFixed(4), "14.8698");
  const monthly = f.savingsNeeded(12000, 0, 0, 12);
  assert.equal(monthly, 1000);
  assert.equal(f.savingsNeeded(1000, 2000, 5, 12), 0);
});

test("health formulas", () => {
  assert.equal(f.bmi(70, 1.75).toFixed(1), "22.9");
  assert.equal(f.bmiCategory(31), "Obesity (class 1)");
  assert.equal(f.bmr("male", 80, 180, 30), 1780);
  assert.equal(f.bmr("female", 60, 165, 25), 1345.25);
  assert.equal(f.clock(f.riegel(25 * 60, 5, 10), true), "0:52:07");
  assert.equal(value("pace-calculator", "Pace per km", { distance: "10", time: "50:00" }), "5:00 /km");
});

test("dates", () => {
  const date = (s: string) => d.parseDate(s);
  assert.throws(() => date("2025-02-30"));
  assert.equal(d.isoDate(d.addMonths(date("2024-01-31"), 1)), "2024-02-29");
  assert.equal(d.isoDate(d.addBusinessDays(date("2026-12-04"), 1)), "2026-12-07", "Friday + 1 business day = Monday");
  assert.equal(d.isoDate(d.addBusinessDays(date("2026-12-07"), -1)), "2026-12-04");
  assert.deepEqual(d.calendarDiff(date("2000-02-29"), date("2026-12-04")), { years: 26, months: 9, days: 5, sign: 1 });
  assert.deepEqual(d.isoWeekOf(date("2021-01-03")), { year: 2020, week: 53, weekday: 7 });
  assert.deepEqual(d.isoWeekOf(date("2026-12-31")), { year: 2026, week: 53, weekday: 4 });
  assert.equal(d.isoWeeksInYear(2026), 53);
  assert.equal(d.countWorkingDays(date("2026-12-21"), date("2026-12-31"), { includeEnd: true, holidays: new Set(["2026-12-25"]) }).working, 8);
  assert.equal(d.parseDurations("1:45 + 2h 30m - 20m").total, (105 + 150 - 20) * 60);
  assert.equal(d.parseDurations("90").total, 5400, "bare numbers are minutes");
  assert.throws(() => d.parseDurations("2 parsecs"));
  assert.equal(value("age-calculator", "Age", { birth: "1990-06-15", on: "2026-12-04" }), "36 years, 5 months, 19 days");
  assert.equal(value("week-number", "ISO week", { date: "2026-01-01" }), "Week 1");
});

test("number theory", () => {
  assert.equal(m.gcd(84n, 126n), 42n);
  assert.equal(m.lcm(4n, 6n), 12n);
  assert.ok(m.isPrime(2147483647n) && m.isPrime(1000000007n) && !m.isPrime(561n), "561 is a Carmichael number");
  assert.ok(m.isPrime(170141183460469231731687303715884105727n), "Mersenne prime 2^127 − 1");
  assert.equal(m.formatFactors(m.factorize(360n)), "2³ × 3² × 5");
  assert.equal(m.formatFactors(m.factorize(600851475143n)), "71 × 839 × 1471 × 6857");
  assert.equal(m.formatFactors(m.factorize(1000000016000000063n)), "1000000007 × 1000000009");
  assert.equal(m.factorial(20), 2432902008176640000n);
  assert.deepEqual(m.modulo(-17n, 5n), { truncated: -2n, floored: 3n, quotient: -4n });
  assert.equal(m.nextPrime(13n), 17n);
  assert.equal(m.previousPrime(2n), null);
});

test("fractions and statistics", () => {
  const r = m.fractionOp(m.parseFraction("3/4"), m.parseFraction("1 1/2"), "+");
  assert.equal(m.formatFraction(r), "9/4");
  assert.equal(m.mixedNumber(r), "2 1/4");
  assert.equal(m.formatFraction(m.parseFraction("0.125")), "1/8");
  assert.equal(m.mixedNumber(m.parseFraction("-1 1/2")), "-1 1/2");
  assert.throws(() => m.parseFraction("1/0"));
  const s = m.statistics([2, 4, 4, 4, 5, 5, 7, 9]);
  assert.equal(s.mean, 5); assert.equal(s.median, 4.5); assert.deepEqual(s.mode, [4]); assert.equal(s.populationSd, 2);
  assert.equal(value("quadratic-solver", "Discriminant (b² − 4ac)", { a: "1", b: "2", c: "5" }), "-16");
  assert.match(value("quadratic-solver", "1x² + 2x + 5 = 0", { a: "1", b: "2", c: "5" }), /-1 ± 2i/);
  assert.equal(value("ratio-calculator", "Simplified ratio", { a: "1920", b: "1080" }), "16 : 9");
  assert.equal(value("percentage-change", "Increase", { from: "80", to: "100" }), "25%");
});

test("Roman numerals and words", () => {
  assert.equal(m.toRoman(1994), "MCMXCIV");
  assert.equal(m.fromRoman("mmxxvi"), 2026);
  assert.throws(() => m.fromRoman("IIII"), /standard form/);
  assert.throws(() => m.toRoman(4000));
  assert.equal(m.numberWords("1234567.89", { style: "words" }), "one million two hundred thirty-four thousand five hundred sixty-seven point eight nine");
  assert.equal(m.numberWords("105", { style: "words", and: true }), "one hundred and five");
  assert.equal(m.numberWords("1005", { style: "words", and: true }), "one thousand and five");
  assert.equal(m.numberWords("21", { style: "ordinal" }), "twenty-first");
  assert.equal(m.numberWords("12", { style: "ordinal" }), "twelfth");
  assert.equal(m.numberWords("2500000", { style: "words", indian: true }), "twenty-five lakh");
  assert.equal(m.numberWords("-0", { style: "words" }), "zero");
  assert.equal(m.amountWords("1250.75", "USD", { style: "cheque" }), "One thousand two hundred fifty dollars and 75/100");
  assert.equal(m.amountWords("1.999", "GBP", { style: "words" }), "Two pounds", "rounds up to the next pound");
  assert.equal(m.amountWords("150000.5", "INR", { style: "words", indian: true, only: true }), "One lakh fifty thousand rupees and fifty paise only");
  assert.equal(m.ordinalSuffix(113n), "113th");
});

test("money tools", () => {
  assert.equal(value("vat-calculator", "Amount before tax", { amount: "120", rate: "20", mode: "remove" }), "€100.00");
  assert.equal(value("discount-calculator", "Combined discount", { price: "100", off: "20", extra: "10" }), "28%");
  assert.equal(value("tip-calculator", "Each person pays", { bill: "100", tip: "20", people: "4" }), "$30.00");
  const split = run("split-bill", { items: "Ana 20\nBen 10\nShared 30", tax: "0", tip: "0" });
  assert.deepEqual(split.table!.rows.map((row) => row[2]), ["$35.00", "$25.00"]);
  assert.equal(value("unit-price", "Best value", { items: "A, 2, 500 g\nB, 3.5, 1 kg" }), "B");
  assert.throws(() => run("unit-price", { items: "A, 2, 500 g\nB, 3, 1 l" }), /measured the same way/);
  assert.equal(value("salary-calculator", "Yearly", { amount: "25", period: "hour", hours: "40", weeks: "52" }), "$52,000.00");
  assert.equal(value("fuel-cost-calculator", "Fuel needed", { distance: "100", units: "metric", economy: "5", price: "2" }), "5 L");
});
