import assert from "node:assert/strict";
import test from "node:test";
import { placements, studioLayout, wrapText } from "../lib/image-compose.ts";

test("studio layout pads, frames, and fits the canvas to an aspect ratio", () => {
  const plain = studioLayout({ width: 1000, height: 500 }, { frame: "none", padding: 10, aspect: null, shape: "rect" });
  assert.deepEqual(plain.canvas, { width: 1200, height: 700 });
  assert.deepEqual(plain.content, { x: 100, y: 100, width: 1000, height: 500 });
  const mac = studioLayout({ width: 1000, height: 500 }, { frame: "macos", padding: 0, aspect: null, shape: "rect" });
  assert.equal(mac.content.y - mac.frame.y, 45, "a title bar sits above the screenshot");
  assert.equal(mac.canvas.height, 545);
  const wide = studioLayout({ width: 400, height: 400 }, { frame: "none", padding: 0, aspect: 16 / 9, shape: "rect" });
  assert.deepEqual([wide.canvas.width, wide.canvas.height, wide.content.x], [711, 400, 156]);
  const circle = studioLayout({ width: 300, height: 200 }, { frame: "none", padding: 0, aspect: null, shape: "circle" });
  assert.deepEqual([circle.canvas, circle.source], [{ width: 200, height: 200 }, { x: 50, y: 0, width: 200, height: 200 }]);
  const laptop = studioLayout({ width: 1000, height: 600 }, { frame: "laptop", padding: 0, aspect: null, shape: "rect" });
  assert.ok(laptop.frame.width > 1000 + 2 * laptop.inset.left, "the laptop base is wider than the screen");
});

test("text wraps to the width, keeps line breaks, and splits huge words", () => {
  const measure = (text: string) => text.length * 10;
  assert.deepEqual(wrapText("one two three four", 90, measure), ["one two", "three", "four"]);
  assert.deepEqual(wrapText("top\nbottom", 1000, measure), ["top", "bottom"]);
  assert.deepEqual(wrapText("abcdefghij", 40, measure), ["abcd", "efgh", "ij"]);
});

test("watermark placements cover corners, center, and tiles", () => {
  const canvas = { width: 1000, height: 800 }, item = { width: 200, height: 40 };
  assert.deepEqual(placements(canvas, item, "bottom-right", 20), [{ x: 780, y: 740 }]);
  assert.deepEqual(placements(canvas, item, "top-left", 20), [{ x: 20, y: 20 }]);
  assert.deepEqual(placements(canvas, item, "center", 20), [{ x: 400, y: 380 }]);
  const tiles = placements(canvas, item, "tile", 20);
  assert.ok(tiles.length > 10, "tiles fill the image");
  assert.ok(tiles.some((spot) => spot.x <= 0) && tiles.some((spot) => spot.x + item.width >= canvas.width), "tiles reach both edges");
});
