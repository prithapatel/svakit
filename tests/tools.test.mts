import assert from "node:assert/strict";
import test from "node:test";
import { countText, formatJson, searchTools, toolPath, tools, toolsForFiles, transformText } from "../lib/tools.ts";
import { describeJsonIssue } from "../lib/json-issue.ts";
import { centeredCrop, moveCrop, orientedSize, resizeCrop } from "../lib/image-edits.ts";

test("every tool has its own route", () => {
  assert.equal(tools.length, 547);
  const routes = new Set(tools.map((tool) => toolPath(tool.slug)));
  assert.equal(routes.size, tools.length);
  for (const route of routes) assert.match(route, /^\/tools\/[a-z0-9-]+\/$/);
});

test("tool search matches a common activity and an exact tool name", () => {
  assert.equal(searchTools("shrink a photo")[0]?.slug, "image-compress");
  assert.equal(searchTools("JSON Formatter")[0]?.slug, "json-formatter");
  assert.equal(searchTools("CSV to JSON")[0]?.slug, "csv-to-json");
  assert.equal(searchTools("JSON to CSV")[0]?.slug, "json-to-csv");
  assert.deepEqual(searchTools("unknown operation"), []);
});

test("JSON formatting validates input and preserves number literals and string escapes", () => {
  const original = '{"long":900719925474099313,"value":"keep \\"spaces\\" here","empty":[]}';
  const formatted = formatJson(original, 2);
  assert.ok(formatted.includes("\n  "));
  assert.equal(formatJson(formatted, 0), original);
  assert.throws(() => formatJson('{"broken":}', 2), SyntaxError);
});

test("a safe trailing comma repair points to the comma and preserves JSON number literals", () => {
  const input = '{\r\n  "keep": 900719925474099313,\r\n  "punctuation": ",}",\r\n}';
  const issue = describeJsonIssue(input);
  assert.equal(issue?.line, 3);
  assert.equal(issue?.column, 22);
  assert.equal(issue.canRemoveTrailingComma, true);
  assert.equal(input[issue.offset], ",");
  const repaired = input.slice(0, issue.offset) + input.slice(issue.offset + issue.length);
  assert.equal(describeJsonIssue(repaired), null);
  assert.equal(formatJson(repaired, 0), '{"keep":900719925474099313,"punctuation":",}"}');
});

test("invalid values and multiple issues get locations without a repair that guesses intent", () => {
  const missing = describeJsonIssue('{"total":}');
  assert.equal(missing?.offset, 9);
  assert.equal(missing.canRemoveTrailingComma, false);
  const multiple = describeJsonIssue('{"items":[1,],}');
  assert.equal(multiple?.canRemoveTrailingComma, false);
  assert.doesNotThrow(() => describeJsonIssue("[".repeat(5000)));
});

test("Base64 and URL tools round-trip Unicode text", () => {
  const text = "A café + 水 😺";
  assert.equal(transformText("base64-decode", transformText("base64", text)), text);
  assert.equal(transformText("url-decoder", transformText("url-encoder", text)), text);
  assert.throws(() => transformText("url-decoder", "%zz"), URIError);
});

test("word and line counts handle empty input and Windows newlines", () => {
  assert.deepEqual(countText(""), { words: 0, characters: 0, lines: 0 });
  assert.deepEqual(countText("One two\r\nThree"), { words: 3, characters: 14, lines: 2 });
});

test("crop presets, drag bounds, and anchored resizing account for the source dimensions", () => {
  const source = { width: 400, height: 280 };
  const square = centeredCrop(source, 1);
  assert.deepEqual(square, { x: 60, y: 0, width: 280, height: 280 });
  assert.deepEqual(moveCrop(square, source, 800, -10), { x: 120, y: 0, width: 280, height: 280 });
  assert.deepEqual(resizeCrop(square, source, "nw", 100, 200, 1), { x: 240, y: 180, width: 100, height: 100 });
  assert.deepEqual(resizeCrop(square, source, "se", 999, 999, 1), square);
  assert.deepEqual(resizeCrop(square, source, "se", 0, -10, null), { x: 60, y: 0, width: 1, height: 1 });
  assert.deepEqual(centeredCrop({ width: 1, height: 20 }, 16 / 9), { x: 0, y: 9, width: 1, height: 1 });
});

