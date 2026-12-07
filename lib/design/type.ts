// Typography and spacing math: modular type scales, fluid clamp() values, and spacing scales.

const round = (n: number, d = 3) => { const f = 10 ** d; return Math.round(n * f) / f || 0; };
export const rem = (pxValue: number, root = 16) => `${round(pxValue / root, 4)}rem`;

export const ratios: [number, string][] = [
  [1.067, "Minor second"], [1.125, "Major second"], [1.2, "Minor third"], [1.25, "Major third"], [1.333, "Perfect fourth"],
  [1.414, "Augmented fourth"], [1.5, "Perfect fifth"], [1.618, "Golden ratio"], [1.667, "Major sixth"], [2, "Octave"],
];
const stepNames: Record<number, string> = { [-3]: "xs-3", [-2]: "xs", [-1]: "sm", 0: "base", 1: "lg", 2: "xl", 3: "2xl", 4: "3xl", 5: "4xl", 6: "5xl", 7: "6xl", 8: "7xl" };
const stepName = (step: number) => stepNames[step] ?? (step < 0 ? `step-${step}` : `step-${step}`);

export type Fluid = { minWidth: number; maxWidth: number; minBase: number; maxBase: number; minRatio: number; maxRatio: number };
export type ScaleStep = { step: number; name: string; px: number; maxPx?: number; clamp?: string; lineHeight: number };

/** A suggested unitless line height: roomy for body text, tighter for display sizes. */
const lineHeightFor = (sizePx: number) => round(Math.max(1.1, Math.min(1.6, 1.6 - (sizePx - 16) * 0.012)), 2);

/**
 * The CSS `clamp()` for a value that grows linearly from `minPx` at `minWidth` to `maxPx` at `maxWidth`
 * (viewport widths in px). The middle term is `intercept rem + slope vw`.
 */
export function fluidClamp(minPx: number, maxPx: number, minWidth: number, maxWidth: number, root = 16) {
  if (maxWidth <= minWidth) throw new Error("The maximum viewport must be wider than the minimum.");
  const slope = (maxPx - minPx) / (maxWidth - minWidth);
  const intercept = minPx - slope * minWidth;
  const lo = Math.min(minPx, maxPx), hi = Math.max(minPx, maxPx);
  const middle = `${round(intercept / root, 4)}rem ${slope < 0 ? "-" : "+"} ${round(Math.abs(slope) * 100, 4)}vw`;
  return { clamp: `clamp(${rem(lo, root)}, ${middle}, ${rem(hi, root)})`, slope, intercept, preferred: middle };
}
/** The value a fluid clamp() resolves to at a given viewport width. */
export function clampAt(minPx: number, maxPx: number, minWidth: number, maxWidth: number, width: number) {
  const t = (width - minWidth) / (maxWidth - minWidth);
  const value = minPx + (maxPx - minPx) * t;
  return Math.min(Math.max(minPx, maxPx), Math.max(Math.min(minPx, maxPx), value));
}

export function typeScale(base: number, ratio: number, up: number, down: number, fluid?: Fluid, root = 16): ScaleStep[] {
  const steps: ScaleStep[] = [];
  for (let step = up; step >= -down; step--) {
    if (fluid) {
      const minPx = fluid.minBase * fluid.minRatio ** step, maxPx = fluid.maxBase * fluid.maxRatio ** step;
      steps.push({ step, name: stepName(step), px: round(minPx, 2), maxPx: round(maxPx, 2), clamp: fluidClamp(minPx, maxPx, fluid.minWidth, fluid.maxWidth, root).clamp, lineHeight: lineHeightFor(maxPx) });
    } else {
      const sizePx = base * ratio ** step;
      steps.push({ step, name: stepName(step), px: round(sizePx, 2), lineHeight: lineHeightFor(sizePx) });
    }
  }
  return steps;
}
export function typeScaleCss(steps: ScaleStep[], root = 16, format: "css" | "scss" | "tailwind" = "css") {
  const value = (s: ScaleStep) => s.clamp ?? rem(s.px, root);
  if (format === "scss") return steps.map((s) => `$font-size-${s.name}: ${value(s)};`).join("\n");
  if (format === "tailwind") return "@theme {\n" + steps.map((s) => `  --text-${s.name}: ${value(s)};\n  --text-${s.name}--line-height: ${s.lineHeight};`).join("\n") + "\n}";
  return ":root {\n" + steps.map((s) => `  --font-size-${s.name}: ${value(s)};`).join("\n") + "\n}";
}

// ---- Spacing ----
export type SpacingMode = "linear" | "tshirt" | "fibonacci" | "modular";
const tshirt = ["3xs", "2xs", "xs", "sm", "md", "lg", "xl", "2xl", "3xl", "4xl"];
const tshirtMultipliers = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8];
export function spacingScale(base: number, mode: SpacingMode, count: number, ratio = 1.5): { name: string; px: number }[] {
  if (mode === "tshirt") return tshirt.slice(0, count).map((name, i) => ({ name, px: round(base * tshirtMultipliers[i], 2) }));
  if (mode === "fibonacci") { const fib = [1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233]; return fib.slice(0, count).map((f, i) => ({ name: String(i + 1), px: round(base * f / 2, 2) })); }
  if (mode === "modular") return Array.from({ length: count }, (_, i) => ({ name: String(i + 1), px: round(base * ratio ** (i - 2), 2) }));
  return Array.from({ length: count }, (_, i) => ({ name: String(i + 1), px: base * (i + 1) }));
}
export function spacingCss(steps: { name: string; px: number }[], format: "css" | "scss" | "tailwind" | "json", root = 16) {
  if (format === "scss") return steps.map((s) => `$space-${s.name}: ${rem(s.px, root)};`).join("\n");
  if (format === "tailwind") return "@theme {\n" + steps.map((s) => `  --spacing-${s.name}: ${rem(s.px, root)};`).join("\n") + "\n}";
  if (format === "json") return JSON.stringify(Object.fromEntries(steps.map((s) => [s.name, `${s.px}px`])), null, 2);
  return ":root {\n" + steps.map((s) => `  --space-${s.name}: ${rem(s.px, root)};`).join("\n") + "\n}";
}
