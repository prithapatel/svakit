import assert from "node:assert/strict";
import test from "node:test";
import { compareImages, fitInto, gridLayout, limitScale, splitBySize, splitGrid, spriteCss, spriteJson, spriteLayout, spriteName, stackLayout } from "../lib/image-layout.ts";
import { decodeGif, encodeGif, gifDuration, repeatFor } from "../lib/gif.ts";

test("stacking places images in a row or column with gaps and alignment", () => {
  const row = stackLayout([{ width: 100, height: 50 }, { width: 40, height: 80 }], { direction: "horizontal", gap: 10, padding: 5, align: "center", match: false });
  assert.deepEqual(row.canvas, { width: 5 + 100 + 10 + 40 + 5, height: 90 });
  assert.deepEqual(row.items[0].box, { x: 5, y: 5 + 15, width: 100, height: 50 });
  assert.deepEqual(row.items[1].box, { x: 115, y: 5, width: 40, height: 80 });
  const column = stackLayout([{ width: 100, height: 50 }, { width: 50, height: 20 }], { direction: "vertical", gap: 0, padding: 0, align: "end", match: false });
  assert.deepEqual(column.canvas, { width: 100, height: 70 });
  assert.deepEqual(column.items[1].box, { x: 50, y: 50, width: 50, height: 20 });
});

test("matching scales every image to the largest height or width", () => {
  const row = stackLayout([{ width: 100, height: 50 }, { width: 40, height: 100 }], { direction: "horizontal", gap: 0, padding: 0, align: "start", match: true });
  assert.deepEqual(row.items.map(({ box }) => [box.width, box.height]), [[200, 100], [40, 100]]);
  const column = stackLayout([{ width: 1080, height: 1920 }, { width: 540, height: 960 }], { direction: "vertical", gap: 0, padding: 0, align: "start", match: true });
  assert.deepEqual(column.canvas, { width: 1080, height: 3840 });
  assert.deepEqual(column.items[1].source, { x: 0, y: 0, width: 540, height: 960 });
});

test("an empty stack has a padded, zero-length canvas", () => {
  assert.deepEqual(stackLayout([], { direction: "horizontal", gap: 8, padding: 4, align: "start", match: true }).canvas, { width: 8, height: 8 });
});

test("fitting contains or covers a cell", () => {
  const cell = { x: 10, y: 10, width: 100, height: 100 };
  assert.deepEqual(fitInto({ width: 200, height: 100 }, cell, "contain").box, { x: 10, y: 35, width: 100, height: 50 });
  const cover = fitInto({ width: 200, height: 100 }, cell, "cover");
  assert.deepEqual(cover.box, cell);
  assert.deepEqual(cover.source, { x: 50, y: 0, width: 100, height: 100 });
});

test("grid layout reserves label and header space", () => {
  const grid = gridLayout(Array(5).fill({ width: 300, height: 200 }), { columns: 3, cell: { width: 100, height: 100 }, gap: 10, padding: 20, fit: "contain", label: 16, header: 30 });
  assert.equal(grid.rows, 2);
  assert.deepEqual(grid.canvas, { width: 20 * 2 + 3 * 110 - 10, height: 20 * 2 + 30 + 2 * 126 - 10 });
  assert.deepEqual(grid.items[4].cell, { x: 20 + 110, y: 20 + 30 + 126, width: 100, height: 100 });
  assert.deepEqual(grid.items[4].label, { x: 130, y: 276, width: 100, height: 16 });
  // Fewer images than columns: the grid shrinks to fit them.
  assert.equal(gridLayout([{ width: 1, height: 1 }], { columns: 4, cell: { width: 10, height: 10 }, gap: 0, padding: 0, fit: "cover", label: 0, header: 0 }).canvas.width, 10);
});

test("sprite layout keeps each sprite's size in column and row tracks", () => {
  const sheet = spriteLayout([{ width: 32, height: 32 }, { width: 16, height: 48 }, { width: 64, height: 8 }], { columns: 2, gap: 2 });
  assert.deepEqual(sheet.items, [{ x: 0, y: 0, width: 32, height: 32 }, { x: 66, y: 0, width: 16, height: 48 }, { x: 0, y: 50, width: 64, height: 8 }]);
  assert.deepEqual(sheet.canvas, { width: 64 + 2 + 16, height: 48 + 2 + 8 });
});

