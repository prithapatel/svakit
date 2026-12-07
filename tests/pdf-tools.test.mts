import assert from "node:assert/strict";
import test from "node:test";
import { PDFDocument, StandardFonts, degrees } from "pdf-lib";
import { inspectPdf, paperName, removeMetadata, writeMetadata } from "../lib/pdf-info.ts";
import { buildOrganizedPdf, deletePages, duplicatePages, fromSource, insertBlank, movePages, rangeBetween, reversePages, rotatePages } from "../lib/pdf-organize.ts";
import { fillTokens, stampHeaderFooter, stampPdf } from "../lib/pdf-stamp.ts";
import type { HeaderFooterSettings } from "../lib/pdf-stamp.ts";

async function sample() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.setTitle("Quarterly Report");
  doc.setAuthor("Ada Lovelace");
  doc.setKeywords(["report", "q3"]);
  for (const [index, size] of ([[612, 792], [612, 792], [595.28, 841.89], [792, 612]] as [number, number][]).entries()) {
    doc.addPage(size).drawText("Page " + (index + 1), { x: 50, y: 50, size: 20, font });
  }
  doc.getPage(1).setRotation(degrees(90));
  return doc.save();
}

test("paper names match standard sizes in either orientation", () => {
  assert.equal(paperName(595.28, 841.89), "A4");
  assert.equal(paperName(792, 612), "Letter");
  assert.equal(paperName(500, 500), null);
});

test("inspection reports version, page sizes with rotation, fonts, and metadata", async () => {
  const facts = await inspectPdf(await sample());
  assert.match(facts.version, /^1\.\d$/);
  assert.deepEqual(facts.pages.map((page) => [page.paper, page.orientation, page.rotation]),
    [["Letter", "portrait", 0], ["Letter", "landscape", 90], ["A4", "portrait", 0], ["Letter", "landscape", 0]]);
  assert.deepEqual(facts.fonts, [{ name: "Helvetica", embedded: false }]);
  assert.equal(facts.metadata.title, "Quarterly Report");
  assert.equal(facts.encrypted, false);
  assert.equal(facts.attachments.length, 0);
});

test("metadata can be edited, cleared field by field, and removed entirely", async () => {
  const bytes = await sample();
  const edited = await inspectPdf(await writeMetadata(bytes, { title: "New title", author: "", subject: "Plan", keywords: "a, b", creator: "", producer: "" }));
  assert.equal(edited.metadata.title, "New title");
  assert.equal(edited.metadata.author, "");
  assert.equal(edited.metadata.subject, "Plan");
  assert.match(edited.metadata.keywords, /a.*b/);
  const stripped = await inspectPdf(await removeMetadata(bytes));
  assert.deepEqual(stripped.metadata, { title: "", author: "", subject: "", keywords: "", creator: "", producer: "" });
  assert.equal(stripped.created, null);
  assert.equal(stripped.pages.length, 4);
});

test("organizer operations rotate, duplicate, delete, move, reverse, and insert blank pages", async () => {
  const pages = fromSource(4);
  const [a, b, c, d] = pages.map((page) => page.id);
  const pick = (...ids: number[]) => new Set(ids);
  assert.deepEqual(rangeBetween(pages, d, b), [b, c, d]);
  assert.deepEqual(reversePages(pages, pick()).map((page) => page.source), [3, 2, 1, 0]);
  assert.deepEqual(reversePages(pages, pick(a, c)).map((page) => page.source), [2, 1, 0, 3]);
  assert.deepEqual(movePages(pages, pick(c), "start").map((page) => page.source), [2, 0, 1, 3]);
  assert.deepEqual(deletePages(pages, pick(b, d)).map((page) => page.source), [0, 2]);
  const { pages: duplicated, copies } = duplicatePages(pages, pick(b));
  assert.deepEqual(duplicated.map((page) => page.source), [0, 1, 1, 2, 3]);
  assert.equal(copies.length, 1);
  const { pages: withBlank } = insertBlank(pages, pick(a));
  assert.deepEqual(withBlank.map((page) => page.source), [0, null, 1, 2, 3]);
  assert.deepEqual(rotatePages(pages, pick(a), -90).map((page) => page.rotation), [270, 0, 0, 0]);

  const plan = rotatePages(insertBlank(duplicatePages(reversePages(pages, pick()), pick(b)).pages, pick(a)).pages, pick(c), 90);
  const output = await PDFDocument.load(await buildOrganizedPdf(await sample(), plan));
  // Reversed: 4,3,2,2(copy),1 then a blank after page 1 (the last); page 3 rotated by 90.
  assert.deepEqual(output.getPages().map((page) => [Math.round(page.getWidth()), page.getRotation().angle]),
    [[792, 0], [595, 90], [612, 90], [612, 90], [612, 0], [612, 0]]);
});

const footer: HeaderFooterSettings = {
  slots: { "top-left": "", "top-center": "{file}", "top-right": "{date}", "bottom-left": "", "bottom-center": "Page {page} of {pages}", "bottom-right": "{bates}" },
  pages: "2-", start: 1, date: "2026-12-03", font: "serif", batesPrefix: "DOC-", batesDigits: 6, size: 9, margin: 28, color: "#333333", fileName: "report.pdf",
};

test("header and footer tokens fill in numbers, dates, file names, and Bates labels", async () => {
  const filled = fillTokens("{bates} · {page}/{pages} · {isodate} · {date} · {file}", { page: 3, pages: 9, date: new Date(2026, 11, 3), now: new Date(2026, 11, 3, 14, 5), file: "a.pdf", bates: "DOC-000003", locale: "en-US" });
  assert.equal(filled, "DOC-000003 · 3/9 · 2026-12-03 · December 3, 2026 · a.pdf");
  const doc = await PDFDocument.load(await sample());
  assert.deepEqual(await stampHeaderFooter(doc, footer, undefined, "en-US"), [1, 2, 3]);
  await assert.rejects(stampHeaderFooter(doc, { ...footer, slots: { ...footer.slots, "top-center": "", "top-right": "", "bottom-center": "", "bottom-right": " " } }), /at least one position/);
  await assert.rejects(stampHeaderFooter(doc, { ...footer, date: "soon" }), /date/);
  const preview = await PDFDocument.load(await stampPdf(await sample(), (target, only) => stampHeaderFooter(target, footer, only, "en-US"), 1));
  assert.equal(preview.getPageCount(), 1);
});
