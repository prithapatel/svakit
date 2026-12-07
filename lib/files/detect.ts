// File type detection from content ("magic bytes"), independent of the file name.

export type Detected = { type: string; label: string; mime: string; extensions: string[]; category: Category; risky?: boolean };
export type Category = "image" | "video" | "audio" | "document" | "archive" | "font" | "code" | "executable" | "data" | "text" | "other";

type Sig = { at?: number; bytes: (number | null)[] } | { at?: number; ascii: string };
type Rule = { type: string; label: string; mime: string; ext: string[]; category: Category; risky?: boolean; sigs: Sig[]; all?: boolean; test?: (b: Uint8Array) => boolean };

const ascii = (b: Uint8Array, at: number, text: string) => text.split("").every((c, i) => b[at + i] === c.charCodeAt(0));
const has = (b: Uint8Array, text: string, limit = b.length) => { const s = new TextDecoder("latin1").decode(b.subarray(0, limit)); return s.includes(text); };

const rules: Rule[] = [
  { type: "png", label: "PNG image", mime: "image/png", ext: ["png"], category: "image", sigs: [{ bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] }] },
  { type: "jpeg", label: "JPEG image", mime: "image/jpeg", ext: ["jpg", "jpeg", "jfif"], category: "image", sigs: [{ bytes: [0xff, 0xd8, 0xff] }] },
  { type: "gif", label: "GIF image", mime: "image/gif", ext: ["gif"], category: "image", sigs: [{ ascii: "GIF87a" }, { ascii: "GIF89a" }] },
  { type: "webp", label: "WebP image", mime: "image/webp", ext: ["webp"], category: "image", sigs: [{ ascii: "RIFF" }, { at: 8, ascii: "WEBP" }], all: true },
  { type: "bmp", label: "BMP image", mime: "image/bmp", ext: ["bmp"], category: "image", sigs: [{ ascii: "BM" }], test: (b) => b.length > 26 && b[14] >= 12 && b[14] <= 124 && b[15] === 0 },
  { type: "ico", label: "Windows icon", mime: "image/x-icon", ext: ["ico"], category: "image", sigs: [{ bytes: [0, 0, 1, 0] }], test: (b) => b[4] > 0 || b[5] > 0 },
  { type: "tiff", label: "TIFF image", mime: "image/tiff", ext: ["tif", "tiff"], category: "image", sigs: [{ bytes: [0x49, 0x49, 0x2a, 0x00] }, { bytes: [0x4d, 0x4d, 0x00, 0x2a] }] },
  { type: "psd", label: "Photoshop document", mime: "image/vnd.adobe.photoshop", ext: ["psd"], category: "image", sigs: [{ ascii: "8BPS" }] },
  { type: "jxl", label: "JPEG XL image", mime: "image/jxl", ext: ["jxl"], category: "image", sigs: [{ bytes: [0xff, 0x0a] }, { bytes: [0, 0, 0, 0x0c, 0x4a, 0x58, 0x4c, 0x20] }] },
  { type: "svg", label: "SVG image", mime: "image/svg+xml", ext: ["svg"], category: "image", sigs: [], test: (b) => /^\s*(<\?xml[^>]*>\s*)?(<!--(?:(?!-->)[\s\S])*-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(new TextDecoder().decode(b.subarray(0, 1024))) },
  { type: "pdf", label: "PDF document", mime: "application/pdf", ext: ["pdf"], category: "document", sigs: [], test: (b) => has(b, "%PDF-", 1024) },
  { type: "rtf", label: "Rich Text document", mime: "application/rtf", ext: ["rtf"], category: "document", sigs: [{ ascii: "{\\rtf" }] },
  { type: "ole", label: "Legacy Office document (DOC, XLS, PPT, MSG)", mime: "application/x-ole-storage", ext: ["doc", "xls", "ppt", "msg"], category: "document", sigs: [{ bytes: [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] }] },
  { type: "sqlite", label: "SQLite database", mime: "application/vnd.sqlite3", ext: ["sqlite", "db", "sqlite3"], category: "data", sigs: [{ ascii: "SQLite format 3\0" }] },
  { type: "zip", label: "ZIP archive", mime: "application/zip", ext: ["zip"], category: "archive", sigs: [{ bytes: [0x50, 0x4b, 0x03, 0x04] }, { bytes: [0x50, 0x4b, 0x05, 0x06] }, { bytes: [0x50, 0x4b, 0x07, 0x08] }] },
  { type: "rar", label: "RAR archive", mime: "application/vnd.rar", ext: ["rar"], category: "archive", sigs: [{ ascii: "Rar!\x1a\x07" }] },
  { type: "7z", label: "7-Zip archive", mime: "application/x-7z-compressed", ext: ["7z"], category: "archive", sigs: [{ bytes: [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c] }] },
  { type: "gzip", label: "Gzip archive", mime: "application/gzip", ext: ["gz", "tgz"], category: "archive", sigs: [{ bytes: [0x1f, 0x8b] }] },
  { type: "bzip2", label: "Bzip2 archive", mime: "application/x-bzip2", ext: ["bz2"], category: "archive", sigs: [{ ascii: "BZh" }] },
  { type: "xz", label: "XZ archive", mime: "application/x-xz", ext: ["xz"], category: "archive", sigs: [{ bytes: [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00] }] },
  { type: "zstd", label: "Zstandard archive", mime: "application/zstd", ext: ["zst"], category: "archive", sigs: [{ bytes: [0x28, 0xb5, 0x2f, 0xfd] }] },
  { type: "tar", label: "TAR archive", mime: "application/x-tar", ext: ["tar"], category: "archive", sigs: [{ at: 257, ascii: "ustar" }] },
  { type: "cab", label: "Windows cabinet", mime: "application/vnd.ms-cab-compressed", ext: ["cab"], category: "archive", sigs: [{ ascii: "MSCF" }] },
  { type: "iso", label: "Disc image (ISO)", mime: "application/x-iso9660-image", ext: ["iso"], category: "archive", sigs: [{ at: 32769, ascii: "CD001" }] },
  { type: "exe", label: "Windows program (EXE/DLL)", mime: "application/vnd.microsoft.portable-executable", ext: ["exe", "dll", "scr", "sys"], category: "executable", risky: true, sigs: [{ ascii: "MZ" }] },
  { type: "elf", label: "Linux program (ELF)", mime: "application/x-elf", ext: ["", "so", "bin"], category: "executable", risky: true, sigs: [{ bytes: [0x7f, 0x45, 0x4c, 0x46] }] },
  { type: "macho", label: "macOS program (Mach-O)", mime: "application/x-mach-binary", ext: ["", "dylib"], category: "executable", risky: true, sigs: [{ bytes: [0xcf, 0xfa, 0xed, 0xfe] }, { bytes: [0xce, 0xfa, 0xed, 0xfe] }, { bytes: [0xca, 0xfe, 0xba, 0xbe] }] },
  { type: "wasm", label: "WebAssembly module", mime: "application/wasm", ext: ["wasm"], category: "executable", sigs: [{ bytes: [0x00, 0x61, 0x73, 0x6d] }] },
  { type: "class", label: "Java class", mime: "application/java-vm", ext: ["class"], category: "executable", sigs: [{ bytes: [0xca, 0xfe, 0xba, 0xbe] }], test: (b) => b[7] >= 45 && b[7] < 80 },
  { type: "lnk", label: "Windows shortcut", mime: "application/x-ms-shortcut", ext: ["lnk"], category: "executable", risky: true, sigs: [{ bytes: [0x4c, 0, 0, 0, 0x01, 0x14, 0x02, 0] }] },
  { type: "mp4", label: "MP4 video", mime: "video/mp4", ext: ["mp4", "m4v"], category: "video", sigs: [{ at: 4, ascii: "ftyp" }], test: (b) => !/^(heic|heix|mif1|msf1|avif|avis|M4A |M4B |qt  |crx )/.test(String.fromCharCode(...b.subarray(8, 12))) },
  { type: "mov", label: "QuickTime video", mime: "video/quicktime", ext: ["mov"], category: "video", sigs: [{ at: 4, ascii: "ftypqt  " }, { at: 4, ascii: "moov" }, { at: 4, ascii: "wide" }, { at: 4, ascii: "mdat" }] },
  { type: "heic", label: "HEIC image", mime: "image/heic", ext: ["heic", "heif"], category: "image", sigs: [{ at: 4, ascii: "ftypheic" }, { at: 4, ascii: "ftypheix" }, { at: 4, ascii: "ftypmif1" }, { at: 4, ascii: "ftypmsf1" }] },
  { type: "avif", label: "AVIF image", mime: "image/avif", ext: ["avif"], category: "image", sigs: [{ at: 4, ascii: "ftypavif" }, { at: 4, ascii: "ftypavis" }] },
  { type: "m4a", label: "M4A audio", mime: "audio/mp4", ext: ["m4a", "m4b"], category: "audio", sigs: [{ at: 4, ascii: "ftypM4A " }, { at: 4, ascii: "ftypM4B " }] },
  { type: "webm", label: "WebM / Matroska video", mime: "video/webm", ext: ["webm", "mkv"], category: "video", sigs: [{ bytes: [0x1a, 0x45, 0xdf, 0xa3] }] },
  { type: "avi", label: "AVI video", mime: "video/x-msvideo", ext: ["avi"], category: "video", sigs: [{ ascii: "RIFF" }, { at: 8, ascii: "AVI " }], all: true },
  { type: "wav", label: "WAV audio", mime: "audio/wav", ext: ["wav"], category: "audio", sigs: [{ ascii: "RIFF" }, { at: 8, ascii: "WAVE" }], all: true },
  { type: "mp3", label: "MP3 audio", mime: "audio/mpeg", ext: ["mp3"], category: "audio", sigs: [{ ascii: "ID3" }] },
  { type: "mp3-frame", label: "MP3 audio", mime: "audio/mpeg", ext: ["mp3"], category: "audio", sigs: [{ bytes: [0xff, 0xfb] }, { bytes: [0xff, 0xf3] }, { bytes: [0xff, 0xf2] }] },
  { type: "aac", label: "AAC audio", mime: "audio/aac", ext: ["aac"], category: "audio", sigs: [{ bytes: [0xff, 0xf1] }, { bytes: [0xff, 0xf9] }] },
  { type: "flac", label: "FLAC audio", mime: "audio/flac", ext: ["flac"], category: "audio", sigs: [{ ascii: "fLaC" }] },
  { type: "ogg", label: "Ogg audio or video", mime: "audio/ogg", ext: ["ogg", "oga", "ogv", "opus"], category: "audio", sigs: [{ ascii: "OggS" }] },
  { type: "midi", label: "MIDI music", mime: "audio/midi", ext: ["mid", "midi"], category: "audio", sigs: [{ ascii: "MThd" }] },
  { type: "woff", label: "WOFF font", mime: "font/woff", ext: ["woff"], category: "font", sigs: [{ ascii: "wOFF" }] },
  { type: "woff2", label: "WOFF2 font", mime: "font/woff2", ext: ["woff2"], category: "font", sigs: [{ ascii: "wOF2" }] },
  { type: "ttf", label: "TrueType font", mime: "font/ttf", ext: ["ttf"], category: "font", sigs: [{ bytes: [0x00, 0x01, 0x00, 0x00, 0x00] }, { ascii: "true" }] },
  { type: "otf", label: "OpenType font", mime: "font/otf", ext: ["otf"], category: "font", sigs: [{ ascii: "OTTO" }] },
  { type: "eot", label: "Embedded OpenType font", mime: "application/vnd.ms-fontobject", ext: ["eot"], category: "font", sigs: [{ at: 34, bytes: [0x4c, 0x50] }] },
];

