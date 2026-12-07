export type Removed = { name: string; bytes: number };
export type Stripped = { bytes: Uint8Array; removed: Removed[]; format: "jpeg" | "png" | "webp" };

export function imageFormat(bytes: Uint8Array): "jpeg" | "png" | "webp" | "gif" | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return "webp";
  if (ascii(bytes, 0, 3) === "GIF") return "gif";
  return null;
}

const ascii = (bytes: Uint8Array, start: number, length: number) => String.fromCharCode(...bytes.subarray(start, start + length));
const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
};

/** Reads the EXIF orientation (1–8) from a JPEG's APP1 segment, or 1 if there is none. */
export function jpegOrientation(bytes: Uint8Array) {
  for (const segment of jpegSegments(bytes)) {
    if (segment.marker !== 0xe1 || ascii(bytes, segment.start + 4, 6) !== "Exif\0\0") continue;
    const tiff = segment.start + 10, little = ascii(bytes, tiff, 2) === "II";
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u16 = (at: number) => view.getUint16(at, little), u32 = (at: number) => view.getUint32(at, little);
    const ifd = tiff + u32(tiff + 4);
    if (ifd + 2 > segment.end) return 1;
    for (let index = 0, count = u16(ifd); index < count; index++) {
      const entry = ifd + 2 + index * 12;
      if (entry + 12 > segment.end) break;
      if (u16(entry) === 0x0112) { const value = u16(entry + 8); return value >= 1 && value <= 8 ? value : 1; }
    }
  }
  return 1;
}

/** A minimal EXIF segment holding only the orientation tag, so a photo still displays upright. */
export function orientationSegment(orientation: number) {
  const tiff = [0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, orientation, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00];
  const body = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00, ...tiff];
  const length = body.length + 2;
  return new Uint8Array([0xff, 0xe1, length >> 8, length & 0xff, ...body]);
}

type Segment = { marker: number; start: number; end: number };
/** The marker segments before the image data (SOS). */
function jpegSegments(bytes: Uint8Array): Segment[] {
  const segments: Segment[] = [];
  let at = 2;
  while (at + 4 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1];
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01 || marker === 0xff) { at += marker === 0xff ? 1 : 2; continue; }
    const length = (bytes[at + 2] << 8) | bytes[at + 3];
    segments.push({ marker, start: at, end: Math.min(bytes.length, at + 2 + length) });
    if (marker === 0xda) break;
    at += 2 + length;
  }
  return segments;
}

function jpegSegmentName(bytes: Uint8Array, segment: Segment) {
  const id = ascii(bytes, segment.start + 4, 30);
  if (segment.marker === 0xe1) return id.startsWith("Exif") ? "EXIF (camera, date, location)" : id.startsWith("http://ns.adobe.com/xap") ? "XMP" : "APP1 data";
  if (segment.marker === 0xe2) return id.startsWith("ICC_PROFILE") ? "Color profile (ICC)" : id.startsWith("MPF") ? "Multi-picture data" : "APP2 data";
  if (segment.marker === 0xed) return "IPTC / Photoshop";
  if (segment.marker === 0xfe) return "Comment";
  return "APP" + (segment.marker - 0xe0) + " data";
}

/**
 * Removes metadata from a JPEG without re-encoding: EXIF, XMP, IPTC, comments, and other
 * application segments. JFIF (APP0) and Adobe (APP14, needed for colors) always stay.
 */
