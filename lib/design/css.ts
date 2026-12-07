// CSS builders for the design generators. Each returns declarations as [property, value] pairs so the
// UI can show them as text and apply the exact same values to the live preview.

import { mix, oklabToRgb, oklchToRgb, parseColor, rgba, rgbToOklab, rgbToOklch, toHex, type Rgba } from "./color.ts";

export type Decl = [string, string];
export const cssText = (decls: Decl[], selector?: string) => {
  const body = decls.map(([p, v]) => `${selector ? "  " : ""}${p}: ${v};`).join("\n");
  return selector ? `${selector} {\n${body}\n}` : body;
};
/** Converts declarations to a React style object (custom properties kept as-is). */
export function styleOf(decls: Decl[]): Record<string, string> {
  const style: Record<string, string> = {};
  for (const [p, v] of decls) style[p.startsWith("--") ? p : p.replace(/^-webkit-/, "Webkit-").replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())] = v;
  return style;
}

const px = (n: number) => (n === 0 ? "0" : `${round(n)}px`);
const round = (n: number, d = 2) => { const f = 10 ** d; return Math.round(n * f) / f || 0; };
export function rgbaOf(color: string, alpha: number) {
  const c = parseColor(color) ?? { r: 0, g: 0, b: 0, a: 1 };
  const a = round(alpha * c.a, 3);
  return a >= 1 ? toHex({ ...c, a: 1 }) : `rgb(${c.r} ${c.g} ${c.b} / ${a})`;
}
const solid = (color: string): Rgba => parseColor(color) ?? { r: 128, g: 128, b: 128, a: 1 };

// ---- Border radius ----
export type Radius = { tl: number; tr: number; br: number; bl: number; unit: "px" | "%" };
export type EllipticalRadius = { h: [number, number, number, number]; v: [number, number, number, number] };
function shorthand(values: string[]) {
  const [a, b, c, d] = values;
  if (a === b && b === c && c === d) return a;
  if (a === c && b === d) return `${a} ${b}`;
  if (b === d) return `${a} ${b} ${c}`;
  return values.join(" ");
}
export function radiusCss(r: Radius, elliptical?: EllipticalRadius): Decl[] {
  const unit = (n: number) => (n === 0 ? "0" : `${round(n)}${r.unit}`);
  if (elliptical) return [["border-radius", `${shorthand(elliptical.h.map((n) => n === 0 ? "0" : `${round(n)}%`))} / ${shorthand(elliptical.v.map((n) => n === 0 ? "0" : `${round(n)}%`))}`]];
  return [["border-radius", shorthand([r.tl, r.tr, r.br, r.bl].map(unit))]];
}

// ---- Blob ----
/** Deterministic pseudo-random numbers so the same seed always gives the same blob. */
function seededRandom(seed: number) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
/** Eight border-radius percentages; opposite sides add up to 100% so the outline stays smooth. */
export function blobRadius(seed: number, randomness: number): EllipticalRadius {
  const rand = seededRandom(seed + 1);
  const spread = Math.max(0, Math.min(100, randomness)) / 100 * 40;
  const pick = () => Math.round(50 + (rand() * 2 - 1) * spread);
  const top = pick(), bottom = pick(), left = pick(), right = pick();
  return { h: [top, 100 - top, 100 - bottom, bottom], v: [left, right, 100 - right, 100 - left] };
}

// ---- Box shadow ----
export type ShadowLayer = { x: number; y: number; blur: number; spread: number; color: string; alpha: number; inset: boolean };
export const shadowValue = (layers: ShadowLayer[]) => layers.length
  ? layers.map((l) => `${l.inset ? "inset " : ""}${px(l.x)} ${px(l.y)} ${px(l.blur)} ${px(l.spread)} ${rgbaOf(l.color, l.alpha)}`).join(",\n    ")
  : "none";
export const boxShadowCss = (layers: ShadowLayer[]): Decl[] => [["box-shadow", shadowValue(layers)]];