/** ZIP-based formats: told apart by the files inside (only the start of the archive is needed). */
function zipKind(b: Uint8Array): Omit<Detected, "category"> & { category: Category } | null {
  const head = new TextDecoder("latin1").decode(b.subarray(0, Math.min(b.length, 65536)));
  // The first entry is a stored "mimetype" file; an optional extra field may sit between its name and contents.
  const mimetype = /^PK\x03\x04[\s\S]{26}mimetype[\s\S]{0,128}?(application\/[\w.+-]+)/.exec(head)?.[1];
  if (mimetype?.startsWith("application/epub+zip")) return { type: "epub", label: "EPUB e-book", mime: "application/epub+zip", extensions: ["epub"], category: "document" };
  if (mimetype?.startsWith("application/vnd.oasis.opendocument.text")) return { type: "odt", label: "OpenDocument text", mime: "application/vnd.oasis.opendocument.text", extensions: ["odt"], category: "document" };
  if (mimetype?.startsWith("application/vnd.oasis.opendocument.spreadsheet")) return { type: "ods", label: "OpenDocument spreadsheet", mime: "application/vnd.oasis.opendocument.spreadsheet", extensions: ["ods"], category: "document" };
  if (mimetype?.startsWith("application/vnd.oasis.opendocument.presentation")) return { type: "odp", label: "OpenDocument presentation", mime: "application/vnd.oasis.opendocument.presentation", extensions: ["odp"], category: "document" };
  if (head.includes("word/")) return { type: "docx", label: "Word document (DOCX)", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", extensions: ["docx", "docm"], category: "document" };
  if (head.includes("xl/")) return { type: "xlsx", label: "Excel workbook (XLSX)", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", extensions: ["xlsx", "xlsm"], category: "document" };
  if (head.includes("ppt/")) return { type: "pptx", label: "PowerPoint presentation (PPTX)", mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", extensions: ["pptx", "pptm"], category: "document" };
  if (head.includes("AndroidManifest.xml")) return { type: "apk", label: "Android app (APK)", mime: "application/vnd.android.package-archive", extensions: ["apk"], category: "executable", risky: true };
  if (head.includes("META-INF/MANIFEST.MF")) return { type: "jar", label: "Java archive (JAR)", mime: "application/java-archive", extensions: ["jar"], category: "executable", risky: true };
  return null;
}

/** Text: valid UTF-8 (or UTF-16 with a BOM) with few control characters. */
function textKind(b: Uint8Array): Detected | null {
  if (!b.length) return { type: "empty", label: "Empty file", mime: "application/x-empty", extensions: [], category: "other" };
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) return { type: "text", label: "Text (UTF-16)", mime: "text/plain", extensions: ["txt"], category: "text" };
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(b.subarray(0, Math.min(b.length, 8192)).subarray(0, b.length > 8192 ? lastBoundary(b, 8192) : undefined)); } catch { return null; }
  const control = [...text].filter((c) => { const n = c.charCodeAt(0); return n < 32 && n !== 9 && n !== 10 && n !== 13 && n !== 12; }).length;
  if (control > text.length * 0.01) return null;
  const t = text.trimStart();
  if (/^<!doctype html|^<html[\s>]/i.test(t)) return { type: "html", label: "HTML page", mime: "text/html", extensions: ["html", "htm"], category: "code" };
  if (/^<\?xml/.test(t)) return { type: "xml", label: "XML document", mime: "application/xml", extensions: ["xml"], category: "data" };
  if (/^[[{]/.test(t)) { try { JSON.parse(new TextDecoder().decode(b)); return { type: "json", label: "JSON data", mime: "application/json", extensions: ["json"], category: "data" }; } catch { /* not JSON */ } }
  if (/^#!/.test(t)) return { type: "script", label: "Script", mime: "text/x-shellscript", extensions: ["sh", "py", "pl", "rb"], category: "code", risky: true };
  if (/^-----BEGIN [A-Z ]+-----/.test(t)) return { type: "pem", label: "PEM key or certificate", mime: "application/x-pem-file", extensions: ["pem", "crt", "key", "cer"], category: "data" };
  if (/^BEGIN:VCARD/i.test(t)) return { type: "vcf", label: "Contact card (vCard)", mime: "text/vcard", extensions: ["vcf"], category: "data" };
  if (/^BEGIN:VCALENDAR/i.test(t)) return { type: "ics", label: "Calendar (iCalendar)", mime: "text/calendar", extensions: ["ics"], category: "data" };
  const lines = t.split(/\r?\n/).slice(0, 6).filter(Boolean);
  if (lines.length >= 2 && [",", ";", "\t"].some((d) => { const n = lines[0].split(d).length; return n > 1 && lines.every((l) => l.split(d).length === n); })) return { type: "csv", label: "CSV / TSV table", mime: "text/csv", extensions: ["csv", "tsv"], category: "data" };
  return { type: "text", label: "Plain text", mime: "text/plain", extensions: ["txt", "md", "log"], category: "text" };
}
/** Avoids cutting a multi-byte UTF-8 character at the sample boundary. */
function lastBoundary(b: Uint8Array, n: number) { let i = n; while (i > n - 4 && (b[i] & 0xc0) === 0x80) i--; return i; }

/** Detects the type from the first bytes (64 KB is plenty; ISO images need 33 KB). */
export function detectType(b: Uint8Array): Detected {
  for (const r of rules) {
    const matches = r.sigs.map((s) => { const at = s.at ?? 0; return "ascii" in s ? ascii(b, at, s.ascii) : s.bytes.every((v, i) => v === null || b[at + i] === v); });
    const sigOk = r.sigs.length === 0 ? true : r.all ? matches.every(Boolean) : matches.some(Boolean);
    if (!sigOk || (r.sigs.length === 0 && !r.test)) continue;
    if (r.test && !r.test(b)) continue;
    if (r.type === "zip") { const z = zipKind(b); if (z) return z; }
    if (r.type === "ole" && has(b, "W\0o\0r\0d\0D\0o\0c", 4096)) return { type: "doc", label: "Word 97–2003 document", mime: "application/msword", extensions: ["doc"], category: "document" };
    return { type: r.type.replace(/-frame$/, ""), label: r.label, mime: r.mime, extensions: r.ext, category: r.category, risky: r.risky };
  }
  return textKind(b) ?? { type: "binary", label: "Unknown binary data", mime: "application/octet-stream", extensions: [], category: "other" };
}

export const extensionOf = (name: string) => /\.([^./\\]+)$/.exec(name)?.[1]?.toLowerCase() ?? "";
/** True when the name's extension doesn't fit the detected content, e.g. a program named "invoice.pdf". */
export function extensionMismatch(name: string, d: Detected) {
  const ext = extensionOf(name);
  if (!d.extensions.length || d.type === "text" || d.type === "binary" || d.type === "empty") return false;
  if (d.type === "zip" && ["zip", "cbz", "xpi", "vsix", "nupkg", "sketch", "kmz", "ipa"].includes(ext)) return false;
  if (d.type === "mp4" && ["mp4", "m4v", "m4a", "3gp", "mov"].includes(ext)) return false;
  return !d.extensions.includes(ext);
}
/** Names that hide a program behind a document-looking double extension ("photo.jpg.exe"). */
export const doubleExtension = (name: string) => /\.(pdf|docx?|xlsx?|jpe?g|png|txt|mp[34])\.(exe|scr|bat|cmd|com|js|vbs|ps1|lnk|msi|jar|hta)$/i.test(name);

/** Shannon entropy in bits per byte (0–8). Above ~7.5 usually means compressed or encrypted data. */
export function entropy(b: Uint8Array) {
  if (!b.length) return 0;
  const counts = new Array<number>(256).fill(0);
  for (const v of b) counts[v]++;
  return counts.reduce((h, c) => c ? h - (c / b.length) * Math.log2(c / b.length) : h, 0);
}

export function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes)) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0, v = bytes;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${i ? v.toFixed(v < 10 ? 2 : v < 100 ? 1 : 0) : v} ${units[i]}`;
}

/** Printable ASCII runs of at least `min` characters, like the Unix `strings` command. */
export function printableStrings(b: Uint8Array, min = 6, limit = 200) {
  const out: string[] = [];
  let run = "";
  for (const v of b) {
    if (v >= 32 && v < 127) { run += String.fromCharCode(v); continue; }
    if (run.length >= min) { out.push(run); if (out.length >= limit) return out; }
    run = "";
  }
  if (run.length >= min) out.push(run);
  return out.slice(0, limit);
}
