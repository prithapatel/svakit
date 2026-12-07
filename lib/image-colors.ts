export type Rgb = [number, number, number];
export type Swatch = { rgb: Rgb; share: number };

export const toHex = ([r, g, b]: Rgb) => "#" + [r, g, b].map((value) => Math.round(value).toString(16).padStart(2, "0")).join("");
export function toHsl([r, g, b]: Rgb): [number, number, number] {
  const red = r / 255, green = g / 255, blue = b / 255, max = Math.max(red, green, blue), min = Math.min(red, green, blue), light = (max + min) / 2;
  if (max === min) return [0, 0, Math.round(light * 100)];
  const delta = max - min, saturation = light > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  const hue = max === red ? (green - blue) / delta + (green < blue ? 6 : 0) : max === green ? (blue - red) / delta + 2 : (red - green) / delta + 4;
  return [Math.round(hue * 60), Math.round(saturation * 100), Math.round(light * 100)];
}
export const formatColor = (rgb: Rgb, format: "hex" | "rgb" | "hsl") => {
  if (format === "hex") return toHex(rgb);
  if (format === "rgb") return `rgb(${rgb.map(Math.round).join(", ")})`;
  const [h, s, l] = toHsl(rgb);
  return `hsl(${h}, ${s}%, ${l}%)`;
};
/** Relative luminance (WCAG), 0 for black to 1 for white. */
function luminance([r, g, b]: Rgb) {
  const channel = (value: number) => { const v = value / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}
export const readableOn = (rgb: Rgb) => luminance(rgb) > 0.18 ? "#000000" : "#ffffff";

/**
 * The main colors of an image by k-means clustering on up to `samples` opaque pixels.
 * Deterministic: the same image always gives the same palette. Sorted by how much of the image each covers.
 */
export function extractPalette(rgba: Uint8ClampedArray, count: number, samples = 20_000): Swatch[] {
  const total = rgba.length / 4, step = Math.max(1, Math.floor(total / samples));
  const points: Rgb[] = [];
  for (let index = 0; index < total; index += step) {
    const at = index * 4;
    if (rgba[at + 3] >= 128) points.push([rgba[at], rgba[at + 1], rgba[at + 2]]);
  }
  if (!points.length) return [];
  const distance = (a: Rgb, b: Rgb) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  // k-means++ seeding with a fixed pseudo-random sequence.
  let seed = 12345;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const centers: Rgb[] = [points[Math.floor(points.length / 2)]];
  const nearest = points.map((point) => distance(point, centers[0]));
  while (centers.length < count) {
    const sum = nearest.reduce((total, value) => total + value, 0);
    if (sum === 0) break; // fewer distinct colors than requested
    let target = random() * sum, pick = 0;
    while ((target -= nearest[pick]) > 0 && pick < points.length - 1) pick++;
    centers.push(points[pick]);
    points.forEach((point, index) => { nearest[index] = Math.min(nearest[index], distance(point, points[pick])); });
  }
  const assignment = new Int32Array(points.length);
  for (let round = 0; round < 12; round++) {
    const sums = centers.map(() => [0, 0, 0, 0]);
    let moved = false;
    points.forEach((point, index) => {
      let best = 0, bestDistance = Infinity;
      centers.forEach((center, at) => { const d = distance(point, center); if (d < bestDistance) { bestDistance = d; best = at; } });
      if (assignment[index] !== best) { assignment[index] = best; moved = true; }
      const sum = sums[best]; sum[0] += point[0]; sum[1] += point[1]; sum[2] += point[2]; sum[3]++;
    });
    sums.forEach((sum, at) => { if (sum[3]) centers[at] = [sum[0] / sum[3], sum[1] / sum[3], sum[2] / sum[3]]; });
    if (!moved && round > 0) break;
  }
  const counts = centers.map(() => 0);
  for (const index of assignment) counts[index]++;
  return centers.map((rgb, at) => ({ rgb: rgb.map(Math.round) as Rgb, share: counts[at] / points.length }))
    .filter((swatch) => swatch.share > 0).sort((a, b) => b.share - a.share);
}

export type PaletteFormat = "css" | "scss" | "tailwind" | "json" | "text";
export function exportPalette(colors: Rgb[], format: PaletteFormat) {
  const hexes = colors.map(toHex);
  switch (format) {
    case "css": return ":root {\n" + hexes.map((hex, index) => `  --color-${index + 1}: ${hex};`).join("\n") + "\n}\n";
    case "scss": return hexes.map((hex, index) => `$color-${index + 1}: ${hex};`).join("\n") + "\n";
    case "tailwind": return "@theme {\n" + hexes.map((hex, index) => `  --color-palette-${(index + 1) * 100}: ${hex};`).join("\n") + "\n}\n";
    case "json": return JSON.stringify(hexes, null, 2) + "\n";
    default: return hexes.join("\n") + "\n";
  }
}

export const asciiRamps = { standard: " .:-=+*#%@", detailed: " .'`^\",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$", blocks: " ░▒▓█", binary: " 01" } as const;

/** Rows for a given column count: terminal characters are about twice as tall as wide. */
export const asciiRows = (width: number, height: number, columns: number, aspect = 0.5) => Math.max(1, Math.round((height / width) * columns * aspect));

/**
 * Turns a grid of brightness values (0 black – 1 white, row by row) into text. Dark areas get the
 * densest characters, as for dark text on a light page; `invert` flips that for light-on-dark.
 */
export function asciiArt(brightness: ArrayLike<number>, columns: number, rows: number, ramp: string, invert: boolean) {
  const chars = [...ramp], last = chars.length - 1, lines: string[] = [];
  for (let row = 0; row < rows; row++) {
    let line = "";
    for (let column = 0; column < columns; column++) {
      const value = Math.min(1, Math.max(0, brightness[row * columns + column]));
      line += chars[Math.round((invert ? value : 1 - value) * last)];
    }
    lines.push(line.replace(/\s+$/, ""));
  }
  return lines.join("\n");
}

/** Brightness (0–1) per pixel of RGBA data, treating transparency as white. */
export function brightnessOf(rgba: Uint8ClampedArray) {
  const out = new Float32Array(rgba.length / 4);
  for (let index = 0; index < out.length; index++) {
    const at = index * 4, alpha = rgba[at + 3] / 255;
    const value = (0.2126 * rgba[at] + 0.7152 * rgba[at + 1] + 0.0722 * rgba[at + 2]) / 255;
    out[index] = value * alpha + (1 - alpha);
  }
  return out;
}

/** The greatest common divisor, for showing aspect ratios like 16:9. */
export function aspectRatio(width: number, height: number) {
  const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a;
  const divisor = gcd(width, height) || 1;
  const exact = `${width / divisor}:${height / divisor}`;
  const common: [string, number][] = [["1:1", 1], ["4:3", 4 / 3], ["3:2", 3 / 2], ["16:9", 16 / 9], ["16:10", 1.6], ["21:9", 21 / 9], ["5:4", 1.25], ["3:4", 0.75], ["2:3", 2 / 3], ["9:16", 9 / 16], ["4:5", 0.8]];
  const near = common.find(([, value]) => Math.abs(width / height - value) / value < 0.01);
  return { exact, near: near && near[0] !== exact ? near[0] : null };
}
