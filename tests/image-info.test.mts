import assert from "node:assert/strict";
import test from "node:test";
import { imageFormat, jpegOrientation, orientationSegment, stripJpeg, stripMetadata, stripPng, stripWebp } from "../lib/image-metadata.ts";
import { appIcons, encodeIco, favicon, initials, readIco } from "../lib/image-icons.ts";
import { aspectRatio, asciiArt, asciiRows, brightnessOf, exportPalette, extractPalette, formatColor, readableOn, toHsl } from "../lib/image-colors.ts";

const bytes = (...parts: (number[] | string)[]) => new Uint8Array(parts.flatMap((part) => typeof part === "string" ? [...part].map((c) => c.charCodeAt(0)) : part));
const segment = (marker: number, body: number[]) => [0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body];
const text = (value: string) => [...value].map((c) => c.charCodeAt(0));

// An EXIF block with orientation 6 and a camera make, like a phone photo.
const exif = [...text("Exif\0\0"), 0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 2, 0, 0x0f, 0x01, 2, 0, 4, 0, 0, 0, ...text("ACME"), 0x12, 0x01, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0];
const jfif = segment(0xe0, [...text("JFIF\0"), 1, 1, 0, 0, 1, 0, 1, 0, 0]);
const photo = bytes([0xff, 0xd8], jfif, segment(0xe1, exif), segment(0xe1, text("http://ns.adobe.com/xap/1.0/\0<x:xmpmeta/>")),
  segment(0xe2, [...text("ICC_PROFILE\0"), 1, 1, 9, 9, 9]), segment(0xed, text("Photoshop 3.0\0IPTC")), segment(0xfe, text("hello")),
  segment(0xee, text("Adobe\0\0\0\0\0\0\0")), segment(0xdb, [0, ...Array(64).fill(1)]), segment(0xda, [1, 1, 0, 0, 63, 0]), [1, 2, 3, 0xff, 0x00, 4], [0xff, 0xd9]);

test("detects formats from their signatures", () => {
  assert.equal(imageFormat(photo), "jpeg");
  assert.equal(imageFormat(bytes([0x89], "PNG\r\n")), "png");
  assert.equal(imageFormat(bytes("RIFF", [0, 0, 0, 0], "WEBP")), "webp");
  assert.equal(imageFormat(bytes("GIF89a")), "gif");
  assert.equal(imageFormat(bytes([1, 2, 3, 4])), null);
});

test("JPEG metadata is removed without touching the image data", () => {
  assert.equal(jpegOrientation(photo), 6);
  const { bytes: out, removed } = stripJpeg(photo, { keepOrientation: false, keepColorProfile: false });
  assert.deepEqual(removed.map((item) => item.name).sort(), ["Color profile (ICC)", "Comment", "EXIF (camera, date, location)", "IPTC / Photoshop", "XMP"]);
  const kept = Buffer.from(out);
  assert.ok(!kept.includes("ACME") && !kept.includes("xmpmeta") && !kept.includes("hello") && !kept.includes("IPTC"));
  assert.ok(kept.includes("JFIF") && kept.includes("Adobe"), "JFIF and Adobe segments stay");
  assert.deepEqual([...out.subarray(-8)], [1, 2, 3, 0xff, 0x00, 4, 0xff, 0xd9], "scan data is copied byte for byte");
  assert.equal(jpegOrientation(out), 1);
});

test("keeping orientation writes a tiny EXIF with only the orientation, right after JFIF", () => {
  const { bytes: out } = stripJpeg(photo, { keepOrientation: true, keepColorProfile: true });
  assert.equal(jpegOrientation(out), 6);
  assert.ok(!Buffer.from(out).includes("ACME"));
  assert.ok(Buffer.from(out).includes("ICC_PROFILE"));
  assert.deepEqual([...out.subarray(2, 2 + jfif.length)], jfif);
  assert.deepEqual([...out.subarray(2 + jfif.length, 2 + jfif.length + 4)], [0xff, 0xe1, 0, orientationSegment(6).length - 2]);
  // An upright photo needs no EXIF at all.
  const upright = bytes([0xff, 0xd8], segment(0xe0, text("JFIF\0")), segment(0xda, [0]), [5, 0xff, 0xd9]);
  assert.equal(stripJpeg(upright, { keepOrientation: true, keepColorProfile: true }).bytes.length, upright.length);
});

