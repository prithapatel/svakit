import assert from "node:assert/strict";
import test from "node:test";
import { PDFDict, PDFDocument, PDFName, StandardFonts } from "pdf-lib";
import { assembleRedacted, matchBoxes, normalizeRect } from "../lib/pdf-redact.ts";
import { diffWords, pixelDiff } from "../lib/pdf-compare.ts";
import { flattenPdf, readForm } from "../lib/pdf-forms.ts";
import { run } from "./helpers/qpdf-node.mts";

test("matched words get boxes covering only that part of the text run", () => {
  const item = { str: "Call 555-0100 today", transform: [12, 0, 0, 12, 100, 500], width: 114, height: 12 };
  const [box] = matchBoxes([item], "555-0100");
  // 19 characters over 114 points: the number starts at character 5, about 30 points in.
  assert.ok(box.x1 > 120 && box.x1 < 132, "starts near the number, not the start of the line");
  assert.ok(box.x2 > 172 && box.x2 < 186);
  assert.ok(box.y1 < 500 && box.y2 > 510, "covers descenders and capitals");
  assert.equal(matchBoxes([item], "call").length, 1, "case-insensitive by default");
  assert.equal(matchBoxes([item], "call", { caseSensitive: true }).length, 0);
  assert.equal(matchBoxes([{ ...item, str: "recall all" }], "all", { wholeWord: true }).length, 1);
  assert.equal(matchBoxes([{ ...item, str: "recall all" }], "all").length, 2);
  // Rotated text (90°) yields a tall box.
  const [turned] = matchBoxes([{ str: "secret", transform: [0, 12, -12, 0, 300, 100], width: 36, height: 12 }], "secret");
  assert.ok(turned.y2 - turned.y1 > turned.x2 - turned.x1);
  assert.deepEqual(normalizeRect({ x1: 5, y1: 9, x2: 1, y2: 2 }), { x1: 1, y1: 2, x2: 5, y2: 9 });
});

test("redacted pages become images; other pages keep their text; metadata and attachments are dropped", async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let index = 0; index < 3; index++) doc.addPage([612, 792]).drawText("Page " + (index + 1), { x: 50, y: 700, size: 20, font });
  doc.setAuthor("Secret Author");
  await doc.attach(new TextEncoder().encode("hidden"), "hidden.txt", { mimeType: "text/plain" });
  // A 1×1 white PNG stands in for the rendered page.
  const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII="), (c) => c.charCodeAt(0));
  const bytes = await assembleRedacted(await doc.save(), new Map([[1, { png, width: 612, height: 792 }]]));
  const out = await PDFDocument.load(bytes);
  assert.equal(out.getPageCount(), 3);
  assert.equal(out.getAuthor(), undefined);
  assert.equal(out.catalog.has(PDFName.of("Names")), false, "no embedded files");
  const raw = new TextDecoder("latin1").decode(bytes);
  assert.ok(!raw.includes("Secret Author") && !raw.includes("hidden"));
  const fonts = out.getPage(1).node.Resources()?.lookup(PDFName.of("Font"));
  assert.equal(fonts instanceof PDFDict ? fonts.entries().length : 0, 0, "the redacted page has no fonts");
  assert.ok(out.getPage(0).node.Resources()?.get(PDFName.of("Font")), "untouched pages keep their text");
});

test("word diff finds additions and removals; pixel diff measures changed area", () => {
  assert.deepEqual(diffWords("the quick brown fox", "the slow brown fox jumps"), [
    { type: "same", text: "the" }, { type: "removed", text: "quick" }, { type: "added", text: "slow" }, { type: "same", text: "brown fox" }, { type: "added", text: "jumps" },
  ]);
  assert.deepEqual(diffWords("same text", "same text"), [{ type: "same", text: "same text" }]);
  assert.deepEqual(diffWords("", "new"), [{ type: "added", text: "new" }]);
  assert.deepEqual(diffWords("a b c", "x y z", 2), [{ type: "removed", text: "a b c" }, { type: "added", text: "x y z" }]);
  const white = new Uint8ClampedArray(4 * 4 * 4).fill(255);
  const marked = white.slice();
  marked.set([0, 0, 0, 255], 0);
  const result = pixelDiff(white, marked, 4, 4);
  assert.equal(result.changed, 1);
  assert.equal(result.ratio, 1 / 16);
  assert.equal(result.overlay[3], 150);
  assert.equal(result.overlay[7], 0);
  assert.deepEqual(result.boxes, [{ x: 0, y: 0, width: 4, height: 4 }]);
});

test("flattening keeps typed values and removes the fields", async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const form = doc.getForm();
  const name = form.createTextField("name");
  name.setText("Ada Lovelace");
  name.addToPage(page, { x: 50, y: 700, width: 200, height: 24 });
  const agree = form.createCheckBox("agree");
  agree.check();
  agree.addToPage(page, { x: 50, y: 650, width: 16, height: 16 });
  const bytes = await doc.save();
  const info = await readForm(bytes);
  assert.deepEqual(info.fields, [{ name: "name", type: "Text", value: "Ada Lovelace" }, { name: "agree", type: "Checkbox", value: "Checked" }]);
  for (const includeAnnotations of [false, true]) {
    const flat = await flattenPdf(run, bytes, includeAnnotations);
    const after = await readForm(flat);
    assert.equal(after.fields.length, 0, "no fields remain (" + includeAnnotations + ")");
    const reopened = await PDFDocument.load(flat);
    assert.equal(reopened.getPage(0).node.Annots()?.size() ?? 0, 0);
  }
});
