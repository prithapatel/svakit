import { CalcError, clean, num } from "./engine.ts";
import type { CalcField, CalcSpec } from "./engine.ts";

const n = (id: string, label: string, value: number | "", extra: Partial<Extract<CalcField, { type: "number" }>> = {}): CalcField => ({ id, label, type: "number", default: value, ...extra });
const seg = (id: string, label: string, options: [string, string][], value = options[0][0]): CalcField => ({ id, label, type: "segmented", options, default: value });
const pick = (id: string, label: string, options: [string, string][], value = options[0][0]): CalcField => ({ id, label, type: "select", options, default: value });
const table = (caption: string, columns: string[], rows: string[][]) => ({ caption, columns, rows });
const r = (value: number, digits = 4) => String(clean(Number(value.toFixed(digits))));
const PHI = (1 + Math.sqrt(5)) / 2;

function gcdInt(a: number, b: number): number { a = Math.abs(Math.round(a)); b = Math.abs(Math.round(b)); while (b) [a, b] = [b, a % b]; return a; }
/** Parses "16:9", "16/9", "16x9", "1.85:1", or "1.7778". */
export function parseRatio(text: string): [number, number] {
  const parts = text.trim().split(/\s*[:/x×]\s*/i).map(Number);
  if (parts.length === 1 && parts[0] > 0) return [parts[0], 1];
  if (parts.length === 2 && parts.every((p) => Number.isFinite(p) && p > 0)) return [parts[0], parts[1]];
  throw new CalcError("Write the ratio like 16:9, 4/3, or 1.85.");
}
export function simplifyRatio(w: number, h: number): [number, number] {
  // Scale decimals to whole numbers first (1.85:1 → 185:100 → 37:20).
  const scale = 10 ** Math.min(4, Math.max(...[w, h].map((v) => (String(v).split(".")[1] ?? "").length)));
  const W = Math.round(w * scale), H = Math.round(h * scale), g = gcdInt(W, H) || 1;
  return [W / g, H / g];
}
const standards: [string, number][] = [["1:1", 1], ["5:4", 1.25], ["4:3", 4 / 3], ["3:2", 1.5], ["16:10", 1.6], ["16:9", 16 / 9], ["1.85:1", 1.85], ["2:1", 2], ["21:9", 21 / 9], ["2.39:1", 2.39], ["3:1", 3], ["4:5", 0.8], ["2:3", 2 / 3], ["3:4", 0.75], ["9:16", 9 / 16]];
export function closestStandard(ratio: number) {
  const [name, value] = standards.reduce((best, s) => Math.abs(Math.log(s[1] / ratio)) < Math.abs(Math.log(best[1] / ratio)) ? s : best);
  return { name, exact: Math.abs(value / ratio - 1) < 0.002, off: (ratio / value - 1) * 100 };
}

const unitIn: Record<string, number> = { in: 1, cm: 1 / 2.54, mm: 1 / 25.4 };
const viewports: [string, number, number][] = [["Small phone", 360, 640], ["Phone", 390, 844], ["Tablet", 768, 1024], ["Laptop", 1280, 800], ["Desktop", 1440, 900], ["Full HD", 1920, 1080]];

