import type { Pixels } from "./image-effects.ts";

export type Rgb = [number, number, number];
export type Box = { x: number; y: number; width: number; height: number };

const MAX_DISTANCE = Math.sqrt(3 * 255 * 255);
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** The most common color along the image border (to 16 levels per channel), which is usually the background. */
export function borderColor(pixels: Pixels): Rgb {
  const { width, height, data } = pixels, counts = new Map<number, { n: number; r: number; g: number; b: number }>();
  const add = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    if (data[i + 3] < 128) return;
    const key = (data[i] >> 4) << 8 | (data[i + 1] >> 4) << 4 | (data[i + 2] >> 4);
    const entry = counts.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    entry.n++; entry.r += data[i]; entry.g += data[i + 1]; entry.b += data[i + 2];
    counts.set(key, entry);
  };
  for (let x = 0; x < width; x++) { add(x, 0); add(x, height - 1); }
  for (let y = 1; y < height - 1; y++) { add(0, y); add(width - 1, y); }
  let best = { n: 0, r: 255, g: 255, b: 255 };
  for (const entry of counts.values()) if (entry.n > best.n) best = entry;
  return best.n ? [Math.round(best.r / best.n), Math.round(best.g / best.n), Math.round(best.b / best.n)] : [255, 255, 255];
}

/**
 * Makes pixels close to `key` transparent. Tolerance and softness are percentages of the largest color
 * difference: within tolerance is fully removed, then opacity ramps up over the softness range.
 * With `contiguous`, only background connected to the image border is removed (so white inside a logo stays).
 * Partly transparent edge pixels have the key color taken out, so no colored fringe is left.
 */
export function removeColor(input: Pixels, key: Rgb, options: { tolerance: number; softness: number; contiguous: boolean }): Pixels {
  const { width, height } = input, data = new Uint8ClampedArray(input.data);
  const tolerance = (options.tolerance / 100) * MAX_DISTANCE, soft = Math.max(1e-6, (options.softness / 100) * MAX_DISTANCE);
  const alphaFor = (i: number) => {
    const d = Math.hypot(data[i] - key[0], data[i + 1] - key[1], data[i + 2] - key[2]);
    return d <= tolerance ? 0 : d >= tolerance + soft ? 1 : (d - tolerance) / soft;
  };
  let reach: Uint8Array | null = null;
  if (options.contiguous) {
    // Flood fill from the border through pixels that are at least partly background.
    reach = new Uint8Array(width * height);
    const stack: number[] = [];
    const visit = (p: number) => { if (!reach![p] && alphaFor(p * 4) < 1) { reach![p] = 1; stack.push(p); } };
    for (let x = 0; x < width; x++) { visit(x); visit((height - 1) * width + x); }
    for (let y = 0; y < height; y++) { visit(y * width); visit(y * width + width - 1); }
    while (stack.length) {
      const p = stack.pop()!, x = p % width;
      if (x > 0) visit(p - 1);
      if (x < width - 1) visit(p + 1);
      if (p >= width) visit(p - width);
      if (p < width * (height - 1)) visit(p + width);
    }
  }
  for (let p = 0; p < width * height; p++) {
    if (reach && !reach[p]) continue;
    const i = p * 4, a = alphaFor(i);
    if (a >= 1) continue;
    if (a <= 0) { data[i + 3] = 0; continue; }
    // Un-mix the key color: observed = a * foreground + (1 - a) * key.
    for (let c = 0; c < 3; c++) data[i + c] = (data[i + c] - (1 - a) * key[c]) / a;
    data[i + 3] = data[i + 3] * a;
  }
  return { data, width, height };
}

/**
 * Chroma key for green or blue screens. "Screen-ness" is how much the key channel exceeds the other two.
 * Spill suppression pulls the leftover green (or blue) tint out of hair and edges.
 */
export function chromaKey(input: Pixels, options: { screen: "green" | "blue"; threshold: number; softness: number; spill: number }): Pixels {
  const { width, height } = input, data = new Uint8ClampedArray(input.data);
  const k = options.screen === "green" ? 1 : 2, [o1, o2] = options.screen === "green" ? [0, 2] : [0, 1];
  const start = (options.threshold / 100) * 255, soft = Math.max(1, (options.softness / 100) * 255), spill = options.spill / 100;
  for (let i = 0; i < data.length; i += 4) {
    const other = Math.max(data[i + o1], data[i + o2]), excess = data[i + k] - other;
    const a = excess <= start ? 1 : excess >= start + soft ? 0 : 1 - (excess - start) / soft;
    data[i + 3] = data[i + 3] * a;
    if (excess > 0 && spill > 0) data[i + k] = data[i + k] - excess * spill;
  }
  return { data, width, height };
}

/**
 * Keeps dark ink (a signature or drawing on paper) and makes the paper transparent. Pixels darker than
 * `threshold` are ink; `smooth` widens the anti-aliased edge. Ink can keep its own color or be recolored.
 */
export function extractInk(input: Pixels, options: { threshold: number; smooth: number; color: Rgb | null }): Pixels {
  const { width, height } = input, data = new Uint8ClampedArray(input.data);
  const edge = Math.max(1, options.smooth);
  for (let i = 0; i < data.length; i += 4) {
    const y = luma(data[i], data[i + 1], data[i + 2]);
    const a = y >= options.threshold ? 0 : y <= options.threshold - edge ? 1 : (options.threshold - y) / edge;
    data[i + 3] = data[i + 3] * a;
    if (options.color) { data[i] = options.color[0]; data[i + 1] = options.color[1]; data[i + 2] = options.color[2]; }
  }
  return { data, width, height };
}

/** The smallest box holding every pixel more opaque than `minAlpha`, or null if the image is empty. */
export function contentBounds(pixels: Pixels, minAlpha = 8): Box | null {
  const { width, height, data } = pixels;
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (data[(y * width + x) * 4 + 3] <= minAlpha) continue;
    if (x < left) left = x; if (x > right) right = x; if (y < top) top = y; if (y > bottom) bottom = y;
  }
  return right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** A box grown by `padding` on every side, kept inside the image. */
export function padBox(box: Box, padding: number, size: { width: number; height: number }): Box {
  const x = Math.max(0, box.x - padding), y = Math.max(0, box.y - padding);
  return { x, y, width: Math.min(size.width, box.x + box.width + padding) - x, height: Math.min(size.height, box.y + box.height + padding) - y };
}

export function cropPixels(pixels: Pixels, box: Box): Pixels {
  const data = new Uint8ClampedArray(box.width * box.height * 4);
  for (let y = 0; y < box.height; y++) {
    const from = ((box.y + y) * pixels.width + box.x) * 4;
    data.set(pixels.data.subarray(from, from + box.width * 4), y * box.width * 4);
  }
  return { data, width: box.width, height: box.height };
}