// ---- Text shadow ----
export type TextShadowLayer = { x: number; y: number; blur: number; color: string; alpha: number };
export const textShadowValue = (layers: TextShadowLayer[]) => layers.length
  ? layers.map((l) => `${px(l.x)} ${px(l.y)} ${px(l.blur)} ${rgbaOf(l.color, l.alpha)}`).join(",\n    ")
  : "none";
export const textShadowPresets: [string, TextShadowLayer[]][] = [
  ["Soft", [{ x: 0, y: 2, blur: 6, color: "#000000", alpha: 0.3 }]],
  ["Neon", [{ x: 0, y: 0, blur: 4, color: "#ffffff", alpha: 1 }, { x: 0, y: 0, blur: 12, color: "#ff2bd6", alpha: 1 }, { x: 0, y: 0, blur: 28, color: "#ff2bd6", alpha: 0.8 }]],
  ["3D", Array.from({ length: 6 }, (_, i) => ({ x: i + 1, y: i + 1, blur: 0, color: "#1e3a8a", alpha: 1 }))],
  ["Outline", [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => ({ x: x * 2, y: y * 2, blur: 0, color: "#111111", alpha: 1 }))],
  ["Retro", [{ x: 3, y: 3, blur: 0, color: "#f59e0b", alpha: 1 }, { x: 6, y: 6, blur: 0, color: "#ef4444", alpha: 1 }]],
  ["Lifted", [{ x: 0, y: 1, blur: 0, color: "#ffffff", alpha: 0.6 }, { x: 0, y: -1, blur: 0, color: "#000000", alpha: 0.35 }]],
];

// ---- Glassmorphism ----
export type Glass = { color: string; transparency: number; blur: number; saturation: number; border: number; radius: number };
export const glassCss = (g: Glass): Decl[] => [
  ["background", rgbaOf(g.color, 1 - g.transparency / 100)],
  ["backdrop-filter", `blur(${round(g.blur)}px) saturate(${round(g.saturation)}%)`],
  ["-webkit-backdrop-filter", `blur(${round(g.blur)}px) saturate(${round(g.saturation)}%)`],
  ["border", `1px solid ${rgbaOf(g.color, g.border / 100)}`],
  ["border-radius", px(g.radius)],
];

// ---- Neumorphism ----
export type NeuShape = "flat" | "concave" | "convex" | "pressed";
export type Neu = { color: string; distance: number; blur: number; intensity: number; radius: number; shape: NeuShape };
export function neumorphismCss(n: Neu): Decl[] {
  const base = solid(n.color), t = n.intensity / 100;
  // Scale the channels up and down (as most neumorphism tools do), so pale surfaces still get a visible highlight.
  const scale = (f: number) => toHex(rgba([base.r * f, base.g * f, base.b * f]));
  const light = scale(1 + t), dark = scale(1 - t);
  const d = px(n.distance), nd = px(-n.distance), b = px(n.blur);
  const shadow = n.shape === "pressed" ? `inset ${d} ${d} ${b} ${dark},\n    inset ${nd} ${nd} ${b} ${light}` : `${d} ${d} ${b} ${dark},\n    ${nd} ${nd} ${b} ${light}`;
  const bg = n.shape === "concave" ? `linear-gradient(145deg, ${toHex(mix(base, { r: 0, g: 0, b: 0, a: 1 }, 0.07))}, ${toHex(mix(base, { r: 255, g: 255, b: 255, a: 1 }, 0.07))})`
    : n.shape === "convex" ? `linear-gradient(145deg, ${toHex(mix(base, { r: 255, g: 255, b: 255, a: 1 }, 0.07))}, ${toHex(mix(base, { r: 0, g: 0, b: 0, a: 1 }, 0.07))})` : toHex(base);
  return [["border-radius", px(n.radius)], ["background", bg], ["box-shadow", shadow]];
}

