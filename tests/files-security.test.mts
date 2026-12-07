import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { gzipSync, zipSync } from "fflate";
import * as D from "../lib/files/detect.ts";
import * as C from "../lib/files/crypt.ts";
import * as A from "../lib/files/archive.ts";
import * as R from "../lib/files/rename.ts";
import * as S from "../lib/files/stats.ts";
import * as G from "../lib/security/generate.ts";
import * as T from "../lib/security/token.ts";
import { effShortWords } from "../lib/security/wordlist.ts";
import { signJwt } from "../lib/dev/crypto.ts";

const te = new TextEncoder();
const file = (path: string) => new Uint8Array(readFileSync(path));

test("file types are detected from content", () => {
  const cases: [Uint8Array, string][] = [
    [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), "png"], [new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "jpeg"], [te.encode("GIF89a"), "gif"],
    [te.encode("RIFF\0\0\0\0WEBPVP8 "), "webp"], [te.encode("RIFF\0\0\0\0WAVEfmt "), "wav"], [te.encode("%PDF-1.7\n"), "pdf"], [te.encode("MZ\x90\0"), "exe"],
    [new Uint8Array([0x7f, 0x45, 0x4c, 0x46]), "elf"], [new Uint8Array([0x1f, 0x8b, 8]), "gzip"], [te.encode("Rar!\x1a\x07\0"), "rar"],
    [new Uint8Array([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]), "7z"], [te.encode("\0\0\0\x20ftypisom"), "mp4"], [te.encode("\0\0\0\x18ftypheic"), "heic"],
    [te.encode("\0\0\0\x1cftypavif"), "avif"], [te.encode("fLaC"), "flac"], [te.encode("OggS"), "ogg"], [te.encode("ID3\x04"), "mp3"], [te.encode("wOF2"), "woff2"],
    [te.encode('{"a":[1,2]}'), "json"], [te.encode("<!DOCTYPE html><html>"), "html"], [te.encode("<?xml version='1.0'?><svg xmlns='x'/>"), "svg"],
    [te.encode("name,age\nA,1\nB,2"), "csv"], [te.encode("-----BEGIN CERTIFICATE-----\nMII"), "pem"], [te.encode("#!/bin/sh\necho hi"), "script"], [te.encode("hello there"), "text"],
    [new Uint8Array(), "empty"], [new Uint8Array([0, 1, 2, 3, 250, 251, 252]), "binary"], [te.encode("SQLite format 3\0"), "sqlite"],
  ];
  for (const [bytes, type] of cases) assert.equal(D.detectType(bytes).type, type, type);
  assert.equal(D.detectType(file("node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf")).type, "ttf");
  assert.equal(D.detectType(file("app/fonts/inter-latin-variable.woff2")).type, "woff2");
  // ZIP-based formats are told apart by what's inside.
  assert.equal(D.detectType(zipSync({ "word/document.xml": te.encode("<w/>"), "[Content_Types].xml": te.encode("x") })).type, "docx");
  assert.equal(D.detectType(zipSync({ mimetype: [te.encode("application/epub+zip"), { level: 0 }], "OEBPS/a.xhtml": te.encode("x") })).type, "epub");
  assert.equal(D.detectType(zipSync({ "AndroidManifest.xml": te.encode("x") })).type, "apk");
  assert.equal(D.detectType(zipSync({ "a.txt": te.encode("x") })).type, "zip");
  const exe = D.detectType(te.encode("MZ"));
  assert.equal(D.extensionMismatch("invoice.pdf", exe), true);
  assert.equal(D.extensionMismatch("setup.exe", exe), false);
  assert.equal(D.extensionMismatch("notes.txt", D.detectType(te.encode("plain"))), false);
  assert.equal(D.doubleExtension("photo.jpg.exe"), true); assert.equal(D.doubleExtension("photo.jpg"), false);
  assert.equal(D.entropy(new Uint8Array(256).map((_, i) => i)), 8); assert.equal(D.entropy(new Uint8Array(100)), 0);
  assert.deepEqual(D.printableStrings(te.encode("\0\0hello world\0ab\0secret!")), ["hello world", "secret!"]);
  assert.equal(D.formatBytes(1536), "1.50 KB");
});

