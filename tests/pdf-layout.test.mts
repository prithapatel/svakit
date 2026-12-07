import assert from "node:assert/strict";
import test from "node:test";
import { PDFDocument, StandardFonts, degrees } from "pdf-lib";
import { addMargins, bookletOrder, buildBooklet, buildInterleaved, buildNUp, cropPages, interleaveOrder, mm, placeRotated, resizePages, toPageInsets } from "../lib/pdf-layout.ts";
import { itemsToText, readingTime } from "../lib/pdf-text.ts";
import { stampPdf } from "../lib/pdf-stamp.ts";

async function sample(count = 4, rotateSecond = true) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let index = 0; index < count; index++) doc.addPage([612, 792]).drawText("Page " + (index + 1), { x: 50, y: 700, size: 20, font });
  if (rotateSecond && count > 1) doc.getPage(1).setRotation(degrees(90));
  return doc.save();
}

test("visual insets map to page sides for every rotation, and rotated drawing lands in its box", () => {
  const insets = { top: 1, right: 2, bottom: 3, left: 4 };
  assert.deepEqual(toPageInsets(insets, 0), insets);
  assert.deepEqual(toPageInsets(insets, 90), { left: 1, right: 3, bottom: 4, top: 2 });
  assert.deepEqual(toPageInsets(insets, 180), { top: 3, bottom: 1, left: 2, right: 4 });
  assert.deepEqual(toPageInsets(insets, 270), { right: 1, left: 3, top: 4, bottom: 2 });
  assert.deepEqual(placeRotated(10, 20, 100, 50, 90), { x: 10, y: 120, rotate: -90 });
  assert.deepEqual(placeRotated(10, 20, 100, 50, 0), { x: 10, y: 20, rotate: 0 });
});

test("crop shrinks the visible area on the reader’s sides; margins enlarge or shrink; resize sets the paper", async () => {
  const cropped = await PDFDocument.load(await stampPdf(await sample(), (doc, only) => cropPages(doc, { top: mm(10), right: 0, bottom: 0, left: mm(20) }, "all", only)));
  const first = cropped.getPage(0).getCropBox();
  assert.deepEqual([Math.round(first.x), Math.round(first.y), Math.round(first.width), Math.round(first.height)], [57, 0, 555, 764]);
  // Page 2 is rotated 90°: the reader's top is the page's left edge, the reader's left is its bottom.
  const second = cropped.getPage(1).getCropBox();
  assert.deepEqual([Math.round(second.x), Math.round(second.y), Math.round(second.width), Math.round(second.height)], [28, 57, 584, 735]);
  await assert.rejects(stampPdf(await sample(), (doc, only) => cropPages(doc, { top: 400, right: 0, bottom: 400, left: 0 }, "all", only)), /almost nothing/);

  const enlarged = await PDFDocument.load(await stampPdf(await sample(1), (doc, only) => addMargins(doc, { top: 10, right: 10, bottom: 10, left: 10 }, "enlarge", "all", only)));
  assert.deepEqual(Object.values(enlarged.getPage(0).getCropBox()).map(Math.round), [-10, -10, 632, 812]);
  const shrunk = await PDFDocument.load(await stampPdf(await sample(1), (doc, only) => addMargins(doc, { top: 50, right: 50, bottom: 50, left: 50 }, "shrink", "all", only)));
  assert.deepEqual([shrunk.getPage(0).getWidth(), shrunk.getPage(0).getHeight()], [612, 792]);

  const resized = await PDFDocument.load(await stampPdf(await sample(), (doc, only) => resizePages(doc, "A4", "auto", 0, "all", only)));
  assert.deepEqual(resized.getPages().map((page) => [Math.round(page.getWidth()), Math.round(page.getHeight()), page.getRotation().angle]),
    [[595, 842, 0], [595, 842, 90], [595, 842, 0], [595, 842, 0]]);
  // A rotated page stores its size unrotated: 595 × 842 turned 90° is an A4 landscape page on screen.
});

test("n-up places pages on fewer sheets; booklet order and interleaving follow print order", async () => {
  const nUp = await PDFDocument.load(await buildNUp(await sample(5), { perSheet: 4, paper: "A4", orientation: "portrait", margin: 10, gap: 5, order: "across", border: true, pages: "all" }));
  assert.equal(nUp.getPageCount(), 2);
  assert.deepEqual([Math.round(nUp.getPage(0).getWidth()), Math.round(nUp.getPage(0).getHeight())], [595, 842]);
  const twoUp = await PDFDocument.load(await buildNUp(await sample(2, false), { perSheet: 2, paper: "same", orientation: "auto", margin: 0, gap: 0, order: "across", border: false, pages: "all" }));
  assert.ok(twoUp.getPage(0).getWidth() > twoUp.getPage(0).getHeight(), "two portrait pages fit best side by side on a landscape sheet");

  assert.deepEqual(bookletOrder(4), [[3, 0], [1, 2]]);
  assert.deepEqual(bookletOrder(5), [[null, 0], [1, null], [null, 2], [3, 4]]);
  const booklet = await PDFDocument.load(await buildBooklet(await sample(6), { paper: "same", margin: 0, gutter: 0 }));
  assert.equal(booklet.getPageCount(), 4);
  assert.equal(Math.round(booklet.getPage(0).getWidth()), 1224);

  assert.deepEqual(interleaveOrder(3, 3, true), [["front", 0], ["back", 2], ["front", 1], ["back", 1], ["front", 2], ["back", 0]]);
  assert.deepEqual(interleaveOrder(2, 1, false), [["front", 0], ["back", 0], ["front", 1]]);
  const merged = await PDFDocument.load(await buildInterleaved(await sample(3, false), await sample(2, false), false));
  assert.equal(merged.getPageCount(), 5);
  const single = await PDFDocument.load(await buildInterleaved(await sample(4, false), null, true));
  assert.equal(single.getPageCount(), 4);
  await assert.rejects(buildInterleaved(await sample(1, false), null, true), /at least two pages/);
});

test("text reconstruction joins pieces into lines, keeps paragraphs, and avoids double spacing", () => {
  const item = (str: string, x: number, y: number, width = str.length * 6) => ({ str, x, y, width, height: 12 });
  const text = itemsToText([
    item("Heading", 72, 700, 60),
    item("First", 72, 650), item("line", 108, 650), item("of text.", 136, 650),
    item("Second line.", 72, 636),
    item("New paragraph.", 72, 600),
  ]);
  assert.equal(text, "Heading\n\nFirst line of text.\nSecond line.\n\nNew paragraph.");
  assert.equal(itemsToText([]), "");
  assert.deepEqual(readingTime(476), { reading: "2 min", speaking: "4 min" });
});
