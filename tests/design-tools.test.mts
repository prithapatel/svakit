import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { brotliDecompressSync } from "node:zlib";
import { zlibSync } from "fflate";
import * as color from "../lib/design/color.ts";
import * as css from "../lib/design/css.ts";
import * as type from "../lib/design/type.ts";
import * as svg from "../lib/design/svg.ts";
import { parseFont, fontFaceCss } from "../lib/design/font.ts";
import { tokensFromHtml, highlight, tokenColor, themes } from "../lib/design/code-image.ts";
import { designSpecs, parseRatio, simplifyRatio, closestStandard } from "../lib/calc/design-specs.ts";
import type { Inputs } from "../lib/calc/engine.ts";

const c = (text: string) => { const parsed = color.parseColor(text); assert.ok(parsed, text); return parsed; };
const near = (actual: number, expected: number, tolerance = 0.01) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≉ ${expected}`);

test("colors parse from every CSS syntax and convert to published values", () => {
  assert.deepEqual(c("#f00"), { r: 255, g: 0, b: 0, a: 1 });
  assert.deepEqual(c("#ff000080"), { r: 255, g: 0, b: 0, a: 0.502 });
  assert.deepEqual(c("rgb(10 20 30 / 50%)"), { r: 10, g: 20, b: 30, a: 0.5 });
  assert.deepEqual(c("rgba(10, 20, 30, .25)"), { r: 10, g: 20, b: 30, a: 0.25 });
  assert.deepEqual(c("hsl(120 100% 25%)"), { r: 0, g: 128, b: 0, a: 1 });
  assert.deepEqual(c("hsl(0.5turn, 100%, 50%)"), { r: 0, g: 255, b: 255, a: 1 });
  assert.deepEqual(c("rebeccapurple"), { r: 102, g: 51, b: 153, a: 1 });
  assert.deepEqual(c("oklch(62.8% 0.2577 29.23)"), { r: 255, g: 0, b: 0, a: 1 });
  assert.deepEqual(c("lab(54.29% 80.8 69.89)"), { r: 255, g: 0, b: 0, a: 1 });
  assert.deepEqual(c("hwb(240 0% 0%)"), { r: 0, g: 0, b: 255, a: 1 });
  assert.equal(color.parseColor("not a color"), null);
  assert.equal(color.parseColor("rgb(1 2)"), null);
  const red = c("red");
  assert.equal(color.formatColor(red, "oklch"), "oklch(62.8% 0.2577 29.23)");
  assert.equal(color.formatColor(red, "lab"), "lab(54.29% 80.81 69.89)");
  assert.equal(color.formatColor(red, "cmyk"), "cmyk(0%, 100%, 100%, 0%)");
  assert.equal(color.formatColor(c("#3b82f6"), "hsl"), "hsl(217 91% 60%)");
  // Every format round-trips through the parser (hsv and cmyk aren't CSS).
  for (const hex of ["#3b82f6", "#16a34a", "#fbbf24", "#7c3aed", "#0f172a"]) for (const f of ["hex", "rgb", "hsl", "hwb", "lab", "oklch"] as const) {
    const back = c(color.formatColor(c(hex), f));
    // HSL and HWB are written with whole percentages, which can shift a channel by a few steps.
    for (const k of ["r", "g", "b"] as const) assert.ok(Math.abs(back[k] - c(hex)[k]) <= (f === "hsl" || f === "hwb" ? 3 : 1), `${hex} via ${f}`);
  }
});

test("contrast follows WCAG 2 and APCA reference values", () => {
  near(color.contrastRatio(c("#000"), c("#fff")), 21);
  near(color.contrastRatio(c("#767676"), c("#fff")), 4.54);
  near(color.apcaContrast(c("#000"), c("#fff")), 106.04);
  near(color.apcaContrast(c("#fff"), c("#000")), -107.88);
  near(color.apcaContrast(c("#888"), c("#fff")), 63.06);
  // A half-transparent black on white is mid gray.
  near(color.contrastRatio({ r: 0, g: 0, b: 0, a: 0.5 }, c("#fff")), color.contrastRatio(c("#808080"), c("#fff")), 0.05);
  const checks = color.wcagChecks(4.6);
  assert.deepEqual(checks.map((x) => x.pass), [true, true, false, true, true]);
  const fixed = color.suggestContrast(c("#4d6fff"), c("#f4f0e8"), 4.5);
  assert.ok(fixed && color.contrastRatio(fixed, c("#f4f0e8")) >= 4.5);
  // The suggestion keeps the hue.
  near(color.rgbToOklch(fixed!)[2], color.rgbToOklch(c("#4d6fff"))[2], 3);
  const black = c("#000");
  assert.equal(color.suggestContrast(black, c("#fff"), 4.5), black, "already passing colors come back unchanged");
});

test("palettes: harmonies keep the base, scales get lighter to darker", () => {
  const base = c("#3b82f6");
  for (const [kind] of color.harmonyNames) {
    const colors = color.harmony(base, kind);
    assert.equal(colors.length, 5);
    if (kind !== "monochrome") assert.equal(color.toHex(colors.find((x) => color.toHex(x) === "#3b82f6") ?? colors[0]), "#3b82f6", kind);
  }
  const comp = color.harmony(base, "complementary");
  near(Math.abs(color.rgbToOklch(comp[1])[2] - color.rgbToOklch(base)[2]), 180, 2);
  const scale = color.colorScale(base);
  assert.deepEqual(scale.map((s) => s.step), [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]);
  const lums = scale.map((s) => color.relativeLuminance(s.color));
  assert.ok(lums.every((l, i) => i === 0 || l < lums[i - 1]), "monotonic");
  assert.equal(color.exportColors([{ name: "a-1", color: base }], "tailwind"), "@theme {\n  --color-a-1: #3b82f6;\n}");
});

test("CSS generators write valid, minimal declarations", () => {
  assert.deepEqual(css.radiusCss({ tl: 8, tr: 8, br: 8, bl: 8, unit: "px" }), [["border-radius", "8px"]]);
  assert.deepEqual(css.radiusCss({ tl: 40, tr: 8, br: 40, bl: 8, unit: "px" }), [["border-radius", "40px 8px"]]);
  assert.deepEqual(css.radiusCss({ tl: 1, tr: 2, br: 3, bl: 2, unit: "%" }), [["border-radius", "1% 2% 3%"]]);
  const blob = css.blobRadius(42, 60);
  assert.deepEqual(blob, css.blobRadius(42, 60), "same seed, same blob");
  assert.equal(blob.h[0] + blob.h[1], 100); assert.equal(blob.v[0] + blob.v[3], 100);
  assert.deepEqual(css.blobRadius(7, 0), { h: [50, 50, 50, 50], v: [50, 50, 50, 50] });
  assert.equal(css.shadowValue([{ x: 0, y: 4, blur: 6, spread: -1, color: "#000000", alpha: 0.1, inset: false }]), "0 4px 6px -1px rgb(0 0 0 / 0.1)");
  assert.equal(css.shadowValue([{ x: 2, y: 2, blur: 0, spread: 0, color: "#ff0000", alpha: 1, inset: true }]), "inset 2px 2px 0 0 #ff0000");
  assert.equal(css.tailwindClass("shadow", "0 4px 6px -1px rgb(0 0 0 / 0.1),\n    0 2px 4px #000"), "shadow-[0_4px_6px_-1px_rgb(0_0_0/0.1),0_2px_4px_#000]");
  const neu = css.neumorphismCss({ color: "#e0e5ec", distance: 14, blur: 28, intensity: 18, radius: 32, shape: "flat" });
  assert.equal(neu[2][1], "14px 14px 28px #b8bcc2,\n    -14px -14px 28px #ffffff");
  assert.match(css.neumorphismCss({ color: "#e0e5ec", distance: 5, blur: 10, intensity: 20, radius: 0, shape: "pressed" })[2][1], /^inset /);
  const glass = css.glassCss({ color: "#ffffff", transparency: 78, blur: 14, saturation: 160, border: 35, radius: 20 });
  assert.deepEqual(glass.map((d) => d[0]), ["background", "backdrop-filter", "-webkit-backdrop-filter", "border", "border-radius"]);
  assert.equal(glass[0][1], "rgb(255 255 255 / 0.22)");
  assert.deepEqual(css.styleOf([["-webkit-backdrop-filter", "blur(2px)"], ["box-shadow", "none"], ["--x", "1"]]), { WebkitBackdropFilter: "blur(2px)", boxShadow: "none", "--x": "1" });
  const noise = css.noiseCss({ type: "fractalNoise", frequency: 0.8, octaves: 3, opacity: 45, size: 200, seed: 1, mono: true }, "#4d6fff", "normal");
  assert.match(noise[1][1], /^url\("data:image\/svg\+xml,/);
  assert.ok(decodeURIComponent(noise[1][1]).includes("baseFrequency='0.8'"));
  assert.equal(noise[1][1].slice(5, -2).includes('"'), false, "no double quotes inside the url()");
});

test("gradients: CSS text, color-space fallback, and canvas stops", () => {
  const g: css.CssGradient = { type: "linear", angle: 90, x: 50, y: 50, shape: "circle", repeating: false, space: "srgb", stops: [{ color: "#ff0000", at: 0 }, { color: "#0000ff", at: 100 }] };
  assert.equal(css.gradientValue(g), "linear-gradient(90deg, #ff0000 0%, #0000ff 100%)");
  assert.deepEqual(css.gradientCss({ ...g, space: "oklch" }).map((d) => d[1]), ["linear-gradient(90deg, #ff0000 0%, #0000ff 100%)", "linear-gradient(90deg in oklch, #ff0000 0%, #0000ff 100%)"]);
  assert.equal(css.gradientValue({ ...g, type: "conic", angle: 45, x: 30, y: 70 }), "conic-gradient(from 45deg at 30% 70%, #ff0000 0%, #0000ff 100%)");
  assert.equal(css.gradientValue({ ...g, type: "radial", shape: "ellipse", repeating: true }), "repeating-radial-gradient(ellipse at 50% 50%, #ff0000 0%, #0000ff 100%)");
  assert.equal(css.sampledStops(g).length, 2);
  const ok = css.sampledStops({ ...g, space: "oklch" }, 16);
  assert.equal(ok.length, 17);
  // Red → blue through OKLCH passes through vivid magenta/purple, not the muddy sRGB middle.
  const mid = c(ok[8].color), srgbMid = c("#800080");
  assert.ok(color.rgbToOklch(mid)[1] > color.rgbToOklch(srgbMid)[1]);
  const rep = css.sampledStops({ ...g, repeating: true, stops: [{ color: "#000000", at: 0 }, { color: "#ffffff", at: 25 }] });
  assert.equal(rep.length, 8);
  assert.equal(rep[rep.length - 1].at, 100);
});

test("type scales and fluid clamp() values", () => {
  const steps = type.typeScale(16, 1.25, 2, 1);
  assert.deepEqual(steps.map((s) => [s.name, s.px]), [["xl", 25], ["lg", 20], ["base", 16], ["sm", 12.8]]);
  const f = type.fluidClamp(18, 32, 360, 1280);
  assert.equal(f.clamp, "clamp(1.125rem, 0.7826rem + 1.5217vw, 2rem)"); // checked by hand: 18px at 360px wide to 32px at 1280px
  near(type.clampAt(18, 32, 360, 1280, 800), 24.7, 0.01);
  assert.equal(type.clampAt(18, 32, 360, 1280, 100), 18);
  assert.equal(type.clampAt(18, 32, 360, 1280, 4000), 32);
  assert.throws(() => type.fluidClamp(1, 2, 800, 400));
  const shrinking = type.fluidClamp(40, 20, 400, 1200);
  assert.equal(shrinking.clamp, "clamp(1.25rem, 3.125rem - 2.5vw, 2.5rem)");
  const fluid = type.typeScale(16, 1.25, 1, 0, { minWidth: 360, maxWidth: 1280, minBase: 16, maxBase: 18, minRatio: 1.2, maxRatio: 1.25 });
  assert.equal(fluid[0].px, 19.2); assert.equal(fluid[0].maxPx, 22.5);
  assert.match(type.typeScaleCss(fluid, 16, "tailwind"), /--text-lg: clamp\(/);
  assert.deepEqual(type.spacingScale(8, "linear", 3).map((s) => s.px), [8, 16, 24]);
  assert.deepEqual(type.spacingScale(16, "tshirt", 4).map((s) => [s.name, s.px]), [["3xs", 4], ["2xs", 8], ["xs", 12], ["sm", 16]]);
  assert.equal(type.spacingCss([{ name: "1", px: 8 }], "css"), ":root {\n  --space-1: 0.5rem;\n}");
});

const sample = `<?xml version="1.0"?><!-- c --><svg xmlns="http://www.w3.org/2000/svg" width="100" height="50" viewBox="0 0 200 100"><title>Logo</title>
<g id="a" class="x y"><rect x="0.000001" width="10" height="10" fill="#FF0000"/><path d="M0 0L10 10Z" style="stroke:blue;fill:none"/></g>
<text font-family="Inter">Hi</text><script>alert(1)</script><image href="https://example.com/a.png"/></svg>`;

test("SVG inspection finds sizes, colors, and risky content", () => {
  const r = svg.inspectSvg(sample);
  assert.deepEqual([r.width, r.height, r.viewBox], ["100", "50", [0, 0, 200, 100]]);
  assert.deepEqual([r.renderWidth, r.renderHeight], [100, 50]);
  assert.deepEqual(r.colors.map((x) => x.hex).sort(), ["#0000ff", "#ff0000"]);
  assert.deepEqual(r.ids, ["a"]); assert.deepEqual(r.classes, ["x", "y"]); assert.deepEqual(r.fonts, ["Inter"]);
  assert.equal(r.title, "Logo"); assert.equal(r.pathCommands, 3);
  assert.ok(r.warnings.some((w) => w.includes("<script>")));
  assert.ok(r.warnings.some((w) => w.includes("external image")));
  assert.throws(() => svg.inspectSvg("<html></html>"), /No <svg> element/);
  assert.throws(() => svg.inspectSvg("<svg><g></svg>"), svg.SvgError);
  // Without width and height, the viewBox decides the size.
  const vb = svg.inspectSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 12"/>`);
  assert.deepEqual([vb.renderWidth, vb.renderHeight], [24, 12]);
  assert.ok(vb.warnings.some((w) => w.includes("<title>")));
});

