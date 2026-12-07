// Calculator expressions: a tokenizer and a recursive-descent parser that evaluates as it parses.
// Supports implicit multiplication (2π, 3sin(30)), postfix ! and %, right-associative ^,
// "50 + 10%" meaning 55, angle modes, constants, Ans, and memory.
import { CalcError } from "./engine.ts";

export type AngleMode = "deg" | "rad" | "grad";
export type EvalContext = { angle: AngleMode; ans: number; memory: number; random?: () => number };

type Token = { type: "num" | "id" | "op"; value: string; pos: number };

const constants: Record<string, number> = {
  pi: Math.PI, "π": Math.PI, e: Math.E, tau: 2 * Math.PI, "τ": 2 * Math.PI, phi: (1 + Math.sqrt(5)) / 2, "φ": (1 + Math.sqrt(5)) / 2,
  c: 299792458, g: 9.80665, h: 6.62607015e-34, NA: 6.02214076e23, k: 1.380649e-23, G: 6.6743e-11, R: 8.314462618,
};
export const physicalConstants: [string, string, string][] = [
  ["c", "Speed of light", "299,792,458 m/s"], ["g", "Standard gravity", "9.80665 m/s²"], ["h", "Planck constant", "6.62607015 × 10⁻³⁴ J·s"],
  ["NA", "Avogadro constant", "6.02214076 × 10²³ /mol"], ["k", "Boltzmann constant", "1.380649 × 10⁻²³ J/K"], ["G", "Gravitational constant", "6.6743 × 10⁻¹¹ m³/(kg·s²)"], ["R", "Gas constant", "8.314462618 J/(mol·K)"],
];

const normalize = (text: string) => text
  .replace(/[×·]/g, "*").replace(/÷/g, "/").replace(/[−–]/g, "-")
  .replace(/sin⁻¹/g, "asin").replace(/cos⁻¹/g, "acos").replace(/tan⁻¹/g, "atan")
  .replace(/sinh⁻¹/g, "asinh").replace(/cosh⁻¹/g, "acosh").replace(/tanh⁻¹/g, "atanh")
  .replace(/²/g, "^2").replace(/³/g, "^3").replace(/⁻¹/g, "^(-1)").replace(/√/g, " sqrt ").replace(/∛/g, " cbrt ").replace(/log₂/g, "log2");

function tokenize(input: string): Token[] {
  const text = normalize(input), tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (/\s/.test(ch)) { i++; continue; }
    const number = text.slice(i).match(/^(?:\d+\.?\d*|\.\d+)(?:E[+-]?\d+)?/);
    if (number) { tokens.push({ type: "num", value: number[0], pos: i }); i += number[0].length; continue; }
    const id = text.slice(i).match(/^(?:log2|[A-Za-z_]+|[πτφ])/); // letters only, so "sin30" and "5nCr2" split correctly
    if (id) { tokens.push({ type: "id", value: id[0], pos: i }); i += id[0].length; continue; }
    if ("+-*/^!%(),|".includes(ch)) { tokens.push({ type: "op", value: ch, pos: i }); i++; continue; }
    throw new CalcError(`“${ch}” isn’t something the calculator understands.`);
  }
  return tokens;
}

/** Lanczos approximation of the gamma function. */
export function gamma(x: number): number {
  if (x < 0.5) return Math.PI / (Math.sin(Math.PI * x) * gamma(1 - x));
  const g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  x -= 1;
  let a = c[0];
  const t = x + g + 0.5;
  for (let i = 1; i < g + 2; i++) a += c[i] / (x + i);
  return Math.sqrt(2 * Math.PI) * t ** (x + 0.5) * Math.exp(-t) * a;
}
function factorial(n: number) {
  if (n < 0 && Number.isInteger(n)) throw new CalcError("Factorials of negative whole numbers are undefined.");
  if (Number.isInteger(n)) { if (n > 170) return Infinity; let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; }
  return gamma(n + 1);
}
const gcd = (a: number, b: number): number => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a; };
function combinations(n: number, r: number, permute: boolean) {
  if (!Number.isInteger(n) || !Number.isInteger(r) || n < 0 || r < 0) throw new CalcError("nCr and nPr need whole numbers that aren’t negative.");
  if (r > n) return 0;
  let result = 1;
  for (let i = 0; i < r; i++) result = permute ? result * (n - i) : result * (n - i) / (i + 1);
  return Math.round(result);
}

