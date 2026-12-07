import type { PDFDocument, PDFPage } from "pdf-lib";
import { selectedPages } from "./pdf-stamp.ts";
import { paperSizes } from "./pdf-images.ts";

export type Insets = { top: number; right: number; bottom: number; left: number };
export const mm = (value: number) => (value * 72) / 25.4;
export const toMm = (points: number) => (points * 25.4) / 72;

const normalize = (angle: number) => ((angle % 360) + 360) % 360;

/** Converts insets measured on the page as the reader sees it into the page’s own unrotated coordinates. */
export function toPageInsets(insets: Insets, rotation: number): Insets {
  const { top, right, bottom, left } = insets;
  switch (normalize(rotation)) {
    case 90: return { left: top, right: bottom, bottom: left, top: right };
    case 180: return { top: bottom, bottom: top, left: right, right: left };
    case 270: return { right: top, left: bottom, top: left, bottom: right };
    default: return { ...insets };
  }
}

/** Where to draw an embedded page so that, after rotating it like the source page, it fills the box at (x, y). */
export function placeRotated(x: number, y: number, width: number, height: number, rotation: number) {
  switch (normalize(rotation)) {
    case 90: return { x, y: y + width, rotate: -90 };
    case 180: return { x: x + width, y: y + height, rotate: -180 };
    case 270: return { x: x + height, y, rotate: -270 };
    default: return { x, y, rotate: 0 };
  }
}

const visualSize = (page: PDFPage) => {
  const box = page.getCropBox();
  const turned = normalize(page.getRotation().angle) % 180 !== 0;
  return turned ? { width: box.height, height: box.width } : { width: box.width, height: box.height };
};

function pagesOf(doc: PDFDocument, spec: string) {
  const selection = selectedPages(spec, doc.getPageCount());
  if (!selection.pages) throw new Error(selection.error);
  return selection.pages;
}

/** Hides the outer edges of each page by shrinking its visible area (crop box). The hidden content stays in the file. */
export async function cropPages(doc: PDFDocument, insets: Insets, spec: string, only?: number) {
  for (const index of pagesOf(doc, spec)) {
    if (only !== undefined && index !== only) continue;
    const page = doc.getPage(index);
    const box = page.getCropBox();
    const side = toPageInsets(insets, page.getRotation().angle);
    const width = box.width - side.left - side.right;
    const height = box.height - side.top - side.bottom;
    if (width < 18 || height < 18) throw new Error("The crop leaves almost nothing of page " + (index + 1) + ". Use smaller values.");
    page.setCropBox(box.x + side.left, box.y + side.bottom, width, height);
    page.setTrimBox(box.x + side.left, box.y + side.bottom, width, height);
  }
}

type PdfLib = typeof import("pdf-lib");

/** Moves page content and its link areas together: scale around the origin, then shift. */
function transformContent(lib: PdfLib, page: PDFPage, scale: number, dx: number, dy: number) {
  const { PDFName, PDFDict, PDFArray, PDFNumber } = lib;
  page.scaleContent(scale, scale);
  page.translateContent(dx, dy);
  const annotations = page.node.Annots();
  if (!annotations) return;
  for (let index = 0; index < annotations.size(); index++) {
    const annotation = annotations.lookup(index);
    if (!(annotation instanceof PDFDict)) continue;
    const rect = annotation.lookup(PDFName.of("Rect"));
    if (!(rect instanceof PDFArray) || rect.size() !== 4) continue;
    const values = rect.asArray().map((value) => value instanceof PDFNumber ? value.asNumber() : 0);
    annotation.set(PDFName.of("Rect"), page.doc.context.obj([
      values[0] * scale + dx, values[1] * scale + dy, values[2] * scale + dx, values[3] * scale + dy,
    ]));
  }
}

/**
 * Adds white space around the content. "enlarge" grows the page; "shrink" keeps the page size
 * and scales the content down to fit inside the margins.
 */
