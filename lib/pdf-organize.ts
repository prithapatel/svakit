import { normalizeRotation } from "./pdf-pages.ts";

/** One page in the organized output: a page of the source PDF, or an inserted blank page. */
export type OrganizedPage = { id: number; source: number | null; rotation: number };

let counter = 0;
const nextId = () => ++counter;

export const fromSource = (count: number): OrganizedPage[] =>
  Array.from({ length: count }, (_, index) => ({ id: nextId(), source: index, rotation: 0 }));

const chosen = (pages: OrganizedPage[], selected: ReadonlySet<number>) => pages.filter((page) => selected.has(page.id));

export function rotatePages(pages: OrganizedPage[], selected: ReadonlySet<number>, angle: number) {
  return pages.map((page) => selected.has(page.id) ? { ...page, rotation: normalizeRotation(page.rotation + angle) } : page);
}

/** Inserts a copy right after each selected page. Returns the new pages and the ids of the copies. */
export function duplicatePages(pages: OrganizedPage[], selected: ReadonlySet<number>) {
  const copies: number[] = [];
  const result = pages.flatMap((page) => {
    if (!selected.has(page.id)) return [page];
    const copy = { ...page, id: nextId() };
    copies.push(copy.id);
    return [page, copy];
  });
  return { pages: result, copies };
}

export const deletePages = (pages: OrganizedPage[], selected: ReadonlySet<number>) => pages.filter((page) => !selected.has(page.id));

export function movePages(pages: OrganizedPage[], selected: ReadonlySet<number>, to: "start" | "end") {
  const moving = chosen(pages, selected);
  const rest = pages.filter((page) => !selected.has(page.id));
  return to === "start" ? [...moving, ...rest] : [...rest, ...moving];
}

/** Reverses the selected pages among their own positions, or the whole document when nothing is selected. */
export function reversePages(pages: OrganizedPage[], selected: ReadonlySet<number>) {
  if (!selected.size) return [...pages].reverse();
  const reversed = chosen(pages, selected).reverse();
  let next = 0;
  return pages.map((page) => selected.has(page.id) ? reversed[next++] : page);
}

/** Inserts a blank page after the last selected page, or at the end. */
export function insertBlank(pages: OrganizedPage[], selected: ReadonlySet<number>) {
  const blank: OrganizedPage = { id: nextId(), source: null, rotation: 0 };
  const last = pages.reduce((found, page, index) => selected.has(page.id) ? index : found, -1);
  const position = last === -1 ? pages.length : last + 1;
  return { pages: [...pages.slice(0, position), blank, ...pages.slice(position)], blank: blank.id };
}

export function moveTo(pages: OrganizedPage[], id: number, target: number) {
  const from = pages.findIndex((page) => page.id === id);
  if (from === -1 || target < 0 || target >= pages.length || from === target) return pages;
  const result = [...pages];
  const [page] = result.splice(from, 1);
  result.splice(target, 0, page);
  return result;
}

/** Pages between the last clicked page and this one, for Shift-click selection. */
export function rangeBetween(pages: OrganizedPage[], anchor: number, id: number) {
  const a = pages.findIndex((page) => page.id === anchor);
  const b = pages.findIndex((page) => page.id === id);
  if (a === -1 || b === -1) return [id];
  return pages.slice(Math.min(a, b), Math.max(a, b) + 1).map((page) => page.id);
}

/** Writes the organized pages. Blank pages take the size of the nearest source page before them (or the first page). */
export async function buildOrganizedPdf(bytes: ArrayBuffer | Uint8Array, pages: readonly OrganizedPage[]) {
  const { PDFDocument, degrees } = await import("pdf-lib");
  const source = await PDFDocument.load(bytes, { updateMetadata: false });
  const output = await PDFDocument.create();
  let lastSize = source.getPageCount() ? source.getPage(0).getSize() : { width: 595.28, height: 841.89 };
  for (const page of pages) {
    if (page.source === null) {
      output.addPage([lastSize.width, lastSize.height]).setRotation(degrees(page.rotation));
      continue;
    }
    // copyPages returns fresh copies each call, so duplicates become independent pages.
    const [copy] = await output.copyPages(source, [page.source]);
    const original = source.getPage(page.source);
    lastSize = original.getSize();
    copy.setRotation(degrees(normalizeRotation(original.getRotation().angle + page.rotation)));
    output.addPage(copy);
  }
  return output.save({ addDefaultPage: false });
}
