// A calculator is a list of fields and a pure compute function. The UI renders the fields,
// validates numbers, and shows the results; tests call compute directly.

type Base = { id: string; label: string; hint?: string; showIf?: (v: Inputs) => boolean };
export type CalcField =
  | Base & { type: "number"; default: number | ""; min?: number; max?: number; step?: number; unit?: string; integer?: boolean; optional?: boolean }
  | Base & { type: "money"; default: number | ""; min?: number; optional?: boolean }
  | Base & { type: "select"; options: readonly (readonly [string, string])[]; default: string }
  | Base & { type: "segmented"; options: readonly (readonly [string, string])[]; default: string }
  | Base & { type: "date"; default: "today" | string; offsetDays?: number }
  | Base & { type: "datetime"; default: "now" | string; offsetHours?: number }
  | Base & { type: "text"; default: string; placeholder?: string; rows?: number }
  | Base & { type: "toggle"; default: boolean }
  | Base & { type: "currency"; default: string };

export type Inputs = {
  n: (id: string) => number;
  s: (id: string) => string;
  b: (id: string) => boolean;
  currency: string;
  today: Date;
};
export type Result = { label: string; value: string; primary?: boolean; hint?: string };
export type CalcOutput = {
  results: Result[];
  table?: { caption: string; columns: string[]; rows: string[][] };
  bars?: { label: string; value: number; display: string }[];
  note?: string;
  error?: string;
};
export type CalcSpec = { fields: CalcField[]; compute: (v: Inputs) => CalcOutput; dynamic?: boolean };

export class CalcError extends Error {}

export const currencies: [string, string][] = [["USD", "US dollar ($)"], ["EUR", "Euro (€)"], ["GBP", "British pound (£)"], ["INR", "Indian rupee (₹)"], ["JPY", "Japanese yen (¥)"], ["CNY", "Chinese yuan (¥)"], ["CAD", "Canadian dollar ($)"], ["AUD", "Australian dollar ($)"], ["CHF", "Swiss franc"], ["BRL", "Brazilian real (R$)"], ["MXN", "Mexican peso ($)"], ["ZAR", "South African rand (R)"], ["SGD", "Singapore dollar ($)"], ["AED", "UAE dirham"], ["PLN", "Polish złoty (zł)"], ["SEK", "Swedish krona (kr)"], ["NGN", "Nigerian naira (₦)"], ["PKR", "Pakistani rupee (₨)"], ["BDT", "Bangladeshi taka (৳)"], ["IDR", "Indonesian rupiah (Rp)"], ["PHP", "Philippine peso (₱)"], ["KRW", "South Korean won (₩)"]];

/** Rounds away floating-point noise (0.1 + 0.2) before display. */
export const clean = (value: number, digits = 10) => Number.isFinite(value) ? Number(value.toPrecision(Math.max(1, Math.min(15, digits + Math.max(0, Math.ceil(Math.log10(Math.abs(value) || 1))))))) : value;

export function num(value: number, maxDecimals = 2, minDecimals = 0) {
  if (!Number.isFinite(value)) return value > 0 ? "∞" : value < 0 ? "−∞" : "—";
  const abs = Math.abs(value);
  if (abs !== 0 && (abs >= 1e21 || abs < 10 ** -maxDecimals / 2 && abs < 1e-6)) return value.toExponential(6).replace(/\.?0+e/, "e").replace("e+", " × 10^").replace("e-", " × 10^-");
  return value.toLocaleString("en-US", { maximumFractionDigits: maxDecimals, minimumFractionDigits: minDecimals });
}

export function money(value: number, currency: string, decimals?: number) {
  if (!Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: decimals, minimumFractionDigits: decimals }).format(value);
}

export const percent = (value: number, decimals = 2) => num(value, decimals) + "%";

/** Parses a list of numbers separated by commas, spaces, semicolons, tabs, or new lines. */
export function numberList(text: string) {
  const parts = text.split(/[\s,;]+/).filter(Boolean);
  const values = parts.map((part) => Number(part.replace(/[^\d.eE+-]/g, "")));
  const bad = parts.find((_, index) => !Number.isFinite(values[index]) || !/\d/.test(parts[index]));
  if (bad !== undefined) throw new CalcError(`“${bad}” isn’t a number.`);
  return values;
}
