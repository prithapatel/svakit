import type { PDFDocument, PDFFont, PDFImage, PDFPage } from "pdf-lib";

export type Position = "top-left" | "top-center" | "top-right" | "bottom-left" | "bottom-center" | "bottom-right";
export type NumberStyle = "arabic" | "roman" | "ROMAN" | "alpha";

export type PageNumberSettings = {
  format: string;
  start: number;
  pages: string;
  position: Position;
  /** Swap left and right on even pages, for documents printed double-sided. */
  mirror: boolean;
  style: NumberStyle;
  size: number;
  margin: number;
  color: string;
};

export type WatermarkSettings = {
  kind: "text" | "image";
  text: string;
  image: { bytes: Uint8Array; type: "png" | "jpg" } | null;
  color: string;
  /** Font size in points for text, or width as a percentage of the page for images. */
  size: number;
  /** 0 to 100. */
  opacity: number;
  angle: number;
  layout: "center" | "tile";
  pages: string;
};

function hexColor(value: string) {
  const match = /^#?([0-9a-f]{6})$/i.exec(value.trim());
  if (!match) return null;
  const number = parseInt(match[1], 16);
  return { red: (number >> 16) / 255, green: ((number >> 8) & 255) / 255, blue: (number & 255) / 255 };
}

function roman(value: number) {
  if (!Number.isInteger(value) || value < 1 || value > 3999) return String(value);
  const numerals: [number, string][] = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
  let rest = value;
  let result = "";
  for (const [amount, symbol] of numerals) while (rest >= amount) { result += symbol; rest -= amount; }
  return result;
}

export function formatNumber(value: number, style: NumberStyle) {
  if (style === "roman") return roman(value);
  if (style === "ROMAN") return roman(value).toUpperCase();
  if (style === "alpha" && value >= 1) {
    let rest = value;
    let result = "";
    while (rest > 0) { rest--; result = String.fromCharCode(65 + (rest % 26)) + result; rest = Math.floor(rest / 26); }
    return result;
  }
  return String(value);
}

export function pageLabel(format: string, value: number, total: number, style: NumberStyle) {
  return format.replaceAll("{n}", formatNumber(value, style)).replaceAll("{total}", formatNumber(total, style));
}

/** "all", "" or comma-separated pages and ranges; "3-" means page 3 to the end. Returns zero-based indexes in document order. */
export function selectedPages(spec: string, count: number): { pages: number[]; error: null } | { pages: null; error: string } {
  const value = spec.trim().toLowerCase();
  if (!value || value === "all") return { pages: Array.from({ length: count }, (_, index) => index), error: null };
  const chosen = new Set<number>();
  for (const part of value.split(",")) {
    const match = /^(\d+)(?:\s*[-–]\s*(\d*))?$/.exec(part.trim());
    if (!match) return { pages: null, error: "Enter “all” or pages like 1–3, 5, or 2– for page 2 onward." };
    const first = Number(match[1]);
    const last = match[2] === undefined ? first : match[2] === "" ? count : Number(match[2]);
    if (first < 1 || last > count || first > count) return { pages: null, error: "Choose pages from 1 to " + count + "." };
    if (last < first) return { pages: null, error: "Enter the earlier page first in each range." };
    for (let page = first; page <= last; page++) chosen.add(page - 1);
  }
  return { pages: [...chosen].sort((a, b) => a - b), error: null };
}

type Frame = { width: number; height: number; rotation: number; toPage: (x: number, y: number) => [number, number] };

/**
 * The page as a reader sees it: upright, origin at the bottom-left of the visible area.
 * Converts those coordinates to page space so stamps stay upright on rotated pages.
 */
export function visualFrame(page: Pick<PDFPage, "getRotation" | "getCropBox">): Frame {
  const rotation = ((page.getRotation().angle % 360) + 360) % 360;
  const box = page.getCropBox();
  const { x, y, width: w, height: h } = box;
  const turned = rotation === 90 || rotation === 270;
  const toPage = (vx: number, vy: number): [number, number] => {
    if (rotation === 90) return [x + w - vy, y + vx];
    if (rotation === 180) return [x + w - vx, y + h - vy];
    if (rotation === 270) return [x + vy, y + h - vx];
    return [x + vx, y + vy];
  };
  return { width: turned ? h : w, height: turned ? w : h, rotation, toPage };
}

const radians = (value: number) => (value * Math.PI) / 180;

/** Visual anchor for drawing an item of size width × height centered at (cx, cy) and turned by angle. */
function centeredAnchor(cx: number, cy: number, width: number, height: number, angle: number) {
  const a = radians(angle);
  return [cx - (width / 2) * Math.cos(a) + (height / 2) * Math.sin(a), cy - (width / 2) * Math.sin(a) - (height / 2) * Math.cos(a)];
}

