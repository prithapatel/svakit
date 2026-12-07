/** A piece of text with its position (PDF points, y up), size, and weight. */
export type StyledItem = { str: string; x: number; y: number; width: number; size: number; bold: boolean };
export type Block = { type: "h1" | "h2" | "h3" | "p" | "li"; ordered?: boolean; text: string };

const escape = (text: string) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const bullet = /^\s*([•◦▪▫●○■□‣⁃–\-*])\s+/;
const numbered = /^\s*((\d{1,3}|[a-z]|[ivx]{1,4})[.)])\s+/i;

type Line = { y: number; x: number; size: number; bold: boolean; text: string };

function toLines(items: readonly StyledItem[]): Line[] {
  const lines: { y: number; size: number; parts: StyledItem[] }[] = [];
  for (const item of [...items].filter((part) => part.str.length).sort((a, b) => b.y - a.y || a.x - b.x)) {
    const line = lines.find((candidate) => Math.abs(candidate.y - item.y) <= Math.max(2, Math.min(item.size, candidate.size) * 0.45));
    if (line) { line.parts.push(item); line.size = Math.max(line.size, item.size); } else lines.push({ y: item.y, size: item.size, parts: [item] });
  }
  return lines.sort((a, b) => b.y - a.y).map((line) => {
    const parts = line.parts.sort((a, b) => a.x - b.x);
    let text = "", end: number | null = null, boldChars = 0, chars = 0;
    for (const part of parts) {
      if (end !== null && part.x - end > Math.max(1, part.size * 0.15) && !text.endsWith(" ") && !part.str.startsWith(" ")) text += " ";
      text += part.str;
      end = part.x + part.width;
      chars += part.str.length;
      if (part.bold) boldChars += part.str.length;
    }
    return { y: line.y, x: parts[0].x, size: line.size, bold: boldChars > chars / 2, text: text.replace(/\s+/g, " ").trim() };
  }).filter((line) => line.text);
}

/** The most common text size, weighted by characters: the body text size. */
export function bodySize(items: readonly StyledItem[]) {
  const weights = new Map<number, number>();
  for (const item of items) { const key = Math.round(item.size * 2) / 2; weights.set(key, (weights.get(key) ?? 0) + item.str.length); }
  return [...weights].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 12;
}

/**
 * Turns one page's text into headings, paragraphs, and list items. Larger text becomes headings; a gap clearly bigger
 * than normal line spacing, an indent change, or a list marker starts a new block. Hyphenated line breaks are rejoined.
 */
export function pageBlocks(items: readonly StyledItem[], body = bodySize(items)): Block[] {
  const lines = toLines(items);
  const blocks: Block[] = [];
  let previous: Line | null = null;
  for (const line of lines) {
    const ratio = line.size / body;
    const heading = ratio >= 1.6 ? "h1" : ratio >= 1.3 ? "h2" : ratio >= 1.12 || (line.bold && line.text.length < 80 && !/[.,;:]$/.test(line.text)) ? "h3" : null;
    const gap = previous ? previous.y - line.y : 0;
    const last = blocks[blocks.length - 1];
    const marker = bullet.exec(line.text) ?? numbered.exec(line.text);
    if (heading && line.text.length < 160) {
      // Consecutive lines of the same heading style form one heading.
      if (last && last.type === heading && previous && gap < line.size * 1.6 && Math.abs(previous.size - line.size) < 0.5) last.text += " " + line.text;
      else blocks.push({ type: heading, text: line.text });
    } else if (marker) {
      blocks.push({ type: "li", ordered: !bullet.test(line.text), text: line.text.slice(marker[0].length) });
    } else {
      const continues = last && (last.type === "p" || last.type === "li") && previous && gap > 0 && gap < Math.max(previous.size, line.size) * 1.55
        && (last.type === "li" ? line.x > previous.x - 2 : Math.abs(line.x - previous.x) < line.size * 1.5);
      if (continues) last.text = /[A-Za-z]-$/.test(last.text) && /^[a-z]/.test(line.text) ? last.text.slice(0, -1) + line.text : last.text + " " + line.text;
      else blocks.push({ type: "p", text: line.text });
    }
    previous = line;
  }
  return blocks;
}

const linkify = (text: string) => escape(text).replace(/\b(https?:\/\/[^\s<]+[^\s<.,;:!?)\]])/g, '<a href="$1">$1</a>')
  .replace(/\b([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g, '<a href="mailto:$1">$1</a>');

export function blocksToHtml(blocks: readonly Block[]) {
  let html = "", list: "ul" | "ol" | null = null;
  for (const block of blocks) {
    const want = block.type === "li" ? (block.ordered ? "ol" : "ul") : null;
    if (list && want !== list) { html += "</" + list + ">\n"; list = null; }
    if (want && !list) { html += "<" + want + ">\n"; list = want; }
    html += (block.type === "li" ? "  <li>" : "<" + block.type + ">") + linkify(block.text) + (block.type === "li" ? "</li>" : "</" + block.type + ">") + "\n";
  }
  if (list) html += "</" + list + ">\n";
  return html;
}

const documentStyle = "body{max-width:46rem;margin:2rem auto;padding:0 1.25rem;font:16px/1.6 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#111}h1,h2,h3{line-height:1.25}hr{border:0;border-top:1px dashed #ccc;margin:2.5rem 0}a{color:#0b57d0}";

/** A complete, script-free HTML file. Pages are separated by a rule and an anchor (#page-2, …). */
export function semanticDocument(pages: readonly Block[][], title: string) {
  const body = pages.map((blocks, index) => (index ? '<hr id="page-' + (index + 1) + '">\n' : '<div id="page-1"></div>\n') + blocksToHtml(blocks)).join("");
  return "<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>" + escape(title) + "</title>\n<style>" + documentStyle + "</style>\n</head>\n<body>\n" + body + "</body>\n</html>\n";
}

export type LayoutPage = { width: number; height: number; image: string; items: { str: string; left: number; top: number; size: number; width: number; /** Horizontal stretch so the invisible text spans the same width as the visible text. */ scale: number }[] };

/** Each page as its picture with invisible, selectable text on top, so it looks like the PDF and stays searchable. */
export function layoutDocument(pages: readonly LayoutPage[], title: string) {
  const r = (value: number) => Math.round(value * 100) / 100;
  const body = pages.map((page, index) => '<section id="page-' + (index + 1) + '" style="width:' + r(page.width) + "pt;height:" + r(page.height) + "pt;background-image:url(" + page.image + ')">\n' +
    page.items.map((item) => '<span style="left:' + r(item.left) + "pt;top:" + r(item.top) + "pt;font-size:" + r(item.size) + "pt" + (Math.abs(item.scale - 1) > 0.01 ? ";transform:scaleX(" + r(item.scale) + ")" : "") + '">' + escape(item.str) + "</span>").join("\n") + "\n</section>\n").join("");
  return "<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>" + escape(title) + "</title>\n<style>body{margin:0;padding:16px 0;background:#e5e7eb}section{position:relative;margin:0 auto 16px;background-size:100% 100%;box-shadow:0 1px 4px rgb(0 0 0/.25);overflow:hidden}span{position:absolute;color:transparent;white-space:pre;line-height:1;font-family:sans-serif;transform-origin:0 0}span::selection{background:rgb(37 99 235/.35)}@media print{body{padding:0;background:none}section{margin:0;box-shadow:none;break-after:page}}</style>\n</head>\n<body>\n" + body + "</body>\n</html>\n";
}
