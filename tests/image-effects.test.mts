import assert from "node:assert/strict";
import test from "node:test";
import { applyEffect, blur, defaultParams, mix, simulateVision } from "../lib/image-effects.ts";
import type { Pixels } from "../lib/image-effects.ts";

const image = (width: number, height: number, fill: (x: number, y: number) => [number, number, number]): Pixels => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const [r, g, b] = fill(x, y); data.set([r, g, b, 255], (y * width + x) * 4); }
  return { data, width, height };
};
const at = (pixels: Pixels, x: number, y: number) => Array.from(pixels.data.slice((y * pixels.width + x) * 4, (y * pixels.width + x) * 4 + 4));
const p = (overrides = {}) => ({ ...defaultParams, ...overrides });

test("color effects map pixels as expected and keep alpha", () => {
  const red = image(2, 2, () => [255, 0, 0]);
  assert.deepEqual(at(applyEffect(red, "grayscale", p()), 0, 0), [54, 54, 54, 255]);
  assert.deepEqual(at(applyEffect(red, "invert", p()), 0, 0), [0, 255, 255, 255]);
  assert.deepEqual(at(applyEffect(image(1, 1, () => [200, 200, 200]), "threshold", p({ threshold: 128 })), 0, 0), [255, 255, 255, 255]);
  assert.deepEqual(at(applyEffect(image(1, 1, () => [100, 100, 100]), "threshold", p({ threshold: 128 })), 0, 0), [0, 0, 0, 255]);
  assert.deepEqual(at(applyEffect(image(1, 1, () => [100, 180, 30]), "posterize", p({ levels: 2 })), 0, 0), [0, 255, 0, 255]);
  // Duotone maps black to the shadow color and white to the highlight color.
  assert.deepEqual(at(applyEffect(image(1, 1, () => [0, 0, 0]), "duotone", p({ shadow: "#102030", highlight: "#ffffff" })), 0, 0), [16, 32, 48, 255]);
  assert.deepEqual(at(applyEffect(image(1, 1, () => [255, 255, 255]), "duotone", p({ shadow: "#102030", highlight: "#abcdef" })), 0, 0), [171, 205, 239, 255]);
  const hue = at(applyEffect(red, "hue", p({ degrees: 120 })), 0, 0);
  assert.deepEqual(hue, [0, 255, 0, 255], "red rotated 120° becomes green");
  assert.equal(red.data[0], 255, "the input is not modified");
});

test("blur, pixelate, edges, and mixing behave sensibly", () => {
  const half = image(10, 1, (x) => (x < 5 ? [0, 0, 0] : [255, 255, 255]));
  const soft = blur({ ...half, data: new Uint8ClampedArray(half.data) }, 2);
  assert.ok(at(soft, 4, 0)[0] > 0 && at(soft, 5, 0)[0] < 255, "the hard edge becomes a gradient");
  const blocks = applyEffect(image(4, 4, (x, y) => [x * 60, y * 60, 0]), "pixelate", p({ size: 2 }));
  assert.deepEqual(at(blocks, 0, 0), at(blocks, 1, 1));
  assert.notDeepEqual(at(blocks, 0, 0), at(blocks, 2, 0));
  const flat = applyEffect(image(5, 5, () => [90, 90, 90]), "edges", p());
  assert.equal(at(flat, 2, 2)[0], 0, "no edges in a flat image");
  const lined = applyEffect(image(6, 6, (x) => (x < 3 ? [0, 0, 0] : [255, 255, 255])), "edges", p());
  assert.equal(at(lined, 2, 3)[0], 255, "a strong edge is found");
  const original = image(1, 1, () => [0, 0, 0]);
  assert.deepEqual(at(mix(original, image(1, 1, () => [200, 100, 50]), 50), 0, 0), [100, 50, 25, 255]);
});

test("color blindness simulation removes the red–green difference for deuteranopia", () => {
  const pair = image(2, 1, (x) => (x === 0 ? [220, 60, 60] : [90, 140, 60]));
  const before = Math.abs(at(pair, 0, 0)[0] - at(pair, 1, 0)[0]);
  const seen = simulateVision({ ...pair, data: new Uint8ClampedArray(pair.data) }, "deuteranopia");
  const after = Math.abs(at(seen, 0, 0)[0] - at(seen, 1, 0)[0]);
  assert.ok(after < before / 2, "red and green look far more alike: " + before + " → " + after);
  const gray = simulateVision(image(1, 1, () => [10, 200, 30]), "achromatopsia");
  const [r, g, b] = at(gray, 0, 0);
  assert.ok(r === g && g === b);
});
