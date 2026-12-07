"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Delete, Trash2 } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { CalcError } from "@/lib/calc/engine";
import { evaluate, formatResult, physicalConstants } from "@/lib/calc/expression";
import type { AngleMode, NumberFormat } from "@/lib/calc/expression";
import { cx, linkButton, Panel, PanelHeader, subtle } from "../ui";
import { CopyButton, editField } from "./common";
import { fromControl } from "./timer-tools";

type Key = { label: string; insert?: string; second?: Omit<Key, "second" | "kind">; action?: "eval" | "clear" | "delete" | "second" | "neg" | "mc" | "mr" | "ms" | "m+" | "m-" | "const"; title: string; kind?: "digit" | "op" | "fn" | "eq" };
type Entry = { expression: string; result: string; value: number };

/** A function key; `second` is what it does while 2nd is on: [label, insert, title]. */
const fn = (label: string, insert: string, title: string, second?: [string, string, string]): Key =>
  ({ label, insert, title, kind: "fn", ...(second && { second: { label: second[0], insert: second[1], title: second[2] } }) });
const digit = (d: string): Key => ({ label: d, insert: d, title: d, kind: "digit" });
/** A key's spoken name starts with what it shows (so voice control users can say it), then what it means. */
const keyName = (k: Pick<Key, "label" | "title" | "action">) => k.action === "delete" ? k.title : k.label === k.title ? undefined : `${k.label}, ${k.title}`;
const op = (label: string, insert: string, title: string): Key => ({ label, insert, title, kind: "op" });

const proKeys: Key[] = [
  { label: "2nd", action: "second", title: "2nd functions", kind: "fn" }, { label: "MC", action: "mc", title: "Memory clear", kind: "fn" }, { label: "MR", action: "mr", title: "Memory recall", kind: "fn" }, { label: "MS", action: "ms", title: "Memory store", kind: "fn" }, { label: "M+", action: "m+", title: "Add to memory", kind: "fn" }, { label: "M−", action: "m-", title: "Subtract from memory", kind: "fn" },
  fn("sin", "sin(", "Sine", ["sin⁻¹", "asin(", "Inverse sine"]), fn("cos", "cos(", "Cosine", ["cos⁻¹", "acos(", "Inverse cosine"]), fn("tan", "tan(", "Tangent", ["tan⁻¹", "atan(", "Inverse tangent"]), fn("sinh", "sinh(", "Hyperbolic sine", ["sinh⁻¹", "asinh(", "Inverse hyperbolic sine"]), fn("cosh", "cosh(", "Hyperbolic cosine", ["cosh⁻¹", "acosh(", "Inverse hyperbolic cosine"]), fn("tanh", "tanh(", "Hyperbolic tangent", ["tanh⁻¹", "atanh(", "Inverse hyperbolic tangent"]),
  fn("sec", "sec(", "Secant", ["sec⁻¹", "asec(", "Inverse secant"]), fn("csc", "csc(", "Cosecant", ["csc⁻¹", "acsc(", "Inverse cosecant"]), fn("cot", "cot(", "Cotangent", ["cot⁻¹", "acot(", "Inverse cotangent"]), fn("ln", "ln(", "Natural logarithm", ["eˣ", "e^(", "e to the power of x"]), fn("log", "log(", "Logarithm base 10", ["10ˣ", "10^(", "10 to the power of x"]), fn("log₂", "log2(", "Logarithm base 2", ["2ˣ", "2^(", "2 to the power of x"]),
  fn("x²", "^2", "Square", ["x³", "^3", "Cube"]), fn("xʸ", "^", "Power", ["ʸ√x", "root(", "Root: root(x, n)"]), fn("√", "sqrt(", "Square root", ["∛", "cbrt(", "Cube root"]), fn("x⁻¹", "^(-1)", "Reciprocal", ["|x|", "abs(", "Absolute value"]), fn("logₙ", "logb(", "Logarithm to any base: logb(x, base)"), fn("n!", "!", "Factorial", ["Γ", "gamma(", "Gamma function"]),
  fn("nCr", " nCr ", "Combinations", ["nPr", " nPr ", "Permutations"]), fn("gcd", "gcd(", "Greatest common divisor: gcd(a, b)", ["lcm", "lcm(", "Least common multiple: lcm(a, b)"]), fn("mod", " mod ", "Modulo"), fn("⌊x⌋", "floor(", "Floor", ["⌈x⌉", "ceil(", "Ceiling"]), fn("rnd", "round(", "Round: round(x) or round(x, decimals)", ["sgn", "sign(", "Sign"]), fn("rand", "rand()", "Random number from 0 to 1"),
  fn("π", "π", "Pi", ["τ", "τ", "Tau (2π)"]), fn("e", "e", "Euler’s number"), fn("φ", "φ", "Golden ratio"), { label: "const", action: "const", title: "Physical constants", kind: "fn" }, fn(",", ",", "Comma (separates values)"), fn("%", "%", "Percent"),
];
const basicKeys: Key[] = [
  fn("sin", "sin(", "Sine"), fn("cos", "cos(", "Cosine"), fn("tan", "tan(", "Tangent"), fn("ln", "ln(", "Natural logarithm"), fn("log", "log(", "Logarithm base 10"), fn("n!", "!", "Factorial"),
  fn("x²", "^2", "Square"), fn("xʸ", "^", "Power"), fn("√", "sqrt(", "Square root"), fn("π", "π", "Pi"), fn("e", "e", "Euler’s number"), fn("%", "%", "Percent"),
];
const padKeys: Key[] = [
  op("(", "(", "Open bracket"), op(")", ")", "Close bracket"), { label: "±", action: "neg", title: "Change sign", kind: "op" }, { label: "⌫", action: "delete", title: "Delete", kind: "op" }, { label: "AC", action: "clear", title: "All clear", kind: "op" },
  digit("7"), digit("8"), digit("9"), op("×", "×", "Multiply"), op("÷", "÷", "Divide"),
  digit("4"), digit("5"), digit("6"), op("+", "+", "Plus"), op("−", "−", "Minus"),
  digit("1"), digit("2"), digit("3"), op("×10ˣ", "E", "Times ten to the power (EXP)"), op("Ans", "Ans", "Last answer"),
  digit("0"), digit("."), { label: "=", action: "eval", title: "Equals", kind: "eq" },
];

