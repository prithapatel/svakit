/** A rectangle in PDF user space (points, origin at the bottom left, before page rotation). */
export type PdfRect = { x1: number; y1: number; x2: number; y2: number };

/** The parts of a pdf.js text item needed to locate words. */
export type PositionedText = { str: string; transform: number[]; width: number; height: number };

export const normalizeRect = (rect: PdfRect): PdfRect => ({
  x1: Math.min(rect.x1, rect.x2), y1: Math.min(rect.y1, rect.y2), x2: Math.max(rect.x1, rect.x2), y2: Math.max(rect.y1, rect.y2),
});

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Boxes covering each occurrence of `query` in the page's text items. Positions within an item are
 * estimated from character counts, then padded so proportional fonts are still fully covered.
 */
export function matchBoxes(items: readonly PositionedText[], query: string, options: { wholeWord?: boolean; caseSensitive?: boolean } = {}): PdfRect[] {
  const needle = query.trim();
  if (!needle) return [];
  const pattern = new RegExp((options.wholeWord ? "(?<![\\p{L}\\p{N}])" : "") + escapeRegExp(needle) + (options.wholeWord ? "(?![\\p{L}\\p{N}])" : ""), options.caseSensitive ? "gu" : "giu");
  const boxes: PdfRect[] = [];
  for (const item of items) {
    if (!item.str) continue;
    const [a, b, c, d, e, f] = item.transform;
    const size = Math.hypot(c, d) || item.height || 10;
    const characters = Array.from(item.str);
    const total = characters.length;
    for (const match of item.str.matchAll(pattern)) {
      const start = Array.from(item.str.slice(0, match.index)).length;
      const length = Array.from(match[0]).length;
      const pad = size * 0.15;
      // Distances along the baseline and up from it, in text space, then mapped through the item's direction.
      const from = (start / total) * item.width - pad, to = ((start + length) / total) * item.width + pad;
      const below = -size * 0.28, above = size * 1.02;
      const ux = a / (Math.hypot(a, b) || 1), uy = b / (Math.hypot(a, b) || 1);
      const corners = [[from, below], [to, below], [to, above], [from, above]].map(([along, up]) => [e + along * ux - up * uy, f + along * uy + up * ux]);
      boxes.push({ x1: Math.min(...corners.map((p) => p[0])), y1: Math.min(...corners.map((p) => p[1])), x2: Math.max(...corners.map((p) => p[0])), y2: Math.max(...corners.map((p) => p[1])) });
    }
  }
  return boxes;
}

export type RasterPage = { png: Uint8Array; width: number; height: number };

/**
 * Builds the redacted file: pages in `rasterized` become a single image (their text and hidden data are gone);
 * other pages are copied unchanged. Metadata, attachments, bookmarks, and scripts are not carried over.
 */
export async function assembleRedacted(original: Uint8Array, rasterized: ReadonlyMap<number, RasterPage>) {
  const { PDFDocument } = await import("pdf-lib");
  const source = await PDFDocument.load(original, { updateMetadata: false });
  const output = await PDFDocument.create({ updateMetadata: false });
  const keep = source.getPageIndices().filter((index) => !rasterized.has(index));
  const copied = new Map((await output.copyPages(source, keep)).map((page, position) => [keep[position], page]));
  for (const index of source.getPageIndices()) {
    const raster = rasterized.get(index);
    if (!raster) { output.addPage(copied.get(index)!); continue; }
    const image = await output.embedPng(raster.png);
    output.addPage([raster.width, raster.height]).drawImage(image, { x: 0, y: 0, width: raster.width, height: raster.height });
  }
  return output.save();
}