test("file encryption round-trips and detects tampering", async () => {
  const data = new Uint8Array(C.CHUNK * 2 + 12345).map((_, i) => (i * 7) % 256);
  const meta = { name: "report.pdf", type: "application/pdf", size: data.length, modified: 1700000000000 };
  const progress: number[] = [];
  const enc = await C.encryptFile(new Blob([data]), meta, "pässword", (p) => progress.push(p), 10_000);
  assert.ok(await C.isEncrypted(enc));
  assert.deepEqual(progress.at(-1), 1);
  const out = await C.decryptFile(enc, "pa\u0308ssword"); // the same password typed with a combining accent
  assert.deepEqual(out.meta, meta);
  assert.deepEqual(new Uint8Array(await out.blob.arrayBuffer()), data);
  const bytes = new Uint8Array(await enc.arrayBuffer());
  await assert.rejects(C.decryptFile(enc, "wrong"), /Wrong password/);
  const flipped = bytes.slice(); flipped[bytes.length - 100] ^= 1;
  await assert.rejects(C.decryptFile(new Blob([flipped]), "pässword"), /changed or damaged/);
  await assert.rejects(C.decryptFile(new Blob([bytes.slice(0, bytes.length - 5000)]), "pässword"), /truncated/);
  // Dropping the final chunk entirely: the previous chunk wasn't sealed as "last", so it fails.
  const lastLen = new DataView(bytes.buffer).getUint32(bytes.length - (12345 + 16) - 4);
  assert.equal(lastLen, 12345 + 16);
  await assert.rejects(C.decryptFile(new Blob([bytes.slice(0, bytes.length - (12345 + 16) - 4)]), "pässword"), /changed or damaged/);
  await assert.rejects(C.decryptFile(new Blob([te.encode("not encrypted at all, just some text here....")]), "x"), /isn’t a file encrypted/);
  // Two encryptions of the same file differ (random salt and IV).
  const again = new Uint8Array(await (await C.encryptFile(new Blob([data]), meta, "pässword", undefined, 10_000)).arrayBuffer());
  assert.notDeepEqual(again.slice(0, 64), bytes.slice(0, 64));
  const empty = await C.encryptFile(new Blob([]), { ...meta, size: 0 }, "pw", undefined, 10_000);
  assert.equal((await C.decryptFile(empty, "pw")).blob.size, 0);
  assert.ok(C.passwordStrength("correct horse battery staple").score >= 3);
  assert.ok(C.passwordStrength("password1").score <= 1);
});

