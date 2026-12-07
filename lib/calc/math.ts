// Number theory, fractions, statistics, Roman numerals, and numbers in words.
import { CalcError } from "./engine.ts";

// --- Big integers ---

export function parseBigInt(text: string, label = "number") {
  const cleaned = text.trim().replace(/[\s,_]/g, "");
  if (!/^-?\d+$/.test(cleaned)) throw new CalcError(`Enter a whole ${label}.`);
  return BigInt(cleaned);
}
const abs = (n: bigint) => n < 0n ? -n : n;
export function gcd(a: bigint, b: bigint): bigint { a = abs(a); b = abs(b); while (b) [a, b] = [b, a % b]; return a; }
export const lcm = (a: bigint, b: bigint) => a === 0n || b === 0n ? 0n : abs(a / gcd(a, b) * b);

function modPow(base: bigint, exp: bigint, mod: bigint) {
  let result = 1n; base %= mod;
  while (exp > 0n) { if (exp & 1n) result = result * base % mod; base = base * base % mod; exp >>= 1n; }
  return result;
}

/** Deterministic Miller–Rabin for n < 3.3 × 10^24; probabilistic (still extremely reliable) above. */
export function isPrime(n: bigint) {
  if (n < 2n) return false;
  const small = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n, 41n];
  for (const p of small) { if (n === p) return true; if (n % p === 0n) return false; }
  let d = n - 1n, r = 0;
  while (!(d & 1n)) { d >>= 1n; r++; }
  outer: for (const a of small) {
    let x = modPow(a, d, n);
    if (x === 1n || x === n - 1n) continue;
    for (let i = 1; i < r; i++) { x = x * x % n; if (x === n - 1n) continue outer; }
    return false;
  }
  return true;
}

function pollard(n: bigint): bigint {
  if (n % 2n === 0n) return 2n;
  for (let c = 1n; ; c++) {
    let x = 2n, y = 2n, d = 1n;
    const f = (v: bigint) => (v * v + c) % n;
    while (d === 1n) { x = f(x); y = f(f(y)); d = gcd(x > y ? x - y : y - x, n); }
    if (d !== n) return d;
  }
}

/** Prime factors with exponents, smallest first. */
export function factorize(n: bigint): [bigint, number][] {
  n = abs(n);
  const counts = new Map<bigint, number>();
  const add = (p: bigint) => counts.set(p, (counts.get(p) ?? 0) + 1);
  for (const p of [2n, 3n, 5n]) while (n % p === 0n && n > 1n) { add(p); n /= p; }
  for (let p = 7n; p * p <= n && p < 100000n; p += 2n) while (n % p === 0n) { add(p); n /= p; }
  const stack = n > 1n ? [n] : [];
  while (stack.length) {
    const m = stack.pop()!;
    if (isPrime(m)) { add(m); continue; }
    const d = pollard(m);
    stack.push(d, m / d);
  }
  return [...counts].sort((a, b) => (a[0] < b[0] ? -1 : 1));
}
const superscript = (n: number) => String(n).replace(/\d/g, (d) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[Number(d)]);
export const formatFactors = (factors: [bigint, number][]) => factors.map(([p, e]) => e > 1 ? p + superscript(e) : String(p)).join(" × ");

export function nextPrime(n: bigint) { let candidate = n < 2n ? 2n : n + 1n; while (!isPrime(candidate)) candidate++; return candidate; }
export function previousPrime(n: bigint) { for (let candidate = n - 1n; candidate >= 2n; candidate--) if (isPrime(candidate)) return candidate; return null; }

export function factorial(n: number) {
  let result = 1n;
  for (let i = 2n; i <= BigInt(n); i++) result *= i;
  return result;
}

/** Floored modulo (result has the sign of the divisor), the mathematical convention. */
export function modulo(a: bigint, b: bigint) {
  if (b === 0n) throw new CalcError("You can’t divide by zero.");
  const truncated = a % b;
  const floored = truncated !== 0n && (truncated < 0n) !== (b < 0n) ? truncated + b : truncated;
  return { truncated, floored, quotient: (a - floored) / b };
}