test("sprite names are CSS-safe and unique; CSS and JSON describe every sprite", () => {
  const taken = new Set<string>();
  assert.deepEqual(["Play Button.png", "play-button.svg", "1up.png", "???.gif"].map((name) => spriteName(name, taken)), ["play-button", "play-button-2", "s-1up", "sprite"]);
  const sprites = [{ name: "a", box: { x: 0, y: 0, width: 10, height: 12 } }, { name: "b", box: { x: 12, y: 4, width: 8, height: 8 } }];
  const css = spriteCss(sprites, "sprites.png");
  assert.match(css, /\.sprite-a \{\n {2}width: 10px;\n {2}height: 12px;\n {2}background-position: 0 0;/);
  assert.match(css, /background-position: -12px -4px;/);
  const json = JSON.parse(spriteJson(sprites, "sprites.png", { width: 20, height: 12 }));
  assert.deepEqual(json.frames.b.frame, { x: 12, y: 4, w: 8, h: 8 });
  assert.deepEqual(json.meta.size, { w: 20, h: 12 });
});

test("splitting covers every pixel exactly once", () => {
  const tiles = splitGrid({ width: 10, height: 7 }, 2, 3);
  assert.equal(tiles.length, 6);
  assert.deepEqual(tiles.slice(0, 3).map((tile) => tile.width), [4, 3, 3]);
  assert.deepEqual([tiles[0].height, tiles[3].height], [4, 3]);
  assert.equal(tiles.reduce((sum, tile) => sum + tile.width * tile.height, 0), 70);
  const bySize = splitBySize({ width: 250, height: 100 }, 100, 100);
  assert.deepEqual(bySize.map((tile) => tile.width), [100, 100, 50]);
  // More tiles than pixels collapses to one pixel per tile.
  assert.equal(splitGrid({ width: 2, height: 2 }, 5, 5).length, 4);
});

test("canvas limits shrink oversized output", () => {
  assert.equal(limitScale({ width: 1000, height: 1000 }), 1);
  assert.ok(Math.abs(limitScale({ width: 40_000, height: 2000 }) - 16_384 / 40_000) < 1e-9);
  assert.ok(limitScale({ width: 10_000, height: 10_000 }) * 10_000 <= 8000);
});

test("image comparison counts differing pixels above the tolerance", () => {
  const a = new Uint8ClampedArray([0, 0, 0, 255, 100, 100, 100, 255, 255, 255, 255, 255]);
  const b = new Uint8ClampedArray([0, 0, 0, 255, 104, 100, 100, 255, 0, 255, 255, 255]);
  const strict = compareImages(a, b, 3, 1, 0, [255, 0, 0]);
  assert.equal(strict.changed, 2);
  assert.deepEqual([...strict.pixels.slice(8, 12)], [255, 0, 0, 255]);
  const tolerant = compareImages(a, b, 3, 1, 10, [255, 0, 0]);
  assert.equal(tolerant.changed, 1);
  assert.ok(Math.abs(tolerant.ratio - 1 / 3) < 1e-9);
});

const solid = (width: number, height: number, rgba: number[]) => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < width * height; index++) data.set(rgba, index * 4);
  return data;
};

test("GIFs round-trip through the encoder and decoder with delays and loop count", () => {
  const frames = [{ data: solid(4, 3, [255, 0, 0, 255]), delay: 100 }, { data: solid(4, 3, [0, 0, 255, 255]), delay: 250 }];
  const bytes = encodeGif(frames, 4, 3, { colors: 256, repeat: repeatFor(0), transparent: false });
  assert.equal(String.fromCharCode(...bytes.slice(0, 6)), "GIF89a");
  assert.ok(Buffer.from(bytes).includes(Buffer.from("NETSCAPE2.0")));
  const decoded = decodeGif(bytes.slice().buffer);
  assert.deepEqual([decoded.width, decoded.height, decoded.frames.length], [4, 3, 2]);
  assert.deepEqual(decoded.frames.map((frame) => frame.delay), [100, 250]);
  assert.equal(gifDuration(decoded.frames), 350);
  const pixel = (frame: number) => [...decoded.frames[frame].data.slice(0, 4)];
  assert.ok(pixel(0)[0] > 240 && pixel(0)[2] < 10);
  assert.ok(pixel(1)[2] > 240 && pixel(1)[0] < 10);
});

test("transparent GIF frames keep transparent pixels and clear between frames", () => {
  const first = solid(2, 1, [0, 255, 0, 255]);
  // Transparent white, as decoders and some canvases produce, must stay transparent.
  const second = new Uint8ClampedArray([255, 255, 255, 0, 255, 255, 0, 255]);
  const bytes = encodeGif([{ data: first, delay: 50 }, { data: second, delay: 50 }], 2, 1, { colors: 64, repeat: repeatFor(1), transparent: true });
  const decoded = decodeGif(bytes.slice().buffer);
  assert.equal(decoded.frames[1].data[3], 0, "the first pixel of frame 2 is transparent, not the green of frame 1");
  assert.equal(decoded.frames[1].data[7], 255);
  // A memory cap keeps only the frames that fit, and reports the total.
  const capped = decodeGif(bytes.slice().buffer, 8);
  assert.deepEqual([capped.frames.length, capped.total], [1, 2]);
  assert.deepEqual([repeatFor(0), repeatFor(1), repeatFor(3)], [0, -1, 2]);
});