test("archives: ZIP listing and extraction, TAR, gzip, and safety", () => {
  const zip = A.createZip([
    { path: "docs/readme.txt", data: te.encode("hello ".repeat(500)), modified: new Date(2024, 4, 1, 12, 30, 10).getTime() },
    { path: "docs/readme.txt", data: te.encode("second") }, { path: "photo.jpg", data: new Uint8Array([0xff, 0xd8, 0xff, 1, 2]) }, { path: "ü/naïve.txt", data: te.encode("utf-8 names") },
  ], 9);
  const o = A.openArchive(zip, "a.zip");
  assert.equal(o.archive.kind, "zip");
  assert.deepEqual(o.archive.entries.map((e) => e.path), ["docs/readme.txt", "docs/readme (2).txt", "photo.jpg", "ü/naïve.txt"]);
  const readme = o.archive.entries[0];
  assert.deepEqual([readme.size, readme.method, readme.compressed < 100], [3000, 8, true]);
  assert.deepEqual([readme.modified?.getFullYear(), readme.modified?.getMonth(), readme.modified?.getHours(), readme.modified?.getMinutes()], [2024, 4, 12, 30]);
  assert.equal(o.archive.entries[2].method, 0, "JPEGs are stored, not recompressed");
  assert.equal(new TextDecoder().decode(A.extract(o, readme)), "hello ".repeat(500));
  assert.equal(new TextDecoder().decode(A.extract(o, o.archive.entries[3])), "utf-8 names");
  const tree = A.buildTree(o.archive.entries);
  assert.deepEqual(tree.children.map((c) => [c.name, c.dir, c.files]), [["docs", true, 2], ["ü", true, 1], ["photo.jpg", false, 0]]);
  // Unsafe paths are flagged and neutralized.
  const evil = A.openArchive(zipSync({ "../../etc/passwd": te.encode("x") }), "evil.zip");
  assert.ok(evil.archive.warnings.some((w) => w.includes("outside the archive")));
  assert.equal(A.safePath("../../C:/Users/./x\\y.txt"), "Users/x/y.txt");
  // A big, highly compressible entry is reported as a possible zip bomb.
  const bomb = A.openArchive(zipSync({ "zeros.bin": [new Uint8Array(600 * 1024 * 1024), { level: 9 }] }), "bomb.zip");
  assert.ok(bomb.archive.warnings.some((w) => w.includes("zip bomb")));
  // gzip with a stored file name, and a .tar.gz.
  const gz = A.openArchive(gzipSync(te.encode("log line"), { filename: "server.log" }), "x.gz");
  assert.deepEqual([gz.archive.kind, gz.archive.entries[0].name, new TextDecoder().decode(A.extract(gz, gz.archive.entries[0]))], ["gzip", "server.log", "log line"]);
  const tar = makeTar([["dir/a.txt", "alpha"], ["dir/b.txt", "bravo bravo"]]);
  const t = A.openArchive(tar, "x.tar");
  assert.deepEqual(t.archive.entries.map((e) => [e.path, e.size]), [["dir/a.txt", 5], ["dir/b.txt", 11]]);
  assert.equal(new TextDecoder().decode(A.extract(t, t.archive.entries[1])), "bravo bravo");
  const tgz = A.openArchive(gzipSync(tar), "x.tgz");
  assert.equal(tgz.archive.kind, "tar.gz");
  assert.equal(new TextDecoder().decode(A.extract(tgz, tgz.archive.entries[0])), "alpha");
  assert.throws(() => A.openArchive(te.encode("Rar!\x1a\x07\0 more"), "x.rar"), /RAR archives aren’t supported/);
  assert.throws(() => A.openArchive(te.encode("PK\x03\x04 broken"), "x.zip"), /damaged/);
});
function makeTar(files: [string, string][]) {
  const blocks: Uint8Array[] = [];
  for (const [name, text] of files) {
    const h = new Uint8Array(512), data = te.encode(text);
    h.set(te.encode(name)); h.set(te.encode("0000644\0"), 100); h.set(te.encode(data.length.toString(8).padStart(11, "0") + "\0"), 124);
    h.set(te.encode("14600000000\0"), 136); h[156] = 0x30; h.set(te.encode("ustar\x0000"), 257);
    h.set(te.encode("        "), 148); const sum = h.reduce((a, b) => a + b, 0); h.set(te.encode(sum.toString(8).padStart(6, "0") + "\0 "), 148);
    blocks.push(h, new Uint8Array(Math.ceil(data.length / 512) * 512).map((_, i) => data[i] ?? 0));
  }
  blocks.push(new Uint8Array(1024));
  const out = new Uint8Array(blocks.reduce((s, b) => s + b.length, 0)); let off = 0; for (const b of blocks) { out.set(b, off); off += b.length; }
  return out;
}

test("batch rename patterns", () => {
  const files = [{ name: "IMG_0001.JPG", size: 2_000_000, modified: new Date(2024, 4, 3, 9, 7, 5).getTime() }, { name: "IMG_0002.JPG", size: 10, modified: new Date(2024, 4, 4).getTime(), folder: "trip/day 2" }, { name: ".gitignore", size: 1, modified: 0 }];
  assert.deepEqual(R.renameAll(files, { ...R.defaultRename, pattern: "Trip {date} {n}" }).map((r) => r.to), ["Trip 2024-05-03 01.jpg", "Trip 2024-05-04 02.jpg", "Trip 1970-01-01 03"].map((x, i) => i === 2 ? `Trip ${new Date(0).getFullYear()}-${String(new Date(0).getMonth() + 1).padStart(2, "0")}-${String(new Date(0).getDate()).padStart(2, "0")} 03` : x));
  assert.deepEqual(R.renameAll(files.slice(0, 2), { ...R.defaultRename, pattern: "same" }).map((r) => r.to), ["same.jpg", "same (2).jpg"]);
  assert.deepEqual(R.renameAll(files.slice(0, 2), { ...R.defaultRename, find: "img_", replace: "Photo " }).map((r) => r.to), ["Photo 0001.jpg", "Photo 0002.jpg"]);
  assert.deepEqual(R.renameAll(files.slice(0, 1), { ...R.defaultRename, find: "(\\d+)", replace: "#$1", regex: true }).map((r) => r.to), ["IMG_#0001.jpg"]);
  assert.equal(R.renameAll(files.slice(1, 2), { ...R.defaultRename, pattern: "{folder} {n:4}", start: 7, extension: "upper" })[0].to, "day 2 0007.JPG");
  assert.equal(R.renameAll([{ name: "My Café Photo!.png", size: 1, modified: 0 }], { ...R.defaultRename, case: "slug" })[0].to, "my-cafe-photo.png");
  assert.equal(R.renameAll([{ name: "a.txt", size: 1, modified: 0 }], { ...R.defaultRename, pattern: "x:y?" })[0].to, "x_y_.txt", "characters Windows refuses are replaced");
  assert.equal(R.validatePattern("{name} {oops}"), "Unknown token: {oops}");
  assert.ok(R.renameAll(files, { ...R.defaultRename, find: "(", regex: true })[0].error);
  assert.deepEqual(R.splitName("archive.tar.gz"), { base: "archive.tar", ext: ".gz" });
});

