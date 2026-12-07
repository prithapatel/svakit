import assert from "node:assert/strict";
import test from "node:test";
import { PDFDocument, degrees } from "pdf-lib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { appendToDocument, buildStudioPdf, fitsStandardFont, moveAnnotation, pageTransform, viewRect } from "../lib/pdf-annotate.ts";
import type { Annotation, ViewBox } from "../lib/pdf-annotate.ts";
import { fromSource } from "../lib/pdf-organize.ts";

const close = (a: number, b: number) => Math.abs(a - b) < 1e-6;

test("page transforms match pdf.js viewports for every rotation, both ways", async () => {
  const doc = await PDFDocument.create();
  doc.addPage([612, 792]).setMediaBox(10, 20, 612, 792);
  const page = await (await pdfjs.getDocument({ data: await doc.save() }).promise).getPage(1);
  const view = page.view as ViewBox;
  assert.deepEqual(view, [10, 20, 622, 812]);
  for (const rotation of [0, 90, 180, 270]) {
    const ours = pageTransform(view, rotation, 1.5);
    const theirs = page.getViewport({ scale: 1.5, rotation });
    assert.ok(close(ours.width, theirs.width) && close(ours.height, theirs.height), "size at " + rotation);
    for (const point of [{ x: 10, y: 20 }, { x: 300, y: 500 }, { x: 622, y: 812 }]) {
      const [vx, vy] = theirs.convertToViewportPoint(point.x, point.y);
      const mine = ours.toView(point);
      assert.ok(close(mine.x, vx) && close(mine.y, vy), "toView at " + rotation);
      const back = ours.toUser(mine.x, mine.y);
      assert.ok(close(back.x, point.x) && close(back.y, point.y), "round trip at " + rotation);
    }
  }
});

async function source(rotate = 0) {
  const doc = await PDFDocument.create();
  doc.addPage([612, 792]).setRotation(degrees(rotate));
  doc.addPage([612, 792]);
  return doc.save();
}

async function textOnScreen(bytes: Uint8Array, pageNumber: number) {
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const items = (await page.getTextContent()).items.flatMap((item) => "str" in item ? [item] : []);
  return items.map((item) => {
    const [a, b, , , e, f] = pdfjs.Util.transform(viewport.transform, item.transform);
    return { str: item.str, x: e, y: f, direction: [Math.sign(Math.round(a)), Math.sign(Math.round(b))] };
  });
}

test("text placed on a rotated page reads upright where it was placed", async () => {
  for (const rotate of [0, 90, 180, 270]) {
    const bytes = await source(rotate);
    const t = pageTransform([0, 0, 612, 792], rotate, 1);
    const note: Annotation = { id: 1, kind: "text", at: t.toUser(100, 120), text: "Signed here", size: 14, color: "#000000", opacity: 1, rotation: rotate };
    const pages = fromSource(2);
    const out = await buildStudioPdf({ bytes, pages, notes: { [pages[0].id]: [note] } });
    const [item] = await textOnScreen(out, 1);
    assert.equal(item.str, "Signed here");
    assert.deepEqual(item.direction, [1, 0], "left to right on screen at " + rotate + "°");
    assert.ok(Math.abs(item.x - 100) < 1 && Math.abs(item.y - (120 + 14 * 0.8)) < 1.5, "baseline under the click at " + rotate + "°: " + item.x + "," + item.y);
  }
});

test("shapes, ink, and markup are written; pages keep their order and rotation", async () => {
  const pages = fromSource(2);
  const notes: Annotation[] = [
    { id: 1, kind: "highlight", a: { x: 50, y: 50 }, b: { x: 200, y: 70 }, color: "#facc15", opacity: 0.4, width: 1, rotation: 0 },
    { id: 2, kind: "rect", a: { x: 50, y: 100 }, b: { x: 200, y: 160 }, color: "#dc2626", opacity: 1, width: 2, rotation: 0 },
    { id: 3, kind: "ellipse", a: { x: 50, y: 200 }, b: { x: 200, y: 260 }, color: "#dc2626", opacity: 1, width: 2, rotation: 0 },
    { id: 4, kind: "arrow", a: { x: 300, y: 300 }, b: { x: 400, y: 350 }, color: "#2563eb", opacity: 1, width: 3 },
    { id: 5, kind: "ink", points: [{ x: 10, y: 10 }, { x: 20, y: 30 }, { x: 40, y: 15 }], color: "#000000", opacity: 1, width: 2 },
    { id: 6, kind: "underline", a: { x: 50, y: 400 }, b: { x: 200, y: 420 }, color: "#000000", opacity: 1, width: 1.5, rotation: 0 },
    { id: 7, kind: "whiteout", a: { x: 300, y: 600 }, b: { x: 400, y: 650 }, color: "#ffffff", opacity: 1, width: 0, rotation: 0 },
  ];
  const rotated = pages.map((page, index) => index === 1 ? { ...page, rotation: 90 } : page);
  const out = await PDFDocument.load(await buildStudioPdf({ bytes: await source(), pages: [rotated[1], rotated[0]], notes: { [pages[0].id]: notes } }));
  assert.equal(out.getPageCount(), 2);
  assert.equal(out.getPage(0).getRotation().angle, 90);
  const drawn = new TextDecoder("latin1").decode(await out.save({ useObjectStreams: false }));
  assert.ok(drawn.includes("/BM /Multiply"), "highlights multiply with the page");
  assert.equal(fitsStandardFont("Café – “quoted”"), true);
  assert.equal(fitsStandardFont("नमस्ते"), false);
});

test("moving annotations follows the screen, and documents and images can be appended", async () => {
  const t = pageTransform([0, 0, 612, 792], 90, 2);
  const note: Annotation = { id: 1, kind: "rect", a: { x: 100, y: 100 }, b: { x: 150, y: 140 }, color: "#000000", opacity: 1, width: 1, rotation: 90 };
  const before = viewRect(t, note.a, note.b);
  const moved = moveAnnotation(note, t, 20, -10);
  if (moved.kind !== "rect") throw new Error("kind changed");
  const after = viewRect(t, moved.a, moved.b);
  assert.ok(close(after.left - before.left, 20) && close(after.top - before.top, -10));

  const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII="), (c) => c.charCodeAt(0));
  const first = await appendToDocument(null, { bytes: await source(), type: "pdf" });
  assert.deepEqual([first.added, first.first], [2, 0]);
  const second = await appendToDocument(first.bytes, { bytes: png, type: "png" });
  assert.deepEqual([second.added, second.first], [1, 2]);
  const doc = await PDFDocument.load(second.bytes);
  assert.equal(doc.getPageCount(), 3);
  assert.equal(doc.getPage(2).getWidth(), 72, "tiny images get a readable minimum page size");
});