export function stripJpeg(bytes: Uint8Array, options: { keepOrientation: boolean; keepColorProfile: boolean }): Stripped {
  const segments = jpegSegments(bytes);
  const sos = segments.find((segment) => segment.marker === 0xda);
  if (!sos) throw new Error("This JPEG is damaged: no image data found.");
  const orientation = options.keepOrientation ? jpegOrientation(bytes) : 1;
  const kept: Segment[] = [];
  const removed: Removed[] = [];
  for (const segment of segments) {
    if (segment === sos) break;
    const isApp = segment.marker >= 0xe0 && segment.marker <= 0xef;
    const name = jpegSegmentName(bytes, segment);
    const keep = !(isApp || segment.marker === 0xfe) || segment.marker === 0xe0 || segment.marker === 0xee
      || (segment.marker === 0xe2 && options.keepColorProfile && name.startsWith("Color profile"));
    if (keep) kept.push(segment);
    else removed.push({ name, bytes: segment.end - segment.start });
  }
  const parts = [bytes.subarray(0, 2), ...kept.map((segment) => bytes.subarray(segment.start, segment.end))];
  // The orientation goes right after JFIF (APP0), which must come first when present.
  if (orientation !== 1) parts.splice(kept[0]?.marker === 0xe0 ? 2 : 1, 0, orientationSegment(orientation));
  parts.push(bytes.subarray(sos.start));
  return { bytes: concat(parts), removed: merge(removed), format: "jpeg" };
}

const pngMetadata: Record<string, string> = { tEXt: "Text", zTXt: "Compressed text", iTXt: "International text (often XMP)", eXIf: "EXIF (camera, date, location)", tIME: "Last-modified time" };

/** Removes text, EXIF, and time chunks from a PNG. Transparency, gamma, and animation chunks stay. */
export function stripPng(bytes: Uint8Array, options: { keepColorProfile: boolean }): Stripped {
  const parts: Uint8Array[] = [bytes.subarray(0, 8)];
  const removed: Removed[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 8; at + 12 <= bytes.length;) {
    const length = view.getUint32(at), type = ascii(bytes, at + 4, 4), end = at + 12 + length;
    if (end > bytes.length) throw new Error("This PNG is damaged.");
    const drop = type in pngMetadata || (type === "iCCP" && !options.keepColorProfile);
    if (drop) removed.push({ name: type === "iCCP" ? "Color profile (ICC)" : pngMetadata[type], bytes: end - at });
    else parts.push(bytes.subarray(at, end));
    at = end;
    if (type === "IEND") break;
  }
  return { bytes: concat(parts), removed: merge(removed), format: "png" };
}

/** Removes EXIF and XMP (and optionally the color profile) from a WebP, updating the header flags. */
export function stripWebp(bytes: Uint8Array, options: { keepColorProfile: boolean }): Stripped {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: Uint8Array[] = [];
  const removed: Removed[] = [];
  let vp8x: Uint8Array | null = null;
  for (let at = 12; at + 8 <= bytes.length;) {
    const type = ascii(bytes, at, 4), size = view.getUint32(at + 4, true), end = Math.min(bytes.length, at + 8 + size + (size & 1));
    const drop = type === "EXIF" || type === "XMP " || (type === "ICCP" && !options.keepColorProfile);
    if (drop) removed.push({ name: type === "EXIF" ? "EXIF (camera, date, location)" : type === "XMP " ? "XMP" : "Color profile (ICC)", bytes: end - at });
    else {
      const chunk = bytes.slice(at, end);
      if (type === "VP8X") vp8x = chunk;
      chunks.push(chunk);
    }
    at = end;
  }
  if (vp8x) {
    // Flags: ICC 0x20, EXIF 0x08, XMP 0x04.
    vp8x[8] &= ~(0x08 | 0x04 | (options.keepColorProfile ? 0 : 0x20));
  }
  const body = concat(chunks);
  const header = new Uint8Array(12);
  header.set(bytes.subarray(0, 12));
  new DataView(header.buffer).setUint32(4, body.length + 4, true);
  return { bytes: concat([header, body]), removed: merge(removed), format: "webp" };
}

export function stripMetadata(bytes: Uint8Array, options: { keepOrientation: boolean; keepColorProfile: boolean }): Stripped | null {
  const format = imageFormat(bytes);
  if (format === "jpeg") return stripJpeg(bytes, options);
  if (format === "png") return stripPng(bytes, options);
  if (format === "webp") return stripWebp(bytes, options);
  return null;
}

function merge(removed: Removed[]) {
  const totals = new Map<string, number>();
  for (const { name, bytes } of removed) totals.set(name, (totals.get(name) ?? 0) + bytes);
  return [...totals].map(([name, bytes]) => ({ name, bytes }));
}