export const designSpecs: Record<string, CalcSpec> = {
  "aspect-ratio": {
    fields: [
      seg("mode", "Find", [["height", "Height"], ["width", "Width"], ["ratio", "Ratio of a size"]]),
      { id: "ratio", label: "Aspect ratio", type: "text", default: "16:9", hint: "16:9, 4:3, 1:1, 3:2, 21:9, 9:16, 4:5, 1.85:1 …", showIf: (v) => v.s("mode") !== "ratio" },
      n("width", "Width", 1920, { unit: "px", min: 0, showIf: (v) => v.s("mode") !== "width" }),
      n("height", "Height", 1080, { unit: "px", min: 0, showIf: (v) => v.s("mode") !== "height" }),
    ],
    compute: (v) => {
      const mode = v.s("mode");
      let w: number, h: number, rw: number, rh: number;
      if (mode === "ratio") {
        w = v.n("width"); h = v.n("height");
        if (!(w > 0 && h > 0)) throw new CalcError("Enter a width and height above zero.");
        [rw, rh] = simplifyRatio(w, h);
      } else {
        [rw, rh] = parseRatio(v.s("ratio"));
        if (mode === "height") { w = v.n("width"); h = w * rh / rw; } else { h = v.n("height"); w = h * rw / rh; }
        if (!(w > 0)) throw new CalcError("Enter a size above zero.");
      }
      const [sw, sh] = simplifyRatio(rw, rh), decimal = rw / rh, standard = closestStandard(decimal);
      const sizes = [320, 640, 854, 1024, 1280, 1366, 1600, 1920, 2560, 3840].map((width) => [`${width} × ${r(width * rh / rw, 1)}`, Number.isInteger(clean(width * rh / rw)) ? "Yes" : "Rounds"]);
      return {
        results: [
          mode === "ratio" ? { label: "Aspect ratio", value: `${sw}:${sh}`, primary: true } : { label: mode === "height" ? "Height" : "Width", value: `${r(mode === "height" ? h : w, 2)} px`, primary: true, hint: `${r(w, 2)} × ${r(h, 2)} px` },
          ...(mode !== "ratio" && !(Number.isInteger(clean(w)) && Number.isInteger(clean(h))) ? [{ label: "Rounded", value: `${Math.round(w)} × ${Math.round(h)} px` }] : []),
          { label: "Simplified ratio", value: `${sw}:${sh}` },
          { label: "Decimal", value: `${r(decimal)} : 1` },
          { label: "Closest standard", value: standard.exact ? `${standard.name} (exact)` : `${standard.name} (${standard.off > 0 ? "+" : ""}${r(standard.off, 1)}%)` },
          { label: "CSS", value: `aspect-ratio: ${sw} / ${sh};` },
          { label: "Padding hack", value: `padding-top: ${r(100 * rh / rw)}%;`, hint: "For very old browsers without aspect-ratio" },
        ],
        table: table(`Common sizes at ${sw}:${sh}`, ["Width × height (px)", "Exact"], sizes),
      };
    },
  },
  "dpi-calculator": {
    fields: [
      seg("mode", "Calculate", [["print", "Print size"], ["pixels", "Pixels needed"], ["screen", "Screen PPI"]]),
      n("pw", "Image width", 3000, { unit: "px", min: 1, integer: true, showIf: (v) => v.s("mode") === "print" }),
      n("ph", "Image height", 2000, { unit: "px", min: 1, integer: true, showIf: (v) => v.s("mode") === "print" }),
      n("sw", "Print width", 8, { min: 0, step: 0.1, showIf: (v) => v.s("mode") === "pixels" }),
      n("sh", "Print height", 10, { min: 0, step: 0.1, showIf: (v) => v.s("mode") === "pixels" }),
      pick("unit", "Unit", [["in", "Inches"], ["cm", "Centimeters"], ["mm", "Millimeters"]], "in"),
      n("dpi", "Resolution", 300, { unit: "DPI", min: 1, hint: "300 for photo prints, 150 for posters seen from a distance, 72–96 for screens.", showIf: (v) => v.s("mode") !== "screen" }),
      n("rw", "Screen width", 2560, { unit: "px", min: 1, integer: true, showIf: (v) => v.s("mode") === "screen" }),
      n("rh", "Screen height", 1440, { unit: "px", min: 1, integer: true, showIf: (v) => v.s("mode") === "screen" }),
      n("diag", "Diagonal", 27, { unit: "in", min: 1, step: 0.1, showIf: (v) => v.s("mode") === "screen" }),
    ],
    compute: (v) => {
      const mode = v.s("mode"), unit = v.s("unit"), perInch = unitIn[unit], fmt = (inches: number) => `${r(inches / perInch, 2)} ${unit}`;
      if (mode === "screen") {
        const w = v.n("rw"), h = v.n("rh"), d = v.n("diag"), diagPx = Math.hypot(w, h), ppi = diagPx / d;
        const [aw, ah] = simplifyRatio(w, h);
        return { results: [
          { label: "Pixel density", value: `${r(ppi, 1)} PPI`, primary: true },
          { label: "Dot pitch", value: `${r(25.4 / ppi, 4)} mm` },
          { label: "Screen size", value: `${fmt(d * w / diagPx)} × ${fmt(d * h / diagPx)}` },
          { label: "Total pixels", value: `${num(w * h)} (${r(w * h / 1e6, 2)} MP)` },
          { label: "Aspect ratio", value: `${aw}:${ah}` },
          { label: "Scale at 96 PPI", value: `${r(ppi / 96, 2)}×`, hint: "Roughly the display scaling an OS would pick" },
        ] };
      }
      const dpi = v.n("dpi");
      if (mode === "pixels") {
        const wi = v.n("sw") * perInch, hi = v.n("sh") * perInch, w = Math.ceil(wi * dpi), h = Math.ceil(hi * dpi);
        return {
          results: [{ label: "Pixels needed", value: `${num(w)} × ${num(h)} px`, primary: true }, { label: "Megapixels", value: `${r(w * h / 1e6, 1)} MP` }],
          table: table("At other resolutions", ["DPI", "Pixels"], [72, 150, 200, 300, 600].map((d) => [String(d), `${num(Math.ceil(wi * d))} × ${num(Math.ceil(hi * d))}`])),
        };
      }
      const w = v.n("pw"), h = v.n("ph"), [aw, ah] = simplifyRatio(w, h);
      return {
        results: [
          { label: "Print size", value: `${fmt(w / dpi)} × ${fmt(h / dpi)}`, primary: true },
          { label: "Megapixels", value: `${r(w * h / 1e6, 1)} MP` },
          { label: "Aspect ratio", value: `${aw}:${ah}` },
        ],
        table: table("Print size at other resolutions", ["DPI", "Size", "Use"], [[72, "Screen only"], [150, "Posters, large prints"], [200, "Good prints"], [300, "Photo quality"], [600, "Line art, fine detail"]].map(([d, use]) => [String(d), `${fmt(w / Number(d))} × ${fmt(h / Number(d))}`, String(use)])),
      };
    },
  },
  "px-to-rem": {
    fields: [
      seg("dir", "Convert", [["px", "px → rem / em"], ["rem", "rem / em → px"]]),
      n("value", "Value", 24, { step: 0.0625 }),
      n("root", "Root or parent font size", 16, { unit: "px", min: 1, hint: "Browsers default to 16px. rem uses the root size; em uses the parent element’s size." }),
    ],
    compute: (v) => {
      const root = v.n("root"), value = v.n("value");
      if (!(root > 0)) throw new CalcError("The root size must be above zero.");
      const px = v.s("dir") === "px" ? value : value * root;
      return {
        results: v.s("dir") === "px"
          ? [{ label: "rem", value: `${r(px / root)}rem`, primary: true }, { label: "em (same parent size)", value: `${r(px / root)}em` }, { label: "Percent of root", value: `${r(px / root * 100, 2)}%` }, { label: "Points", value: `${r(px * 0.75, 2)}pt` }]
          : [{ label: "Pixels", value: `${r(px, 3)}px`, primary: true }, { label: "Percent of root", value: `${r(value * 100, 2)}%` }, { label: "Points", value: `${r(px * 0.75, 2)}pt` }],
        table: table(`Common sizes at a ${r(root)}px root`, ["px", "rem"], [1, 2, 4, 6, 8, 10, 12, 13, 14, 15, 16, 18, 20, 24, 28, 32, 36, 40, 48, 56, 64, 72, 96].map((p) => [`${p}px`, `${r(p / root)}rem`])),
      };
    },
  },
  "viewport-calculator": {
    fields: [
      n("value", "Value", 5, { step: 0.1 }),
      pick("unit", "Unit", [["vw", "vw (viewport width)"], ["vh", "vh (viewport height)"], ["vmin", "vmin (smaller side)"], ["vmax", "vmax (larger side)"], ["px", "px"]], "vw"),
      n("vw", "Viewport width", 1440, { unit: "px", min: 1 }),
      n("vh", "Viewport height", 900, { unit: "px", min: 1 }),
      n("root", "Root font size", 16, { unit: "px", min: 1 }),
    ],
    compute: (v) => {
      const W = v.n("vw"), H = v.n("vh"), value = v.n("value"), unit = v.s("unit"), root = v.n("root");
      const basis: Record<string, number> = { vw: W / 100, vh: H / 100, vmin: Math.min(W, H) / 100, vmax: Math.max(W, H) / 100, px: 1 };
      const px = value * basis[unit];
      const results = [{ label: "Pixels", value: `${r(px, 2)}px`, primary: unit !== "px" }];
      for (const u of ["vw", "vh", "vmin", "vmax"]) results.push({ label: u, value: `${r(px / basis[u])}${u}`, primary: unit === "px" && u === "vw" });
      results.push({ label: `rem (${r(root)}px root)`, value: `${r(px / root)}rem`, primary: false });
      return {
        results: results.sort((a, b) => Number(!!b.primary) - Number(!!a.primary)),
        note: "1vw is 1% of the viewport width and 1vh is 1% of its height. On phones, svh, lvh, and dvh measure the height with the browser bars shown, hidden, or as they are right now.",
        table: unit === "px" ? undefined : table(`${r(value)}${unit} on common screens`, ["Screen", "Size", "Pixels"], viewports.map(([name, w, h]) => [name, `${w} × ${h}`, `${r(value * ({ vw: w, vh: h, vmin: Math.min(w, h), vmax: Math.max(w, h) } as Record<string, number>)[unit] / 100, 2)}px`])),
      };
    },
  },
  "grid-calculator": {
    fields: [
      n("value", "Value", 37, { unit: "px", step: 1 }),
      n("base", "Grid unit", 8, { unit: "px", min: 1, hint: "8px is the common choice; 4px for finer steps." }),
    ],
    compute: (v) => {
      const value = v.n("value"), base = v.n("base");
      if (!(base > 0)) throw new CalcError("The grid unit must be above zero.");
      const down = Math.floor(value / base) * base, up = Math.ceil(value / base) * base, nearest = value - down < up - value ? down : up;
      return {
        results: [
          { label: "Nearest on grid", value: `${r(nearest)}px`, primary: true, hint: `${r(nearest / base)} × ${r(base)}px` },
          { label: "Round down", value: `${r(down)}px` },
          { label: "Round up", value: `${r(up)}px` },
          { label: "Off the grid by", value: value === nearest ? "On the grid" : `${r(Math.abs(value - nearest))}px` },
        ],
        table: table(`${r(base)}px grid`, ["Step", "px", "rem"], Array.from({ length: 16 }, (_, i) => [`${i + 1} ×`, `${r(base * (i + 1))}px`, `${r(base * (i + 1) / 16)}rem`])),
      };
    },
  },
  "golden-ratio": {
    fields: [
      seg("mode", "I have", [["total", "The whole length"], ["larger", "The larger part"], ["smaller", "The smaller part"]]),
      n("size", "Length", 960, { min: 0, step: 1 }),
    ],
    compute: (v) => {
      const size = v.n("size"), mode = v.s("mode");
      const total = mode === "total" ? size : mode === "larger" ? size * PHI : size * PHI * PHI;
      const a = total / PHI, b = total - a;
      return {
        results: [
          { label: "Larger part (a)", value: r(a, 2), primary: mode !== "larger", hint: `${r(a, 2)} + ${r(b, 2)} = ${r(total, 2)}` },
          { label: "Smaller part (b)", value: r(b, 2), primary: mode === "larger" },
          { label: "Whole (a + b)", value: r(total, 2) },
          { label: "Length × φ", value: r(size * PHI, 2) },
          { label: "Golden rectangle height", value: r(size / PHI, 2), hint: `For a width of ${r(size, 2)}` },
        ],
        note: "φ ≈ 1.6180339887. The whole is to the larger part as the larger part is to the smaller: (a + b) / a = a / b = φ.",
        table: table("Golden scale", ["Step", "Size"], [-3, -2, -1, 0, 1, 2, 3].map((step) => [step === 0 ? "Base" : step > 0 ? `× φ${step > 1 ? "^" + step : ""}` : `÷ φ${step < -1 ? "^" + -step : ""}`, r(size * PHI ** step, 2)])),
      };
    },
  },
};
