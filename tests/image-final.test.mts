import assert from "node:assert/strict";
import test from "node:test";
import { borderColor, chromaKey, contentBounds, cropPixels, extractInk, padBox, removeColor } from "../lib/image-cutout.ts";
import { cssPattern, farthestCorner, gradientCss, layersCss, linearLine, meshCss, noiseField, placeholderFont, placeholderSvg, randomMesh, seeded, svgDataUrl, svgTile } from "../lib/image-generators.ts";
import { applyAdjustments, histogram, isNeutral, neutral } from "../lib/photo-adjust.ts";

/** Builds an image from rows of single-letter color codes. */
const colors: Record<string, number[]> = { w: [255, 255, 255, 255], k: [0, 0, 0, 255], g: [0, 200, 0, 255], r: [220, 30, 30, 255], t: [0, 0, 0, 0] };
const image = (...rows: string[]) => ({ width: rows[0].length, height: rows.length, data: new Uint8ClampedArray(rows.flatMap((row) => [...row].flatMap((c) => colors[c]))) });
const alpha = (p: { data: Uint8ClampedArray; width: number }, x: number, y: number) => p.data[(y * p.width + x) * 4 + 3];

test("the border color is the most common edge color", () => {
  assert.deepEqual(borderColor(image("wwww", "wkkw", "wwww")), [255, 255, 255]);
  assert.deepEqual(borderColor(image("gggr", "gkkg", "gggg")), [0, 200, 0]);
});

test("removing a color makes matching pixels transparent; contiguous mode keeps enclosed areas", () => {
  const logo = image("wwwww", "wkkkw", "wkwkw", "wkkkw", "wwwww");
  const all = removeColor(logo, [255, 255, 255], { tolerance: 5, softness: 0, contiguous: false });
  assert.equal(alpha(all, 0, 0), 0);
  assert.equal(alpha(all, 2, 2), 0, "the white center goes too");
  assert.equal(alpha(all, 1, 1), 255);
  const outside = removeColor(logo, [255, 255, 255], { tolerance: 5, softness: 0, contiguous: true });
  assert.equal(alpha(outside, 0, 0), 0);
  assert.equal(alpha(outside, 2, 2), 255, "the enclosed white center stays");
});

test("soft edges get partial transparency with the key color taken out", () => {
  // A gray halfway between white and black: half opacity, and the white mixed in is removed.
  const edge = { width: 1, height: 1, data: new Uint8ClampedArray([128, 128, 128, 255]) };
  const out = removeColor(edge, [255, 255, 255], { tolerance: 0, softness: 100, contiguous: false });
  const a = out.data[3] / 255;
  assert.ok(a > 0.2 && a < 0.8);
  assert.ok(out.data[0] < 40, "un-mixing white leaves a dark color, not a light fringe");
});

test("green screen keying removes green and suppresses spill", () => {
  const frame = { width: 3, height: 1, data: new Uint8ClampedArray([0, 220, 0, 255, 200, 150, 120, 255, 120, 180, 110, 255]) };
  const out = chromaKey(frame, { screen: "green", threshold: 20, softness: 20, spill: 100 });
  assert.equal(out.data[3], 0, "pure green is removed");
  assert.equal(out.data[7], 255, "skin tones stay");
  assert.ok(out.data[9] <= 120, "green spill is pulled down to the other channels");
});

test("ink extraction keeps dark strokes, drops paper, and can recolor", () => {
  const scan = image("wkw", "www");
  const out = extractInk(scan, { threshold: 160, smooth: 20, color: [0, 51, 153] });
  assert.equal(alpha(out, 0, 0), 0);
  assert.equal(alpha(out, 1, 0), 255);
  assert.deepEqual([...out.data.slice(4, 7)], [0, 51, 153]);
});

test("content bounds, padding, and cropping trim to the visible pixels", () => {
  const p = image("tttt", "tkkt", "tttt");
  const box = contentBounds(p)!;
  assert.deepEqual(box, { x: 1, y: 1, width: 2, height: 1 });
  assert.deepEqual(padBox(box, 5, p), { x: 0, y: 0, width: 4, height: 3 });
  const cropped = cropPixels(p, box);
  assert.deepEqual([cropped.width, cropped.height, cropped.data[3]], [2, 1, 255]);
  assert.equal(contentBounds(image("tt")), null);
});