function checkEncodable(font: PDFFont, text: string) {
  try { font.encodeText(text); } catch {
    throw new Error("The built-in PDF font supports Latin letters, numbers, and common symbols. Remove other characters, or use an image watermark.");
  }
}

export async function stampPageNumbers(doc: PDFDocument, settings: PageNumberSettings, only?: number) {
  const { StandardFonts, rgb, degrees } = await import("pdf-lib");
  const color = hexColor(settings.color);
  if (!color) throw new Error("Enter a color like #333333.");
  const selection = selectedPages(settings.pages, doc.getPageCount());
  if (!selection.pages) throw new Error(selection.error);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const total = settings.start + selection.pages.length - 1;
  checkEncodable(font, pageLabel(settings.format, total, total, settings.style));
  const capHeight = font.heightAtSize(settings.size, { descender: false });
  selection.pages.forEach((index, order) => {
    if (only !== undefined && index !== only) return;
    const page = doc.getPage(index);
    const frame = visualFrame(page);
    const text = pageLabel(settings.format, settings.start + order, total, settings.style);
    const width = font.widthOfTextAtSize(text, settings.size);
    const [vertical, horizontal] = settings.position.split("-") as ["top" | "bottom", "left" | "center" | "right"];
    const side = settings.mirror && index % 2 === 1 && horizontal !== "center" ? (horizontal === "left" ? "right" : "left") : horizontal;
    const vx = side === "left" ? settings.margin : side === "right" ? frame.width - settings.margin - width : (frame.width - width) / 2;
    const vy = vertical === "bottom" ? settings.margin : frame.height - settings.margin - capHeight;
    const [x, y] = frame.toPage(vx, vy);
    page.drawText(text, { x, y, size: settings.size, font, color: rgb(color.red, color.green, color.blue), rotate: degrees(frame.rotation) });
  });
  return selection.pages;
}

export async function stampWatermark(doc: PDFDocument, settings: WatermarkSettings, only?: number) {
  const { StandardFonts, rgb, degrees } = await import("pdf-lib");
  const selection = selectedPages(settings.pages, doc.getPageCount());
  if (!selection.pages) throw new Error(selection.error);
  let draw: (page: PDFPage, frame: Frame, cx: number, cy: number) => void;
  let itemSize: (frame: Frame) => { width: number; height: number };
  const opacity = Math.min(1, Math.max(0, settings.opacity / 100));
  if (settings.kind === "image") {
    if (!settings.image) throw new Error("Choose a PNG or JPEG image for the watermark.");
    let image: PDFImage;
    try {
      image = settings.image.type === "png" ? await doc.embedPng(settings.image.bytes) : await doc.embedJpg(settings.image.bytes);
    } catch { throw new Error("This image could not be used. Try a PNG or JPEG file."); }
    itemSize = (frame) => { const width = (frame.width * settings.size) / 100; return { width, height: (width * image.height) / image.width }; };
    draw = (page, frame, cx, cy) => {
      const { width, height } = itemSize(frame);
      const [ax, ay] = centeredAnchor(cx, cy, width, height, settings.angle);
      const [x, y] = frame.toPage(ax, ay);
      page.drawImage(image, { x, y, width, height, opacity, rotate: degrees(frame.rotation + settings.angle) });
    };
  } else {
    const text = settings.text.trim();
    if (!text) throw new Error("Enter watermark text.");
    const color = hexColor(settings.color);
    if (!color) throw new Error("Enter a color like #d03030.");
    const font = await doc.embedFont(StandardFonts.HelveticaBold);
    checkEncodable(font, text);
    const width = font.widthOfTextAtSize(text, settings.size);
    const height = font.heightAtSize(settings.size, { descender: false });
    itemSize = () => ({ width, height });
    draw = (page, frame, cx, cy) => {
      const [ax, ay] = centeredAnchor(cx, cy, width, height, settings.angle);
      const [x, y] = frame.toPage(ax, ay);
      page.drawText(text, { x, y, size: settings.size, font, opacity, color: rgb(color.red, color.green, color.blue), rotate: degrees(frame.rotation + settings.angle) });
    };
  }
  for (const index of selection.pages) {
    if (only !== undefined && index !== only) continue;
    const page = doc.getPage(index);
    const frame = visualFrame(page);
    if (settings.layout === "center") { draw(page, frame, frame.width / 2, frame.height / 2); continue; }
    // Tile in a staggered grid that covers the page at any angle.
    const { width, height } = itemSize(frame);
    const stepX = Math.max(width * 1.5, 48);
    const stepY = Math.max(height * 4, width * 0.6, 48);
    const reach = Math.hypot(frame.width, frame.height);
    let row = 0;
    for (let cy = frame.height / 2 - reach; cy <= frame.height / 2 + reach; cy += stepY, row++) {
      for (let cx = frame.width / 2 - reach + (row % 2) * (stepX / 2); cx <= frame.width / 2 + reach; cx += stepX) {
        if (cx < -width || cx > frame.width + width || cy < -width || cy > frame.height + width) continue;
        draw(page, frame, cx, cy);
      }
    }
  }
  return selection.pages;
}

