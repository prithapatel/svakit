// Color math for the design tools: parsing, conversions (sRGB, HSL, HSV, HWB, CMYK, Lab, OKLCH),
// WCAG contrast, harmonies, and tint/shade scales. Channels are 0–255 for RGB, alpha 0–1.

export type Rgba = { r: number; g: number; b: number; a: number };

const clamp = (value: number, min = 0, max = 255) => Math.min(max, Math.max(min, value));
const round = (value: number, digits = 0) => { const f = 10 ** digits; return Math.round(value * f) / f || 0; };
const hue = (value: number) => ((value % 360) + 360) % 360;

const named: Record<string, string> = {
  black: "000000", white: "ffffff", red: "ff0000", lime: "00ff00", blue: "0000ff", yellow: "ffff00", cyan: "00ffff", aqua: "00ffff",
  magenta: "ff00ff", fuchsia: "ff00ff", gray: "808080", grey: "808080", silver: "c0c0c0", maroon: "800000", olive: "808000", green: "008000",
  purple: "800080", teal: "008080", navy: "000080", orange: "ffa500", pink: "ffc0cb", brown: "a52a2a", gold: "ffd700", indigo: "4b0082",
  violet: "ee82ee", coral: "ff7f50", salmon: "fa8072", tomato: "ff6347", crimson: "dc143c", turquoise: "40e0d0", tan: "d2b48c",
  beige: "f5f5dc", ivory: "fffff0", khaki: "f0e68c", lavender: "e6e6fa", plum: "dda0dd", orchid: "da70d6", chocolate: "d2691e",
  skyblue: "87ceeb", steelblue: "4682b4", royalblue: "4169e1", slategray: "708090", rebeccapurple: "663399", transparent: "00000000",
};

function parseNumber(token: string, scale: number) {
  const value = parseFloat(token);
  if (!Number.isFinite(value)) throw new Error();
  return token.trim().endsWith("%") ? (value / 100) * scale : value;
}
function parseAngle(token: string) {
  const value = parseFloat(token);
  if (!Number.isFinite(value)) throw new Error();
  if (/turn$/.test(token)) return value * 360;
  if (/grad$/.test(token)) return value * 0.9;
  if (/rad$/.test(token)) return (value * 180) / Math.PI;
  return value;
}

/** Parses hex, rgb(), hsl(), hwb(), lab(), oklch(), oklab(), and named colors. Returns null if it can't. */
export function parseColor(input: string): Rgba | null {
  const text = input.trim().toLowerCase();
  if (!text) return null;
  const hexText = named[text] ?? text.replace(/^#/, "");
  if (/^[0-9a-f]{3,4}$|^[0-9a-f]{6}$|^[0-9a-f]{8}$/.test(hexText) && (text.startsWith("#") || named[text] || /^[0-9a-f]{6}$/.test(text))) {
    const full = hexText.length <= 4 ? [...hexText].map((c) => c + c).join("") : hexText;
    return { r: parseInt(full.slice(0, 2), 16), g: parseInt(full.slice(2, 4), 16), b: parseInt(full.slice(4, 6), 16), a: full.length === 8 ? round(parseInt(full.slice(6, 8), 16) / 255, 3) : 1 };
  }
  const match = /^([a-z]+)\((.*)\)$/.exec(text);
  if (!match) return null;
  const [, fn, body] = match;
  const [main, alphaPart] = body.includes("/") ? body.split("/") : [body, undefined];
  const parts = main.split(/[\s,]+/).filter(Boolean);
  const commaAlpha = alphaPart === undefined && parts.length === 4 ? parts.pop() : undefined;
  const alphaToken = alphaPart ?? commaAlpha;
  try {
    const a = alphaToken === undefined ? 1 : clamp(parseNumber(alphaToken.trim(), 1), 0, 1);
    if (parts.length !== 3) return null;
    let rgb: [number, number, number];
    if (fn === "rgb" || fn === "rgba") rgb = parts.map((p) => parseNumber(p, 255)) as [number, number, number];
    else if (fn === "hsl" || fn === "hsla") rgb = hslToRgb(parseAngle(parts[0]), parseNumber(parts[1], 100), parseNumber(parts[2], 100));
    else if (fn === "hwb") rgb = hwbToRgb(parseAngle(parts[0]), parseNumber(parts[1], 100), parseNumber(parts[2], 100));
    else if (fn === "lab") rgb = labToRgb(parseNumber(parts[0], 100), parseNumber(parts[1], 125), parseNumber(parts[2], 125));
    else if (fn === "oklab") rgb = oklabToRgb(parseNumber(parts[0], 1), parseNumber(parts[1], 0.4), parseNumber(parts[2], 0.4));
    else if (fn === "oklch") { const l = parseNumber(parts[0], 1), c = parseNumber(parts[1], 0.4), h = (parseAngle(parts[2]) * Math.PI) / 180; rgb = oklabToRgb(l, c * Math.cos(h), c * Math.sin(h)); }
    else return null;
    const [r, g, b] = rgb.map((v) => clamp(round(v)));
    return { r, g, b, a: round(a, 3) };
  } catch { return null; }
}

export const toHex = ({ r, g, b, a }: Rgba, withAlpha = a < 1) =>
  "#" + [r, g, b, ...(withAlpha ? [Math.round(a * 255)] : [])].map((v) => clamp(Math.round(v)).toString(16).padStart(2, "0")).join("");

export function rgbToHsl({ r, g, b }: Rgba): [number, number, number] {
  const R = r / 255, G = g / 255, B = b / 255, max = Math.max(R, G, B), min = Math.min(R, G, B), l = (max + min) / 2, d = max - min;
  if (!d) return [0, 0, l * 100];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return [hue(h * 60), s * 100, l * 100];
}
export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const S = clamp(s, 0, 100) / 100, L = clamp(l, 0, 100) / 100, k = (n: number) => (n + hue(h) / 30) % 12, a = S * Math.min(L, 1 - L);
  return [0, 8, 4].map((n) => 255 * (L - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))) as [number, number, number];
}
function rgbToHsv(c: Rgba): [number, number, number] {
  const R = c.r / 255, G = c.g / 255, B = c.b / 255, max = Math.max(R, G, B), min = Math.min(R, G, B);
  return [rgbToHsl(c)[0], max ? ((max - min) / max) * 100 : 0, max * 100];
}
function hwbToRgb(h: number, w: number, bl: number): [number, number, number] {
  let W = clamp(w, 0, 100) / 100, B = clamp(bl, 0, 100) / 100;
  if (W + B > 1) { const sum = W + B; W /= sum; B /= sum; }
  return hslToRgb(h, 100, 50).map((v) => (v / 255) * (1 - W - B) * 255 + W * 255) as [number, number, number];
}
function rgbToCmyk({ r, g, b }: Rgba): [number, number, number, number] {
  const k = 1 - Math.max(r, g, b) / 255;
  if (k >= 1) return [0, 0, 0, 100];
  return [(1 - r / 255 - k) / (1 - k) * 100, (1 - g / 255 - k) / (1 - k) * 100, (1 - b / 255 - k) / (1 - k) * 100, k * 100];
}

