import * as gifenc from "gifenc";
import { decompressFrames, parseGIF } from "gifuct-js";

// Bundlers load gifenc's ES module; Node loads its CommonJS build, whose exports only appear on `default`.
const { applyPalette, GIFEncoder, quantize } = ("GIFEncoder" in gifenc ? gifenc : (gifenc as unknown as { default: typeof gifenc }).default);

export type RgbaFrame = { data: Uint8ClampedArray; delay: number };

/**
 * Encodes same-size RGBA frames as an animated GIF. Each frame gets its own palette of up to
 * `colors` colors. With `transparent`, pixels under half opacity become fully transparent
 * (GIF has no partial transparency).
 */
export function encodeGif(frames: RgbaFrame[], width: number, height: number, options: { colors: number; repeat: number; transparent: boolean }) {
  const gif = GIFEncoder();
  const format = options.transparent ? "rgba4444" : "rgb565";
  frames.forEach((frame, index) => {
    let data = frame.data;
    if (options.transparent) {
      // gifenc stores the transparent color as black and matches pixels by color, so a transparent
      // white pixel would land on the nearest opaque color. Make every see-through pixel transparent black.
      data = new Uint8ClampedArray(frame.data);
      for (let at = 3; at < data.length; at += 4) if (data[at] < 128) data[at - 3] = data[at - 2] = data[at - 1] = data[at] = 0;
    }
    const palette = quantize(data, options.colors, options.transparent ? { format, oneBitAlpha: true } : { format });
    const pixels = applyPalette(data, palette, format);
    const transparentIndex = options.transparent ? palette.findIndex((color) => color[3] === 0) : -1;
    gif.writeFrame(pixels, width, height, {
      palette, delay: frame.delay, repeat: index === 0 ? options.repeat : undefined,
      // Clear each frame before the next, or opaque pixels would show through later transparent ones.
      ...(options.transparent ? { dispose: 2 } : {}),
      ...(transparentIndex >= 0 ? { transparent: true, transparentIndex } : {}),
    });
  });
  gif.finish();
  return gif.bytes();
}

/** GIF repeat field from a play count: 0 plays means forever. */
export const repeatFor = (plays: number) => plays <= 0 ? 0 : plays === 1 ? -1 : plays - 1;

/**
 * Decodes every frame of a GIF into full-size RGBA images, applying each frame's disposal so
 * the result looks like what a browser shows at that moment.
 */
export function decodeGif(buffer: ArrayBuffer, maxBytes = 400_000_000) {
  const parsed = parseGIF(buffer);
  const { width, height } = parsed.lsd;
  if (!width || !height) throw new Error("This GIF has no image size.");
  // Every decoded frame is a full RGBA copy, so cap the count to keep memory in check.
  const maxFrames = Math.max(1, Math.floor(maxBytes / (width * height * 4)));
  const all = parsed.frames.filter((frame) => "image" in frame);
  const parts = decompressFrames({ ...parsed, frames: all.slice(0, maxFrames) }, true);
  const screen = new Uint8ClampedArray(width * height * 4);
  const frames: RgbaFrame[] = [];
  let restore: Uint8ClampedArray | null = null;
  let previous: (typeof parts)[number] | null = null;
  for (const part of parts) {
    if (previous) {
      if (previous.disposalType === 2) clearRect(screen, width, height, previous.dims);
      else if (previous.disposalType === 3 && restore) screen.set(restore);
    }
    restore = part.disposalType === 3 ? screen.slice() : null;
    const { left, top, width: w, height: h } = part.dims;
    for (let y = 0; y < h; y++) {
      const sy = top + y;
      if (sy < 0 || sy >= height) continue;
      for (let x = 0; x < w; x++) {
        const sx = left + x;
        if (sx < 0 || sx >= width) continue;
        const from = (y * w + x) * 4;
        if (part.patch[from + 3] === 0) continue;
        const to = (sy * width + sx) * 4;
        screen[to] = part.patch[from]; screen[to + 1] = part.patch[from + 1]; screen[to + 2] = part.patch[from + 2]; screen[to + 3] = 255;
      }
    }
    frames.push({ data: screen.slice(), delay: part.delay });
    previous = part;
  }
  if (!frames.length) throw new Error("This GIF has no frames.");
  return { width, height, frames, total: all.length };
}

function clearRect(screen: Uint8ClampedArray, width: number, height: number, dims: { left: number; top: number; width: number; height: number }) {
  for (let y = Math.max(0, dims.top); y < Math.min(height, dims.top + dims.height); y++)
    screen.fill(0, (y * width + Math.max(0, dims.left)) * 4, (y * width + Math.min(width, dims.left + dims.width)) * 4);
}

/** Total play time of one loop, in milliseconds. */
export const gifDuration = (frames: { delay: number }[]) => frames.reduce((sum, frame) => sum + frame.delay, 0);