test("SVG optimization shrinks files, keeps the viewBox, and drops scripts", async () => {
  const out = await svg.optimizeSvg(sample, svg.defaultOptimize);
  assert.ok(out.length < sample.length);
  assert.ok(out.includes('viewBox="0 0 200 100"'));
  assert.ok(!out.includes("<script"));
  assert.ok(out.includes("<title>Logo</title>"));
  const bare = await svg.optimizeSvg(sample, { ...svg.defaultOptimize, keepTitle: false, removeDimensions: true, prefixIds: "logo", keepIds: true });
  assert.ok(!bare.includes("<title>")); assert.ok(!/ width="100"/.test(bare)); assert.ok(bare.includes('id="logo-a"'));
  assert.equal(svg.svgToBase64("<svg>é</svg>"), "data:image/svg+xml;base64," + Buffer.from("<svg>é</svg>").toString("base64"));
  assert.equal(svg.svgToJsx('<svg class="a" stroke-width="2" xlink:href="#x" style="fill-opacity: .5"/>'), '<svg className="a" strokeWidth="2" href="#x" style={{fillOpacity: ".5"}}/>');
});

const fileBuffer = (path: string) => { const b = readFileSync(path); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
/** Packs a TrueType font as WOFF 1.0, so the WOFF reader is tested on real data. */
function toWoff(ttf: ArrayBuffer) {
  const view = new DataView(ttf), count = view.getUint16(4);
  const tables = Array.from({ length: count }, (_, i) => { const at = 12 + i * 16; const data = new Uint8Array(ttf, view.getUint32(at + 8), view.getUint32(at + 12)); const packed = zlibSync(data); return { tag: view.getUint32(at), checksum: view.getUint32(at + 4), data, packed: packed.length < data.length ? packed : data }; });
  let size = 44 + count * 20; const offsets = tables.map((t) => { const o = size; size += (t.packed.length + 3) & ~3; return o; });
  const out = new Uint8Array(size), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x774f4646); dv.setUint32(4, view.getUint32(0)); dv.setUint32(8, size); dv.setUint16(12, count);
  tables.forEach((t, i) => { const at = 44 + i * 20; dv.setUint32(at, t.tag); dv.setUint32(at + 4, offsets[i]); dv.setUint32(at + 8, t.packed.length); dv.setUint32(at + 12, t.data.length); dv.setUint32(at + 16, t.checksum); out.set(t.packed, offsets[i]); });
  return out.buffer;
}