const toLinear = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const fromLinear = (v: number) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.max(0, v) ** (1 / 2.4) - 0.055);

export function rgbToOklab({ r, g, b }: Rgba): [number, number, number] {
  const R = toLinear(r), G = toLinear(g), B = toLinear(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
export function oklabToRgb(L: number, a: number, b: number): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(fromLinear) as [number, number, number];
}
export function rgbToOklch(c: Rgba): [number, number, number] {
  const [L, a, b] = rgbToOklab(c), C = Math.hypot(a, b);
  return [L, C, C < 0.0001 ? 0 : hue((Math.atan2(b, a) * 180) / Math.PI)];
}
/** OKLCH to sRGB, reducing chroma until the color fits in sRGB (keeps lightness and hue). */
export function oklchToRgb(L: number, C: number, H: number): [number, number, number] {
  const at = (c: number) => oklabToRgb(L, c * Math.cos((H * Math.PI) / 180), c * Math.sin((H * Math.PI) / 180));
  const fits = (rgb: number[]) => rgb.every((v) => v >= -0.5 && v <= 255.5);
  let rgb = at(C);
  if (fits(rgb)) return rgb.map((v) => clamp(v)) as [number, number, number];
  let lo = 0, hi = C;
  for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (fits(at(mid))) lo = mid; else hi = mid; }
  rgb = at(lo);
  return rgb.map((v) => clamp(v)) as [number, number, number];
}

// CIE Lab with D50 white, as CSS lab() uses.
function rgbToLab({ r, g, b }: Rgba): [number, number, number] {
  const R = toLinear(r), G = toLinear(g), B = toLinear(b);
  const x = (0.4360747 * R + 0.3850649 * G + 0.1430804 * B) / 0.96422, y = 0.2225045 * R + 0.7168786 * G + 0.0606169 * B, z = (0.0139322 * R + 0.0971045 * G + 0.7141733 * B) / 0.82521;
  const f = (t: number) => t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116;
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}
function labToRgb(L: number, a: number, b: number): [number, number, number] {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const inv = (t: number) => t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27);
  const x = inv(fx) * 0.96422, y = inv(fy), z = inv(fz) * 0.82521;
  return [3.1338561 * x - 1.6168667 * y - 0.4906146 * z, -0.9787684 * x + 1.9161415 * y + 0.033454 * z, 0.0719453 * x - 0.2289914 * y + 1.4052427 * z].map(fromLinear) as [number, number, number];
}