test("gradients serialize to CSS", () => {
  assert.equal(gradientCss({ type: "linear", angle: 135, stops: [{ color: "#fff", at: 100 }, { color: "#000", at: 0 }] }), "linear-gradient(135deg, #000 0%, #fff 100%)");
  assert.equal(gradientCss({ type: "radial", angle: 0, x: 20, y: 80, stops: [{ color: "red", at: 0 }] }), "radial-gradient(circle at 20% 80%, red 0%)");
  assert.match(gradientCss({ type: "conic", angle: 90, stops: [{ color: "red", at: 0 }] }), /^conic-gradient\(from 90deg at 50% 50%/);
});

test("the canvas gradient line matches CSS for any angle", () => {
  const down = linearLine(180, 100, 50);
  assert.deepEqual([down.x0, down.y0, down.x1, down.y1].map((v) => Math.round(v * 1e6) / 1e6 + 0), [50, 0, 50, 50]);
  const diagonal = linearLine(90, 200, 100);
  assert.deepEqual([Math.round(diagonal.x0), Math.round(diagonal.x1), Math.round(diagonal.y0)], [0, 200, 50]);
  const corner = linearLine(45, 100, 100);
  assert.ok(Math.abs(Math.hypot(corner.x1 - corner.x0, corner.y1 - corner.y0) - 100 * Math.SQRT2) < 1e-9);
  assert.equal(farthestCorner(0, 0, 30, 40), 50);
});

test("CSS patterns produce matching layer lists", () => {
  const grid = cssPattern("grid", "#000", 20, 1);
  assert.equal(grid.length, 2);
  const css = layersCss(grid, "#fff");
  assert.match(css, /background-color: #fff;/);
  assert.match(css, /background-size: 20px 20px, 20px 20px;/);
  assert.equal(cssPattern("polka", "#000", 20, 3)[1].position, "10px 10px");
  for (const kind of ["diagonal", "horizontal", "vertical", "dots", "checks", "zigzag", "cross"] as const) assert.ok(cssPattern(kind, "#000", 16, 2).length >= 1);
});

test("SVG pattern tiles are valid, sized, and URL-encoded for CSS", () => {
  const hex = svgTile("hexagons", "#000", "#fff", 20, 1);
  assert.equal(hex.height, 30);
  assert.ok(Math.abs(hex.width - Math.sqrt(3) * 10) < 0.01);
  const waves = svgTile("waves", "#123456", "#fff", 40, 2);
  assert.equal(waves.height, 20);
  const url = svgDataUrl(waves.svg);
  assert.ok(url.startsWith("data:image/svg+xml,"));
  assert.ok(!url.includes('"') && !url.includes("#"), "quotes and # are escaped so the URL works in CSS");
  assert.equal(decodeURIComponent(url.slice(19)).replace(/'/g, '"'), waves.svg);
});

test("mesh gradients and seeds are reproducible", () => {
  const a = randomMesh(42, ["#f00", "#0f0", "#00f"]), b = randomMesh(42, ["#f00", "#0f0", "#00f"]);
  assert.deepEqual(a, b);
  assert.notDeepEqual(randomMesh(43, ["#f00", "#0f0", "#00f"]), a);
  assert.match(meshCss(a, "#111"), /radial-gradient\(at \d+% \d+%, #f00 0px, transparent \d+%\)/);
  const random = seeded(1);
  assert.ok(Array.from({ length: 100 }, random).every((value) => value >= 0 && value < 1));
});

test("noise fields are in range, seeded, and tile seamlessly", () => {
  const smooth = noiseField(64, 32, { type: "smooth", scale: 16, octaves: 3, seed: 7 });
  assert.ok(smooth.every((value) => value >= 0 && value <= 1));
  assert.deepEqual(smooth, noiseField(64, 32, { type: "smooth", scale: 16, octaves: 3, seed: 7 }));
  // The left and right edges join: the step across the seam is no bigger than a step inside.
  const seam = Math.max(...Array.from({ length: 32 }, (_, y) => Math.abs(smooth[y * 64 + 63] - smooth[y * 64])));
  const inside = Math.max(...Array.from({ length: 32 }, (_, y) => Math.abs(smooth[y * 64 + 31] - smooth[y * 64 + 32])));
  assert.ok(seam < inside * 3 + 0.05, `seam ${seam} vs inside ${inside}`);
  const grain = noiseField(16, 16, { type: "grain", scale: 1, octaves: 1, seed: 3 });
  assert.ok(new Set(grain).size > 200);
});

test("placeholder SVGs escape text and size the label to fit", () => {
  const svg = placeholderSvg({ width: 600, height: 400, background: "#ccc", color: "#333", text: "<b>&", fontSize: 40 });
  assert.match(svg, /width="600" height="400"/);
  assert.match(svg, /&lt;b&gt;&amp;/);
  // The font list has single quotes; in the data URL they must not clash with the attribute quotes.
  const url = svgDataUrl(svg);
  const decoded = decodeURIComponent(url.slice(19));
  assert.ok(decoded.includes("&apos;Segoe UI&apos;") && !url.includes("%22"));
  // Every attribute value is delimited by a pair of single quotes, with none left inside a value.
  assert.match(decoded, /^<svg( [a-zA-Z:-]+='[^']*')+>/);
  assert.equal((decoded.match(/'/g)?.length ?? 0) % 2, 0, "attribute quotes are balanced");
  assert.ok(placeholderFont(600, 400, "600 × 400") <= 160);
  assert.ok(placeholderFont(100, 20, "x") <= 8 + 1e-9);
});

test("photo adjustments: neutral is a copy, exposure brightens, saturation 0 is gray", () => {
  const px = { width: 2, height: 1, data: new Uint8ClampedArray([100, 50, 25, 255, 200, 200, 200, 255]) };
  assert.ok(isNeutral(neutral));
  assert.deepEqual([...applyAdjustments(px, neutral).data], [...px.data]);
  const brighter = applyAdjustments(px, { ...neutral, exposure: 50 });
  assert.ok(brighter.data[0] > 180 && brighter.data[3] === 255);
  const gray = applyAdjustments(px, { ...neutral, saturation: -100 });
  assert.ok(Math.abs(gray.data[0] - gray.data[2]) < 2);
  const warm = applyAdjustments(px, { ...neutral, temperature: 100 });
  assert.ok(warm.data[4] > warm.data[6], "warm white turns slightly orange");
  const bins = histogram(px, 4);
  assert.equal(Math.max(...bins), 1);
});