export async function addMargins(doc: PDFDocument, insets: Insets, mode: "enlarge" | "shrink", spec: string, only?: number) {
  const lib = await import("pdf-lib");
  for (const index of pagesOf(doc, spec)) {
    if (only !== undefined && index !== only) continue;
    const page = doc.getPage(index);
    const side = toPageInsets(insets, page.getRotation().angle);
    const box = page.getCropBox();
    if (mode === "enlarge") {
      const media = page.getMediaBox();
      page.setMediaBox(Math.min(media.x, box.x - side.left), Math.min(media.y, box.y - side.bottom),
        Math.max(media.x + media.width, box.x + box.width + side.right) - Math.min(media.x, box.x - side.left),
        Math.max(media.y + media.height, box.y + box.height + side.top) - Math.min(media.y, box.y - side.bottom));
      page.setCropBox(box.x - side.left, box.y - side.bottom, box.width + side.left + side.right, box.height + side.top + side.bottom);
      continue;
    }
    const innerWidth = box.width - side.left - side.right;
    const innerHeight = box.height - side.top - side.bottom;
    if (innerWidth < 18 || innerHeight < 18) throw new Error("The margins are larger than page " + (index + 1) + ". Use smaller values.");
    const scale = Math.min(innerWidth / box.width, innerHeight / box.height);
    const targetX = box.x + side.left + (innerWidth - box.width * scale) / 2;
    const targetY = box.y + side.bottom + (innerHeight - box.height * scale) / 2;
    transformContent(lib, page, scale, targetX - box.x * scale, targetY - box.y * scale);
  }
}

export type PaperChoice = keyof typeof paperSizes | "A3" | "Tabloid";
const extraPapers: Record<string, [number, number]> = { A3: [841.89, 1190.55], Tabloid: [792, 1224] };
export const paperChoices = ["A4", "Letter", "Legal", "A5", "A3", "Tabloid"] as const;
const paperDimensions = (paper: string): [number, number] => (paperSizes as Record<string, readonly [number, number]>)[paper] as [number, number] ?? extraPapers[paper] ?? [595.28, 841.89];

/** Gives every page the same paper size, scaling its content to fit inside the margin and centering it. */
export async function resizePages(doc: PDFDocument, paper: string, orientation: "auto" | "portrait" | "landscape", margin: number, spec: string, only?: number) {
  const lib = await import("pdf-lib");
  const [short, long] = paperDimensions(paper);
  for (const index of pagesOf(doc, spec)) {
    if (only !== undefined && index !== only) continue;
    const page = doc.getPage(index);
    const visual = visualSize(page);
    const landscape = orientation === "landscape" || (orientation === "auto" && visual.width > visual.height);
    const [targetW, targetH] = landscape ? [long, short] : [short, long];
    const turned = normalize(page.getRotation().angle) % 180 !== 0;
    // Work in the page’s own coordinates: a rotated page stores width and height swapped.
    const [pageW, pageH] = turned ? [targetH, targetW] : [targetW, targetH];
    const box = page.getCropBox();
    const scale = Math.min((pageW - margin * 2) / box.width, (pageH - margin * 2) / box.height);
    if (!(scale > 0)) throw new Error("The margin is too large for this paper size.");
    const dx = (pageW - box.width * scale) / 2 - box.x * scale;
    const dy = (pageH - box.height * scale) / 2 - box.y * scale;
    transformContent(lib, page, scale, dx, dy);
    page.setMediaBox(0, 0, pageW, pageH);
    page.setCropBox(0, 0, pageW, pageH);
    for (const key of ["TrimBox", "BleedBox", "ArtBox"]) page.node.delete(lib.PDFName.of(key));
  }
}

/** Grid for N pages per sheet, as columns × rows on a portrait sheet. */
export const nUpGrids: Record<number, [number, number]> = { 2: [1, 2], 4: [2, 2], 6: [2, 3], 8: [2, 4], 9: [3, 3], 16: [4, 4] };

export type NUpSettings = { perSheet: number; paper: string; orientation: "auto" | "portrait" | "landscape"; margin: number; gap: number; order: "across" | "down"; border: boolean; pages: string };

