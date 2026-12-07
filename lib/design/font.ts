// Reads font metadata from TTF, OTF, WOFF, and WOFF2 files: names, metrics, the characters it covers,
// variable axes, and OpenType features. Glyph outlines are left to the browser (FontFace).

import { unzlibSync } from "fflate";

export class FontError extends Error {}

export type FontInfo = {
  format: "TrueType" | "OpenType (CFF)" | "WOFF" | "WOFF2";
  flavor: "TrueType" | "CFF";
  names: Record<string, string>;
  unitsPerEm: number; glyphs: number; weight: number; width: number; italic: boolean; monospace: boolean;
  ascender: number; descender: number; lineGap: number; xHeight: number | null; capHeight: number | null;
  embedding: string; codePoints: number[];
  axes: { tag: string; name: string; min: number; default: number; max: number }[];
  instances: { name: string; coords: Record<string, number> }[];
  features: string[]; tables: string[]; collection: boolean;
};

type Tables = Map<string, DataView>;
const tag = (v: DataView, at: number) => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
const fixed = (v: DataView, at: number) => v.getInt32(at) / 65536;

function sfntTables(view: DataView, offset = 0): Tables {
  const count = view.getUint16(offset + 4), tables: Tables = new Map();
  for (let i = 0; i < count; i++) {
    const at = offset + 12 + i * 16, start = view.getUint32(at + 8), length = view.getUint32(at + 12);
    if (start + length <= view.byteLength) tables.set(tag(view, at), new DataView(view.buffer, view.byteOffset + start, length));
  }
  return tables;
}

function woffTables(view: DataView): Tables {
  const count = view.getUint16(12), tables: Tables = new Map();
  for (let i = 0; i < count; i++) {
    const at = 44 + i * 20, start = view.getUint32(at + 4), compLength = view.getUint32(at + 8), origLength = view.getUint32(at + 12);
    const bytes = new Uint8Array(view.buffer, view.byteOffset + start, compLength);
    const data = compLength < origLength ? unzlibSync(bytes) : bytes.slice();
    tables.set(tag(view, at), new DataView(data.buffer, data.byteOffset, data.byteLength));
  }
  return tables;
}

const woff2Known = "cmap head hhea hmtx maxp name OS/2 post cvt  fpgm glyf loca prep CFF  VORG EBDT EBLC gasp hdmx kern LTSH PCLT VDMX vhea vmtx BASE GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL SVG  sbix acnt avar bdat bloc bsln cvar fdsc feat fmtx fvar gvar hsty just lcar mort morx opbd prop trak Zapf Silf Glat Gloc Feat Sill".match(/.{4}\s?/g)!.map((t) => t.slice(0, 4));

/** WOFF2 compresses all tables as one Brotli stream; only glyf, loca, and hmtx are transformed, which we skip. */
async function woff2Tables(view: DataView, brotli: (data: Uint8Array) => Promise<Uint8Array>): Promise<Tables> {
  const count = view.getUint16(12), compressedSize = view.getUint32(20);
  if (tag(view, 4) === "ttcf") throw new FontError("WOFF2 font collections aren’t supported. Open a single font.");
  let at = 48;
  const base128 = () => { let value = 0; for (let i = 0; i < 5; i++) { const b = view.getUint8(at++); value = value * 128 + (b & 0x7f); if (!(b & 0x80)) return value; } throw new FontError("This WOFF2 file is damaged."); };
  const entries: { tag: string; length: number }[] = [];
  for (let i = 0; i < count; i++) {
    const flags = view.getUint8(at++);
    const name = (flags & 0x3f) === 63 ? (at += 4, tag(view, at - 4)) : woff2Known[flags & 0x3f];
    const origLength = base128(), version = (flags >> 6) & 3;
    const transformed = name === "glyf" || name === "loca" ? version === 0 : version !== 0;
    entries.push({ tag: name, length: transformed ? base128() : origLength });
  }
  const data = await brotli(new Uint8Array(view.buffer, view.byteOffset + at, compressedSize));
  const tables: Tables = new Map();
  let offset = 0;
  for (const entry of entries) {
    if (offset + entry.length <= data.byteLength) tables.set(entry.tag, new DataView(data.buffer, data.byteOffset + offset, entry.length));
    offset += entry.length;
  }
  return tables;
}