test("fonts: TrueType, WOFF, and WOFF2 metadata", async () => {
  const ttf = fileBuffer("node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf");
  const info = await parseFont(ttf);
  assert.equal(info.format, "TrueType");
  assert.equal(info.names.Family, "Liberation Sans"); assert.equal(info.names.Style, "Regular");
  assert.deepEqual([info.glyphs, info.unitsPerEm, info.weight, info.italic, info.monospace], [681, 2048, 400, false, false]);
  assert.ok(info.codePoints.includes(0x41) && info.codePoints.includes(0x20ac), "has A and €");
  const woff = await parseFont(toWoff(ttf));
  assert.equal(woff.format, "WOFF");
  assert.deepEqual({ ...woff, format: "TrueType" }, info);
  const inter = await parseFont(fileBuffer("app/fonts/inter-latin-variable.woff2"), async (d) => new Uint8Array(brotliDecompressSync(d)));
  assert.equal(inter.format, "WOFF2"); assert.equal(inter.names.Family, "Inter");
  assert.deepEqual(inter.axes, [{ tag: "wght", name: "Weight", min: 100, default: 400, max: 900 }]);
  assert.ok(inter.instances.some((i) => i.name === "Bold" && i.coords.wght === 700));
  assert.ok(inter.features.includes("tnum"));
  await assert.rejects(parseFont(fileBuffer("app/fonts/inter-latin-variable.woff2")), /WOFF2/);
  // Chrome has no native Brotli stream, so browsers fall back to the JS decoder; it must agree with zlib.
  const { decompress: jsBrotli } = await import("brotli/decompress.js");
  assert.deepEqual(await parseFont(fileBuffer("app/fonts/inter-latin-variable.woff2"), async (d) => jsBrotli(d)), inter);
  await assert.rejects(parseFont(new TextEncoder().encode("hello, not a font!").buffer), /isn’t a TTF/);
  assert.match(fontFaceCss("Inter", "inter.woff2", inter), /font-weight: 100 900;\n.*\n  font-display: swap;/);
});

