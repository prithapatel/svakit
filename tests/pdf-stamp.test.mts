import assert from "node:assert/strict";
import test from "node:test";
import { PDFDocument, PDFName, PDFNumber, PDFRawStream, degrees } from "pdf-lib";
import { formatNumber, pageLabel, selectedPages, stampPageNumbers, stampPdf, stampWatermark, visualFrame } from "../lib/pdf-stamp.ts";
import type { PageNumberSettings, WatermarkSettings } from "../lib/pdf-stamp.ts";
import { optimizePdf } from "../lib/pdf-compress.ts";

test("page labels support numbering styles and totals", () => {
  assert.equal(pageLabel("Page {n} of {total}", 3, 12, "arabic"), "Page 3 of 12");
  assert.equal(formatNumber(14, "roman"), "xiv");
  assert.equal(formatNumber(1994, "ROMAN"), "MCMXCIV");
  assert.equal(formatNumber(28, "alpha"), "AB");
  assert.equal(formatNumber(0, "roman"), "0");
});

test("page selections accept all, ranges, and open-ended ranges", () => {
  assert.deepEqual(selectedPages("all", 4).pages, [0, 1, 2, 3]);
  assert.deepEqual(selectedPages(" ", 2).pages, [0, 1]);
  assert.deepEqual(selectedPages("3-, 1", 5).pages, [0, 2, 3, 4]);
  assert.match(selectedPages("0", 3).error ?? "", /1 to 3/);
  assert.match(selectedPages("4-2", 5).error ?? "", /earlier page/);
  assert.match(selectedPages("odd", 5).error ?? "", /“all”/);
});

test("the visual frame maps reader-visible corners onto every page rotation", () => {
  const frame = (angle: number) => visualFrame({ getRotation: () => degrees(angle), getCropBox: () => ({ x: 10, y: 20, width: 600, height: 800 }) });
  // The reader's bottom-left corner and the point 100 to its right.
  const expected: Record<number, [[number, number], [number, number], [number, number]]> = {
    0: [[600, 800], [10, 20], [110, 20]],
    90: [[800, 600], [610, 20], [610, 120]],
    180: [[600, 800], [610, 820], [510, 820]],
    270: [[800, 600], [10, 820], [10, 720]],
  };
  for (const [angle, [size, origin, right]] of Object.entries(expected)) {
    const f = frame(Number(angle));
    assert.deepEqual([f.width, f.height], size, "size at " + angle);
    assert.deepEqual(f.toPage(0, 0), origin, "origin at " + angle);
    assert.deepEqual(f.toPage(100, 0), right, "x axis at " + angle);
  }
});

const numberSettings: PageNumberSettings = { format: "{n} / {total}", start: 1, pages: "2-", position: "bottom-right", mirror: true, style: "arabic", size: 10, margin: 24, color: "#333333" };
const watermarkSettings: WatermarkSettings = { kind: "text", text: "DRAFT", image: null, color: "#d03030", size: 48, opacity: 20, angle: 35, layout: "tile", pages: "all" };

async function sample() {
  const doc = await PDFDocument.create();
  doc.addPage([612, 792]);
  doc.addPage([612, 792]).setRotation(degrees(90));
  doc.addPage([792, 612]);
  return doc.save();
}

test("page numbers and watermarks keep pages intact and number only the selection", async () => {
  const bytes = await sample();
  const doc = await PDFDocument.load(bytes);
  const numbered = await stampPageNumbers(doc, numberSettings);
  assert.deepEqual(numbered, [1, 2]);
  const output = await PDFDocument.load(await stampPdf(bytes, (target, only) => stampWatermark(target, watermarkSettings, only)));
  assert.deepEqual(output.getPages().map((page) => [page.getWidth(), page.getRotation().angle]), [[612, 0], [612, 90], [792, 0]]);
  const preview = await PDFDocument.load(await stampPdf(bytes, (target, only) => stampPageNumbers(target, numberSettings, only), 1));
  assert.equal(preview.getPageCount(), 1);
  assert.equal(preview.getPage(0).getRotation().angle, 90);
});

test("stamps explain unusable input instead of producing a broken file", async () => {
  const doc = await PDFDocument.load(await sample());
  await assert.rejects(stampWatermark(doc, { ...watermarkSettings, text: "機密" }), /Latin letters/);
  await assert.rejects(stampWatermark(doc, { ...watermarkSettings, text: "  " }), /Enter watermark text/);
  await assert.rejects(stampPageNumbers(doc, { ...numberSettings, color: "red" }), /color/);
  await assert.rejects(stampWatermark(doc, { ...watermarkSettings, kind: "image" }), /PNG or JPEG/);
});

// Minimal JPEG structure (start, optional comment padding, baseline frame header, end). The fake recoder never decodes pixels.
const jpeg = (padding: number, side: number) => new Uint8Array(Buffer.concat([
  Buffer.from([0xff, 0xd8]),
  padding ? Buffer.concat([Buffer.from([0xff, 0xfe, (padding + 2) >> 8, (padding + 2) & 255]), Buffer.alloc(padding, 0x41)]) : Buffer.alloc(0),
  Buffer.from([0xff, 0xc0, 0x00, 0x0b, 0x08, side >> 8, side & 255, side >> 8, side & 255, 0x01, 0x01, 0x11, 0x00]),
  Buffer.from([0xff, 0xd9]),
])); // Own buffer: pdf-lib reads JPEG headers from .buffer and ignores byteOffset.
const tinyJpeg = jpeg(0, 1);
const paddedJpeg = jpeg(20000, 2000);

test("compression shrinks embedded photos, keeps pages, and never returns a larger file", async () => {
  const doc = await PDFDocument.create();
  const image = await doc.embedJpg(paddedJpeg);
  doc.addPage([300, 300]).drawImage(image, { x: 0, y: 0, width: 300, height: 300 });
  const bytes = await doc.save({ useObjectStreams: false });
  const calls: number[] = [];
  const result = await optimizePdf(bytes, "smallest", async (jpeg, maxSide) => { calls.push(jpeg.length, maxSide); return { bytes: tinyJpeg, width: 1, height: 1 }; });
  assert.ok(result && !result.original && result.bytes.length < bytes.length);
  assert.deepEqual([result.images, result.shrunk], [1, 1]);
  assert.equal(calls[1], 1100);
  const reopened = await PDFDocument.load(result.bytes);
  assert.equal(reopened.getPageCount(), 1);
  const images = reopened.context.enumerateIndirectObjects().map(([, object]) => object)
    .filter((object): object is PDFRawStream => object instanceof PDFRawStream && object.dict.get(PDFName.of("Subtype")) === PDFName.of("Image"));
  assert.equal((images[0].dict.get(PDFName.of("Width")) as PDFNumber).asNumber(), 1);

  const unchanged = await optimizePdf(result.bytes, "smallest", async () => null);
  assert.ok(unchanged?.original, "an already-small file comes back as the original");
});
