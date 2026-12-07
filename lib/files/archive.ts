// Reading and writing archives: ZIP (listing from the central directory, extraction with fflate),
// TAR, gzip, and .tar.gz. Listing never decompresses, so even huge archives open instantly.

import { gunzipSync, inflateSync, zipSync, type Zippable } from "fflate";

export type Entry = {
  path: string; name: string; dir: boolean; size: number; compressed: number; modified: Date | null;
  method: number; encrypted: boolean; offset: number; crc: number; comment: string;
};
export type Archive = { kind: "zip" | "tar" | "gzip" | "tar.gz"; entries: Entry[]; comment: string; warnings: string[] };
export class ArchiveError extends Error {}

const dosDate = (date: number, time: number) => {
  if (!date) return null;
  // ZIP stores local time without a time zone.
  const d = new Date(1980 + (date >> 9), ((date >> 5) & 15) - 1, date & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2);
  return Number.isNaN(d.getTime()) ? null : d;
};
const decode = (bytes: Uint8Array, utf8: boolean) => utf8 ? new TextDecoder().decode(bytes) : new TextDecoder("ibm866").decode(bytes);

function listZip(b: Uint8Array): Archive {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  // The end-of-central-directory record is in the last 64 KB (its comment can be up to 65,535 bytes).
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new ArchiveError("This ZIP file is damaged or incomplete: its directory is missing.");
  let count = v.getUint16(eocd + 10, true), cdOffset = v.getUint32(eocd + 16, true);
  const commentLen = v.getUint16(eocd + 20, true);
  const comment = new TextDecoder().decode(b.subarray(eocd + 22, eocd + 22 + commentLen));
  if (cdOffset === 0xffffffff || count === 0xffff) {
    // ZIP64: the real values are in the ZIP64 end record, located just before.
    const loc = eocd - 20;
    if (loc >= 0 && v.getUint32(loc, true) === 0x07064b50) {
      const rec = Number(v.getBigUint64(loc + 8, true));
      count = Number(v.getBigUint64(rec + 32, true)); cdOffset = Number(v.getBigUint64(rec + 48, true));
    }
  }
  const entries: Entry[] = [], warnings = new Set<string>();
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > b.length || v.getUint32(p, true) !== 0x02014b50) throw new ArchiveError("This ZIP file’s directory is damaged.");
    const flags = v.getUint16(p + 8, true), method = v.getUint16(p + 10, true);
    let compressed = v.getUint32(p + 20, true), size = v.getUint32(p + 24, true), offset = v.getUint32(p + 42, true);
    const nameLen = v.getUint16(p + 28, true), extraLen = v.getUint16(p + 30, true), cLen = v.getUint16(p + 32, true);
    const path = decode(b.subarray(p + 46, p + 46 + nameLen), (flags & 0x800) !== 0 || /^[\x00-\x7f]*$/.test(String.fromCharCode(...b.subarray(p + 46, p + 46 + nameLen))));
    // ZIP64 extra field holds sizes and offsets that overflow 32 bits.
    for (let e = p + 46 + nameLen; e < p + 46 + nameLen + extraLen - 4;) {
      const id = v.getUint16(e, true), len = v.getUint16(e + 2, true);
      if (id === 0x0001) {
        let q = e + 4;
        if (size === 0xffffffff) { size = Number(v.getBigUint64(q, true)); q += 8; }
        if (compressed === 0xffffffff) { compressed = Number(v.getBigUint64(q, true)); q += 8; }
        if (offset === 0xffffffff) offset = Number(v.getBigUint64(q, true));
      }
      e += 4 + len;
    }
    const entryComment = new TextDecoder().decode(b.subarray(p + 46 + nameLen + extraLen, p + 46 + nameLen + extraLen + cLen));
    const dir = path.endsWith("/");
    const clean = path.replace(/\\/g, "/");
    if (/(^|\/)\.\.(\/|$)/.test(clean) || /^\/|^[a-z]:/i.test(clean)) warnings.add("Some paths point outside the archive folder (like ../ or C:\\). They’re extracted safely here, but other tools might write them elsewhere.");
    if (flags & 1) warnings.add("Some files are password-protected. Password-protected ZIP entries can be listed but not extracted here.");
    if (![0, 8].includes(method) && !dir) warnings.add("Some files use a compression method this tool can’t extract (only Store and Deflate are supported).");
    entries.push({ path: clean, name: clean.replace(/\/$/, "").split("/").pop() ?? clean, dir, size, compressed, modified: dosDate(v.getUint16(p + 14, true), v.getUint16(p + 12, true)), method, encrypted: (flags & 1) !== 0, offset, crc: v.getUint32(p + 16, true), comment: entryComment });
    p += 46 + nameLen + extraLen + cLen;
  }
  const total = entries.reduce((s, e) => s + e.size, 0), packed = entries.reduce((s, e) => s + e.compressed, 0);
  if (packed > 0 && total / packed > 100 && total > 500 * 1024 * 1024) warnings.add(`This archive expands to ${Math.round(total / packed)}× its size (${(total / 1e9).toFixed(1)} GB). It may be a “zip bomb”; extract single files rather than everything.`);
  return { kind: "zip", entries, comment, warnings: [...warnings] };
}

