import assert from "node:assert/strict";
import test from "node:test";
import { blocksToHtml, bodySize, layoutDocument, pageBlocks, semanticDocument } from "../lib/pdf-html.ts";
import type { StyledItem } from "../lib/pdf-html.ts";
import { buildSlidesDocument, renderElement, withFontFallbacks } from "../lib/pptx-render.ts";

const item = (str: string, y: number, size = 12, x = 72, bold = false): StyledItem => ({ str, x, y, width: str.length * size * 0.5, size, bold });

test("PDF text becomes headings, paragraphs, and lists", () => {
  const items = [
    item("Annual Report", 760, 24, 72, true),
    item("Overview", 720, 16, 72, true),
    item("Our revenue grew strongly this year and we hired", 690), item("many new people across every region.", 676),
    item("A new paragraph starts after a gap.", 640),
    item("• First point", 610), item("• Second point", 596),
    item("1. Step one", 570), item("2. Step two", 556),
    item("Contact ada@example.com or https://example.com/help.", 520),
    item("This line is hyphen-", 490), item("ated across lines.", 476),
  ];
  assert.equal(bodySize(items), 12);
  const blocks = pageBlocks(items);
  assert.deepEqual(blocks.map((block) => block.type), ["h1", "h2", "p", "p", "li", "li", "li", "li", "p", "p"]);
  assert.equal(blocks[2].text, "Our revenue grew strongly this year and we hired many new people across every region.");
  assert.equal(blocks[9].text, "This line is hyphenated across lines.");
  const html = blocksToHtml(blocks);
  assert.match(html, /<ul>\n  <li>First point<\/li>\n  <li>Second point<\/li>\n<\/ul>\n<ol>\n  <li>Step one<\/li>/);
  assert.match(html, /<a href="mailto:ada@example.com">ada@example.com<\/a>/);
  assert.match(html, /<a href="https:\/\/example.com\/help">https:\/\/example.com\/help<\/a>\./);
  const doc = semanticDocument([blocks, [{ type: "p", text: "<script>alert(1)</script>" }]], "Report & Co");
  assert.match(doc, /<title>Report &amp; Co<\/title>/);
  assert.match(doc, /<hr id="page-2">/);
  assert.match(doc, /&lt;script&gt;/);
  assert.doesNotMatch(doc, /<script/);
  const layout = layoutDocument([{ width: 612, height: 792, image: "data:image/jpeg;base64,AA==", items: [{ str: "Hi", left: 10, top: 20, size: 12, width: 14, scale: 1.2 }] }], "L");
  assert.match(layout, /<span style="left:10pt;top:20pt;font-size:12pt;transform:scaleX\(1.2\)">Hi<\/span>/);
});

test("slides render positioned elements with font fallbacks, tables, and charts", () => {
  assert.equal(withFontFallbacks('<span style="font-size: 18pt;font-family: Calibri;">A</span>'), "<span style=\"font-size: 18pt;font-family: 'Calibri', 'Segoe UI', Carlito, Arial, 'Helvetica Neue', 'Noto Sans', sans-serif;\">A</span>");
  assert.match(withFontFallbacks("font-family: Times New Roman"), /serif$/);
  const text = renderElement({ type: "text", id: "1", left: 10, top: 20, width: 100, height: 50, borderColor: "#000", borderWidth: 0, borderType: "solid", borderStrokeDasharray: "0", fill: { type: "color", value: "#ff0000" }, isFlipV: false, isFlipH: false, isVertical: false, rotate: 15, content: "<p>Hello</p>", vAlign: "mid", wrap: true, name: "t", order: 1 });
  assert.match(text, /left:10pt;top:20pt;width:100pt;height:50pt;transform:rotate\(15deg\);background:#ff0000;/);
  assert.match(text, /justify-content:center/);
  const table = renderElement({ type: "table", id: "2", left: 0, top: 0, width: 200, height: 40, order: 2, borders: {}, rowHeights: [20, 20], colWidths: [100, 100],
    data: [[{ text: "A", vAlign: "up", borders: {}, fontBold: true, colSpan: 2 }, { text: "", vAlign: "up", borders: {}, hMerge: 1 }], [{ text: "1", vAlign: "mid", borders: {} }, { text: "2", vAlign: "down", borders: {} }]] });
  assert.match(table, /<td colspan="2"[^>]*font-weight:bold/);
  assert.equal((table.match(/<td/g) ?? []).length, 3, "merged cells are skipped");
  const chart = renderElement({ type: "chart", id: "3", left: 0, top: 0, width: 300, height: 200, order: 3, chartType: "barChart", barDir: "col", colors: ["#111111"], data: [{ key: "Sales", xlabels: {}, values: [{ x: "Q1", y: 5 }, { x: "Q2", y: 10 }] }] });
  assert.equal((chart.match(/<rect/g) ?? []).length, 2);
  const pie = renderElement({ type: "chart", id: "4", left: 0, top: 0, width: 200, height: 200, order: 4, chartType: "pieChart", colors: [], data: [{ key: "Share", xlabels: {}, values: [{ x: "A", y: 1 }, { x: "B", y: 3 }] }] });
  assert.equal((pie.match(/<path/g) ?? []).length, 2);
  const doc = buildSlidesDocument({ size: { width: 960, height: 540 }, slides: [{ fill: { type: "color", value: "#DBEAFE" }, elements: [], layoutElements: [], note: "Say hello" }] }, { notes: true, title: "Deck" });
  assert.match(doc, /@page\{size:960pt 540pt;margin:0\}/);
  assert.match(doc, /<section class="slide" aria-label="Slide 1" style="background:#DBEAFE;">/);
  assert.match(doc, /Slide 1 notes<\/h2><p>Say hello/);
  assert.match(doc, /default-src 'none'/);
});