const nameIds: Record<number, string> = { 0: "Copyright", 1: "Family", 2: "Style", 3: "Unique ID", 4: "Full name", 5: "Version", 6: "PostScript name", 7: "Trademark", 8: "Manufacturer", 9: "Designer", 10: "Description", 11: "Vendor URL", 12: "Designer URL", 13: "License", 14: "License URL", 16: "Typographic family", 17: "Typographic style", 19: "Sample text" };

function readNames(v: DataView | undefined) {
  const names: Record<number, string> = {};
  if (!v) return names;
  const count = v.getUint16(2), storage = v.getUint16(4);
  const score = (platform: number, encoding: number, language: number) => platform === 3 && (encoding === 1 || encoding === 10) ? (language === 0x409 ? 3 : 2) : platform === 0 ? 2 : platform === 1 && encoding === 0 ? (language === 0 ? 1 : 0) : -1;
  const best: Record<number, number> = {};
  for (let i = 0; i < count; i++) {
    const at = 6 + i * 12, platform = v.getUint16(at), encoding = v.getUint16(at + 2), language = v.getUint16(at + 4), id = v.getUint16(at + 6);
    const length = v.getUint16(at + 8), offset = storage + v.getUint16(at + 10), s = score(platform, encoding, language);
    if (s < 0 || s <= (best[id] ?? -1) || offset + length > v.byteLength) continue;
    let text = "";
    if (platform === 1) for (let k = 0; k < length; k++) text += String.fromCharCode(v.getUint8(offset + k));
    else { const units: number[] = []; for (let k = 0; k + 1 < length; k += 2) units.push(v.getUint16(offset + k)); text = String.fromCharCode(...units); }
    best[id] = s; names[id] = text;
  }
  return names;
}

function readCmap(v: DataView | undefined): number[] {
  if (!v) return [];
  const count = v.getUint16(2);
  let chosen = -1, chosenRank = -1;
  for (let i = 0; i < count; i++) {
    const at = 4 + i * 8, platform = v.getUint16(at), encoding = v.getUint16(at + 2), offset = v.getUint32(at + 4);
    if (offset + 2 > v.byteLength) continue;
    const format = v.getUint16(offset);
    const rank = format === 12 && (platform === 3 && encoding === 10 || platform === 0) ? 3 : format === 4 && (platform === 3 && (encoding === 1 || encoding === 0) || platform === 0) ? 2 : -1;
    if (rank > chosenRank) { chosen = offset; chosenRank = rank; }
  }
  if (chosen < 0) return [];
  const points = new Set<number>();
  const format = v.getUint16(chosen);
  if (format === 4) {
    const segments = v.getUint16(chosen + 6) / 2, ends = chosen + 14, starts = ends + segments * 2 + 2, deltas = starts + segments * 2, ranges = deltas + segments * 2;
    for (let s = 0; s < segments; s++) {
      const end = v.getUint16(ends + s * 2), start = v.getUint16(starts + s * 2), delta = v.getInt16(deltas + s * 2), rangeOffset = v.getUint16(ranges + s * 2);
      for (let c = start; c <= end && c !== 0xffff; c++) {
        let glyph: number;
        if (rangeOffset === 0) glyph = (c + delta) & 0xffff;
        else { const at = ranges + s * 2 + rangeOffset + (c - start) * 2; glyph = at + 1 < v.byteLength ? v.getUint16(at) : 0; if (glyph) glyph = (glyph + delta) & 0xffff; }
        if (glyph) points.add(c);
      }
    }
  } else if (format === 12) {
    const groups = v.getUint32(chosen + 12);
    for (let g = 0; g < groups; g++) {
      const at = chosen + 16 + g * 12, start = v.getUint32(at), end = Math.min(v.getUint32(at + 4), start + 0x10000);
      for (let c = start; c <= end; c++) points.add(c);
    }
  }
  return [...points].sort((a, b) => a - b);
}