export function ScientificTool({ tool }: { tool: Tool }) {
  const pro = tool.slug === "scientific-calculator-pro";
  const [expression, setExpression] = useState("");
  const [angle, setAngle] = useState<AngleMode>("deg");
  const [format, setFormat] = useState<NumberFormat>("norm");
  const [second, setSecond] = useState(false);
  const [ans, setAns] = useState(0);
  const [memory, setMemory] = useState(0);
  const [history, setHistory] = useState<Entry[]>([]);
  const [error, setError] = useState("");
  const [showConstants, setShowConstants] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const ctx = useMemo(() => ({ angle, ans, memory }), [angle, ans, memory]);
  const show = (value: number) => formatResult(value, pro ? format : "norm", 4);
  // Live preview while typing; errors only appear when you press =.
  const preview = useMemo(() => {
    if (!expression.trim()) return null;
    try { return formatResult(evaluate(expression, ctx), pro ? format : "norm", 4); } catch { return null; }
  }, [expression, ctx, format, pro]);

  const insertText = (text: string) => {
    const el = input.current;
    const start = el?.selectionStart ?? expression.length, end = el?.selectionEnd ?? expression.length;
    // Starting with an operator continues from the last answer, like a desk calculator.
    const base = !expression && /^[+×÷^!%−]|^ (mod|nCr|nPr) /.test(text) && history.length ? "Ans" : "";
    setError("");
    // Through the browser, so the field's onChange updates the expression and Ctrl+Z still works.
    if (el) editField(el, start, end, base + text);
    else setExpression(base + expression.slice(0, start) + text + expression.slice(end));
  };
  const run = () => {
    if (!expression.trim()) return;
    try {
      const value = evaluate(expression, ctx);
      setHistory((h) => [{ expression, result: show(value), value }, ...h].slice(0, 50));
      setAns(value); setExpression(""); setError("");
    } catch (cause) { setError(cause instanceof CalcError ? cause.message : "That can’t be calculated."); }
  };
  const current = () => { try { return expression.trim() ? evaluate(expression, ctx) : ans; } catch { return null; } };
  const press = (key: Key) => {
    switch (key.action) {
      case "eval": return run();
      case "clear": setExpression(""); setError(""); return;
      case "delete": setExpression((e) => e.slice(0, -1)); return;
      case "second": setSecond((s) => !s); return;
      case "neg": setExpression((e) => e.startsWith("-(") && e.endsWith(")") ? e.slice(2, -1) : e ? `-(${e})` : "-"); return;
      case "mc": setMemory(0); return;
      case "mr": insertText("M"); return;
      case "ms": { const v = current(); if (v !== null) setMemory(v); return; }
      case "m+": { const v = current(); if (v !== null) setMemory((m) => m + v); return; }
      case "m-": { const v = current(); if (v !== null) setMemory((m) => m - v); return; }
      case "const": setShowConstants((s) => !s); return;
    }
    insertText((second && key.second ? key.second : key).insert!);
    if (second) setSecond(false);
  };

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.target === input.current) return;
      if (fromControl(event, "input, textarea, select")) return;
      if (event.key === "Enter" || event.key === "=") { event.preventDefault(); run(); }
      else if (event.key === "Escape") { setExpression(""); setError(""); }
      else if (event.key === "Backspace") setExpression((e) => e.slice(0, -1));
      else if (/^[\d.+\-*/^()!%,]$/.test(event.key)) { event.preventDefault(); insertText(event.key === "*" ? "×" : event.key === "/" ? "÷" : event.key); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const keyClass = (k: Key) => cx("grid min-h-12 place-items-center rounded-xl px-1 text-[0.95rem] font-semibold leading-tight transition-colors focus-visible:outline-3 focus-visible:outline-focus active:scale-[0.97]",
    k.action === "second" && second ? "border border-brand bg-brand text-brand-ink"
      : k.kind === "digit" ? "bg-surface-2 text-lg hover:bg-surface-3" : k.kind === "eq" ? "col-span-3 bg-brand text-brand-ink text-xl hover:opacity-90" : k.kind === "op" ? "bg-surface-3 hover:bg-line"
      : cx("border border-line bg-surface hover:bg-surface-2", k.action === "clear" && "text-danger"));
  const segment = <T extends string>(label: string, value: T, options: [T, string][], set: (v: T) => void) =>
    <div role="radiogroup" aria-label={label} className="flex rounded-lg bg-surface-2 p-0.5 text-xs font-semibold">
      {options.map(([v, text]) => <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => set(v)} className={cx("min-h-8 rounded-md px-2.5", value === v ? "bg-surface shadow-sm" : "text-muted hover:text-ink")}>{text}</button>)}
    </div>;

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
    <Panel>
      <section aria-label="Calculator" className="grid grid-cols-[minmax(0,1fr)] gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          {segment("Angle unit", angle, [["deg", "DEG"], ["rad", "RAD"], ["grad", "GRAD"]], setAngle)}
          {pro && segment("Number format", format, [["norm", "Norm"], ["fix", "Fix"], ["sci", "Sci"], ["eng", "Eng"]], setFormat)}
          {pro && memory !== 0 && <span className="rounded-md bg-surface-2 px-2 py-1 text-xs font-semibold" title="Value in memory">M = {formatResult(memory)}</span>}
        </div>
        <div className="rounded-2xl border border-line bg-page p-3">
          <p className="truncate text-right text-xs text-muted">{angle.toUpperCase()} · Ans = {formatResult(ans)}</p>
          <input ref={input} aria-label="Expression" value={expression} spellCheck={false} autoComplete="off" placeholder="e.g. 2sin(30) + √(16) × 3!"
            onChange={(event) => { setExpression(event.target.value); setError(""); }} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); run(); } if (event.key === "Escape") setExpression(""); }}
            className="w-full border-0 bg-transparent text-right font-mono text-xl outline-none focus-visible:outline-none" />
          <div className="flex items-center justify-end gap-2">
            {/* While an error is shown, don't leave the previous answer on screen looking like the result. */}
            <p role="status" className={cx("min-h-9 text-right text-3xl font-bold tabular-nums [overflow-wrap:anywhere]", (!preview || error) && "text-muted")}>{error ? "—" : preview ?? (history[0]?.result ?? "0")}</p>
            <CopyButton text={error ? null : preview ?? history[0]?.result ?? null} label="" ariaLabel="Copy result" />
          </div>
          {error && <p className="text-right text-sm font-semibold text-danger" role="alert">{error}</p>}
        </div>
        {showConstants && <div className="grid grid-cols-[minmax(0,1fr)] gap-1 rounded-xl border border-line p-2 sm:grid-cols-2">{physicalConstants.map(([symbol, name, value]) =>
          <button key={symbol} type="button" className="rounded-lg px-2 py-1.5 text-left text-sm hover:bg-surface-2" onClick={() => { insertText(symbol); setShowConstants(false); }}><strong className="font-mono">{symbol}</strong> {name}<span className="block text-xs text-muted">{value}</span></button>)}</div>}
        <div className="grid grid-cols-6 gap-1.5">
          {(pro ? proKeys : basicKeys).map((k) => {
            // While 2nd is on, a key shows (and is named by) its second function, like a phone or desktop calculator.
            const shown = second && k.second ? k.second : k;
            return <button key={k.label} type="button" title={shown.title} aria-label={keyName({ ...shown, action: k.action })} aria-pressed={k.action === "second" ? second : undefined}
              className={cx(keyClass(k), shown !== k && "text-brand dark:text-accent")} onClick={() => press(k)}>{shown.label}</button>;
          })}
        </div>
        <div className="grid grid-cols-5 gap-1.5">
          {padKeys.map((k) => <button key={k.label} type="button" title={k.title} aria-label={keyName(k)} className={keyClass(k)} onClick={() => press(k)}>{k.action === "delete" ? <Delete className="size-5" aria-hidden="true" /> : k.label}</button>)}
        </div>
      </section>
    </Panel>
    <Panel>
      <section aria-label="History">
        <PanelHeader title="History">{history.length > 0 && <button type="button" className={linkButton} onClick={() => setHistory([])}><Trash2 aria-hidden="true" />Clear history</button>}</PanelHeader>
        {history.length ? <ol className="max-h-[50svh] divide-y divide-line overflow-y-auto">{history.map((h, i) => <li key={i} className="grid grid-cols-[minmax(0,1fr)] gap-0.5 px-4 py-2 text-right">
          <button type="button" className="truncate text-right font-mono text-sm text-muted hover:text-ink" title="Edit this expression" onClick={() => { setExpression(h.expression); input.current?.focus(); }}>{h.expression}</button>
          <button type="button" className="text-right text-lg font-bold tabular-nums hover:text-brand dark:hover:text-accent" title="Insert this result" onClick={() => insertText(String(h.value))}>= {h.result}</button>
        </li>)}</ol> : <p className={cx(subtle, "p-4")}>Results appear here. Click an expression to edit it again, or a result to insert it into the current calculation.</p>}
        <div className="grid grid-cols-[minmax(0,1fr)] gap-2 border-t border-line p-4 text-xs text-muted">
          <p><kbd>Enter</kbd> equals · <kbd>Backspace</kbd> delete · <kbd>Esc</kbd> clear · <kbd>^</kbd> power · <kbd>!</kbd> factorial</p>
          {pro && <p>You can also type: sin cos tan sec csc cot, asin…, sinh cosh tanh, ln log log2 logb(x, base), exp sqrt cbrt root(x, n), abs floor ceil round(x, n) sign, a mod b, n nCr r, n nPr r, gcd(a, b), lcm(a, b), rand · pi e phi tau c g h NA k · Ans, M. 50 + 10% = 55.</p>}
        </div>
      </section>
    </Panel>
  </div>;
}
