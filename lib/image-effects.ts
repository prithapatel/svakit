/** RGBA pixels, like ImageData, so effects run the same in the browser and in tests. */
export type Pixels = { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number };

export type EffectId =
  | "grayscale" | "sepia" | "invert" | "duotone" | "posterize" | "threshold" | "emboss" | "edges" | "sketch" | "halftone" | "pixelate"
  | "colorize" | "vignette" | "grain" | "gamma" | "sharpen" | "blur" | "solarize" | "brightness" | "hue" | "temperature" | "colorblind" | "look";

export type Params = {
  levels: number; threshold: number; radius: number; size: number; amount: number; gamma: number; degrees: number;
  brightness: number; contrast: number; saturation: number; temperature: number;
  shadow: string; highlight: string; color: string; inverted: boolean; mono: boolean;
  vision: Vision; look: Look;
};
export type Vision = "protanopia" | "deuteranopia" | "tritanopia" | "achromatopsia";
export type Look = "cinematic" | "warm" | "cool" | "vintage" | "noir" | "fade" | "dramatic" | "mono" | "sepia" | "film" | "matte" | "vivid";

export const defaultParams: Params = {
  levels: 4, threshold: 128, radius: 4, size: 10, amount: 50, gamma: 1, degrees: 90, brightness: 0, contrast: 0, saturation: 0, temperature: 30,
  shadow: "#1e1b4b", highlight: "#fde68a", color: "#ea580c", inverted: false, mono: true, vision: "deuteranopia", look: "cinematic",
};

const clamp = (value: number) => (value < 0 ? 0 : value > 255 ? 255 : value);
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
export const hex = (value: string): [number, number, number] => {
  const match = /^#?([0-9a-f]{6})$/i.exec(value)?.[1] ?? "000000";
  return [0, 2, 4].map((offset) => parseInt(match.slice(offset, offset + 2), 16)) as [number, number, number];
};
const copy = (pixels: Pixels): Pixels => ({ data: new Uint8ClampedArray(pixels.data), width: pixels.width, height: pixels.height });

/** Applies a per-pixel color function in place. Alpha is kept. */
function perPixel(pixels: Pixels, fn: (r: number, g: number, b: number) => [number, number, number]) {
  const data = pixels.data;
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = fn(data[i], data[i + 1], data[i + 2]);
    data[i] = r; data[i + 1] = g; data[i + 2] = b;
  }
  return pixels;
}

function matrix(pixels: Pixels, m: number[]) {
  return perPixel(pixels, (r, g, b) => [m[0] * r + m[1] * g + m[2] * b, m[3] * r + m[4] * g + m[5] * b, m[6] * r + m[7] * g + m[8] * b]);
}

/** Separable box blur, repeated three times to approximate a Gaussian. */
export function blur(pixels: Pixels, radius: number): Pixels {
  const r = Math.max(0, Math.round(radius));
  if (!r) return pixels;
  const { width, height } = pixels;
  let source: Uint8ClampedArray = pixels.data, target: Uint8ClampedArray = new Uint8ClampedArray(source.length);
  const pass = (horizontal: boolean) => {
    const lines = horizontal ? height : width, length = horizontal ? width : height;
    for (let line = 0; line < lines; line++) {
      const index = (position: number) => (horizontal ? line * width + position : position * width + line) * 4;
      for (let channel = 0; channel < 4; channel++) {
        let sum = 0;
        for (let k = -r; k <= r; k++) sum += source[index(Math.min(length - 1, Math.max(0, k))) + channel];
        for (let position = 0; position < length; position++) {
          target[index(position) + channel] = sum / (2 * r + 1);
          sum += source[index(Math.min(length - 1, position + r + 1)) + channel] - source[index(Math.max(0, position - r)) + channel];
        }
      }
    }
    [source, target] = [target, source];
  };
  for (let repeat = 0; repeat < 3; repeat++) { pass(true); pass(false); }
  pixels.data.set(source);
  return pixels;
}

function convolve(pixels: Pixels, kernel: number[], bias = 0) {
  const { width, height } = pixels, src = new Uint8ClampedArray(pixels.data), out = pixels.data;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let r = 0, g = 0, b = 0;
    for (let ky = -1; ky <= 1; ky++) for (let kx = -1; kx <= 1; kx++) {
      const i = (Math.min(height - 1, Math.max(0, y + ky)) * width + Math.min(width - 1, Math.max(0, x + kx))) * 4, k = kernel[(ky + 1) * 3 + kx + 1];
      r += src[i] * k; g += src[i + 1] * k; b += src[i + 2] * k;
    }
    const o = (y * width + x) * 4;
    out[o] = r + bias; out[o + 1] = g + bias; out[o + 2] = b + bias;
  }
  return pixels;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}