export type FontChoice = "sans" | "serif" | "mono";
export type HeaderFooterSettings = {
  /** Text for each position. Empty positions are skipped. */
  slots: Record<Position, string>;
  pages: string;
  start: number;
  /** yyyy-mm-dd, used by {date} and {isodate}. */
  date: string;
  font: FontChoice;
  batesPrefix: string;
  batesDigits: number;
  size: number;
  margin: number;
  color: string;
  fileName: string;
};

export const headerFooterTokens = ["{page}", "{pages}", "{date}", "{isodate}", "{time}", "{file}", "{bates}"] as const;

export function fillTokens(template: string, values: { page: number; pages: number; date: Date; now: Date; file: string; bates: string; locale?: string }) {
  const pad = (value: number) => String(value).padStart(2, "0");
  const replacements: Record<string, string> = {
    "{page}": String(values.page), "{n}": String(values.page),
    "{pages}": String(values.pages), "{total}": String(values.pages),
    "{date}": new Intl.DateTimeFormat(values.locale, { year: "numeric", month: "long", day: "numeric" }).format(values.date),
    "{isodate}": values.date.getFullYear() + "-" + pad(values.date.getMonth() + 1) + "-" + pad(values.date.getDate()),
    "{time}": new Intl.DateTimeFormat(values.locale, { hour: "numeric", minute: "2-digit" }).format(values.now),
    "{file}": values.file, "{bates}": values.bates,
  };
  return template.replace(/\{(page|n|pages|total|date|isodate|time|file|bates)\}/g, (token) => replacements[token] ?? token);
}

function localDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
}

export async function stampHeaderFooter(doc: PDFDocument, settings: HeaderFooterSettings, only?: number, locale?: string, now = new Date()) {
  const { StandardFonts, rgb, degrees } = await import("pdf-lib");
  const color = hexColor(settings.color);
  if (!color) throw new Error("Enter a color like #333333.");
  const date = localDate(settings.date);
  if (!date) throw new Error("Choose a date.");
  const filled = (Object.entries(settings.slots) as [Position, string][]).filter(([, text]) => text.trim());
  if (!filled.length) throw new Error("Type text in at least one position.");
  const selection = selectedPages(settings.pages, doc.getPageCount());
  if (!selection.pages) throw new Error(selection.error);
  const font = await doc.embedFont(settings.font === "serif" ? StandardFonts.TimesRoman : settings.font === "mono" ? StandardFonts.Courier : StandardFonts.Helvetica);
  const total = settings.start + selection.pages.length - 1;
  const digits = Math.max(1, Math.min(12, Math.round(settings.batesDigits)));
  const values = (order: number) => ({
    page: settings.start + order, pages: total, date, now, file: settings.fileName, locale,
    bates: settings.batesPrefix + String(settings.start + order).padStart(digits, "0"),
  });
  for (const [, text] of filled) checkEncodable(font, fillTokens(text, values(selection.pages.length - 1)));
  const capHeight = font.heightAtSize(settings.size, { descender: false });
  selection.pages.forEach((index, order) => {
    if (only !== undefined && index !== only) return;
    const page = doc.getPage(index);
    const frame = visualFrame(page);
    for (const [position, template] of filled) {
      const text = fillTokens(template, values(order));
      const width = font.widthOfTextAtSize(text, settings.size);
      const [vertical, horizontal] = position.split("-") as ["top" | "bottom", "left" | "center" | "right"];
      const vx = horizontal === "left" ? settings.margin : horizontal === "right" ? frame.width - settings.margin - width : (frame.width - width) / 2;
      const vy = vertical === "bottom" ? settings.margin : frame.height - settings.margin - capHeight;
      const [x, y] = frame.toPage(vx, vy);
      page.drawText(text, { x, y, size: settings.size, font, color: rgb(color.red, color.green, color.blue), rotate: degrees(frame.rotation) });
    }
  });
  return selection.pages;
}

/** Applies a stamp to the whole document, or to one page returned as a single-page PDF for previews. */
export async function stampPdf(bytes: ArrayBuffer | Uint8Array, stamp: (doc: PDFDocument, only?: number) => Promise<unknown>, previewPage?: number) {
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  await stamp(doc, previewPage);
  if (previewPage === undefined) return doc.save({ addDefaultPage: false, updateFieldAppearances: false });
  const single = await PDFDocument.create();
  const [page] = await single.copyPages(doc, [previewPage]);
  single.addPage(page);
  return single.save();
}
