import type { PDFFont, PDFPage } from "pdf-lib";
import { normalizeRotation } from "./pdf-pages.ts";
import type { OrganizedPage } from "./pdf-organize.ts";

/** A point in PDF user space (points, y up), independent of how the page is rotated on screen. */
export type Point = { x: number; y: number };
export type Box = "highlight" | "underline" | "strike" | "rect" | "ellipse" | "whiteout";
type Base = { id: number; color: string; opacity: number };
export type Annotation =
  | Base & { kind: "text"; at: Point; text: string; size: number; rotation: number; /** Per line: a pre-rendered image for lines the standard font can't show. */ images?: ({ png: Uint8Array; width: number } | null)[] }
  | Base & { kind: Box; a: Point; b: Point; width: number; rotation: number }
  | Base & { kind: "line" | "arrow"; a: Point; b: Point; width: number }
  | Base & { kind: "ink"; points: Point[]; width: number }
  | Base & { kind: "image"; a: Point; b: Point; rotation: number; png: Uint8Array };

/** The page area shown on screen: pdf.js `page.view` (crop box corners). */
export type ViewBox = [number, number, number, number];

/**
 * Maps between PDF user space and screen pixels for a page shown at `rotation` (clockwise) and `scale`.
 * Matches pdf.js viewports, and also works for blank pages that have no pdf.js page.
 */
export function pageTransform(view: ViewBox, rotation: number, scale: number) {
  const [x0, y0, x1, y1] = view;
  const turn = normalizeRotation(rotation);
  const turned = turn % 180 !== 0;
  const width = (turned ? y1 - y0 : x1 - x0) * scale, height = (turned ? x1 - x0 : y1 - y0) * scale;
  const toView = ({ x, y }: Point) => {
    switch (turn) {
      case 90: return { x: (y - y0) * scale, y: (x - x0) * scale };
      case 180: return { x: (x1 - x) * scale, y: (y - y0) * scale };
      case 270: return { x: (y1 - y) * scale, y: (x1 - x) * scale };
      default: return { x: (x - x0) * scale, y: (y1 - y) * scale };
    }
  };
  const toUser = (vx: number, vy: number): Point => {
    const u = vx / scale, v = vy / scale;
    switch (turn) {
      case 90: return { x: x0 + v, y: y0 + u };
      case 180: return { x: x1 - u, y: y0 + v };
      case 270: return { x: x1 - v, y: y1 - u };
      default: return { x: x0 + u, y: y1 - v };
    }
  };
  return { width, height, rotation: turn, scale, toView, toUser };
}
export type PageTransform = ReturnType<typeof pageTransform>;

const hexToRgb = (hex: string) => {
  const value = /^#?([0-9a-f]{6})$/i.exec(hex)?.[1] ?? "000000";
  return [0, 2, 4].map((offset) => parseInt(value.slice(offset, offset + 2), 16) / 255) as [number, number, number];
};

/** Screen rectangle (scale 1) of two user-space corners. */
export function viewRect(transform: PageTransform, a: Point, b: Point) {
  const p = transform.toView(a), q = transform.toView(b);
  return { left: Math.min(p.x, q.x), top: Math.min(p.y, q.y), width: Math.abs(q.x - p.x), height: Math.abs(q.y - p.y) };
}

export const lineHeight = 1.25;

/** Moves an annotation by a screen offset (pixels at the transform's scale). */
export function moveAnnotation(note: Annotation, transform: PageTransform, dx: number, dy: number): Annotation {
  const shift = (point: Point) => { const view = transform.toView(point); return transform.toUser(view.x + dx, view.y + dy); };
  switch (note.kind) {
    case "text": return { ...note, at: shift(note.at) };
    case "ink": return { ...note, points: note.points.map(shift) };
    default: return { ...note, a: shift(note.a), b: shift(note.b) };
  }
}

