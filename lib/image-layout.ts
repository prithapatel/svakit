export type Size = { width: number; height: number };
export type Box = Size & { x: number; y: number };
export type Placed = { box: Box; source: Box };

const full = (size: Size): Box => ({ x: 0, y: 0, width: size.width, height: size.height });

/**
 * Images in one row or one column. With `match`, every image is scaled to the same height
 * (row) or width (column): the largest one, so nothing is shrunk.
 */
export function stackLayout(sizes: Size[], options: { direction: "horizontal" | "vertical"; gap: number; padding: number; align: "start" | "center" | "end"; match: boolean }) {
  const horizontal = options.direction === "horizontal";
  const cross = (size: Size) => horizontal ? size.height : size.width;
  const target = Math.max(1, ...sizes.map(cross));
  const scaled = sizes.map((size) => {
    const factor = options.match ? target / cross(size) : 1;
    return { width: Math.max(1, Math.round(size.width * factor)), height: Math.max(1, Math.round(size.height * factor)) };
  });
  const depth = Math.max(0, ...scaled.map(cross));
  let along = options.padding;
  const items: Placed[] = scaled.map((size, index) => {
    const free = depth - cross(size);
    const offset = options.padding + (options.align === "start" ? 0 : options.align === "center" ? Math.round(free / 2) : free);
    const box = horizontal ? { x: along, y: offset, ...size } : { x: offset, y: along, ...size };
    along += (horizontal ? size.width : size.height) + options.gap;
    return { box, source: full(sizes[index]) };
  });
  const length = along - (sizes.length ? options.gap : 0) + options.padding;
  const canvas = horizontal ? { width: length, height: depth + options.padding * 2 } : { width: depth + options.padding * 2, height: length };
  return { canvas, items };
}

/** Fits a source into a cell: "contain" letterboxes the whole image, "cover" crops the center to fill the cell. */
export function fitInto(source: Size, cell: Box, fit: "contain" | "cover"): Placed {
  if (fit === "cover") {
    const scale = Math.max(cell.width / source.width, cell.height / source.height);
    const width = cell.width / scale, height = cell.height / scale;
    return { box: cell, source: { x: (source.width - width) / 2, y: (source.height - height) / 2, width, height } };
  }
  const scale = Math.min(cell.width / source.width, cell.height / source.height);
  const width = Math.round(source.width * scale), height = Math.round(source.height * scale);
  return { box: { x: cell.x + Math.round((cell.width - width) / 2), y: cell.y + Math.round((cell.height - height) / 2), width, height }, source: full(source) };
}

/** Equal cells in a grid, as in a contact sheet or collage. `label` reserves space under each cell for a caption. */
export function gridLayout(sizes: Size[], options: { columns: number; cell: Size; gap: number; padding: number; fit: "contain" | "cover"; label: number; header: number }) {
  const columns = Math.max(1, Math.min(options.columns, sizes.length || 1));
  const rows = Math.max(1, Math.ceil(sizes.length / columns));
  const stepX = options.cell.width + options.gap, stepY = options.cell.height + options.label + options.gap;
  const items = sizes.map((size, index) => {
    const cell = { x: options.padding + (index % columns) * stepX, y: options.padding + options.header + Math.floor(index / columns) * stepY, ...options.cell };
    return { cell, label: { x: cell.x, y: cell.y + cell.height, width: cell.width, height: options.label }, ...fitInto(size, cell, options.fit) };
  });
  return {
    canvas: { width: options.padding * 2 + columns * stepX - options.gap, height: options.padding * 2 + options.header + rows * stepY - options.gap },
    columns, rows, items,
  };
}

/** A column count that makes the grid roughly square. */
export const squareColumns = (count: number) => Math.max(1, Math.ceil(Math.sqrt(count)));

/**
 * Sprites at their own size in a grid: each column is as wide as its widest sprite and each row
 * as tall as its tallest, and sprites sit at the top left of their cell.
 */
export function spriteLayout(sizes: Size[], options: { columns: number; gap: number }) {
  const columns = Math.max(1, Math.min(options.columns, sizes.length || 1));
  const rows = Math.ceil(sizes.length / columns);
  const widths = Array.from({ length: columns }, (_, column) => Math.max(0, ...sizes.filter((_, index) => index % columns === column).map((size) => size.width)));
  const heights = Array.from({ length: rows }, (_, row) => Math.max(0, ...sizes.slice(row * columns, row * columns + columns).map((size) => size.height)));
  const xs = widths.map((_, column) => widths.slice(0, column).reduce((sum, width) => sum + width + options.gap, 0));
  const ys = heights.map((_, row) => heights.slice(0, row).reduce((sum, height) => sum + height + options.gap, 0));
  const items = sizes.map((size, index) => ({ x: xs[index % columns], y: ys[Math.floor(index / columns)], width: size.width, height: size.height }));
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0) + Math.max(0, values.length - 1) * options.gap;
  return { canvas: { width: Math.max(1, sum(widths)), height: Math.max(1, sum(heights)) }, items };
}