const crc = (data: Uint8Array) => { let c = ~0; for (const b of data) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
const chunk = (type: string, data: number[]) => { const body = bytes(type, data); const len = data.length; const sum = crc(body); return [len >>> 24, (len >> 16) & 255, (len >> 8) & 255, len & 255, ...body, sum >>> 24, (sum >> 16) & 255, (sum >> 8) & 255, sum & 255]; };

test("PNG text, EXIF, and time chunks are removed; transparency and color chunks stay", () => {
  const png = bytes([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10], chunk("IHDR", Array(13).fill(0)), chunk("tEXt", text("Author\0Me")), chunk("iCCP", text("p\0\0x")),
    chunk("eXIf", [1, 2]), chunk("tRNS", [0]), chunk("tIME", Array(7).fill(1)), chunk("IDAT", [9, 9]), chunk("IEND", []));
  const keep = stripPng(png, { keepColorProfile: true });
  const out = Buffer.from(keep.bytes);
  assert.ok(!out.includes("Author") && !out.includes("eXIf") && !out.includes("tIME"));
  assert.ok(out.includes("iCCP") && out.includes("tRNS") && out.includes("IDAT") && out.includes("IEND"));
  assert.equal(keep.removed.length, 3);
  assert.ok(!Buffer.from(stripPng(png, { keepColorProfile: false }).bytes).includes("iCCP"));
});

test("WebP EXIF and XMP chunks are removed and the header flags and size updated", () => {
  const webpChunk = (type: string, data: number[]) => [...text(type), data.length & 255, (data.length >> 8) & 255, 0, 0, ...data, ...(data.length & 1 ? [0] : [])];
  const body = [...text("WEBP"), ...webpChunk("VP8X", [0x2c, 0, 0, 0, 0, 0, 0, 0, 0, 0]), ...webpChunk("ICCP", [1, 2, 3, 4]), ...webpChunk("VP8L", [5, 6, 7]), ...webpChunk("EXIF", [8, 8, 8]), ...webpChunk("XMP ", [9, 9])];
  const webp = bytes("RIFF", [body.length & 255, (body.length >> 8) & 255, 0, 0], body);
  const { bytes: out, removed } = stripWebp(webp, { keepColorProfile: true });
  assert.deepEqual(removed.map((item) => item.name), ["EXIF (camera, date, location)", "XMP"]);
  assert.equal(new DataView(out.buffer).getUint32(4, true), out.length - 8);
  assert.equal(out[20], 0x20, "only the ICC flag remains");
  assert.ok(!Buffer.from(out).includes("EXIF") && Buffer.from(out).includes("VP8L"));
  assert.equal(stripMetadata(bytes("GIF89a"), { keepOrientation: true, keepColorProfile: true }), null);
});

test("ICO files hold every PNG size with a valid directory", () => {
  const pngs = [{ size: 256, png: new Uint8Array([1, 2, 3]) }, { size: 16, png: new Uint8Array([4]) }, { size: 32, png: new Uint8Array([5, 6]) }];
  const ico = encodeIco(pngs);
  const entries = readIco(ico);
  assert.deepEqual(entries.map((entry) => [entry.width, entry.bytes]), [[16, 1], [32, 2], [256, 3]]);
  assert.equal(entries[0].offset, 6 + 3 * 16);
  assert.deepEqual([...ico.subarray(entries[2].offset, entries[2].offset + 3)], [1, 2, 3]);
  assert.equal(ico.length, 6 + 48 + 6);
  assert.throws(() => encodeIco([{ size: 512, png: new Uint8Array(1) }]));
});

test("icon packs list the expected files", () => {
  assert.deepEqual(favicon.files.map((file) => file.size), [48, 16, 32, 180, 192, 512]);
  assert.match(favicon.manifest("My App", "#112233"), /"theme_color": "#112233"/);
  const files = appIcons.files(true);
  assert.ok(files.some((file) => file.path === "android/mipmap-xxxhdpi/ic_launcher_round.png" && file.size === 192));
  assert.equal(appIcons.files(false).filter((file) => file.path.includes("round")).length, 0);
  assert.equal(JSON.parse(appIcons.contents).images[0].filename, "AppIcon-1024.png");
});

test("initials keep emoji and combined characters whole", () => {
  assert.equal(initials("svakit tools"), "SV");
  assert.equal(initials("👩‍💻 dev"), "👩‍💻D");
  assert.equal(initials("ñ", 1), "Ñ");
  assert.equal(initials("   "), "");
});

const pixels = (colors: [number, number, number, number][], counts: number[]) => {
  const out: number[] = [];
  colors.forEach((color, index) => { for (let n = 0; n < counts[index]; n++) out.push(...color); });
  return new Uint8ClampedArray(out);
};

test("palette extraction finds the main colors in order of coverage, ignoring transparency", () => {
  const image = pixels([[250, 10, 10, 255], [10, 10, 250, 255], [0, 255, 0, 0]], [600, 300, 500]);
  const palette = extractPalette(image, 2);
  assert.equal(palette.length, 2);
  assert.deepEqual(palette[0].rgb, [250, 10, 10]);
  assert.deepEqual(palette[1].rgb, [10, 10, 250]);
  assert.ok(Math.abs(palette[0].share - 2 / 3) < 0.01);
  // Asking for more colors than exist returns only the distinct ones.
  assert.equal(extractPalette(image, 6).length, 2);
  assert.deepEqual(extractPalette(pixels([[1, 2, 3, 0]], [10]), 3), []);
  assert.deepEqual(extractPalette(image, 2), palette, "deterministic");
});

test("colors format as hex, rgb, and hsl, and exports cover each syntax", () => {
  assert.equal(formatColor([255, 128, 0], "hex"), "#ff8000");
  assert.equal(formatColor([255, 128, 0], "rgb"), "rgb(255, 128, 0)");
  assert.deepEqual(toHsl([255, 0, 0]), [0, 100, 50]);
  assert.equal(formatColor([128, 128, 128], "hsl"), "hsl(0, 0%, 50%)");
  assert.equal(readableOn([255, 255, 0]), "#000000");
  assert.equal(readableOn([20, 20, 80]), "#ffffff");
  assert.equal(exportPalette([[255, 0, 0], [0, 0, 255]], "css"), ":root {\n  --color-1: #ff0000;\n  --color-2: #0000ff;\n}\n");
  assert.match(exportPalette([[255, 0, 0]], "tailwind"), /--color-palette-100: #ff0000;/);
  assert.deepEqual(JSON.parse(exportPalette([[0, 0, 0]], "json")), ["#000000"]);
});

test("ASCII art maps dark pixels to dense characters", () => {
  assert.equal(asciiArt([0, 1, 0.5, 1], 2, 2, " .#", false), "#\n.");
  assert.equal(asciiArt([0, 1], 2, 1, " .#", true), "  #".slice(1));
  assert.equal(asciiRows(200, 100, 80), 20);
  const bright = brightnessOf(new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 0]));
  assert.deepEqual([...bright], [0, 1], "transparent counts as white");
});

test("aspect ratios reduce exactly and name close common ratios", () => {
  assert.deepEqual(aspectRatio(1920, 1080), { exact: "16:9", near: null });
  assert.deepEqual(aspectRatio(1366, 768), { exact: "683:384", near: "16:9" });
  assert.deepEqual(aspectRatio(1000, 1000), { exact: "1:1", near: null });
});