/** Draws annotations onto a pdf-lib page. `rotation` of text and images is the on-screen rotation when they were placed. */
async function drawAnnotations(page: PDFPage, notes: readonly Annotation[], font: () => Promise<PDFFont>) {
  const { rgb, degrees, BlendMode, LineCapStyle } = await import("pdf-lib");
  const box = page.getCropBox();
  for (const note of notes) {
    const color = rgb(...hexToRgb(note.color));
    const opacity = note.opacity;
    switch (note.kind) {
      case "text": {
        const t = pageTransform([box.x, box.y, box.x + box.width, box.y + box.height], note.rotation, 1);
        const start = t.toView(note.at);
        for (const [index, line] of note.text.split(/\r?\n/).entries()) {
          if (!line) continue;
          const picture = note.images?.[index];
          if (picture) {
            // Lines in scripts the standard font lacks are placed as images, one line tall.
            const height = note.size * lineHeight;
            const origin = t.toUser(start.x, start.y + height * index + height);
            page.drawImage(await page.doc.embedPng(picture.png), { x: origin.x, y: origin.y, width: picture.width, height, rotate: degrees(note.rotation), opacity });
            continue;
          }
          const origin = t.toUser(start.x, start.y + note.size * (0.8 + lineHeight * index));
          page.drawText(line, { x: origin.x, y: origin.y, size: note.size, font: await font(), color, opacity, rotate: degrees(note.rotation) });
        }
        break;
      }
      case "image": {
        const t = pageTransform([box.x, box.y, box.x + box.width, box.y + box.height], note.rotation, 1);
        const area = viewRect(t, note.a, note.b);
        const origin = t.toUser(area.left, area.top + area.height);
        const image = await page.doc.embedPng(note.png);
        page.drawImage(image, { x: origin.x, y: origin.y, width: area.width, height: area.height, rotate: degrees(note.rotation), opacity });
        break;
      }
      case "highlight": case "rect": case "whiteout": case "ellipse": case "underline": case "strike": {
        const x = Math.min(note.a.x, note.b.x), y = Math.min(note.a.y, note.b.y);
        const width = Math.abs(note.b.x - note.a.x), height = Math.abs(note.b.y - note.a.y);
        if (note.kind === "highlight") page.drawRectangle({ x, y, width, height, color, opacity, blendMode: BlendMode.Multiply });
        else if (note.kind === "whiteout") page.drawRectangle({ x, y, width, height, color: rgb(1, 1, 1) });
        else if (note.kind === "rect") page.drawRectangle({ x, y, width, height, borderColor: color, borderWidth: note.width, borderOpacity: opacity });
        else if (note.kind === "ellipse") page.drawEllipse({ x: x + width / 2, y: y + height / 2, xScale: width / 2, yScale: height / 2, borderColor: color, borderWidth: note.width, borderOpacity: opacity });
        else {
          // Underline and strike-through follow the reader's view of the box: its bottom edge or its middle.
          const t = pageTransform([box.x, box.y, box.x + box.width, box.y + box.height], note.rotation, 1);
          const area = viewRect(t, note.a, note.b);
          const level = note.kind === "underline" ? area.top + area.height - note.width / 2 : area.top + area.height / 2;
          const start = t.toUser(area.left, level), end = t.toUser(area.left + area.width, level);
          page.drawLine({ start, end, thickness: note.width, color, opacity });
        }
        break;
      }
      case "line": case "arrow": {
        page.drawLine({ start: note.a, end: note.b, thickness: note.width, color, opacity, lineCap: LineCapStyle.Round });
        if (note.kind === "arrow") {
          const angle = Math.atan2(note.b.y - note.a.y, note.b.x - note.a.x), length = Math.max(8, note.width * 4);
          for (const side of [-1, 1]) {
            const end = { x: note.b.x - length * Math.cos(angle + side * 0.45), y: note.b.y - length * Math.sin(angle + side * 0.45) };
            page.drawLine({ start: note.b, end, thickness: note.width, color, opacity, lineCap: LineCapStyle.Round });
          }
        }
        break;
      }
      case "ink": {
        if (note.points.length < 2) break;
        // drawSvgPath flips y, so negate it to stay in user space.
        const path = note.points.map((point, index) => (index ? "L" : "M") + point.x.toFixed(2) + " " + (-point.y).toFixed(2)).join(" ");
        page.drawSvgPath(path, { x: 0, y: 0, borderColor: color, borderWidth: note.width, borderOpacity: opacity, borderLineCap: LineCapStyle.Round });
        break;
      }
    }
  }
}

/** Characters the standard Helvetica font can draw (WinAnsi); other text is rendered as an image. */
export const fitsStandardFont = (text: string) => /^[\x20-\x7e\xa0-\xff\n\r–—‘’“”•…€]*$/.test(text);

export type StudioDocument = { bytes: Uint8Array; pages: readonly OrganizedPage[]; notes: Readonly<Record<number, readonly Annotation[]>> };

/** Writes the organized pages with their annotations drawn into the page content. */
export async function buildStudioPdf({ bytes, pages, notes }: StudioDocument) {
  const { PDFDocument, StandardFonts, degrees } = await import("pdf-lib");
  const source = await PDFDocument.load(bytes, { updateMetadata: false });
  const output = await PDFDocument.create();
  let helvetica: PDFFont | undefined;
  const font = async () => (helvetica ??= await output.embedFont(StandardFonts.Helvetica));
  let lastSize = source.getPageCount() ? source.getPage(0).getSize() : { width: 595.28, height: 841.89 };
  for (const page of pages) {
    let target: PDFPage;
    if (page.source === null) {
      target = output.addPage([lastSize.width, lastSize.height]);
      target.setRotation(degrees(page.rotation));
    } else {
      const [copy] = await output.copyPages(source, [page.source]);
      const original = source.getPage(page.source);
      lastSize = original.getSize();
      copy.setRotation(degrees(normalizeRotation(original.getRotation().angle + page.rotation)));
      target = output.addPage(copy);
    }
    const list = notes[page.id];
    if (list?.length) await drawAnnotations(target, list, font);
  }
  return output.save({ addDefaultPage: false });
}

/** Appends a PDF's pages, or an image as a new page sized to it, to the studio's working document. */
export async function appendToDocument(current: Uint8Array | null, file: { bytes: Uint8Array; type: "pdf" | "png" | "jpg" }) {
  const { PDFDocument } = await import("pdf-lib");
  const doc = current ? await PDFDocument.load(current, { updateMetadata: false }) : await PDFDocument.create();
  const before = doc.getPageCount();
  if (file.type === "pdf") {
    const other = await PDFDocument.load(file.bytes, { updateMetadata: false });
    for (const page of await doc.copyPages(other, other.getPageIndices())) doc.addPage(page);
  } else {
    const image = file.type === "png" ? await doc.embedPng(file.bytes) : await doc.embedJpg(file.bytes);
    // Fit the image on an A4-sized page, keeping its shape.
    const scale = Math.min(595.28 / image.width, 841.89 / image.height, 1);
    const width = Math.max(72, image.width * scale), height = Math.max(72, image.height * scale);
    doc.addPage([width, height]).drawImage(image, { x: 0, y: 0, width, height });
  }
  return { bytes: await doc.save({ addDefaultPage: false }), added: doc.getPageCount() - before, first: before };
}
