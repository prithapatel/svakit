export type OutputFormat = "same" | "image/png" | "image/jpeg" | "image/webp" | "image/avif";
export type ResizeMode = "none" | "max" | "percent" | "exact";
export type Fit = "contain" | "cover" | "stretch";
export type Anchor = "center" | "top" | "bottom" | "left" | "right";

export type BatchOptions = {
  format: OutputFormat;
  quality: number; // 1–100
  background: string; // fills transparency for JPEG
  resize: ResizeMode;
  maxSide: number;
  percent: number;
  width: number;
  height: number;
  fit: Fit;
  turns: 0 | 1 | 2 | 3; // quarter turns clockwise
  flipH: boolean;
  flipV: boolean;
  ratio: number | null; // width / height, or null to keep
  anchor: Anchor;
  suffix: string;
  skipLarger: boolean;
};

export const defaultOptions: BatchOptions = {
  format: "same", quality: 85, background: "#ffffff", resize: "none", maxSide: 1920, percent: 50, width: 1200, height: 800, fit: "contain",
  turns: 0, flipH: false, flipV: false, ratio: null, anchor: "center", suffix: "", skipLarger: false,
};

export const extensions: Record<Exclude<OutputFormat, "same">, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/avif": "avif" };

/** The format to write: the chosen one, or for "same" the source type when browsers can encode it (otherwise PNG). */
export function targetType(format: OutputFormat, sourceType: string): Exclude<OutputFormat, "same"> {
  if (format !== "same") return format;
  if (sourceType === "image/jpeg" || sourceType === "image/webp" || sourceType === "image/png") return sourceType;
  return "image/png";
}

export type Plan = {
  /** Size of the image after rotation, before cropping. */
  turned: { width: number; height: number };
  /** Area of the turned image to keep. */
  crop: { x: number; y: number; width: number; height: number };
  /** Final canvas size, and where the cropped image is drawn on it (contain leaves margins). */
  output: { width: number; height: number };
  draw: { x: number; y: number; width: number; height: number };
};

/** Works out rotation, crop, and resize for one image. All values are whole pixels. */
export function planImage(source: { width: number; height: number }, options: BatchOptions): Plan {
  const sideways = options.turns % 2 === 1;
  const turned = sideways ? { width: source.height, height: source.width } : { width: source.width, height: source.height };
  // Crop to the ratio, positioned by the anchor.
  let crop = { x: 0, y: 0, width: turned.width, height: turned.height };
  if (options.ratio) {
    const tall = turned.width / turned.height < options.ratio;
    const width = tall ? turned.width : Math.round(turned.height * options.ratio);
    const height = tall ? Math.round(turned.width / options.ratio) : turned.height;
    const spareX = turned.width - width, spareY = turned.height - height;
    crop = {
      x: options.anchor === "left" ? 0 : options.anchor === "right" ? spareX : Math.round(spareX / 2),
      y: options.anchor === "top" ? 0 : options.anchor === "bottom" ? spareY : Math.round(spareY / 2),
      width: Math.max(1, width), height: Math.max(1, height),
    };
  }
  let output = { width: crop.width, height: crop.height };
  let draw = { x: 0, y: 0, width: crop.width, height: crop.height };
  if (options.resize === "max") {
    const scale = Math.min(1, options.maxSide / Math.max(crop.width, crop.height));
    output = { width: Math.max(1, Math.round(crop.width * scale)), height: Math.max(1, Math.round(crop.height * scale)) };
    draw = { x: 0, y: 0, ...output };
  } else if (options.resize === "percent") {
    const scale = Math.max(0.01, options.percent / 100);
    output = { width: Math.max(1, Math.round(crop.width * scale)), height: Math.max(1, Math.round(crop.height * scale)) };
    draw = { x: 0, y: 0, ...output };
  } else if (options.resize === "exact") {
    output = { width: Math.max(1, Math.round(options.width)), height: Math.max(1, Math.round(options.height)) };
    if (options.fit === "stretch") draw = { x: 0, y: 0, ...output };
    else {
      const scale = options.fit === "contain" ? Math.min(output.width / crop.width, output.height / crop.height) : Math.max(output.width / crop.width, output.height / crop.height);
      const width = Math.round(crop.width * scale), height = Math.round(crop.height * scale);
      draw = { x: Math.round((output.width - width) / 2), y: Math.round((output.height - height) / 2), width, height };
    }
  }
  return { turned, crop, output, draw };
}

/** "photo.png" → "photo-small.webp"; duplicates in a batch get " (2)", " (3)", …. */
export function outputName(name: string, extension: string, suffix: string, taken: Set<string>) {
  const base = (name.replace(/\.[^.]+$/, "") || "image") + suffix.trim();
  let candidate = base + "." + extension;
  for (let copy = 2; taken.has(candidate.toLowerCase()); copy++) candidate = base + " (" + copy + ")." + extension;
  taken.add(candidate.toLowerCase());
  return candidate;
}

export const ratios: [string, number | null][] = [["Original", null], ["1:1", 1], ["4:5", 4 / 5], ["4:3", 4 / 3], ["3:2", 3 / 2], ["16:9", 16 / 9], ["9:16", 9 / 16], ["2:3", 2 / 3], ["21:9", 21 / 9]];