/** Bytes of one ZIP entry, decompressed. */
function extractZipEntry(b: Uint8Array, e: Entry): Uint8Array {
  if (e.dir) return new Uint8Array();
  if (e.encrypted) throw new ArchiveError(`“${e.name}” is password-protected.`);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (v.getUint32(e.offset, true) !== 0x04034b50) throw new ArchiveError(`“${e.name}” is damaged.`);
  const start = e.offset + 30 + v.getUint16(e.offset + 26, true) + v.getUint16(e.offset + 28, true);
  const data = b.subarray(start, start + e.compressed);
  if (e.method === 0) return data.slice();
  if (e.method === 8) return inflateSync(data, { out: new Uint8Array(e.size) });
  throw new ArchiveError(`“${e.name}” uses compression method ${e.method}, which isn’t supported.`);
}

function listTar(b: Uint8Array, kind: "tar" | "tar.gz"): Archive {
  const entries: Entry[] = [];
  const text = (start: number, len: number) => { const s = b.subarray(start, start + len); const end = s.indexOf(0); return new TextDecoder().decode(end < 0 ? s : s.subarray(0, end)); };
  const octal = (start: number, len: number) => parseInt(text(start, len).trim() || "0", 8) || 0;
  let p = 0, longName = "";
  while (p + 512 <= b.length) {
    if (b.subarray(p, p + 512).every((x) => x === 0)) break;
    const size = octal(p + 124, 12), type = String.fromCharCode(b[p + 156] || 48);
    let name = text(p, 100);
    const prefix = text(p + 345, 155);
    if (prefix && text(p + 257, 5) === "ustar") name = prefix + "/" + name;
    if (longName) { name = longName; longName = ""; }
    const dataStart = p + 512;
    if (type === "L") longName = text(dataStart, size);
    else if (type === "0" || type === "5" || type === "\0" || type === "7") {
      const dir = type === "5" || name.endsWith("/");
      entries.push({ path: name, name: name.replace(/\/$/, "").split("/").pop() ?? name, dir, size: dir ? 0 : size, compressed: dir ? 0 : size, modified: new Date(octal(p + 136, 12) * 1000), method: 0, encrypted: false, offset: dataStart, crc: 0, comment: "" });
    }
    p = dataStart + Math.ceil(size / 512) * 512;
  }
  if (!entries.length && b.length >= 512) throw new ArchiveError("This doesn’t look like a TAR archive.");
  return { kind, entries, comment: "", warnings: [] };
}

export type Opened = { archive: Archive; bytes: Uint8Array };