test("90-degree turns swap exact dimensions and straightening expands the output bounds", () => {
  const size = { width: 400, height: 280 };
  const orientation = { turns: 1, straighten: 0, horizontal: true, vertical: false };
  assert.deepEqual(orientedSize(size, orientation), { width: 280, height: 400 });
  assert.deepEqual(orientedSize(size, { ...orientation, turns: 2 }), size);
  assert.deepEqual(orientedSize(size, { ...orientation, straighten: 45 }), { width: 481, height: 481 });
});

test("dropped files are offered every tool that can open them, with batch tools for several files", () => {
  const file = (name: string, type = "") => new File(["x"], name, { type });
  const slugs = (files: File[]) => toolsForFiles(files).map((tool) => tool.slug);
  const onePdf = slugs([file("a.pdf", "application/pdf")]);
  assert.ok(onePdf.includes("pdf-to-images") && onePdf.includes("pdf-merge"));
  assert.equal(onePdf[0], "pdf-split");
  assert.deepEqual(onePdf.slice(-4).sort(), ["pdf-compare", "pdf-interleave", "pdf-merge", "pdf-page-counter"]);
  assert.deepEqual(slugs([file("a.pdf"), file("b.PDF")]), ["pdf-merge", "pdf-page-counter", "pdf-interleave", "pdf-compare"]);
  assert.ok(!slugs([file("a.pdf"), file("b.pdf")]).includes("pdf-split"));
  const mixed = slugs([file("a.png"), file("b.jpg")]);
  assert.deepEqual(mixed.slice(0, 2), ["image-flip", "images-to-pdf"]);
  assert.ok(mixed.includes("batch-convert") && !mixed.includes("png-to-jpg"), "converters only match their source format");
  const png = slugs([file("a.png", "image/png")]);
  assert.ok(png.includes("png-to-jpg") && png.includes("png-to-webp") && !png.includes("jpg-to-png"));
  // The best match comes first; the full lists grow as tools are added.
  const csv = slugs([file("rows.csv", "text/csv")]);
  assert.deepEqual(csv.slice(0, 2), ["csv-validator", "csv-to-json"]);
  assert.ok(csv.includes("csv-to-sql") && !csv.includes("json-to-csv"));
  const json = slugs([file("data.json")]);
  assert.deepEqual(json.slice(0, 2), ["json-formatter", "json-to-csv"]);
  assert.ok(json.includes("json-to-typescript") && !json.includes("csv-to-json"));
  const text = slugs([file("notes.txt", "text/plain")]);
  assert.deepEqual(text.slice(0, 3), ["word-counter", "text-to-pdf", "markdown-to-pdf"]);
  assert.ok(text.includes("title-case") && !text.includes("json-formatter"));
  const html = slugs([file("page.html", "text/html")]);
  assert.equal(html[0], "html-to-pdf");
  assert.ok(html.includes("html-formatter") && !html.includes("word-counter"));
  assert.deepEqual(slugs([file("a.pdf"), file("b.png")]), []);
  assert.deepEqual(slugs([file("archive.zip")]), ["zip-browser", "zip-tool"]);
});

test("every tool has related tools, ranked by how close they are", async () => {
  const { relatedTools } = await import("../lib/tools.ts");
  const bySlug = (slug: string) => tools.find((tool) => tool.slug === slug)!;
  for (const tool of tools) {
    const related = relatedTools(tool);
    assert.ok(related.length >= 3, tool.slug + " has too few related tools");
    assert.ok(!related.includes(tool), tool.slug + " lists itself");
  }
  assert.equal(relatedTools(bySlug("loan-calculator"))[0].slug, "mortgage-calculator");
  assert.ok(relatedTools(bySlug("bmi-calculator")).slice(0, 2).every((tool) => ["calorie-calculator", "pace-calculator"].includes(tool.slug)), "health tools group together");
  assert.equal(relatedTools(bySlug("encrypt-text"))[0].slug, "decrypt-text");
});
