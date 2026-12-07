import assert from "node:assert/strict";
import test from "node:test";
import { applyEffect, defaultParams, mix } from "../lib/image-effects.ts";
import { applyAdjustments, neutral } from "../lib/photo-adjust.ts";
import { cutoutPipeline, developPipeline, effectPipeline } from "../lib/pixel-jobs.ts";

// The pipelines run in the export worker and in the live preview; both must give the same pixels.
const colors: Record<string, number[]> = { w: [255, 255, 255, 255], k: [0, 0, 0, 255], r: [220, 30, 30, 255] };
const image = (...rows: string[]) => ({ width: rows[0].length, height: rows.length, data: new Uint8ClampedArray(rows.flatMap((row) => [...row].flatMap((c) => colors[c]))) });
const photo = () => image("wrkw", "rkkr", "wrrw", "kwwk");
const cutout = { key: "#ffffff", tolerance: 12, softness: 0, contiguous: false, screen: "green" as const, threshold: 12, spill: 60, ink: 150, smooth: 0, inkColor: "original" as const, customInk: "#000000", trim: false };

test("an effect at a strength is the effect mixed with the original", () => {
  const params = { ...defaultParams, degrees: 90 };
  assert.deepEqual(effectPipeline(photo(), "hue", params, 1, 40), mix(photo(), applyEffect(photo(), "hue", params, 1), 40));
});

test("pixel art is pixelate, then posterize", () => {
  const params = { ...defaultParams, size: 2, levels: 3 };
  const expected = applyEffect(applyEffect(photo(), "pixelate", params, 1), "posterize", params, 1);
  assert.deepEqual(effectPipeline(photo(), "pixelart" as never, params, 1, 100), mix(photo(), expected, 100));
});

test("developing with no looks or effects only applies the adjustments", () => {
  const adjust = { ...neutral, exposure: 30 };
  assert.deepEqual(developPipeline(photo(), { adjust, look: null, lookStrength: 100, vignette: 0, sharpen: 0 }, 1), applyAdjustments(photo(), adjust));
});

test("a cutout removes the key color, and trimming crops to what is left", () => {
  const out = cutoutPipeline(image("wwww", "wkkw", "wwww"), cutout, "color");
  assert.equal(out.data[3], 0);
  const trimmed = cutoutPipeline(image("wwwwwwww", "wwwkkwww", "wwwwwwww"), { ...cutout, trim: true }, "color");
  assert.ok(trimmed.width < 8 && trimmed.height <= 3, `trimmed to ${trimmed.width}×${trimmed.height}`);
});