const alphaPart = (a: number, sep = " / ") => a < 1 ? `${sep}${round(a, 3)}` : "";
export type ColorFormat = "hex" | "rgb" | "hsl" | "hsv" | "hwb" | "cmyk" | "lab" | "oklch";
export function formatColor(c: Rgba, format: ColorFormat): string {
  switch (format) {
    case "hex": return toHex(c);
    case "rgb": return `rgb(${c.r} ${c.g} ${c.b}${alphaPart(c.a)})`;
    case "hsl": { const [h, s, l] = rgbToHsl(c); return `hsl(${round(h)} ${round(s)}% ${round(l)}%${alphaPart(c.a)})`; }
    case "hsv": { const [h, s, v] = rgbToHsv(c); return `hsv(${round(h)}, ${round(s)}%, ${round(v)}%)`; }
    case "hwb": { const [h, , ] = rgbToHsl(c); const w = Math.min(c.r, c.g, c.b) / 2.55, bl = 100 - Math.max(c.r, c.g, c.b) / 2.55; return `hwb(${round(h)} ${round(w)}% ${round(bl)}%${alphaPart(c.a)})`; }
    case "cmyk": return `cmyk(${rgbToCmyk(c).map((v) => round(v) + "%").join(", ")})`;
    case "lab": { const [L, a, b] = rgbToLab(c); return `lab(${round(L, 2)}% ${round(a, 2)} ${round(b, 2)}${alphaPart(c.a)})`; }
    case "oklch": { const [L, C, H] = rgbToOklch(c); return `oklch(${round(L * 100, 2)}% ${round(C, 4)} ${round(H, 2)}${alphaPart(c.a)})`; }
  }
}
export const rgba = (rgb: readonly number[], a = 1): Rgba => ({ r: clamp(round(rgb[0])), g: clamp(round(rgb[1])), b: clamp(round(rgb[2])), a });