/** Opens ZIP, TAR, gzip, or .tar.gz bytes. */
export function openArchive(bytes: Uint8Array, name: string): Opened {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return { archive: listZip(bytes), bytes };
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    let inner: Uint8Array;
    try { inner = gunzipSync(bytes); } catch { throw new ArchiveError("This gzip file is damaged."); }
    if (inner.length >= 512 && new TextDecoder().decode(inner.subarray(257, 262)) === "ustar") return { archive: listTar(inner, "tar.gz"), bytes: inner };
    // Plain gzip: one file, named in the header if the FNAME flag is set.
    let fname = name.replace(/\.(gz|gzip)$/i, "") || "file";
    if (bytes[3] & 8) { let i = 10 + (bytes[3] & 4 ? 2 + (bytes[10] | (bytes[11] << 8)) : 0); const s = i; while (bytes[i]) i++; fname = new TextDecoder("latin1").decode(bytes.subarray(s, i)) || fname; }
    const mtime = (bytes[4] | (bytes[5] << 8) | (bytes[6] << 16) | (bytes[7] << 24)) >>> 0;
    return { archive: { kind: "gzip", comment: "", warnings: [], entries: [{ path: fname, name: fname, dir: false, size: inner.length, compressed: bytes.length, modified: mtime ? new Date(mtime * 1000) : null, method: 8, encrypted: false, offset: 0, crc: 0, comment: "" }] }, bytes: inner };
  }
  if (bytes.length >= 512 && new TextDecoder().decode(bytes.subarray(257, 262)) === "ustar") return { archive: listTar(bytes, "tar"), bytes };
  if (/\.tar$/i.test(name)) return { archive: listTar(bytes, "tar"), bytes };
  if (bytes[0] === 0x52 && bytes[1] === 0x61 && bytes[2] === 0x72) throw new ArchiveError("RAR archives aren’t supported. Open ZIP, TAR, GZ, or TGZ files.");
  if (bytes[0] === 0x37 && bytes[1] === 0x7a) throw new ArchiveError("7-Zip archives aren’t supported. Open ZIP, TAR, GZ, or TGZ files.");
  throw new ArchiveError("This isn’t a ZIP, TAR, or gzip archive.");
}

/** Bytes of one entry from an opened archive. */
export function extract(o: Opened, e: Entry): Uint8Array {
  if (o.archive.kind === "zip") return extractZipEntry(o.bytes, e);
  if (o.archive.kind === "gzip") return o.bytes;
  return o.bytes.subarray(e.offset, e.offset + e.size);
}

/** A path safe to write anywhere: no "..", no drive letters or leading slashes. */
export const safePath = (path: string) => path.replace(/\\/g, "/").split("/").filter((part) => part && part !== "." && part !== "..").map((part) => part.replace(/^[a-z]:$/i, "").replace(/[<>:"|?*\x00-\x1f]/g, "_")).filter(Boolean).join("/");

export type Tree = { name: string; path: string; dir: boolean; size: number; files: number; children: Tree[]; entry?: Entry };
/** Builds a folder tree (folders first, then files, alphabetically) with total sizes. */
export function buildTree(entries: Entry[]): Tree {
  const root: Tree = { name: "", path: "", dir: true, size: 0, files: 0, children: [] };
  for (const e of entries) {
    const parts = safePath(e.path).split("/").filter(Boolean);
    let node = root;
    parts.forEach((part, i) => {
      const last = i === parts.length - 1;
      let child = node.children.find((c) => c.name === part && c.dir === (!last || e.dir));
      if (!child) { child = { name: part, path: parts.slice(0, i + 1).join("/"), dir: !last || e.dir, size: 0, files: 0, children: [] }; node.children.push(child); }
      if (last && !e.dir) child.entry = e;
      node = child;
    });
  }
  const total = (t: Tree): void => { for (const c of t.children) total(c); if (t.dir) { t.size = t.children.reduce((s, c) => s + c.size, 0); t.files = t.children.reduce((s, c) => s + (c.dir ? c.files : 1), 0); } else t.size = t.entry?.size ?? 0; t.children.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name, undefined, { numeric: true })); };
  total(root);
  return root;
}

/** Makes a ZIP. `level` 0 stores files, 9 compresses hardest; already-compressed formats are stored. */
export function createZip(files: { path: string; data: Uint8Array; modified?: number }[], level: 0 | 1 | 6 | 9) {
  const tree: Zippable = {};
  const seen = new Map<string, number>();
  for (const f of files) {
    let path = safePath(f.path) || "file";
    // Keep both files when two have the same path.
    if (seen.has(path)) { const n = (seen.get(path) ?? 1) + 1; seen.set(path, n); path = path.replace(/(\.[^./]+)?$/, ` (${n})$1`); } else seen.set(path, 1);
    const stored = /\.(jpe?g|png|gif|webp|avif|heic|mp[34]|m4a|mov|webm|mkv|zip|gz|7z|rar|xz|zst|docx|xlsx|pptx|woff2?|pdf)$/i.test(path);
    tree[path] = [f.data, { level: stored ? 0 : level, mtime: f.modified ? new Date(Math.max(f.modified, Date.UTC(1980, 0, 2))) : undefined }];
  }
  return zipSync(tree);
}

export const methodName = (m: number) => ({ 0: "Stored", 8: "Deflate", 9: "Deflate64", 12: "BZIP2", 14: "LZMA", 93: "Zstandard", 99: "AES encrypted" } as Record<number, string>)[m] ?? `Method ${m}`;