test("code highlighting tokens", async () => {
  assert.deepEqual(tokensFromHtml('<span class="hljs-keyword">const</span> a = <span class="hljs-string">&quot;x&lt;y&quot;</span>;\n<span class="hljs-comment">// two\nlines</span>'), [
    [{ text: "const", scope: "keyword" }, { text: " a = ", scope: "" }, { text: '"x<y"', scope: "string" }, { text: ";", scope: "" }],
    [{ text: "// two", scope: "comment" }], [{ text: "lines", scope: "comment" }],
  ]);
  const ts = await highlight("const x: number = 1;\n\nfunction f() {}", "typescript");
  assert.equal(ts.lines.length, 3);
  assert.deepEqual(ts.lines[1], []);
  assert.equal(ts.lines[0][0].scope, "keyword");
  const auto = await highlight("def greet(name):\n    return f'hi {name}'", "auto");
  assert.equal(auto.language, "python");
  assert.equal(tokenColor(themes[0], "title.function.invoke"), themes[0].colors["title.function"]);
  assert.equal(tokenColor(themes[0], "unknown"), themes[0].text);
});

const inputs = (values: Record<string, number | string>): Inputs => ({ n: (id) => Number(values[id]), s: (id) => String(values[id]), b: () => false, currency: "USD", today: new Date(0) });
const results = (slug: string, values: Record<string, number | string>) => Object.fromEntries(designSpecs[slug].compute(inputs(values)).results.map((r) => [r.label, r.value]));