/** A CSS-safe class name from a file name, unique within `taken`. */
export function spriteName(fileName: string, taken: Set<string>) {
  const base = fileName.replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "sprite";
  const safe = /^[0-9-]/.test(base) ? "s-" + base : base;
  let name = safe;
  for (let n = 2; taken.has(name); n++) name = safe + "-" + n;
  taken.add(name);
  return name;
}

export function spriteCss(sprites: { name: string; box: Box }[], sheet: string, prefix = "sprite") {
  const lines = [`.${prefix} {`, `  display: inline-block;`, `  background-image: url("${sheet}");`, `  background-repeat: no-repeat;`, `}`];
  for (const { name, box } of sprites)
    lines.push("", `.${prefix}-${name} {`, `  width: ${box.width}px;`, `  height: ${box.height}px;`, `  background-position: ${box.x ? -box.x + "px" : "0"} ${box.y ? -box.y + "px" : "0"};`, `}`);
  return lines.join("\n") + "\n";
}

/** The widely used TexturePacker "JSON (hash)" format, which Phaser, PixiJS, and others read. */
export function spriteJson(sprites: { name: string; box: Box }[], sheet: string, size: Size) {
  const frames: Record<string, unknown> = {};
  for (const { name, box } of sprites)
    frames[name] = { frame: { x: box.x, y: box.y, w: box.width, h: box.height }, rotated: false, trimmed: false, spriteSourceSize: { x: 0, y: 0, w: box.width, h: box.height }, sourceSize: { w: box.width, h: box.height } };
  return JSON.stringify({ frames, meta: { image: sheet, format: "RGBA8888", size: { w: size.width, h: size.height }, scale: "1" } }, null, 2) + "\n";
}

/** Cuts an image into rows × columns tiles. Leftover pixels go to the first tiles so no pixel is lost. */
export function splitGrid(size: Size, rows: number, columns: number): Box[] {
  const cuts = (length: number, parts: number) => {
    const base = Math.floor(length / parts), extra = length % parts, spans: [number, number][] = [];
    for (let index = 0, start = 0; index < parts; index++) { const span = base + (index < extra ? 1 : 0); spans.push([start, span]); start += span; }
    return spans;
  };
  const tiles: Box[] = [];
  for (const [y, height] of cuts(size.height, Math.max(1, Math.min(rows, size.height))))
    for (const [x, width] of cuts(size.width, Math.max(1, Math.min(columns, size.width)))) tiles.push({ x, y, width, height });
  return tiles;
}

/** Tiles of a fixed pixel size; the last row and column may be smaller. */
export function splitBySize(size: Size, tileWidth: number, tileHeight: number): Box[] {
  const tiles: Box[] = [];
  const w = Math.max(1, Math.floor(tileWidth)), h = Math.max(1, Math.floor(tileHeight));
  for (let y = 0; y < size.height; y += h)
    for (let x = 0; x < size.width; x += w) tiles.push({ x, y, width: Math.min(w, size.width - x), height: Math.min(h, size.height - y) });
  return tiles;
}

/** Shrinks a canvas that would exceed `maxPixels` (browsers refuse very large canvases). */
export function limitScale(size: Size, maxPixels = 64_000_000, maxSide = 16_384) {
  return Math.min(1, Math.sqrt(maxPixels / Math.max(1, size.width * size.height)), maxSide / Math.max(1, size.width, size.height));
}

/** Per-pixel comparison of two same-size RGBA buffers. Returns how many pixels differ by more than `tolerance` (0–255). */
export function compareImages(a: Uint8ClampedArray, b: Uint8ClampedArray, width: number, height: number, tolerance: number, highlight: [number, number, number]) {
  const out = new Uint8ClampedArray(width * height * 4);
  let changed = 0;
  for (let index = 0; index < width * height; index++) {
    const p = index * 4;
    const delta = Math.max(Math.abs(a[p] - b[p]), Math.abs(a[p + 1] - b[p + 1]), Math.abs(a[p + 2] - b[p + 2]), Math.abs(a[p + 3] - b[p + 3]));
    if (delta > tolerance) {
      changed++;
      out[p] = highlight[0]; out[p + 1] = highlight[1]; out[p + 2] = highlight[2]; out[p + 3] = 255;
    } else {
      // Unchanged pixels show as a faint grayscale of the first image.
      const gray = (a[p] * 0.299 + a[p + 1] * 0.587 + a[p + 2] * 0.114) * (a[p + 3] / 255);
      out[p] = out[p + 1] = out[p + 2] = 255 - (255 - gray) * 0.3; out[p + 3] = 255;
    }
  }
  return { changed, ratio: width * height ? changed / (width * height) : 0, pixels: out };
}