test("folder summaries, trees, and byte comparison", () => {
  const files = [{ path: "root/a/x.jpg", size: 500, modified: 2 }, { path: "root/a/y.png", size: 300, modified: 3 }, { path: "root/b/notes.txt", size: 100, modified: 1 }, { path: "root/.git/HEAD", size: 0, modified: 4 }];
  const s = S.summarize(files);
  assert.deepEqual([s.total, s.count, s.folders, s.depth], [900, 4, 4, 2]);
  assert.deepEqual(s.byGroup.map((g) => [g.name, g.size]), [["Images", 800], ["Documents", 100], ["No extension", 0]]);
  assert.deepEqual([s.empty, s.hidden, s.largest[0].path, s.newest?.path], [["root/.git/HEAD"], ["root/.git/HEAD"], "root/a/x.jpg", "root/.git/HEAD"]);
  const tree = S.folderTree(files);
  assert.deepEqual([tree.name, tree.size, tree.files, tree.children.map((c) => c.name)], ["root", 900, 4, ["a", "b", ".git"]]);
  const text = S.treeText(tree, (n) => `${n}B`);
  assert.ok(text.startsWith("root (900B, 4 files)\n├── a/ (800B)\n│   ├── x.jpg (500B)"));
  assert.deepEqual(S.compareBytes(te.encode("hello"), te.encode("hello")), { identical: true, first: -1, differing: 0, extra: 0 });
  assert.deepEqual(S.compareBytes(te.encode("hello"), te.encode("help!!")), { identical: false, first: 3, differing: 2, extra: 1 });
  assert.deepEqual(S.compareBytes(te.encode("ab"), te.encode("abc")).first, 2);
  assert.equal(S.hexRows(te.encode("ABCDEFGHIJKLMNOPQRSTUVWXYZ"), 20)[0].text, "ABCDEFGHIJKLMNOP");
});

/** A byte source that cycles through fixed values, to test the generators deterministically. */
const fixedBytes = (values: number[]): G.RandomBytes => { let i = 0; return (n) => Uint8Array.from({ length: n }, () => values[i++ % values.length]); };

