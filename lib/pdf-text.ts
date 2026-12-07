import type { PDFDocumentProxy } from "pdfjs-dist";
import { countText } from "./tools.ts";

/** The parts of a pdf.js text item this module needs. */
export type TextItem = { str: string; x: number; y: number; width: number; height: number; hasEOL?: boolean };

/**
 * Rebuilds readable text from positioned text pieces: pieces on the same baseline join into a line,
 * and a gap noticeably larger than the usual line spacing starts a new paragraph.
 */
export function itemsToText(items: readonly TextItem[]) {
  const pieces = items.filter((item) => item.str.length > 0);
  if (!pieces.length) return "";
  type Line = { y: number; height: number; parts: TextItem[] };
  const lines: Line[] = [];
  for (const item of [...pieces].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const tolerance = Math.max(2, Math.min(item.height, 20) * 0.45);
    const line = lines.find((candidate) => Math.abs(candidate.y - item.y) <= tolerance);
    if (line) { line.parts.push(item); line.height = Math.max(line.height, item.height); }
    else lines.push({ y: item.y, height: item.height, parts: [item] });
  }
  lines.sort((a, b) => b.y - a.y);
  const texts = lines.map((line) => {
    const parts = line.parts.sort((a, b) => a.x - b.x);
    let text = "";
    let end: number | null = null;
    for (const part of parts) {
      // Insert a space when there is a visible gap and neither side already has one.
      const gap = end === null ? 0 : part.x - end;
      if (end !== null && gap > Math.max(1, part.height * 0.15) && !text.endsWith(" ") && !part.str.startsWith(" ")) text += " ";
      text += part.str;
      end = part.x + part.width;
    }
    return text.replace(/\s+$/, "");
  });
  const gaps = lines.slice(1).map((line, index) => lines[index].y - line.y).filter((gap) => gap > 0).sort((a, b) => a - b);
  // The lower quartile tracks normal line spacing even when a page has many paragraph or heading gaps.
  const typical = gaps.length ? gaps[Math.floor(gaps.length / 4)] : 0;
  let result = texts[0];
  for (let index = 1; index < texts.length; index++) {
    const gap = lines[index - 1].y - lines[index].y;
    const paragraph = typical > 0 && gap > typical * 1.6;
    result += (paragraph ? "\n\n" : "\n") + texts[index];
  }
  return result;
}

export type PageText = { page: number; text: string; words: number; characters: number };

/** Extracts the text layer of every page in reading order. Returns null if cancelled. */
export async function extractPdfText(pdf: PDFDocumentProxy, onPage?: (index: number) => void, cancelled?: () => boolean): Promise<PageText[] | null> {
  const pages: PageText[] = [];
  for (let index = 0; index < pdf.numPages; index++) {
    if (cancelled?.()) return null;
    onPage?.(index);
    const page = await pdf.getPage(index + 1);
    const content = await page.getTextContent();
    const items: TextItem[] = [];
    for (const item of content.items) {
      if (!("str" in item)) continue;
      items.push({ str: item.str, x: item.transform[4], y: item.transform[5], width: item.width, height: Math.abs(item.height) || Math.abs(item.transform[3]) || 10, hasEOL: item.hasEOL });
    }
    page.cleanup();
    const text = itemsToText(items);
    const counts = countText(text);
    pages.push({ page: index + 1, text, words: counts.words, characters: counts.characters });
  }
  return pages;
}

export function joinPages(pages: readonly PageText[], markBreaks: boolean) {
  return pages.map((page) => markBreaks ? "--- Page " + page.page + " ---\n" + page.text : page.text).join(markBreaks ? "\n\n" : "\n\n").trim() + "\n";
}

/** Reading at about 238 words a minute and speaking at about 130 are common averages. */
export function readingTime(words: number) {
  const format = (minutes: number) => minutes < 1 ? "Under 1 min" : Math.round(minutes) + " min";
  return { reading: format(words / 238), speaking: format(words / 130) };
}