test("design calculators", () => {
  assert.deepEqual(parseRatio("16:9"), [16, 9]); assert.deepEqual(parseRatio("1.85"), [1.85, 1]); assert.throws(() => parseRatio("wide"));
  assert.deepEqual(simplifyRatio(1920, 1080), [16, 9]); assert.deepEqual(simplifyRatio(1.85, 1), [37, 20]);
  assert.equal(closestStandard(2.37).name, "2.39:1"); assert.ok(closestStandard(16 / 9).exact);
  assert.equal(results("aspect-ratio", { mode: "height", ratio: "16:9", width: 1280 }).Height, "720 px");
  assert.equal(results("aspect-ratio", { mode: "ratio", width: 2560, height: 1080 })["Aspect ratio"], "64:27");
  assert.equal(results("aspect-ratio", { mode: "width", ratio: "4:5", height: 1350 }).Width, "1080 px");
  assert.equal(results("dpi-calculator", { mode: "print", pw: 3000, ph: 2000, dpi: 300, unit: "in" })["Print size"], "10 in × 6.67 in");
  assert.equal(results("dpi-calculator", { mode: "pixels", sw: 8, sh: 10, dpi: 300, unit: "in" })["Pixels needed"], "2,400 × 3,000 px");
  assert.equal(results("dpi-calculator", { mode: "screen", rw: 2560, rh: 1440, diag: 27, unit: "in" })["Pixel density"], "108.8 PPI");
  assert.equal(results("px-to-rem", { dir: "px", value: 24, root: 16 }).rem, "1.5rem");
  assert.equal(results("px-to-rem", { dir: "rem", value: 1.5, root: 16 }).Pixels, "24px");
  assert.equal(results("viewport-calculator", { value: 5, unit: "vw", vw: 1440, vh: 900, root: 16 }).Pixels, "72px");
  assert.equal(results("viewport-calculator", { value: 72, unit: "px", vw: 1440, vh: 900, root: 16 }).vh, "8vh");
  assert.equal(results("grid-calculator", { value: 37, base: 8 })["Nearest on grid"], "40px");
  assert.equal(results("grid-calculator", { value: 35, base: 8 })["Nearest on grid"], "32px");
  const golden = results("golden-ratio", { mode: "total", size: 960 });
  assert.deepEqual([golden["Larger part (a)"], golden["Smaller part (b)"]], ["593.31", "366.69"]);
  assert.equal(results("golden-ratio", { mode: "larger", size: 593.31 })["Whole (a + b)"], "960");
});