/** Places several pages on each new sheet. Pages keep their proportions and are centered in their cells. */
export async function buildNUp(bytes: ArrayBuffer | Uint8Array, settings: NUpSettings) {
  const { PDFDocument, rgb, degrees } = await import("pdf-lib");
  const source = await PDFDocument.load(bytes, { updateMetadata: false });
  const indexes = pagesOf(source, settings.pages);
  const output = await PDFDocument.create();
  const [columns0, rows0] = nUpGrids[settings.perSheet] ?? [2, 2];
  const first = visualSize(source.getPage(indexes[0]));
  const [paperShort, paperLong] = settings.paper === "same" ? [Math.min(first.width, first.height), Math.max(first.width, first.height)] : paperDimensions(settings.paper);
  // Auto picks the sheet orientation whose cells best match the pages’ shape.
  const cellRatio = (cols: number, rows: number, w: number, h: number) => (w / cols) / (h / rows);
  const pageRatio = first.width / first.height;
  const portraitScore = Math.abs(Math.log(cellRatio(columns0, rows0, paperShort, paperLong) / pageRatio));
  const landscapeScore = Math.abs(Math.log(cellRatio(rows0, columns0, paperLong, paperShort) / pageRatio));
  const landscape = settings.orientation === "landscape" || (settings.orientation === "auto" && landscapeScore < portraitScore);
  const [sheetW, sheetH] = landscape ? [paperLong, paperShort] : [paperShort, paperLong];
  const [columns, rows] = landscape ? [rows0, columns0] : [columns0, rows0];
  const cellW = (sheetW - settings.margin * 2 - settings.gap * (columns - 1)) / columns;
  const cellH = (sheetH - settings.margin * 2 - settings.gap * (rows - 1)) / rows;
  if (cellW < 20 || cellH < 20) throw new Error("The margin and gap leave no room for pages. Use smaller values.");
  const pages = indexes.map((index) => source.getPage(index));
  const embedded = await output.embedPages(pages, pages.map((page) => {
    const box = page.getCropBox();
    return { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height };
  }));
  const perSheet = columns * rows;
  for (let start = 0; start < pages.length; start += perSheet) {
    const sheet = output.addPage([sheetW, sheetH]);
    for (let slot = 0; slot < perSheet && start + slot < pages.length; slot++) {
      const page = pages[start + slot];
      const column = settings.order === "across" ? slot % columns : Math.floor(slot / rows);
      const row = settings.order === "across" ? Math.floor(slot / columns) : slot % rows;
      const visual = visualSize(page);
      const scale = Math.min(cellW / visual.width, cellH / visual.height);
      const width = visual.width * scale;
      const height = visual.height * scale;
      const x = settings.margin + column * (cellW + settings.gap) + (cellW - width) / 2;
      const y = sheetH - settings.margin - (row + 1) * cellH - row * settings.gap + (cellH - height) / 2;
      const rotation = normalize(page.getRotation().angle);
      const turned = rotation % 180 !== 0;
      const drawn = { width: turned ? height : width, height: turned ? width : height };
      const place = placeRotated(x, y, drawn.width, drawn.height, rotation);
      sheet.drawPage(embedded[start + slot], { x: place.x, y: place.y, width: drawn.width, height: drawn.height, rotate: degrees(place.rotate) });
      if (settings.border) sheet.drawRectangle({ x, y, width, height, borderColor: rgb(0.6, 0.6, 0.6), borderWidth: 0.5 });
    }
  }
  return output.save({ addDefaultPage: false });
}

/**
 * Saddle-stitch order: each printed side holds two pages. Blank slots (null) pad the count to a multiple of 4.
 * Printing the sides double-sided and folding the stack gives pages in reading order.
 */
export function bookletOrder(count: number): [number | null, number | null][] {
  const total = Math.ceil(count / 4) * 4;
  const at = (index: number) => index < count ? index : null;
  const sides: [number | null, number | null][] = [];
  for (let left = total - 1, right = 0; right < left; left -= 2, right += 2) {
    sides.push([at(left), at(right)]);
    sides.push([at(right + 1), at(left - 1)]);
  }
  return sides;
}