test("secret generators", () => {
  assert.equal(effShortWords.length, 1296);
  assert.equal(new Set(effShortWords).size, 1296);
  for (let i = 0; i < 200; i++) {
    const p = G.password({ length: 12, lower: true, upper: true, digits: true, symbols: true, avoidAmbiguous: true });
    assert.equal(p.length, 12);
    assert.ok(/[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p) && /[^A-Za-z0-9]/.test(p), p);
    assert.ok(!/[Il1O0o]/.test(p), p);
  }
  assert.throws(() => G.password({ length: 2, lower: true, upper: true, digits: true, symbols: false, avoidAmbiguous: false }), /at least 3/);
  assert.throws(() => G.password({ length: 10, lower: false, upper: false, digits: false, symbols: false, avoidAmbiguous: false }), /at least one/);
  assert.equal(Math.round(G.passwordBits({ length: 20, lower: true, upper: true, digits: true, symbols: true, avoidAmbiguous: false })), 129);
  const phrase = G.passphrase({ words: 5, separator: "-", capitalize: true, number: true });
  assert.equal(phrase.split("-").length, 5); assert.equal((phrase.match(/\d/g) ?? []).length, 1);
  assert.ok(phrase.split("-").every((w) => effShortWords.includes(w.replace(/\d$/, "").toLowerCase())));
  assert.equal(Math.round(G.passphraseBits({ words: 5, separator: "-", capitalize: true, number: false })), 52);
  for (const weak of ["1111", "1234", "4321", "9012", "1212", "1990", "123123"]) assert.ok(G.weakPin(weak), weak);
  for (const fine of ["7391", "4829", "860215"]) assert.ok(!G.weakPin(fine), fine);
  for (let i = 0; i < 100; i++) assert.ok(!G.weakPin(G.pin(4, true)));
  assert.equal(G.randomKey(4, "hex", fixedBytes([0xde, 0xad, 0xbe, 0xef])), "deadbeef");
  assert.equal(G.randomKey(3, "base64", fixedBytes([0xfb, 0xff, 0xfe])), "+//+");
  assert.equal(G.randomKey(3, "base64url", fixedBytes([0xfb, 0xff, 0xfe])), "-__-");
  // Rejection sampling: a value that would bias the result is skipped.
  assert.equal(G.randomIndex(10, fixedBytes([0xff, 0xff, 0xff, 0xff, 0, 0, 0, 7])), 7);
  assert.equal(G.crackTime(30, 1e10), "instantly");
  assert.match(G.crackTime(80, 1e10), /million years/);
  assert.equal(G.strengthLabel(130), "Excellent");
});

test("token inspector", async () => {
  const now = Date.UTC(2026, 11, 5) / 1000;
  const jwt = await signJwt({ sub: "1", iat: now - 60, exp: now - 10, password: "x" }, "HS256", "secret");
  const r = T.inspectToken("Bearer " + jwt, now * 1000);
  assert.equal(r.type, "jwt");
  if (r.type === "jwt") {
    assert.equal(r.algorithm, "HS256");
    assert.equal(r.times.find((t) => t.claim === "exp")?.problem, "Expired");
    assert.ok(r.warnings.some((w) => w.includes("sensitive")));
  }
  const unsigned = T.inspectToken("eyJhbGciOiJub25lIn0.eyJzdWIiOiIxIn0.");
  assert.ok(unsigned.type === "jwt" && unsigned.warnings.some((w) => w.includes("Unsigned")));
  assert.ok(unsigned.type === "jwt" && unsigned.warnings.some((w) => w.includes("No expiry")));
  const keys: [string, string][] = [["ghp_" + "a1".repeat(18), "GitHub"], ["sk_live_" + "x".repeat(24), "Stripe"], ["AKIA" + "ABCDEFGHIJKLMNOP", "AWS"], ["AIza" + "x".repeat(35), "Google"], ["xoxb-123456789012-abcdef", "Slack"], ["sk-ant-api03-" + "x".repeat(30), "Anthropic"], ["sk-proj-" + "x".repeat(40), "OpenAI"]];
  for (const [k, provider] of keys) { const res = T.inspectToken(k); assert.ok(res.type === "key" && res.key.provider === provider, provider); }
  const pk = T.inspectToken("pk_live_" + "x".repeat(24));
  assert.ok(pk.type === "key" && !pk.key.secret && pk.warnings.length === 0, "publishable keys are meant to be public");
  const b64 = T.inspectToken("aGVsbG8gd29ybGQgdGhpcyBpcyBiYXNlNjQ=");
  assert.ok(b64.type === "encoded" && b64.decodedText === "hello world this is base64");
  const hex = T.inspectToken("6b12fd6de82e982869d8699b4e096053");
  assert.ok(hex.type === "encoded" && hex.encoding === "Hex" && hex.entropyBits === 128);
  assert.equal(T.inspectToken("hello!").type, "unknown");
});

test("SVG detection stays fast on many comments", () => {
  const svg = new TextEncoder().encode('<?xml version="1.0"?>\n<!-- a --><!-- b -->\n<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  assert.equal(D.detectType(svg).type, "svg");
  // Each comment can be matched only one way, so many comments without an <svg> fail quickly.
  const start = performance.now();
  D.detectType(new TextEncoder().encode("<!---->".repeat(140) + "x"));
  assert.ok(performance.now() - start < 100);
});