function readFeatures(v: DataView | undefined) {
  if (!v || v.byteLength < 10) return [];
  const list = v.getUint16(6), count = v.getUint16(list), tags = new Set<string>();
  for (let i = 0; i < count; i++) tags.add(tag(v, list + 2 + i * 6));
  return [...tags];
}

function readFvar(v: DataView | undefined, names: Record<number, string>) {
  if (!v) return { axes: [], instances: [] };
  const axesOffset = v.getUint16(4), axisCount = v.getUint16(8), axisSize = v.getUint16(10), instanceCount = v.getUint16(12), instanceSize = v.getUint16(14);
  const axes = Array.from({ length: axisCount }, (_, i) => {
    const at = axesOffset + i * axisSize, t = tag(v, at);
    return { tag: t, name: names[v.getUint16(at + 18)] ?? axisNames[t] ?? t, min: fixed(v, at + 4), default: fixed(v, at + 8), max: fixed(v, at + 12) };
  });
  const instances = Array.from({ length: instanceCount }, (_, i) => {
    const at = axesOffset + axisCount * axisSize + i * instanceSize;
    return { name: names[v.getUint16(at)] ?? `Instance ${i + 1}`, coords: Object.fromEntries(axes.map((a, k) => [a.tag, fixed(v, at + 4 + k * 4)])) };
  });
  return { axes, instances };
}
export const axisNames: Record<string, string> = { wght: "Weight", wdth: "Width", ital: "Italic", slnt: "Slant", opsz: "Optical size", GRAD: "Grade" };

const embeddingOf = (fsType: number) => fsType & 0x2 ? "Restricted: may not be embedded" : fsType & 0x4 ? "Preview and print only" : fsType & 0x8 ? "Editable embedding allowed" : "Installable: no embedding restrictions";

/** Reads a font. `brotli` decompresses WOFF2 data (DecompressionStream in browsers, zlib in Node). */
export async function parseFont(buffer: ArrayBuffer, brotli?: (data: Uint8Array) => Promise<Uint8Array>): Promise<FontInfo> {
  if (buffer.byteLength < 12) throw new FontError("This file is too small to be a font.");
  const view = new DataView(buffer);
  const signature = tag(view, 0);
  let tables: Tables, format: FontInfo["format"], collection = false;
  if (signature === "wOFF") { tables = woffTables(view); format = "WOFF"; }
  else if (signature === "wOF2") {
    if (!brotli) throw new FontError("This browser can’t unpack WOFF2 details. The preview still works.");
    tables = await woff2Tables(view, brotli); format = "WOFF2";
  } else if (signature === "ttcf") { collection = true; tables = sfntTables(view, view.getUint32(12)); format = tables.has("CFF ") ? "OpenType (CFF)" : "TrueType"; }
  else if (signature === "OTTO" || signature === "true" || view.getUint32(0) === 0x00010000) { tables = sfntTables(view); format = signature === "OTTO" ? "OpenType (CFF)" : "TrueType"; }
  else throw new FontError("This isn’t a TTF, OTF, WOFF, or WOFF2 font.");
  const head = tables.get("head"), maxp = tables.get("maxp"), os2 = tables.get("OS/2"), hhea = tables.get("hhea"), post = tables.get("post");
  if (!head || !maxp) throw new FontError("This font is missing required tables and may be damaged.");
  const rawNames = readNames(tables.get("name"));
  const names = Object.fromEntries(Object.entries(rawNames).filter(([id]) => nameIds[Number(id)]).map(([id, text]) => [nameIds[Number(id)], text.trim()]).filter(([, text]) => text));
  const os2Version = os2 ? os2.getUint16(0) : 0;
  const { axes, instances } = readFvar(tables.get("fvar"), rawNames);
  return {
    format, flavor: tables.has("CFF ") || tables.has("CFF2") ? "CFF" : "TrueType", names, collection,
    unitsPerEm: head.getUint16(18), glyphs: maxp.getUint16(4),
    weight: os2 ? os2.getUint16(4) : 400, width: os2 ? os2.getUint16(6) : 5,
    italic: os2 ? !!(os2.getUint16(62) & 1) : !!(head.getUint16(44) & 2),
    monospace: post ? post.getUint32(12) !== 0 : false,
    ascender: os2 && os2.byteLength >= 72 ? os2.getInt16(68) : hhea?.getInt16(4) ?? 0,
    descender: os2 && os2.byteLength >= 72 ? os2.getInt16(70) : hhea?.getInt16(6) ?? 0,
    lineGap: os2 && os2.byteLength >= 74 ? os2.getInt16(72) : hhea?.getInt16(8) ?? 0,
    xHeight: os2 && os2Version >= 2 && os2.byteLength >= 90 ? os2.getInt16(86) : null,
    capHeight: os2 && os2Version >= 2 && os2.byteLength >= 90 ? os2.getInt16(88) : null,
    embedding: os2 ? embeddingOf(os2.getUint16(8)) : "Unknown",
    codePoints: readCmap(tables.get("cmap")), axes, instances,
    features: [...new Set([...readFeatures(tables.get("GSUB")), ...readFeatures(tables.get("GPOS"))])].sort(),
    tables: [...tables.keys()].sort(),
  };
}