export type BookletSettings = { paper: string; margin: number; gutter: number };

export async function buildBooklet(bytes: ArrayBuffer | Uint8Array, settings: BookletSettings) {
  const { PDFDocument, degrees } = await import("pdf-lib");
  const source = await PDFDocument.load(bytes, { updateMetadata: false });
  const pages = source.getPages();
  const output = await PDFDocument.create();
  const first = visualSize(pages[0]);
  // A sheet holds two pages side by side, so it is landscape: twice the page width by the page height.
  const [sheetW, sheetH] = settings.paper === "same" ? [first.width * 2, first.height] : (() => { const [s, l] = paperDimensions(settings.paper); return [l, s]; })();
  const halfW = (sheetW - settings.margin * 2 - settings.gutter) / 2;
  const halfH = sheetH - settings.margin * 2;
  if (halfW < 20 || halfH < 20) throw new Error("The margin and gutter leave no room for pages. Use smaller values.");
  const embedded = await output.embedPages(pages, pages.map((page) => {
    const box = page.getCropBox();
    return { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height };
  }));
  for (const side of bookletOrder(pages.length)) {
    const sheet = output.addPage([sheetW, sheetH]);
    side.forEach((index, half) => {
      if (index === null) return;
      const page = pages[index];
      const visual = visualSize(page);
      const scale = Math.min(halfW / visual.width, halfH / visual.height);
      const width = visual.width * scale;
      const height = visual.height * scale;
      // Pages sit against the fold so the spread reads naturally.
      const x = half === 0 ? settings.margin + halfW - width : settings.margin + halfW + settings.gutter;
      const y = settings.margin + (halfH - height) / 2;
      const rotation = normalize(page.getRotation().angle);
      const turned = rotation % 180 !== 0;
      const drawn = { width: turned ? height : width, height: turned ? width : height };
      const place = placeRotated(x, y, drawn.width, drawn.height, rotation);
      sheet.drawPage(embedded[index], { x: place.x, y: place.y, width: drawn.width, height: drawn.height, rotate: degrees(place.rotate) });
    });
  }
  return output.save({ addDefaultPage: false });
}

/** Front 1, back 1, front 2, back 2… Backs are usually scanned last page first, so they are reversed by default. Extra pages go at the end. */
export function interleaveOrder(fronts: number, backs: number, reverseBacks: boolean): ["front" | "back", number][] {
  const order: ["front" | "back", number][] = [];
  for (let index = 0; index < Math.max(fronts, backs); index++) {
    if (index < fronts) order.push(["front", index]);
    if (index < backs) order.push(["back", reverseBacks ? backs - 1 - index : index]);
  }
  return order;
}

export async function buildInterleaved(frontBytes: ArrayBuffer | Uint8Array, backBytes: ArrayBuffer | Uint8Array | null, reverseBacks: boolean) {
  const { PDFDocument } = await import("pdf-lib");
  const front = await PDFDocument.load(frontBytes, { updateMetadata: false });
  const output = await PDFDocument.create();
  let frontCount = front.getPageCount();
  let back = front;
  let backOffset = 0;
  let backCount: number;
  if (backBytes) {
    back = await PDFDocument.load(backBytes, { updateMetadata: false });
    backCount = back.getPageCount();
  } else {
    // One file: the first half holds the fronts and the second half the backs.
    if (frontCount < 2) throw new Error("A single file needs at least two pages: fronts first, then backs.");
    backCount = Math.floor(frontCount / 2);
    backOffset = frontCount - backCount;
    frontCount = backOffset;
  }
  for (const [side, index] of interleaveOrder(frontCount, backCount, reverseBacks)) {
    const [copy] = side === "front" ? await output.copyPages(front, [index]) : await output.copyPages(back, [backOffset + index]);
    output.addPage(copy);
  }
  return output.save({ addDefaultPage: false });
}
