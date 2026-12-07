import assert from "node:assert/strict";
import test from "node:test";
import { PDFDocument, degrees } from "pdf-lib";
import { assemblePdf, moveItem, openPdf, parsePageRanges, rotatePdf, splitPages } from "../lib/pdf-pages.ts";
import { imagePageLayout } from "../lib/pdf-images.ts";
import type { ImagePageSettings } from "../lib/pdf-images.ts";

test("PDF ranges are one-based and preserve input order, with errors for bad bounds", () => {
  assert.deepEqual(parsePageRanges(" 4, 1–2, 5 - 6 ", 6), { groups: [[3], [0, 1], [4, 5]], error: null });
  assert.match(parsePageRanges("0, 2", 6).error ?? "", /1 to 6/);
  assert.match(parsePageRanges("9-6", 6).error ?? "", /1 to 6/);
  assert.match(parsePageRanges("3-2", 6).error ?? "", /earlier page/);
  assert.match(parsePageRanges("1-", 6).error ?? "", /separated by commas/);
});

test("PDF split plans support extraction, removal, ranges, individual pages, and intervals", () => {
  assert.deepEqual(splitPages("extract", "4, 2-4", "", 5).groups, [[3, 1, 2]]);
  assert.deepEqual(splitPages("remove", "2-4", "", 5).groups, [[0, 4]]);
  assert.deepEqual(splitPages("ranges", "3-4, 1", "", 5).groups, [[2, 3], [0]]);
  assert.deepEqual(splitPages("each", "", "", 3).groups, [[0], [1], [2]]);
  assert.deepEqual(splitPages("interval", "", "2", 5).groups, [[0, 1], [2, 3], [4]]);
  assert.match(splitPages("remove", "1-5", "", 5).error ?? "", /Leave at least one/);
  assert.match(splitPages("interval", "", "2.5", 5).error ?? "", /group size/);
});

test("PDF assembly preserves selected pages and reorder operations, including across files", async () => {
  const first = await PDFDocument.create();
  const second = await PDFDocument.create();
  for (const width of [301, 302, 303]) first.addPage([width, 400]);
  for (const width of [401, 402]) second.addPage([width, 500]);
  const order = moveItem([0, 1, 2], 0, 2);
  const bytes = await assemblePdf([{ document: second, pages: [1] }, { document: first, pages: order }]);
  const output = await PDFDocument.load(bytes);
  assert.deepEqual(output.getPages().map((page) => page.getSize()), [
    { width: 402, height: 500 }, { width: 302, height: 400 }, { width: 303, height: 400 }, { width: 301, height: 400 },
  ]);
  assert.equal(first.getPageCount(), 3);
  const reopened = await openPdf(new Uint8Array(bytes).buffer);
  assert.equal(reopened.getPageCount(), 4);
  await assert.rejects(openPdf(new TextEncoder().encode("not a PDF").buffer), /could not be opened/);
});

test("PDF rotation accumulates on selected pages and leaves the input reusable", async () => {
  const original = await PDFDocument.create();
  original.addPage([301, 400]).setRotation(degrees(90));
  original.addPage([302, 400]);
  original.addPage([303, 400]);
  const bytes = new Uint8Array(await original.save()).buffer;
  const rotations = new Map([[0, 90], [2, -90]]);
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await PDFDocument.load(await rotatePdf(bytes, rotations));
    assert.deepEqual(result.getPages().map((page) => page.getRotation().angle), [180, 0, 270]);
    assert.deepEqual(result.getPages().map((page) => page.getWidth()), [301, 302, 303]);
  }
});

test("Images to PDF shares one geometry for preview, fit, fill, and each image's paper orientation", () => {
  const settings: ImagePageSettings = { size: "Letter", orientation: "auto", placement: "fit", margin: 24, quality: 85 };
  const subject = { width: 600, height: 240 };
  const landscape = imagePageLayout(subject, settings);
  assert.deepEqual([landscape.pageWidth, landscape.pageHeight], [792, 612]);
  assert.deepEqual(landscape.clip, { x: 24, y: 24, width: 744, height: 564 });
  assert.equal(landscape.image.x, 24);
  assert.ok(landscape.image.y > landscape.clip.y);
  const covered = imagePageLayout(subject, { ...settings, placement: "fill" });
  assert.equal(covered.image.height, covered.clip.height);
  assert.ok(covered.image.x < covered.clip.x);
  const fitImage = imagePageLayout(subject, { ...settings, size: "image" });
  assert.deepEqual([fitImage.pageWidth, fitImage.pageHeight, fitImage.image.x, fitImage.image.y], [648, 288, 24, 24]);
});
