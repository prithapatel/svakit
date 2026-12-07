import { marked } from "marked";

export type SourceFormat = "text" | "markdown" | "html";
export type PrintOptions = {
  format: SourceFormat;
  title: string;
  paper: "A4" | "Letter" | "Legal";
  orientation: "portrait" | "landscape";
  margin: "narrow" | "normal" | "wide";
  font: "sans" | "serif" | "mono";
  size: number;
  pageNumbers: boolean;
};

export const paperSizes = { A4: [210, 297], Letter: [215.9, 279.4], Legal: [215.9, 355.6] } as const;
const marginSizes = { narrow: 12.7, normal: 20, wide: 30 } as const;
const fonts = {
  sans: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans', Arial, sans-serif",
  serif: "Georgia, 'Times New Roman', 'Noto Serif', serif",
  mono: "ui-monospace, 'SF Mono', Consolas, 'Liberation Mono', monospace",
};

export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);

/** Plain text becomes paragraphs split on blank lines, keeping single line breaks and spacing. */
export function textToHtml(text: string) {
  return text.replace(/\r\n?/g, "\n").split(/\n{2,}/).filter((block) => block.trim()).map((block) => "<p class=\"plain\">" + escapeHtml(block) + "</p>").join("\n");
}

function markdownToHtml(markdown: string) {
  return marked.parse(markdown, { async: false, gfm: true }) as string;
}

/**
 * Builds a complete, script-free HTML document that prints with the chosen page setup.
 * On screen it shows as a page-width sheet for previewing.
 */
export function buildPrintDocument(source: string, options: PrintOptions) {
  const [shortSide, longSide] = paperSizes[options.paper];
  const [width, height] = options.orientation === "portrait" ? [shortSide, longSide] : [longSide, shortSide];
  const margin = marginSizes[options.margin];
  const title = options.title.trim();
  const policy = "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data: blob: https: http:; style-src 'unsafe-inline'; font-src data:\">";
  const style = `<style>
@page { size: ${options.paper} ${options.orientation}; margin: ${margin}mm; ${options.pageNumbers ? "@bottom-center { content: counter(page) \" / \" counter(pages); font: 9pt " + fonts.sans + "; color: #666; }" : ""} }
:root { color-scheme: light; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font-family: ${fonts[options.font]}; font-size: ${options.size}pt; line-height: 1.55; color: #111; background: #fff; overflow-wrap: anywhere; }
h1, h2, h3, h4 { line-height: 1.25; margin: 1.2em 0 0.5em; break-after: avoid; }
h1 { font-size: 1.9em; } h2 { font-size: 1.45em; border-bottom: 1px solid #ddd; padding-bottom: 0.2em; } h3 { font-size: 1.2em; }
p, ul, ol, blockquote, pre, table { margin: 0 0 0.85em; }
.plain { white-space: pre-wrap; }
.doc-title { margin-top: 0; }
a { color: #0b57d0; }
img, svg, video { max-width: 100%; height: auto; }
pre, code { font-family: ${fonts.mono}; font-size: 0.88em; }
pre { background: #f5f5f4; padding: 0.75em 1em; border-radius: 6px; white-space: pre-wrap; break-inside: avoid; }
code { background: #f5f5f4; padding: 0.1em 0.3em; border-radius: 4px; } pre code { background: none; padding: 0; }
blockquote { border-left: 3px solid #ccc; padding-left: 1em; color: #444; }
table { border-collapse: collapse; width: 100%; } th, td { border: 1px solid #ccc; padding: 0.35em 0.6em; text-align: left; vertical-align: top; } th { background: #f5f5f4; }
tr, img { break-inside: avoid; }
hr { border: 0; border-top: 1px solid #ccc; margin: 1.5em 0; }
@media print { html { zoom: 1 !important; } }
@media screen {
  html { background: #e7e5e4; }
  body { box-sizing: border-box; width: ${width}mm; min-height: ${height}mm; margin: 16px auto; padding: ${margin}mm; box-shadow: 0 1px 4px rgb(0 0 0 / 0.2); }
}
</style>`;
  const head = policy + "<meta charset=\"utf-8\"><title>" + escapeHtml(title || "Document") + "</title>" + style;
  const heading = title && options.format !== "html" ? "<h1 class=\"doc-title\">" + escapeHtml(title) + "</h1>\n" : "";
  if (options.format === "html") {
    // Keep the author's own styles, after ours, and add the page setup to their document.
    if (/<head[\s>]/i.test(source)) return source.replace(/<head([^>]*)>/i, (tag) => tag + head);
    if (/<html[\s>]/i.test(source)) return source.replace(/<html([^>]*)>/i, (tag) => tag + "<head>" + head + "</head>");
    return "<!doctype html><html><head>" + head + "</head><body>" + source + "</body></html>";
  }
  const body = options.format === "markdown" ? markdownToHtml(source) : textToHtml(source);
  return "<!doctype html><html><head>" + head + "</head><body>" + heading + body + "</body></html>";
}
