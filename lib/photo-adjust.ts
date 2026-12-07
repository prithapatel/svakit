import type { Pixels } from "./image-effects.ts";

export type Adjustments = {
  exposure: number; // −100…100 (±2 stops)
  contrast: number; // −100…100
  highlights: number; // −100…100
  shadows: number; // −100…100
  saturation: number; // −100…100
  vibrance: number; // −100…100
  temperature: number; // −100…100 (cool…warm)
  tint: number; // −100…100 (green…magenta)
};
export const neutral: Adjustments = { exposure: 0, contrast: 0, highlights: 0, shadows: 0, saturation: 0, vibrance: 0, temperature: 0, tint: 0 };
export const isNeutral = (a: Adjustments) => Object.values(a).every((value) => value === 0);

/**
 * Photo adjustments in one pass, in the order a photo editor applies them: white balance, exposure,
 * tone (highlights, shadows, contrast), then color (vibrance, saturation). A lookup table makes
 * the tone curve fast on large photos.
 */
export function applyAdjustments(input: Pixels, a: Adjustments): Pixels {
  const data = new Uint8ClampedArray(input.data);
  if (isNeutral(a)) return { data, width: input.width, height: input.height };
  const gain = 2 ** (a.exposure / 50), k = a.contrast / 100;
  const curve = new Float32Array(256);
  for (let v = 0; v < 256; v++) {
    let t = Math.min(1, (v / 255) * gain);
    // Shadows lift or deepen the dark half; highlights the bright half, with smooth weights.
    const shadowWeight = (1 - t) ** 2, highlightWeight = t ** 2;
    t += (a.shadows / 100) * 0.35 * shadowWeight * t * 2;
    t += (a.highlights / 100) * 0.35 * highlightWeight * (1 - t) * 2;
    t = Math.min(1, Math.max(0, t));
    // S-curve contrast around mid-gray.
    t = k >= 0 ? t + k * (t - 0.5) * (1 - Math.abs(t - 0.5) * 2) * 1.2 : 0.5 + (t - 0.5) * (1 + k * 0.8);
    curve[v] = Math.min(255, Math.max(0, t * 255));
  }
  const warm = a.temperature * 0.3, tint = a.tint * 0.25, saturation = 1 + a.saturation / 100, vibrance = a.vibrance / 100;
  for (let i = 0; i < data.length; i += 4) {
    let r = curve[Math.min(255, Math.max(0, Math.round(data[i] + warm + tint * 0.5)))];
    let g = curve[Math.min(255, Math.max(0, Math.round(data[i + 1] - tint)))];
    let b = curve[Math.min(255, Math.max(0, Math.round(data[i + 2] - warm + tint * 0.5)))];
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    // Vibrance boosts muted colors more than already-saturated ones.
    const max = Math.max(r, g, b), min = Math.min(r, g, b), current = max ? (max - min) / max : 0;
    const s = saturation * (1 + vibrance * (1 - current));
    r = y + (r - y) * s; g = y + (g - y) * s; b = y + (b - y) * s;
    data[i] = r; data[i + 1] = g; data[i + 2] = b;
  }
  return { data, width: input.width, height: input.height };
}

/** A 64-bin luminance histogram, normalized so the tallest bin is 1. */
export function histogram(pixels: Pixels, bins = 64) {
  const counts = new Float32Array(bins), { data } = pixels, step = Math.max(1, Math.floor(data.length / 4 / 200_000)) * 4;
  for (let i = 0; i < data.length; i += step) counts[Math.min(bins - 1, Math.floor(((0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 256) * bins))]++;
  const max = Math.max(...counts) || 1;
  return Array.from(counts, (count) => count / max);
}
