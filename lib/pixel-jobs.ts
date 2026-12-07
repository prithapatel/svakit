import { applyEffect, defaultParams, hex, mix } from "./image-effects.ts";
import type { EffectId, Look, Params, Pixels } from "./image-effects.ts";
import { applyAdjustments } from "./photo-adjust.ts";
import type { Adjustments } from "./photo-adjust.ts";
import { chromaKey, contentBounds, cropPixels, extractInk, padBox, removeColor } from "./image-cutout.ts";
import type { Rgb } from "./image-cutout.ts";

// Whole-image pipelines shared by a tool's live preview and its full-size export (which runs in lib/work.worker.ts).

/** One effect at a strength. Pixel art is pixelate plus a reduced palette. */
export function effectPipeline(pixels: Pixels, effect: EffectId, params: Params, scale: number, strength: number): Pixels {
  const effected = (effect as string) === "pixelart"
    ? applyEffect(applyEffect(pixels, "pixelate", params, scale), "posterize", params, scale)
    : applyEffect(pixels, effect, params, scale);
  return mix(pixels, effected, strength);
}

export type Develop = { adjust: Adjustments; look: Look | null; lookStrength: number; vignette: number; sharpen: number };

/** Photo editor color and effect steps, in a fixed order. `scale` keeps size-based effects consistent between preview and export. */
export function developPipeline(base: Pixels, edit: Develop, scale: number): Pixels {
  let pixels = applyAdjustments(base, edit.adjust);
  if (edit.look) pixels = mix(pixels, applyEffect(pixels, "look", { ...defaultParams, look: edit.look }, scale), edit.lookStrength);
  if (edit.vignette) pixels = applyEffect(pixels, "vignette", { ...defaultParams, amount: edit.vignette }, scale);
  if (edit.sharpen) pixels = applyEffect(pixels, "sharpen", { ...defaultParams, amount: edit.sharpen }, scale);
  return pixels;
}

export type Cutout = {
  key: string; tolerance: number; softness: number; contiguous: boolean;
  screen: "green" | "blue"; threshold: number; spill: number;
  ink: number; smooth: number; inkColor: "original" | "black" | "blue" | "custom"; customInk: string;
  trim: boolean;
};
export type CutoutMode = "color" | "screen" | "ink";
const inkColors: Record<"black" | "blue", Rgb> = { black: [17, 17, 17], blue: [16, 46, 140] };

/** Background removal (a color, a green or blue screen, or ink off paper), then an optional trim to the content. */
export function cutoutPipeline(pixels: Pixels, s: Cutout, mode: CutoutMode): Pixels {
  let out = mode === "color" ? removeColor(pixels, hex(s.key), { tolerance: s.tolerance, softness: s.softness, contiguous: s.contiguous })
    : mode === "screen" ? chromaKey(pixels, { screen: s.screen, threshold: s.threshold, softness: s.softness, spill: s.spill })
    : extractInk(pixels, { threshold: s.ink, smooth: s.smooth, color: s.inkColor === "original" ? null : s.inkColor === "custom" ? hex(s.customInk) : inkColors[s.inkColor] });
  if (s.trim) {
    const box = contentBounds(out);
    if (box) out = cropPixels(out, padBox(box, Math.round(Math.max(out.width, out.height) * 0.02), out));
  }
  return out;
}
