// Loans, savings, and growth. Rates are annual percentages unless noted.

/** Monthly payment for an amortized loan. */
export function loanPayment(principal: number, annualRate: number, months: number) {
  const r = annualRate / 100 / 12;
  if (months <= 0) return NaN;
  if (r === 0) return principal / months;
  const growth = (1 + r) ** months;
  return principal * r * growth / (growth - 1);
}

export type ScheduleRow = { period: number; payment: number; principal: number; interest: number; balance: number };

/** Month-by-month schedule; `extra` is paid toward principal each month. */
export function amortize(principal: number, annualRate: number, months: number, extra = 0) {
  const r = annualRate / 100 / 12, payment = loanPayment(principal, annualRate, months);
  const rows: ScheduleRow[] = [];
  let balance = principal;
  for (let period = 1; balance > 0.005 && period <= months; period++) {
    const interest = balance * r;
    const toPrincipal = Math.min(balance, payment - interest + extra);
    balance -= toPrincipal;
    rows.push({ period, payment: toPrincipal + interest, principal: toPrincipal, interest, balance: Math.max(0, balance) });
  }
  return { payment, rows, totalInterest: rows.reduce((sum, row) => sum + row.interest, 0), totalPaid: rows.reduce((sum, row) => sum + row.payment, 0) };
}

/** Groups a monthly schedule into years. */
export function yearly(rows: ScheduleRow[]) {
  const out: { year: number; principal: number; interest: number; balance: number }[] = [];
  for (const row of rows) {
    const year = Math.ceil(row.period / 12);
    const entry = out[year - 1] ?? (out[year - 1] = { year, principal: 0, interest: 0, balance: 0 });
    entry.principal += row.principal; entry.interest += row.interest; entry.balance = row.balance;
  }
  return out;
}

export const frequencies: Record<string, number> = { annually: 1, semiannually: 2, quarterly: 4, monthly: 12, daily: 365 };

/** Compound growth with an optional contribution at the end of each month. Returns year-end balances. */
export function compound(principal: number, annualRate: number, years: number, perYear: number, monthly: number) {
  const months = Math.round(years * 12);
  // Effective monthly rate for the chosen compounding frequency.
  const monthlyRate = (1 + annualRate / 100 / perYear) ** (perYear / 12) - 1;
  let balance = principal, contributed = principal;
  const rows: { year: number; contributed: number; interest: number; balance: number }[] = [];
  for (let m = 1; m <= months; m++) {
    balance = balance * (1 + monthlyRate) + monthly;
    contributed += monthly;
    if (m % 12 === 0 || m === months) rows.push({ year: Math.ceil(m / 12), contributed, interest: balance - contributed, balance });
  }
  return { balance: months ? balance : principal, contributed, interest: balance - contributed, rows };
}

/** SIP future value: contributions at the start of each month, with an optional yearly step-up. */
export function sip(monthly: number, annualReturn: number, years: number, stepUp = 0) {
  const i = annualReturn / 100 / 12;
  let balance = 0, invested = 0, amount = monthly;
  const rows: { year: number; invested: number; value: number }[] = [];
  for (let m = 1; m <= Math.round(years * 12); m++) {
    balance = (balance + amount) * (1 + i);
    invested += amount;
    if (m % 12 === 0) { rows.push({ year: m / 12, invested, value: balance }); amount *= 1 + stepUp / 100; }
  }
  return { invested, value: balance, gains: balance - invested, rows };
}

export const cagr = (start: number, end: number, years: number) => ((end / start) ** (1 / years) - 1) * 100;

/** Monthly deposit needed to reach `goal` in `months`, from `current`, at an annual return. */
export function savingsNeeded(goal: number, current: number, annualRate: number, months: number) {
  const r = annualRate / 100 / 12;
  const grown = current * (1 + r) ** months;
  if (grown >= goal) return 0;
  if (r === 0) return (goal - grown) / months;
  return (goal - grown) * r / ((1 + r) ** months - 1);
}

// --- Health ---

export function bmi(kg: number, meters: number) { return kg / (meters * meters); }
export function bmiCategory(value: number) {
  if (value < 18.5) return "Underweight";
  if (value < 25) return "Healthy weight";
  if (value < 30) return "Overweight";
  if (value < 35) return "Obesity (class 1)";
  if (value < 40) return "Obesity (class 2)";
  return "Obesity (class 3)";
}

/** Mifflin–St Jeor basal metabolic rate, in kcal/day. */
export const bmr = (sex: "male" | "female", kg: number, cm: number, age: number) => 10 * kg + 6.25 * cm - 5 * age + (sex === "male" ? 5 : -161);
export const activityLevels: [string, string, number][] = [
  ["1.2", "Sedentary (little or no exercise)", 1.2], ["1.375", "Light (1–3 days a week)", 1.375], ["1.55", "Moderate (3–5 days a week)", 1.55],
  ["1.725", "Very active (6–7 days a week)", 1.725], ["1.9", "Athlete (twice a day, physical job)", 1.9],
];

/** Riegel's race-time prediction. */
export const riegel = (seconds: number, fromKm: number, toKm: number) => seconds * (toKm / fromKm) ** 1.06;

export function parseClock(text: string) {
  const parts = text.trim().split(":").map(Number);
  if (!parts.length || parts.length > 3 || parts.some((p) => !Number.isFinite(p) || p < 0)) return NaN;
  return parts.reduce((total, part) => total * 60 + part, 0);
}
export function clock(seconds: number, alwaysHours = false) {
  if (!Number.isFinite(seconds)) return "—";
  const negative = seconds < 0; seconds = Math.round(Math.abs(seconds));
  const h = Math.floor(seconds / 3600), m = Math.floor(seconds % 3600 / 60), s = seconds % 60;
  const body = h || alwaysHours ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
  return (negative ? "−" : "") + body;
}