// ---- Neo-brutalism ----
export type Brutal = { background: string; ink: string; border: number; offset: number; radius: number; hover: boolean };
export function brutalCss(b: Brutal): { base: Decl[]; hover: Decl[] } {
  return {
    base: [["background", b.background], ["color", b.ink], ["border", `${px(b.border)} solid ${b.ink}`], ["border-radius", px(b.radius)], ["box-shadow", `${px(b.offset)} ${px(b.offset)} 0 0 ${b.ink}`], ...(b.hover ? [["transition", "transform 120ms ease, box-shadow 120ms ease"] as Decl] : [])],
    hover: b.hover ? [["transform", `translate(${px(b.offset / 2)}, ${px(b.offset / 2)})`], ["box-shadow", `${px(b.offset / 2)} ${px(b.offset / 2)} 0 0 ${b.ink}`]] : [],
  };
}

// ---- Button ----
export type ButtonStyle = {
  text: string; background: string; background2: string; gradient: boolean; color: string; fontSize: number; fontWeight: number;
  paddingX: number; paddingY: number; radius: number; borderWidth: number; borderColor: string; shadow: number; hover: "darken" | "lift" | "none";
};
export function buttonCss(s: ButtonStyle): { base: Decl[]; hover: Decl[]; active: Decl[] } {
  const bg = s.gradient ? `linear-gradient(135deg, ${s.background}, ${s.background2})` : s.background;
  const base: Decl[] = [
    ["display", "inline-flex"], ["align-items", "center"], ["justify-content", "center"],
    ["padding", `${px(s.paddingY)} ${px(s.paddingX)}`], ["font-size", px(s.fontSize)], ["font-weight", String(s.fontWeight)], ["line-height", "1.2"],
    ["color", s.color], ["background", bg], ["border", s.borderWidth ? `${px(s.borderWidth)} solid ${s.borderColor}` : "none"], ["border-radius", px(s.radius)],
    ...(s.shadow ? [["box-shadow", `0 ${px(Math.round(s.shadow / 2))} ${px(s.shadow)} ${rgbaOf("#000000", 0.18)}`] as Decl] : []),
    ["cursor", "pointer"], ["transition", "transform 150ms ease, filter 150ms ease, box-shadow 150ms ease"],
  ];
  const hover: Decl[] = s.hover === "darken" ? [["filter", "brightness(0.92)"]] : s.hover === "lift" ? [["transform", "translateY(-2px)"], ["box-shadow", `0 ${px(Math.round(s.shadow / 2) + 4)} ${px(s.shadow + 8)} ${rgbaOf("#000000", 0.22)}`]] : [];
  return { base, hover, active: [["transform", "translateY(1px)"]] };
}
export const escapeHtml = (text: string) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

// ---- Noise ----
export type Noise = { type: "fractalNoise" | "turbulence"; frequency: number; octaves: number; opacity: number; size: number; seed: number; mono: boolean };
/** An SVG noise tile using feTurbulence. Grayscale noise drops the color channels to luminance. */
function noiseSvg(n: Noise) {
  const matrix = n.mono ? `<feColorMatrix type='saturate' values='0'/>` : "";
  return `<svg xmlns='http://www.w3.org/2000/svg' width='${n.size}' height='${n.size}'><filter id='n'><feTurbulence type='${n.type}' baseFrequency='${round(n.frequency, 3)}' numOctaves='${n.octaves}' seed='${n.seed}' stitchTiles='stitch'/>${matrix}</filter><rect width='100%' height='100%' filter='url(#n)' opacity='${round(n.opacity / 100, 2)}'/></svg>`;
}
const noiseDataUrl = (n: Noise) => `url("data:image/svg+xml,${encodeURIComponent(noiseSvg(n)).replace(/%20/g, " ").replace(/%3D/g, "=").replace(/%3A/g, ":").replace(/%2F/g, "/")}")`;
/** Noise over a color, or over a gradient when `gradient` is given (the noise layer sits on top). */
export function noiseCss(n: Noise, background: string, blend: string, gradient?: string): Decl[] {
  return [
    ["background-color", background],
    ["background-image", gradient ? `${noiseDataUrl(n)}, ${gradient}` : noiseDataUrl(n)],
    ["background-size", gradient ? `${n.size}px ${n.size}px, cover` : `${n.size}px ${n.size}px`],
    ...(blend !== "normal" ? [["background-blend-mode", gradient ? `${blend}, normal` : blend] as Decl] : []),
  ];
}

