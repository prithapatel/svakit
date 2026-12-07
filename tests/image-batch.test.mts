import assert from "node:assert/strict";
import test from "node:test";
import { defaultOptions, outputName, planImage, targetType } from "../lib/image-batch.ts";

const plan = (source: { width: number; height: number }, options: Partial<typeof defaultOptions>) => planImage(source, { ...defaultOptions, ...options });

test("rotation swaps sides; crops follow the ratio and anchor", () => {
  assert.deepEqual(plan({ width: 400, height: 300 }, { turns: 1 }).turned, { width: 300, height: 400 });
  const square = plan({ width: 400, height: 300 }, { ratio: 1 });
  assert.deepEqual(square.crop, { x: 50, y: 0, width: 300, height: 300 });
  assert.deepEqual(plan({ width: 400, height: 300 }, { ratio: 1, anchor: "left" }).crop.x, 0);
  assert.deepEqual(plan({ width: 400, height: 300 }, { ratio: 1, anchor: "right" }).crop.x, 100);
  const wide = plan({ width: 300, height: 400 }, { ratio: 16 / 9, anchor: "top" });
  assert.deepEqual(wide.crop, { x: 0, y: 0, width: 300, height: 169 });
});

test("resizing by max side, percent, and exact size with fit modes", () => {
  assert.deepEqual(plan({ width: 4000, height: 2000 }, { resize: "max", maxSide: 1000 }).output, { width: 1000, height: 500 });
  assert.deepEqual(plan({ width: 400, height: 200 }, { resize: "max", maxSide: 1000 }).output, { width: 400, height: 200 }, "never enlarges");
  assert.deepEqual(plan({ width: 400, height: 200 }, { resize: "percent", percent: 25 }).output, { width: 100, height: 50 });
  const contain = plan({ width: 400, height: 200 }, { resize: "exact", width: 300, height: 300, fit: "contain" });
  assert.deepEqual([contain.output, contain.draw], [{ width: 300, height: 300 }, { x: 0, y: 75, width: 300, height: 150 }]);
  const cover = plan({ width: 400, height: 200 }, { resize: "exact", width: 300, height: 300, fit: "cover" });
  assert.deepEqual(cover.draw, { x: -150, y: 0, width: 600, height: 300 });
  assert.deepEqual(plan({ width: 400, height: 200 }, { resize: "exact", width: 300, height: 300, fit: "stretch" }).draw, { x: 0, y: 0, width: 300, height: 300 });
});

test("output formats and names", () => {
  assert.equal(targetType("same", "image/jpeg"), "image/jpeg");
  assert.equal(targetType("same", "image/gif"), "image/png", "formats browsers can't write fall back to PNG");
  assert.equal(targetType("image/webp", "image/png"), "image/webp");
  const taken = new Set<string>();
  assert.equal(outputName("photo.PNG", "webp", "-small", taken), "photo-small.webp");
  assert.equal(outputName("photo.png", "webp", "-small", taken), "photo-small (2).webp");
  assert.equal(outputName(".hidden", "jpg", "", taken), "image.jpg");
});