const intFunc = (name: string, args: number[]) => {
  if (args.some((a) => !Number.isInteger(a))) throw new CalcError(`${name} needs whole numbers.`);
};

export function evaluate(input: string, ctx: EvalContext): number {
  const tokens = tokenize(input);
  if (!tokens.length) throw new CalcError("Type an expression, like 2 + 3 × 4.");
  let pos = 0;
  const peek = () => tokens[pos];
  const isOp = (value: string) => peek()?.type === "op" && peek().value === value;
  const expect = (value: string) => {
    if (!isOp(value)) throw new CalcError(value === ")" ? "A closing bracket “)” is missing." : `Expected “${value}”.`);
    pos++;
  };
  const toRad = (x: number) => ctx.angle === "deg" ? x * Math.PI / 180 : ctx.angle === "grad" ? x * Math.PI / 200 : x;
  const fromRad = (x: number) => ctx.angle === "deg" ? x * 180 / Math.PI : ctx.angle === "grad" ? x * 200 / Math.PI : x;
  // Exact values at the angles people type most (sin 180° is 0, not 1.2e-16).
  const trig = (fn: (x: number) => number, x: number) => { const v = fn(toRad(x)); return Math.abs(v) < 1e-14 ? 0 : Math.abs(v - Math.round(v)) < 1e-14 ? Math.round(v) : v; };
  const inverse = (fn: (x: number) => number, x: number, lo = -1, hi = 1) => {
    if (x < lo || x > hi) throw new CalcError(`That inverse function only accepts values from ${lo} to ${hi}.`);
    return fromRad(fn(x));
  };

  const functions: Record<string, (args: number[]) => number> = {
    sin: ([x]) => trig(Math.sin, x), cos: ([x]) => trig(Math.cos, x),
    tan: ([x]) => { const c = trig(Math.cos, x); if (c === 0) throw new CalcError("tan is undefined at that angle."); return trig(Math.tan, x); },
    sec: ([x]) => { const c = trig(Math.cos, x); if (c === 0) throw new CalcError("sec is undefined at that angle."); return 1 / c; },
    csc: ([x]) => { const s = trig(Math.sin, x); if (s === 0) throw new CalcError("csc is undefined at that angle."); return 1 / s; },
    cot: ([x]) => { const s = trig(Math.sin, x); if (s === 0) throw new CalcError("cot is undefined at that angle."); return trig(Math.cos, x) / s; },
    asin: ([x]) => inverse(Math.asin, x), acos: ([x]) => inverse(Math.acos, x), atan: ([x]) => fromRad(Math.atan(x)),
    asec: ([x]) => { if (Math.abs(x) < 1) throw new CalcError("sec⁻¹ needs |x| ≥ 1."); return fromRad(Math.acos(1 / x)); },
    acsc: ([x]) => { if (Math.abs(x) < 1) throw new CalcError("csc⁻¹ needs |x| ≥ 1."); return fromRad(Math.asin(1 / x)); },
    acot: ([x]) => fromRad(Math.atan(1 / x)),
    sinh: ([x]) => Math.sinh(x), cosh: ([x]) => Math.cosh(x), tanh: ([x]) => Math.tanh(x),
    asinh: ([x]) => Math.asinh(x), acosh: ([x]) => { if (x < 1) throw new CalcError("cosh⁻¹ needs x ≥ 1."); return Math.acosh(x); }, atanh: ([x]) => { if (Math.abs(x) >= 1) throw new CalcError("tanh⁻¹ needs −1 < x < 1."); return Math.atanh(x); },
    ln: ([x]) => { if (x <= 0) throw new CalcError("ln needs a positive number."); return Math.log(x); },
    log: ([x, b]) => { if (x <= 0) throw new CalcError("log needs a positive number."); return b === undefined ? Math.log10(x) : Math.log(x) / Math.log(b); },
    log2: ([x]) => { if (x <= 0) throw new CalcError("log₂ needs a positive number."); return Math.log2(x); },
    logb: ([x, b]) => { if (x <= 0 || b <= 0 || b === 1) throw new CalcError("logb(x, base) needs a positive x and a positive base other than 1."); return Math.log(x) / Math.log(b); },
    exp: ([x]) => Math.exp(x),
    sqrt: ([x]) => { if (x < 0) throw new CalcError("Square roots of negative numbers aren’t real numbers."); return Math.sqrt(x); },
    cbrt: ([x]) => Math.cbrt(x),
    root: ([x, n]) => { if (n === 0) throw new CalcError("A zeroth root doesn’t exist."); if (x < 0 && n % 2 !== 1 && n % 2 !== -1) throw new CalcError("Even roots of negative numbers aren’t real numbers."); return x < 0 ? -((-x) ** (1 / n)) : x ** (1 / n); },
    abs: ([x]) => Math.abs(x), floor: ([x]) => Math.floor(x), ceil: ([x]) => Math.ceil(x),
    round: ([x, d = 0]) => { const f = 10 ** d; return Math.round(x * f) / f; },
    sign: ([x]) => Math.sign(x), sgn: ([x]) => Math.sign(x),
    gcd: (args) => { intFunc("gcd", args); return args.reduce(gcd); },
    lcm: (args) => { intFunc("lcm", args); return args.reduce((a, b) => a && b ? Math.abs(a * b) / gcd(a, b) : 0); },
    gamma: ([x]) => gamma(x), fact: ([x]) => factorial(x),
    ncr: ([n, r]) => combinations(n, r, false), npr: ([n, r]) => combinations(n, r, true),
    rand: () => (ctx.random ?? Math.random)(),
    min: (args) => Math.min(...args), max: (args) => Math.max(...args),
  };
  const arity: Record<string, [number, number]> = { log: [1, 2], round: [1, 2], root: [2, 2], logb: [2, 2], gcd: [2, 99], lcm: [2, 99], ncr: [2, 2], npr: [2, 2], rand: [0, 0], min: [1, 99], max: [1, 99] };

  const startsOperand = (t: Token | undefined) => !!t && (t.type === "num" || (t.type === "id" && !["mod", "nCr", "nPr"].includes(t.value)) || (t.type === "op" && t.value === "("));
  // "|" never starts an implicit product: in |-5| + 2 it closes the absolute value.

  type Value = { v: number; percent?: boolean };

  function primary(): Value {
    const t = peek();
    if (!t) throw new CalcError("The expression ends too early.");
    if (t.type === "num") { pos++; return { v: Number(t.value.replace("E", "e")) }; }
    if (t.type === "op" && t.value === "(") { pos++; const v = additive(); expect(")"); return { v: v.v }; }
    if (t.type === "op" && t.value === "|") { pos++; const v = additive(); expect("|"); return { v: Math.abs(v.v) }; }
    if (t.type === "id") {
      pos++;
      const name = t.value, lower = name.toLowerCase();
      if (name === "Ans" || name === "ans") return { v: ctx.ans };
      if (name === "M") return { v: ctx.memory };
      const fn = functions[lower];
      if (fn) {
        const [min, max] = arity[lower] ?? [1, 1];
        if (max === 0) { if (isOp("(")) { pos++; expect(")"); } return { v: fn([]) }; }
        let args: number[];
        if (isOp("(")) {
          pos++;
          args = [additive().v];
          while (isOp(",")) { pos++; args.push(additive().v); }
          expect(")");
        } else args = [power().v]; // sin 30, √16
        if (args.length < min || args.length > max) throw new CalcError(`${name} takes ${min === max ? min : `${min} to ${max}`} ${max === 1 ? "value" : "values"}.`);
        return { v: fn(args) };
      }
      if (name in constants) return { v: constants[name] };
      if (lower in constants) return { v: constants[lower] };
      throw new CalcError(`“${name}” isn’t a known function or constant.`);
    }
    if (t.type === "op" && t.value === ")") throw new CalcError("There’s a “)” without a matching “(”.");
    throw new CalcError(`“${t.value}” is in the wrong place.`);
  }

  function postfix(): Value {
    let value = primary();
    while (isOp("!") || isOp("%")) {
      if (isOp("!")) { pos++; value = { v: factorial(value.v) }; }
      else { pos++; value = { v: value.v / 100, percent: true }; }
    }
    return value;
  }

  function power(): Value {
    const base = postfix();
    if (isOp("^")) {
      pos++;
      const exponent = unary();
      const v = base.v ** exponent.v;
      if (Number.isNaN(v)) throw new CalcError("A negative number can’t be raised to a fractional power.");
      return { v };
    }
    return base;
  }

  function unary(): Value {
    if (isOp("-")) { pos++; const v = unary(); return { v: -v.v, percent: v.percent }; }
    if (isOp("+")) { pos++; return unary(); }
    return power();
  }

  function multiplicative(): Value {
    let left = unary();
    for (;;) {
      const t = peek();
      if (t?.type === "op" && (t.value === "*" || t.value === "/")) {
        pos++;
        const right = unary();
        if (t.value === "/" && right.v === 0) throw new CalcError("You can’t divide by zero.");
        left = { v: t.value === "*" ? left.v * right.v : left.v / right.v };
      } else if (t?.type === "id" && (t.value === "mod" || t.value === "nCr" || t.value === "nPr")) {
        pos++;
        const right = unary();
        if (t.value === "mod") { if (right.v === 0) throw new CalcError("You can’t take mod 0."); left = { v: ((left.v % right.v) + right.v) % right.v }; }
        else left = { v: combinations(left.v, right.v, t.value === "nPr") };
      } else if (startsOperand(t)) {
        left = { v: left.v * unary().v }; // implicit multiplication: 2π, 3(4+1)
      } else return left;
    }
  }

  function additive(): Value {
    let left = multiplicative();
    while (isOp("+") || isOp("-")) {
      const op = peek().value; pos++;
      const right = multiplicative();
      // "50 + 10%" adds 10% of 50, as a desk calculator does.
      const amount = right.percent ? left.v * right.v : right.v;
      left = { v: op === "+" ? left.v + amount : left.v - amount };
    }
    return left;
  }

  const result = additive();
  if (pos < tokens.length) {
    const t = tokens[pos];
    throw new CalcError(t.value === ")" ? "There’s a “)” without a matching “(”." : `“${t.value}” is in the wrong place.`);
  }
  if (Number.isNaN(result.v)) throw new CalcError("The result isn’t a real number.");
  return result.v;
}

export type NumberFormat = "norm" | "fix" | "sci" | "eng";

/** Display a result: trims floating-point noise, switches to exponents for very large or small numbers. */
export function formatResult(value: number, format: NumberFormat = "norm", digits = 4) {
  if (!Number.isFinite(value)) return value > 0 ? "∞" : value < 0 ? "−∞" : "Error";
  if (format === "fix") return value.toFixed(digits);
  if (format === "sci") return value.toExponential(digits).replace("e+", "e");
  if (format === "eng") {
    if (value === 0) return "0";
    const exp = Math.floor(Math.log10(Math.abs(value)) / 3) * 3;
    return `${Number((value / 10 ** exp).toPrecision(digits + 1))}e${exp}`;
  }
  const clean = Number(value.toPrecision(12));
  const abs = Math.abs(clean);
  if (abs !== 0 && (abs >= 1e15 || abs < 1e-9)) return clean.toExponential(9).replace(/\.?0+e/, "e").replace("e+", "e");
  return String(clean);
}