// ---- Gradients ----
export type GradientStop = { color: string; at: number };
export type CssGradient = { type: "linear" | "radial" | "conic"; angle: number; x: number; y: number; shape: "circle" | "ellipse"; stops: GradientStop[]; repeating: boolean; space: "srgb" | "oklch" | "oklab" };
export function gradientValue(g: CssGradient) {
  const stops = [...g.stops].sort((a, b) => a.at - b.at).map((s) => `${s.color} ${round(s.at)}%`).join(", ");
  const space = g.space === "srgb" ? "" : ` in ${g.space}`;
  const prefix = g.repeating ? "repeating-" : "";
  if (g.type === "linear") return `${prefix}linear-gradient(${round(g.angle)}deg${space}, ${stops})`;
  if (g.type === "radial") return `${prefix}radial-gradient(${g.shape} at ${round(g.x)}% ${round(g.y)}%${space}, ${stops})`;
  return `${prefix}conic-gradient(from ${round(g.angle)}deg at ${round(g.x)}% ${round(g.y)}%${space}, ${stops})`;
}
/** Plain sRGB fallback first, so browsers without color-space interpolation still show a gradient. */
export function gradientCss(g: CssGradient): Decl[] {
  const main = gradientValue(g);
  return g.space === "srgb" ? [["background", main]] : [["background", gradientValue({ ...g, space: "srgb" })], ["background", main]];
}

/**
 * Stops as plain sRGB colors. Canvas gradients only interpolate in sRGB, so OKLab/OKLCH gradients are
 * sampled into many sRGB stops; repeating gradients are unrolled across 0–100%.
 */
export function sampledStops(g: CssGradient, samples = 16): { color: string; at: number }[] {
  let stops = [...g.stops].sort((a, b) => a.at - b.at).map((s) => ({ color: solid(s.color), at: s.at }));
  if (g.repeating && stops.length > 1) {
    const start = stops[0].at, span = stops[stops.length - 1].at - start;
    if (span > 0.5) {
      const unrolled: typeof stops = [];
      for (let offset = Math.floor((0 - start) / span) * span; start + offset < 100; offset += span) for (const s of stops) unrolled.push({ ...s, at: s.at + offset });
      stops = unrolled;
    }
  }
  if (g.space === "srgb") return stops.map((s) => ({ color: toHex(s.color), at: s.at }));
  const out: { color: string; at: number }[] = [];
  stops.forEach((s, i) => {
    out.push({ color: toHex(s.color), at: s.at });
    const next = stops[i + 1];
    if (!next || next.at <= s.at) return;
    for (let k = 1; k < samples; k++) {
      const t = k / samples;
      let rgb: number[];
      if (g.space === "oklab") { const a = rgbToOklab(s.color), b = rgbToOklab(next.color); rgb = oklabToRgb(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t); }
      else {
        const a = rgbToOklch(s.color), b = rgbToOklch(next.color);
        // Achromatic ends take the other end's hue, and hue goes the short way round, as CSS does.
        const ha = a[1] < 0.0001 ? b[2] : a[2], hb = b[1] < 0.0001 ? a[2] : b[2];
        let dh = hb - ha; if (dh > 180) dh -= 360; if (dh < -180) dh += 360;
        rgb = oklchToRgb(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, ha + dh * t);
      }
      out.push({ color: toHex(rgba(rgb)), at: s.at + (next.at - s.at) * t });
    }
  });
  return out;
}

/** Tailwind arbitrary-value class, such as shadow-[0_4px_6px_rgb(0_0_0/0.1)]. */
export const tailwindClass = (prefix: string, value: string) => `${prefix}-[${value.replace(/\s*,\s*/g, ",").replace(/\s*\/\s*/g, "/").trim().replace(/\s+/g, "_")}]`;
