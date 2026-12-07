import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PDFDocument, PDFName, StandardFonts, rgb, cmyk } from "pdf-lib";
import { analyzePdf, colorOperators, describeColorSpace, openForInspection, stripContent, treeEntries } from "../lib/pdf-inspect.ts";
import { dragRect, findOffsets, stepZoom, zoomScale } from "../lib/pdf-view.ts";
import { buildPrintDocument, textToHtml } from "../lib/print-document.ts";

async function richPdf() {
  const doc = await PDFDocument.create();
  const helvetica = await doc.embedFont(StandardFonts.Helvetica);
  const times = await doc.embedFont(StandardFonts.TimesRomanBold);
  await doc.attach(new TextEncoder().encode("name,score\nAda,98\n"), "scores.csv", { mimeType: "text/csv", description: "Scores" });
  const image = await doc.embedPng(readFileSync(new URL("../public/icon-192.png", import.meta.url)));
  for (let index = 0; index < 3; index++) {
    const page = doc.addPage([612, 792]);
    page.drawText("Slide " + (index + 1), { x: 72, y: 700, size: 36, font: times });
    if (index < 2) page.drawText("(rg k) body", { x: 72, y: 640, size: 14, font: helvetica, color: index === 0 ? rgb(0.2, 0.2, 0.6) : cmyk(0, 1, 1, 0) });
    if (index === 0) page.drawImage(image, { x: 72, y: 300, width: 192, height: 192 });
  }
  return doc.save();
}

test("analysis finds fonts with their pages, attachments with data, images, colors, and a size breakdown", async () => {
  const bytes = await richPdf();
  const doc = await openForInspection(bytes);
  const result = await analyzePdf(doc, bytes.length);
  assert.deepEqual(result.fonts.map((font) => [font.name, font.type, font.embedded, font.encoding, font.pages]),
    [["Helvetica", "Type 1", false, "WinAnsiEncoding", [1, 2]], ["Times-Bold", "Type 1", false, "WinAnsiEncoding", [1, 2, 3]]]);
  assert.equal(result.attachments.length, 1);
  assert.equal(result.attachments[0].name, "scores.csv");
  assert.equal(result.attachments[0].mime, "text/csv");
  assert.equal(result.attachments[0].description, "Scores");
  assert.equal(new TextDecoder().decode(result.attachments[0].data!), "name,score\nAda,98\n");
  assert.deepEqual(result.imageSpaces, [{ space: "DeviceRGB", count: 1 }]);
  assert.deepEqual(result.images.find((image) => image.space === "DeviceRGB")?.pages, [1]);
  assert.ok(result.images.some((image) => image.space === "Transparency mask"), "the PNG's alpha channel is reported as a mask, not a second picture");
  // Default black text is drawn with an RGB operator by pdf-lib, so every page uses RGB; only page 2 adds CMYK.
  assert.deepEqual(result.contentColors, [{ model: "CMYK", pages: [2] }, { model: "RGB", pages: [1, 2, 3] }]);
  const categories = Object.fromEntries(result.size.categories.map((category) => [category.key, category]));
  assert.equal(categories.attachments.count, 1);
  assert.equal(categories.content.count, 3);
  assert.equal(result.size.categories.reduce((sum, category) => sum + category.bytes, 0), bytes.length);
});

test("color operators ignore text inside strings and resolve named color spaces", async () => {
  assert.deepEqual([...colorOperators("BT (0 0 0 1 k) Tj ET 1 0 0 rg", () => "Unknown")], ["RGB"]);
  assert.deepEqual([...colorOperators("/CS0 cs 0.5 scn /CS1 CS", (name) => name === "CS0" ? "Separation (PANTONE 185 C)" : "ICCBased (CMYK)")].sort(), ["CMYK", "Spot"]);
  assert.equal(stripContent("(a \\) b) Tj <414243> Tj").trim().replace(/\s+/g, " "), "Tj Tj");
  const lib = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const icc = doc.context.register(doc.context.stream("", { N: 4 }));
  assert.equal(describeColorSpace(lib, doc.context, doc.context.obj([PDFName.of("ICCBased"), icc])), "ICCBased (CMYK)");
  assert.equal(describeColorSpace(lib, doc.context, doc.context.obj([PDFName.of("Indexed"), PDFName.of("DeviceRGB"), 255, ""])), "Indexed (DeviceRGB)");
});

test("the structure browser lists catalog entries with references and summaries", async () => {
  const doc = await openForInspection(await richPdf());
  const entries = await treeEntries(doc.context, doc.catalog);
  const pages = entries.find((entry) => entry.key === "/Pages");
  assert.ok(pages?.ref?.endsWith(" 0 R"));
  assert.equal(pages?.type, "Dictionary");
  assert.match(pages!.summary, /\/Pages · \d+ entries/);
  assert.equal(entries.find((entry) => entry.key === "/Type")?.summary, "/Catalog");
});

test("viewer helpers: search offsets, zoom steps and fits, drag rectangles", () => {
  assert.deepEqual(findOffsets("Total, total and TOTAL", "total"), [0, 7, 17]);
  assert.deepEqual(findOffsets("abc", "  "), []);
  assert.equal(stepZoom(1, 1), 1.25);
  assert.equal(stepZoom(1.1, -1), 1);
  assert.equal(stepZoom(4, 1), 4);
  assert.equal(zoomScale("width", { width: 1224, height: 500 }, { width: 612, height: 792 }), 2);
  assert.equal(zoomScale("page", { width: 1224, height: 396 }, { width: 612, height: 792 }), 0.5);
  assert.deepEqual(dragRect({ x: 50, y: 80 }, { x: 10, y: 500 }, { width: 100, height: 200 }), { x: 10, y: 80, width: 40, height: 120 });
});

test("print documents escape text, render Markdown, and keep HTML styles without scripts running", () => {
  const options = { format: "text", title: "<Notes>", paper: "A4", orientation: "portrait", margin: "normal", font: "sans", size: 11, pageNumbers: true } as const;
  assert.equal(textToHtml("a < b\nline two\n\n\nnext"), "<p class=\"plain\">a &lt; b\nline two</p>\n<p class=\"plain\">next</p>");
  const text = buildPrintDocument("Hello <script>alert(1)</script>", options);
  assert.match(text, /&lt;script&gt;/);
  assert.match(text, /<h1 class="doc-title">&lt;Notes&gt;<\/h1>/);
  assert.match(text, /@page \{ size: A4 portrait; margin: 20mm; @bottom-center/);
  const markdown = buildPrintDocument("# Hi\n\n| a | b |\n| - | - |\n| 1 | 2 |", { ...options, format: "markdown", title: "" });
  assert.match(markdown, /<h1>Hi<\/h1>/);
  assert.match(markdown, /<table>/);
  const html = buildPrintDocument("<html><head><style>p{color:red}</style></head><body><p>x</p></body></html>", { ...options, format: "html", paper: "Letter", orientation: "landscape", pageNumbers: false });
  assert.ok(html.indexOf("Content-Security-Policy") < html.indexOf("p{color:red}"), "the page setup comes first so the author’s styles win");
  assert.match(html, /size: Letter landscape/);
  assert.doesNotMatch(html, /@bottom-center/);
  assert.match(buildPrintDocument("<p>fragment</p>", { ...options, format: "html" }), /^<!doctype html><html><head>[\s\S]*<body><p>fragment<\/p><\/body><\/html>$/);
});