// --- Fractions ---

export type Fraction = { n: bigint; d: bigint };
function fraction(n: bigint, d: bigint): Fraction {
  if (d === 0n) throw new CalcError("A fraction can’t have 0 as its denominator.");
  const g = gcd(n, d) || 1n;
  const sign = d < 0n ? -1n : 1n;
  return { n: sign * n / g, d: sign * d / g };
}

/** Reads "3/4", "1 1/2", "-2", or "0.75". */
export function parseFraction(text: string): Fraction {
  const t = text.trim();
  let match = t.match(/^(-?)(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  if (match) { const whole = BigInt(match[2]), n = BigInt(match[3]), d = BigInt(match[4]); const f = fraction(whole * d + n, d); return match[1] ? { n: -f.n, d: f.d } : f; }
  match = t.match(/^(-?\d+)\s*\/\s*(-?\d+)$/);
  if (match) return fraction(BigInt(match[1]), BigInt(match[2]));
  match = t.match(/^(-?)(\d*)\.(\d+)$/);
  if (match) { const d = 10n ** BigInt(match[3].length); const f = fraction(BigInt((match[2] || "0") + match[3]), d); return match[1] ? { n: -f.n, d: f.d } : f; }
  if (/^-?\d+$/.test(t)) return { n: BigInt(t), d: 1n };
  throw new CalcError(`“${text}” isn’t a fraction. Write it like 3/4, 1 1/2, or 0.75.`);
}
export function fractionOp(a: Fraction, b: Fraction, op: string): Fraction {
  if (op === "+") return fraction(a.n * b.d + b.n * a.d, a.d * b.d);
  if (op === "-") return fraction(a.n * b.d - b.n * a.d, a.d * b.d);
  if (op === "*") return fraction(a.n * b.n, a.d * b.d);
  if (b.n === 0n) throw new CalcError("You can’t divide by zero.");
  return fraction(a.n * b.d, a.d * b.n);
}
export const formatFraction = (f: Fraction) => f.d === 1n ? String(f.n) : `${f.n}/${f.d}`;
export function mixedNumber(f: Fraction) {
  const whole = f.n / f.d, rest = abs(f.n % f.d);
  if (rest === 0n) return String(whole);
  if (whole === 0n) return formatFraction(f);
  return `${whole} ${rest}/${f.d}`;
}
export const fractionValue = (f: Fraction) => Number(f.n) / Number(f.d);

// --- Statistics ---

export function statistics(values: number[]) {
  if (!values.length) throw new CalcError("Enter at least one number.");
  const sorted = [...values].sort((a, b) => a - b);
  const count = values.length, sum = values.reduce((a, b) => a + b, 0), mean = sum / count;
  const mid = Math.floor(count / 2);
  const median = count % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const frequency = new Map<number, number>();
  for (const value of values) frequency.set(value, (frequency.get(value) ?? 0) + 1);
  const top = Math.max(...frequency.values());
  const mode = top > 1 ? [...frequency].filter(([, c]) => c === top).map(([v]) => v).sort((a, b) => a - b) : [];
  const squares = values.reduce((acc, value) => acc + (value - mean) ** 2, 0);
  return {
    count, sum, mean, median, mode, min: sorted[0], max: sorted[count - 1], range: sorted[count - 1] - sorted[0],
    populationSd: Math.sqrt(squares / count), sampleSd: count > 1 ? Math.sqrt(squares / (count - 1)) : NaN,
    geometric: values.every((value) => value > 0) ? Math.exp(values.reduce((acc, value) => acc + Math.log(value), 0) / count) : NaN,
    harmonic: values.every((value) => value > 0) ? count / values.reduce((acc, value) => acc + 1 / value, 0) : NaN,
  };
}

export function weightedPairs(text: string) {
  const rows = text.split(/\n/).map((line) => line.trim()).filter(Boolean);
  if (!rows.length) throw new CalcError("Enter one value and its weight per line.");
  return rows.map((line) => {
    // A label is allowed in front: "Homework 92, 20". The last two numbers are the value and weight.
    const parts = (line.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    if (parts.length < 2) throw new CalcError(`“${line}” needs a value and a weight, like 85, 30.`);
    return { value: parts[parts.length - 2], weight: parts[parts.length - 1] };
  });
}

// --- Roman numerals ---

const romanTable: [number, string][] = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
export function toRoman(value: number) {
  if (!Number.isInteger(value) || value < 1 || value > 3999) throw new CalcError("Roman numerals cover whole numbers from 1 to 3,999.");
  let out = "";
  for (const [n, symbol] of romanTable) while (value >= n) { out += symbol; value -= n; }
  return out;
}
export function fromRoman(text: string) {
  const roman = text.trim().toUpperCase();
  if (!/^[MDCLXVI]+$/.test(roman)) throw new CalcError("Roman numerals use only the letters I, V, X, L, C, D, and M.");
  const values: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  let total = 0;
  for (let i = 0; i < roman.length; i++) { const v = values[roman[i]], next = values[roman[i + 1]] ?? 0; total += v < next ? -v : v; }
  // Only the standard spelling counts: IIII or IC are not valid.
  if (total < 1 || total > 3999 || toRoman(total) !== roman) throw new CalcError(`“${text.trim()}” isn’t written in standard form${total >= 1 && total <= 3999 ? `. ${total} is written ${toRoman(total)}` : ""}.`);
  return total;
}

// --- Numbers in words ---

const ones = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const tens = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const scales = ["", "thousand", "million", "billion", "trillion", "quadrillion", "quintillion", "sextillion", "septillion", "octillion", "nonillion", "decillion"];

function underThousand(n: number, and: boolean) {
  const hundreds = Math.floor(n / 100), rest = n % 100;
  const parts: string[] = [];
  if (hundreds) parts.push(ones[hundreds] + " hundred");
  if (rest) {
    const words = rest < 20 ? ones[rest] : tens[Math.floor(rest / 10)] + (rest % 10 ? "-" + ones[rest % 10] : "");
    parts.push((hundreds && and ? "and " : "") + words);
  }
  return parts.join(" ");
}

/** English words for a whole number. `indian` groups by lakh and crore. `and` adds British "and". */
function integerWords(value: bigint, options: { indian?: boolean; and?: boolean } = {}): string {
  if (value < 0n) return "minus " + integerWords(-value, options);
  if (value === 0n) return "zero";
  if (options.indian) {
    const groups: [bigint, string][] = [[10000000n, "crore"], [100000n, "lakh"], [1000n, "thousand"]];
    const parts: string[] = [];
    let rest = value;
    for (const [size, name] of groups) {
      if (rest >= size) { const count = rest / size; parts.push(integerWords(count, options) + " " + name); rest %= size; }
    }
    if (rest) parts.push(underThousand(Number(rest), Boolean(options.and)));
    return parts.join(" ");
  }
  const groups: number[] = [];
  let rest = value;
  while (rest > 0n) { groups.push(Number(rest % 1000n)); rest /= 1000n; }
  if (groups.length > scales.length) throw new CalcError("That number is too large to write in words (the limit is 10³⁶).");
  const and = Boolean(options.and);
  return groups.map((group, index) => {
    if (!group) return "";
    // British style: "one thousand and five" when the last group has no hundreds.
    const lead = and && index === 0 && groups.length > 1 && group < 100 ? "and " : "";
    return lead + underThousand(group, and) + (scales[index] ? " " + scales[index] : "");
  }).filter(Boolean).reverse().join(" ");
}

const ordinalWords: Record<string, string> = { one: "first", two: "second", three: "third", five: "fifth", eight: "eighth", nine: "ninth", twelve: "twelfth" };
function ordinal(words: string) {
  return words.replace(/(\w+)$/, (last) => ordinalWords[last] ?? (last.endsWith("y") ? last.slice(0, -1) + "ieth" : last + "th"));
}
export const ordinalSuffix = (n: bigint) => { const t = abs(n) % 100n, o = abs(n) % 10n; return n + (t >= 11n && t <= 13n ? "th" : o === 1n ? "st" : o === 2n ? "nd" : o === 3n ? "rd" : "th"); };

export function parseDecimal(text: string) {
  const cleaned = text.trim().replace(/[\s,_]/g, "");
  const match = cleaned.match(/^(-?)(\d+)(?:\.(\d+))?$/);
  if (!match) throw new CalcError("Enter a number, like 1234.56.");
  return { negative: match[1] === "-", whole: BigInt(match[2]), fraction: match[3] ?? "" };
}

export function numberWords(text: string, options: { indian?: boolean; and?: boolean; style: "words" | "ordinal" }) {
  const { negative, whole, fraction } = parseDecimal(text);
  let words = integerWords(whole, options);
  if (options.style === "ordinal") {
    if (fraction) throw new CalcError("Ordinals are for whole numbers.");
    return (negative ? "minus " : "") + ordinal(words);
  }
  if (fraction) words += " point " + Array.from(fraction, (digit) => ones[Number(digit)]).join(" ");
  return (negative && (whole > 0n || /[1-9]/.test(fraction)) ? "minus " : "") + words;
}

export const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const currencyNames: Record<string, [string, string, string, string, number]> = {
  USD: ["dollar", "dollars", "cent", "cents", 2], EUR: ["euro", "euros", "cent", "cents", 2], GBP: ["pound", "pounds", "penny", "pence", 2],
  INR: ["rupee", "rupees", "paisa", "paise", 2], CAD: ["dollar", "dollars", "cent", "cents", 2], AUD: ["dollar", "dollars", "cent", "cents", 2],
  JPY: ["yen", "yen", "", "", 0], CNY: ["yuan", "yuan", "fen", "fen", 2], CHF: ["franc", "francs", "centime", "centimes", 2], ZAR: ["rand", "rand", "cent", "cents", 2],
  NGN: ["naira", "naira", "kobo", "kobo", 2], PKR: ["rupee", "rupees", "paisa", "paise", 2], BDT: ["taka", "taka", "poisha", "poisha", 2], MXN: ["peso", "pesos", "centavo", "centavos", 2],
  PHP: ["peso", "pesos", "centavo", "centavos", 2], BRL: ["real", "reais", "centavo", "centavos", 2], SGD: ["dollar", "dollars", "cent", "cents", 2], AED: ["dirham", "dirhams", "fils", "fils", 2],
  PLN: ["złoty", "złoty", "grosz", "groszy", 2], SEK: ["krona", "kronor", "öre", "öre", 2], IDR: ["rupiah", "rupiah", "sen", "sen", 2], KRW: ["won", "won", "", "", 0],
};

/** Cheque wording: "One thousand two hundred dollars and 50/100" or "… and fifty cents". */
export function amountWords(text: string, currency: string, options: { style: "cheque" | "words"; indian?: boolean; only?: boolean }) {
  const { negative, whole, fraction } = parseDecimal(text);
  if (negative) throw new CalcError("Cheque amounts can’t be negative.");
  const [unit, units, sub, subs, decimals] = currencyNames[currency] ?? ["", "", "", "", 2];
  const minor = decimals ? Math.round(Number("0." + (fraction || "0")) * 10 ** decimals) : 0;
  const carry = minor === 10 ** decimals ? 1n : 0n;
  const major = whole + carry, cents = carry ? 0 : minor;
  let out = integerWords(major, { indian: options.indian, and: false }) + (unit ? " " + (major === 1n ? unit : units) : "");
  if (decimals) {
    if (options.style === "cheque") out += ` and ${String(cents).padStart(decimals, "0")}/${10 ** decimals}`;
    else if (cents) out += ` and ${integerWords(BigInt(cents))} ${cents === 1 ? sub : subs}`;
  }
  return sentence(out) + (options.only ? " only" : "");
}