function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (!s) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const channel = (t: number) => { t = (t + 1) % 1; return 255 * (t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p); };
  return [channel(h + 1 / 3), channel(h), channel(h - 1 / 3)];
}

/** Brightness −100…100, contrast −100…100, saturation −100…100. */
function adjust(pixels: Pixels, brightness: number, contrast: number, saturation = 0) {
  const c = (259 * (contrast * 2.55 + 255)) / (255 * (259 - contrast * 2.55)), b = brightness * 2.55, s = 1 + saturation / 100;
  return perPixel(pixels, (r, g, bl) => {
    const y = luma(r, g, bl);
    r = y + (r - y) * s; g = y + (g - y) * s; bl = y + (bl - y) * s;
    return [c * (r - 128) + 128 + b, c * (g - 128) + 128 + b, c * (bl - 128) + 128 + b];
  });
}

// Color vision deficiency simulation matrices (Machado et al. 2009, full severity) applied in linear light.
const visionMatrices: Record<Exclude<Vision, "achromatopsia">, number[]> = {
  protanopia: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deuteranopia: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritanopia: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};
const toLinear = new Float32Array(256).map((_, v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const toSrgb = (c: number) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.max(0, c) ** (1 / 2.4) - 0.055);

export function simulateVision(pixels: Pixels, vision: Vision) {
  if (vision === "achromatopsia") return perPixel(pixels, (r, g, b) => { const y = luma(r, g, b); return [y, y, y]; });
  const m = visionMatrices[vision];
  return perPixel(pixels, (r, g, b) => {
    const R = toLinear[r], G = toLinear[g], B = toLinear[b];
    return [toSrgb(m[0] * R + m[1] * G + m[2] * B), toSrgb(m[3] * R + m[4] * G + m[5] * B), toSrgb(m[6] * R + m[7] * G + m[8] * B)];
  });
}

/** Deterministic noise so previews and exports match. */
function noise(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

export const looks: Record<Look, string> = {
  cinematic: "Cinematic", warm: "Warm", cool: "Cool", vintage: "Vintage", noir: "Noir", fade: "Fade", dramatic: "Dramatic", mono: "Mono", sepia: "Sepia", film: "Film", matte: "Matte", vivid: "Vivid",
};

function applyLook(pixels: Pixels, look: Look, scale: number) {
  switch (look) {
    case "cinematic": adjust(pixels, -4, 18, -10); return perPixel(pixels, (r, g, b) => { const y = luma(r, g, b) / 255; return [r + (y - 0.5) * 30, g + (y - 0.5) * 6, b - (y - 0.5) * 28]; });
    case "warm": return temperature(pixels, 35);
    case "cool": return temperature(pixels, -35);
    case "vintage": matrix(pixels, [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131].map((v, i) => v * 0.45 + ([0, 4, 8].includes(i) ? 0.55 : 0))); fade(pixels, 30); return vignette(pixels, 45);
    case "noir": perPixel(pixels, (r, g, b) => { const y = luma(r, g, b); return [y, y, y]; }); return adjust(pixels, -6, 35);
    case "fade": return fade(pixels, 45);
    case "dramatic": adjust(pixels, -5, 40, 20); return vignette(pixels, 35);
    case "mono": return perPixel(pixels, (r, g, b) => { const y = luma(r, g, b); return [y, y, y]; });
    case "sepia": return matrix(pixels, [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131]);
    case "film": temperature(pixels, 15); fade(pixels, 20); return grain(pixels, 18, scale);
    case "matte": adjust(pixels, 4, -12, -15); return fade(pixels, 35);
    case "vivid": return adjust(pixels, 3, 12, 40);
  }
}
function fade(pixels: Pixels, amount: number) { const lift = amount * 0.9, keep = 1 - amount / 400; return perPixel(pixels, (r, g, b) => [r * keep + lift, g * keep + lift, b * keep + lift]); }
function temperature(pixels: Pixels, value: number) { return perPixel(pixels, (r, g, b) => [r + value * 0.6, g + value * 0.1, b - value * 0.6]); }
function vignette(pixels: Pixels, amount: number) {
  const { width, height, data } = pixels, cx = width / 2, cy = height / 2, max = Math.hypot(cx, cy);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const d = Math.hypot(x - cx, y - cy) / max, f = 1 - (amount / 100) * Math.max(0, (d - 0.35) / 0.65) ** 1.6, i = (y * width + x) * 4;
    data[i] *= f; data[i + 1] *= f; data[i + 2] *= f;
  }
  return pixels;
}
function grain(pixels: Pixels, amount: number, scale: number) {
  const random = noise(7), step = Math.max(1, Math.round(scale)), { width, height, data } = pixels;
  for (let y = 0; y < height; y += step) for (let x = 0; x < width; x += step) {
    const n = (random() - 0.5) * amount * 2.2;
    for (let dy = 0; dy < step && y + dy < height; dy++) for (let dx = 0; dx < step && x + dx < width; dx++) {
      const i = ((y + dy) * width + x + dx) * 4;
      data[i] = clamp(data[i] + n); data[i + 1] = clamp(data[i + 1] + n); data[i + 2] = clamp(data[i + 2] + n);
    }
  }
  return pixels;
}

/**
 * Applies an effect. `scale` is preview size ÷ full size, so size-based settings (blur radius, pixel blocks, dots)
 * look the same in the preview as in the export.
 */
export function applyEffect(input: Pixels, effect: EffectId, params: Params, scale = 1): Pixels {
  const pixels = copy(input);
  const px = (value: number) => Math.max(1, value * scale);
  switch (effect) {
    case "grayscale": return perPixel(pixels, (r, g, b) => { const y = luma(r, g, b); return [y, y, y]; });
    case "sepia": return matrix(pixels, [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131]);
    case "invert": return perPixel(pixels, (r, g, b) => [255 - r, 255 - g, 255 - b]);
    case "duotone": {
      const a = hex(params.shadow), b = hex(params.highlight);
      return perPixel(pixels, (r, g, bl) => { const t = luma(r, g, bl) / 255; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; });
    }
    case "posterize": { const n = Math.max(2, Math.round(params.levels)) - 1; const q = (v: number) => Math.round((v / 255) * n) * (255 / n); return perPixel(pixels, (r, g, b) => [q(r), q(g), q(b)]); }
    case "threshold": return perPixel(pixels, (r, g, b) => { const v = luma(r, g, b) >= params.threshold ? 255 : 0; return [v, v, v]; });
    case "solarize": return perPixel(pixels, (r, g, b) => [r > params.threshold ? 255 - r : r, g > params.threshold ? 255 - g : g, b > params.threshold ? 255 - b : b]);
    case "emboss": perPixel(pixels, (r, g, b) => { const y = luma(r, g, b); return [y, y, y]; }); return convolve(pixels, [-2, -1, 0, -1, 1, 1, 0, 1, 2], 0);
    case "edges": {
      const gray = perPixel(copy(pixels), (r, g, b) => { const y = luma(r, g, b); return [y, y, y]; });
      const { width, height } = pixels, s = gray.data, out = pixels.data;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const at = (dx: number, dy: number) => s[(Math.min(height - 1, Math.max(0, y + dy)) * width + Math.min(width - 1, Math.max(0, x + dx))) * 4];
        const gx = -at(-1, -1) - 2 * at(-1, 0) - at(-1, 1) + at(1, -1) + 2 * at(1, 0) + at(1, 1);
        const gy = -at(-1, -1) - 2 * at(0, -1) - at(1, -1) + at(-1, 1) + 2 * at(0, 1) + at(1, 1);
        const v = clamp(Math.hypot(gx, gy)), o = (y * width + x) * 4, shown = params.inverted ? 255 - v : v;
        out[o] = out[o + 1] = out[o + 2] = shown;
      }
      return pixels;
    }
    case "sketch": {
      // Pencil sketch: grayscale, then "color dodge" it with a blurred negative.
      perPixel(pixels, (r, g, b) => { const y = luma(r, g, b); return [y, y, y]; });
      const negative = blur(perPixel(copy(pixels), (r) => [255 - r, 255 - r, 255 - r]), px(params.radius));
      const d = pixels.data, n = negative.data;
      for (let i = 0; i < d.length; i += 4) { const v = n[i] >= 255 ? 255 : clamp((d[i] * 255) / (255 - n[i])); d[i] = d[i + 1] = d[i + 2] = v; }
      return pixels;
    }
    case "pixelate": {
      const block = Math.max(1, Math.round(px(params.size))), { width, height, data } = pixels;
      for (let y = 0; y < height; y += block) for (let x = 0; x < width; x += block) {
        let r = 0, g = 0, b = 0, a = 0, count = 0;
        for (let dy = 0; dy < block && y + dy < height; dy++) for (let dx = 0; dx < block && x + dx < width; dx++) { const i = ((y + dy) * width + x + dx) * 4; r += data[i]; g += data[i + 1]; b += data[i + 2]; a += data[i + 3]; count++; }
        for (let dy = 0; dy < block && y + dy < height; dy++) for (let dx = 0; dx < block && x + dx < width; dx++) { const i = ((y + dy) * width + x + dx) * 4; data[i] = r / count; data[i + 1] = g / count; data[i + 2] = b / count; data[i + 3] = a / count; }
      }
      return pixels;
    }
    case "halftone": {
      const cell = Math.max(2, Math.round(px(params.size))), { width, height } = pixels, src = input.data, out = pixels.data;
      const ink = params.mono ? [0, 0, 0] : null;
      for (let i = 0; i < out.length; i += 4) { out[i] = out[i + 1] = out[i + 2] = 255; }
      for (let cy = 0; cy < height; cy += cell) for (let cx = 0; cx < width; cx += cell) {
        let r = 0, g = 0, b = 0, count = 0;
        for (let y = cy; y < Math.min(height, cy + cell); y++) for (let x = cx; x < Math.min(width, cx + cell); x++) { const i = (y * width + x) * 4; r += src[i]; g += src[i + 1]; b += src[i + 2]; count++; }
        r /= count; g /= count; b /= count;
        const radius = (cell / 2) * Math.sqrt(1 - luma(r, g, b) / 255) * 1.15, mx = cx + cell / 2, my = cy + cell / 2;
        for (let y = Math.max(0, Math.floor(my - radius)); y < Math.min(height, Math.ceil(my + radius)); y++) for (let x = Math.max(0, Math.floor(mx - radius)); x < Math.min(width, Math.ceil(mx + radius)); x++) {
          if ((x + 0.5 - mx) ** 2 + (y + 0.5 - my) ** 2 > radius * radius) continue;
          const o = (y * width + x) * 4;
          out[o] = ink ? ink[0] : r; out[o + 1] = ink ? ink[1] : g; out[o + 2] = ink ? ink[2] : b;
        }
      }
      return pixels;
    }
    case "colorize": { const c = hex(params.color); return perPixel(pixels, (r, g, b) => { const t = luma(r, g, b) / 255; return [c[0] * t * 1.2, c[1] * t * 1.2, c[2] * t * 1.2]; }); }
    case "vignette": return vignette(pixels, params.amount);
    case "grain": return grain(pixels, params.amount, scale < 1 ? 1 : scale);
    case "gamma": { const table = new Uint8ClampedArray(256).map((_, v) => 255 * (v / 255) ** (1 / Math.max(0.05, params.gamma))); return perPixel(pixels, (r, g, b) => [table[r], table[g], table[b]]); }
    case "sharpen": { const k = params.amount / 25; return convolve(pixels, [0, -k, 0, -k, 1 + 4 * k, -k, 0, -k, 0]); }
    case "blur": return blur(pixels, px(params.radius));
    case "brightness": return adjust(pixels, params.brightness, params.contrast, params.saturation);
    case "hue": return perPixel(pixels, (r, g, b) => { const [h, s, l] = rgbToHsl(r, g, b); return hslToRgb((h + params.degrees / 360 + 1) % 1, s, l); });
    case "temperature": return temperature(pixels, params.temperature);
    case "colorblind": return simulateVision(pixels, params.vision);
    case "look": return applyLook(pixels, params.look, scale);
  }
}

/** Mixes the effect with the original: 100% is the full effect. */
export function mix(original: Pixels, effected: Pixels, strength: number): Pixels {
  if (strength >= 100) return effected;
  const t = Math.max(0, strength) / 100, a = original.data, b = effected.data;
  for (let i = 0; i < b.length; i++) b[i] = a[i] + (b[i] - a[i]) * t;
  return effected;
}