// ---- WCAG 2 contrast ----
export const relativeLuminance = ({ r, g, b }: Rgba) => 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
/** Blends a translucent color over an opaque background. */
const over = (top: Rgba, bottom: Rgba): Rgba => ({ r: round(top.r * top.a + bottom.r * (1 - top.a)), g: round(top.g * top.a + bottom.g * (1 - top.a)), b: round(top.b * top.a + bottom.b * (1 - top.a)), a: 1 });
export function contrastRatio(fg: Rgba, bg: Rgba) {
  const solidBg = bg.a < 1 ? over(bg, { r: 255, g: 255, b: 255, a: 1 }) : bg;
  const solidFg = fg.a < 1 ? over(fg, solidBg) : fg;
  const [a, b] = [relativeLuminance(solidFg), relativeLuminance(solidBg)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
export const wcagChecks = (ratio: number) => [
  { level: "AA", target: "Normal text", min: 4.5, pass: ratio >= 4.5 },
  { level: "AA", target: "Large text", min: 3, pass: ratio >= 3 },
  { level: "AAA", target: "Normal text", min: 7, pass: ratio >= 7 },
  { level: "AAA", target: "Large text", min: 4.5, pass: ratio >= 4.5 },
  { level: "AA", target: "Icons & UI parts", min: 3, pass: ratio >= 3 },
];
/** The closest color to `fg` (same OKLCH hue and chroma, lightness changed) that reaches `target` against `bg`. */
export function suggestContrast(fg: Rgba, bg: Rgba, target: number): Rgba | null {
  if (contrastRatio(fg, bg) >= target) return fg;
  const [L, C, H] = rgbToOklch(fg);
  let best: Rgba | null = null, bestDistance = Infinity;
  for (const direction of [-1, 1]) {
    // Walk lightness away from the starting point and keep the first step that passes.
    for (let step = 1; step <= 100; step++) {
      const l = L + direction * step / 100;
      if (l < 0 || l > 1) break;
      const candidate = rgba(oklchToRgb(l, C, H), fg.a);
      if (contrastRatio(candidate, bg) >= target) {
        if (step < bestDistance) { best = candidate; bestDistance = step; }
        break;
      }
    }
  }
  return best;
}

// ---- Palettes ----
export type Harmony = "complementary" | "analogous" | "triadic" | "split" | "tetradic" | "square" | "monochrome";
export const harmonyNames: [Harmony, string][] = [["analogous", "Analogous"], ["complementary", "Complementary"], ["split", "Split complementary"], ["triadic", "Triadic"], ["tetradic", "Tetradic"], ["square", "Square"], ["monochrome", "Monochrome"]];
const harmonyOffsets: Record<Exclude<Harmony, "monochrome">, number[]> = {
  complementary: [0, 180, 0, 180, 0], analogous: [-40, -20, 0, 20, 40], triadic: [0, 120, 240, 0, 120],
  split: [0, 150, 210, 0, 150], tetradic: [0, 60, 180, 240, 0], square: [0, 90, 180, 270, 0],
};
/** Five colors in OKLCH so lightness stays even across hues. Repeated hues vary in lightness. */
export function harmony(base: Rgba, kind: Harmony, count = 5): Rgba[] {
  const [L, C, H] = rgbToOklch(base);
  if (kind === "monochrome") return Array.from({ length: count }, (_, i) => rgba(oklchToRgb(0.25 + (0.7 * i) / Math.max(1, count - 1), C, H)));
  const offsets = harmonyOffsets[kind];
  const seen = new Map<number, number>();
  return Array.from({ length: count }, (_, i) => {
    const offset = offsets[i % offsets.length];
    const times = seen.get(offset) ?? 0;
    seen.set(offset, times + 1);
    const l = times === 0 ? L : clamp(L + (times % 2 ? -0.18 : 0.18) * Math.ceil(times / 2), 0.15, 0.95);
    return offset === 0 && times === 0 ? base : rgba(oklchToRgb(l, C, hue(H + offset)));
  });
}
/** A Tailwind-style 50–950 scale around a color, evenly spaced in OKLCH lightness. */
const scaleSteps = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;
const scaleLightness = [0.97, 0.93, 0.87, 0.79, 0.7, 0.62, 0.54, 0.46, 0.38, 0.3, 0.22];
export function colorScale(base: Rgba): { step: number; color: Rgba }[] {
  const [, C, H] = rgbToOklch(base);
  return scaleSteps.map((step, i) => {
    const l = scaleLightness[i];
    // Very light and very dark steps can't hold much chroma; taper it so they don't clip.
    const c = C * (1 - Math.abs(l - 0.6) * 0.9);
    return { step, color: rgba(oklchToRgb(l, Math.max(0, c), H)) };
  });
}
export function mix(a: Rgba, b: Rgba, t: number): Rgba {
  return rgba([a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t], round(a.a + (b.a - a.a) * t, 3));
}
export const isLight = (c: Rgba) => relativeLuminance(c) > 0.179;

export type PaletteExport = "css" | "scss" | "tailwind" | "json" | "hex";
export function exportColors(colors: { name: string; color: Rgba }[], format: PaletteExport) {
  const hexes = colors.map(({ name, color }) => [name, toHex(color)] as const);
  switch (format) {
    case "css": return ":root {\n" + hexes.map(([n, h]) => `  --${n}: ${h};`).join("\n") + "\n}";
    case "scss": return hexes.map(([n, h]) => `$${n}: ${h};`).join("\n");
    case "tailwind": return "@theme {\n" + hexes.map(([n, h]) => `  --color-${n}: ${h};`).join("\n") + "\n}";
    case "json": return JSON.stringify(Object.fromEntries(hexes), null, 2);
    case "hex": return hexes.map(([, h]) => h).join("\n");
  }
}

/** APCA lightness contrast (Lc), the WCAG 3 draft measure (APCA-W3 0.0.98G). Positive: dark text on light. */
export function apcaContrast(text: Rgba, background: Rgba) {
  const y = ({ r, g, b }: Rgba) => {
    const value = 0.2126729 * (r / 255) ** 2.4 + 0.7151522 * (g / 255) ** 2.4 + 0.072175 * (b / 255) ** 2.4;
    return value > 0.022 ? value : value + (0.022 - value) ** 1.414;
  };
  const solidBg = background.a < 1 ? over(background, { r: 255, g: 255, b: 255, a: 1 }) : background;
  const solidText = text.a < 1 ? over(text, solidBg) : text;
  const yt = y(solidText), yb = y(solidBg);
  if (Math.abs(yb - yt) < 0.0005) return 0;
  if (yb > yt) { const s = (yb ** 0.56 - yt ** 0.57) * 1.14; return s < 0.1 ? 0 : (s - 0.027) * 100; }
  const s = (yb ** 0.65 - yt ** 0.62) * 1.14;
  return s > -0.1 ? 0 : (s + 0.027) * 100;
}
/** Rough APCA guidance for |Lc|: 90 preferred body text, 75 body minimum, 60 large text, 45 headlines and icons, 30 placeholder and disabled. */
export function apcaLevel(lc: number) {
  const v = Math.abs(lc);
  return v >= 90 ? "Great for any text" : v >= 75 ? "Body text" : v >= 60 ? "Large or bold text" : v >= 45 ? "Headlines and icons" : v >= 30 ? "Placeholder and disabled text only" : "Not readable as text";
}