const featureNames: Record<string, string> = {
  liga: "Standard ligatures", dlig: "Discretionary ligatures", calt: "Contextual alternates", kern: "Kerning", smcp: "Small caps", c2sc: "Caps to small caps",
  tnum: "Tabular numbers", pnum: "Proportional numbers", onum: "Old-style numbers", lnum: "Lining numbers", zero: "Slashed zero", frac: "Fractions",
  sups: "Superscript", subs: "Subscript", ordn: "Ordinals", case: "Case-sensitive forms", salt: "Stylistic alternates", swsh: "Swashes", mark: "Mark positioning",
  mkmk: "Mark to mark", ccmp: "Glyph composition", locl: "Localized forms", aalt: "Access all alternates", sinf: "Scientific inferiors", cpsp: "Capital spacing",
  numr: "Numerators", dnom: "Denominators", hlig: "Historical ligatures", rlig: "Required ligatures", cv01: "Character variant 1",
};
export const featureName = (t: string) => featureNames[t] ?? (/^ss\d\d$/.test(t) ? `Stylistic set ${Number(t.slice(2))}` : /^cv\d\d$/.test(t) ? `Character variant ${Number(t.slice(2))}` : t);
/** Features worth a toggle in a preview (layout plumbing like ccmp, mark, and locl is always on). */
export const toggleable = (t: string) => !/^(ccmp|mark|mkmk|locl|rlig|abvm|blwm|init|medi|fina|isol|rclt|curs|dist|aalt|rvrn|kern|calt|liga)$/.test(t);

export function fontFaceCss(family: string, file: string, info: Pick<FontInfo, "format" | "axes" | "weight" | "italic">) {
  const format = { WOFF2: "woff2", WOFF: "woff", "OpenType (CFF)": "opentype", TrueType: "truetype" }[info.format];
  const wght = info.axes.find((a) => a.tag === "wght");
  const lines = [
    `  font-family: "${family.replace(/"/g, "")}";`,
    `  src: url("${file.replace(/"/g, "")}") format("${format}");`,
    `  font-weight: ${wght ? `${wght.min} ${wght.max}` : info.weight};`,
    `  font-style: ${info.italic ? "italic" : "normal"};`,
    "  font-display: swap;",
  ];
  return `@font-face {\n${lines.join("\n")}\n}`;
}

export const weightName = (w: number) => ({ 100: "Thin", 200: "Extra Light", 300: "Light", 400: "Regular", 500: "Medium", 600: "Semibold", 700: "Bold", 800: "Extra Bold", 900: "Black" } as Record<number, string>)[Math.round(w / 100) * 100] ?? String(w);

/** Brotli in the browser: the native DecompressionStream where supported, otherwise a small JS decoder loaded on demand. */
export async function browserBrotli(data: Uint8Array) {
  try {
    const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("brotli" as CompressionFormat));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    const { decompress } = await import("brotli/decompress.js");
    return decompress(data);
  }
}
