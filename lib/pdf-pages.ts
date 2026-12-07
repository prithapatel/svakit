import type { PDFDocument } from "pdf-lib";

export type PagePlan = { groups: number[][]; error: null } | { groups: null; error: string };
export type SplitMode = "extract" | "remove" | "ranges" | "each" | "interval";

export function pageIndices(count: number) {
  return Array.from({ length: count }, (_, index) => index);
}

export function parsePageRanges(value: string, pageCount: number): PagePlan {
  if (!value.trim()) return { groups: null, error: "Choose at least one page." };
  const groups: number[][] = [];
  for (const part of value.split(",")) {
    const range = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(part.trim());
    if (!range) return { groups: null, error: "Enter page numbers or ranges separated by commas, such as 1–3, 5." };
    const start = Number(range[1]);
    const end = Number(range[2] ?? range[1]);
    if (start < 1 || start > pageCount || end < 1 || end > pageCount || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
      return { groups: null, error: "Choose page numbers from 1 to " + pageCount + "." };
    }
    if (end < start) return { groups: null, error: "Enter the earlier page first in each range." };
    groups.push(Array.from({ length: end - start + 1 }, (_, index) => start - 1 + index));
  }
  return { groups, error: null };
}

export function splitPages(mode: SplitMode, range: string, interval: string, count: number): PagePlan {
  if (mode === "each") return { groups: pageIndices(count).map((page) => [page]), error: null };
  if (mode === "interval") {
    const size = Number(interval);
    if (!/^\d+$/.test(interval) || !Number.isSafeInteger(size) || size < 1 || size > count) {
      return { groups: null, error: "Enter a group size from 1 to " + count + "." };
    }
    const groups: number[][] = [];
    for (let start = 0; start < count; start += size) {
      groups.push(Array.from({ length: Math.min(size, count - start) }, (_, index) => start + index));
    }
    return { groups, error: null };
  }
  const parsed = parsePageRanges(range, count);
  if (!parsed.groups || mode === "ranges") return parsed;
  const selected = new Set(parsed.groups.flat());
  if (mode === "extract") return { groups: [[...selected]], error: null };
  const remaining = pageIndices(count).filter((page) => !selected.has(page));
  if (!remaining.length) return { groups: null, error: "Leave at least one page in the PDF." };
  return { groups: [remaining], error: null };
}

export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const reordered = [...items];
  if (from === to || from < 0 || from >= items.length || to < 0 || to >= items.length) return reordered;
  const [item] = reordered.splice(from, 1);
  reordered.splice(to, 0, item);
  return reordered;
}

export async function openPdf(bytes: ArrayBuffer) {
  const { PDFDocument, EncryptedPDFError } = await import("pdf-lib");
  let document: PDFDocument;
  try {
    document = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (cause) {
    if (cause instanceof EncryptedPDFError) throw new Error("This PDF is protected. Open an unlocked copy.");
    throw new Error("This file could not be opened as a PDF. Try another copy.");
  }
  if (!document.getPageCount()) throw new Error("This PDF has no pages.");
  return document;
}

export async function assemblePdf(parts: readonly { document: PDFDocument; pages: number[] }[]) {
  const { PDFDocument } = await import("pdf-lib");
  const output = await PDFDocument.create();
  for (const part of parts) {
    const pages = await output.copyPages(part.document, part.pages);
    for (const page of pages) output.addPage(page);
  }
  return output.save({ addDefaultPage: false });
}

export function normalizeRotation(angle: number) {
  return ((angle % 360) + 360) % 360;
}

export async function rotatePdf(bytes: ArrayBuffer, rotations: ReadonlyMap<number, number>) {
  const { degrees } = await import("pdf-lib");
  const document = await openPdf(bytes);
  for (const [index, angle] of rotations) {
    const page = document.getPage(index);
    page.setRotation(degrees(normalizeRotation(page.getRotation().angle + angle)));
  }
  return document.save({ addDefaultPage: false, updateFieldAppearances: false });
}

/** Writes zero-based page indexes as a compact one-based range string, e.g. [0,1,2,4] → "1-3, 5". */
export function formatRanges(indexes: readonly number[]) {
  const sorted = [...new Set(indexes)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let start = 0; start < sorted.length;) {
    let end = start;
    while (end + 1 < sorted.length && sorted[end + 1] === sorted[end] + 1) end++;
    parts.push(end > start ? sorted[start] + 1 + "-" + (sorted[end] + 1) : String(sorted[start] + 1));
    start = end + 1;
  }
  return parts.join(", ");
}
