import type { PDFDict as Dict, PDFRawStream as RawStream, PDFRef } from "pdf-lib";

export type CompressLevel = "smallest" | "balanced" | "best";

/** One plain choice maps to both strategies, so people pick an outcome instead of DPI numbers. */
export const compressLevels: Record<CompressLevel, { label: string; hint: string; maxSide: number; quality: number; dpi: number }> = {
  smallest: { label: "Smallest", hint: "For email and uploads", maxSide: 1100, quality: 0.5, dpi: 72 },
  balanced: { label: "Balanced", hint: "Good for reading on screen", maxSide: 1700, quality: 0.68, dpi: 110 },
  best: { label: "Best quality", hint: "For printing", maxSide: 2500, quality: 0.82, dpi: 150 },
};

/** Re-encodes JPEG bytes no larger than maxSide pixels. Returns null when the image can’t be decoded. */
export type JpegRecoder = (jpeg: Uint8Array, maxSide: number, quality: number) => Promise<{ bytes: Uint8Array; width: number; height: number } | null>;

export type CompressResult = { bytes: Uint8Array; images: number; shrunk: number; original: boolean };

/**
 * Keeps text and vector content intact. Shrinks embedded photos (JPEG images) and
 * rewrites the file with compressed object streams. Never returns a larger file.
 */
export async function optimizePdf(source: ArrayBuffer | Uint8Array, level: CompressLevel | null, recode: JpegRecoder | null,
  onProgress?: (done: number, total: number) => void, cancelled?: () => boolean): Promise<CompressResult | null> {
  const { PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFArray } = await import("pdf-lib");
  const original = source instanceof Uint8Array ? source : new Uint8Array(source);
  const doc = await PDFDocument.load(original, { updateMetadata: false });
  const context = doc.context;
  const name = (value: string) => PDFName.of(value);
  const candidates: [PDFRef, RawStream][] = [];
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream)) continue;
    const dict = object.dict;
    if (dict.get(name("Subtype")) !== name("Image")) continue;
    let filter = dict.get(name("Filter"));
    if (filter instanceof PDFArray) filter = filter.size() === 1 ? filter.get(0) : undefined;
    if (filter !== name("DCTDecode") || dict.has(name("Decode")) || dict.get(name("ImageMask"))) continue;
    // CMYK JPEGs decode with inverted or shifted colors in browsers, so they are left untouched.
    let space = dict.get(name("ColorSpace"));
    if (space && !(space instanceof PDFName)) space = context.lookup(space);
    if (space === name("DeviceCMYK")) continue;
    if (space instanceof PDFArray && space.get(0) === name("ICCBased")) {
      const profile = context.lookup(space.get(1));
      const components = profile && "dict" in profile ? (profile.dict as Dict).get(name("N")) : undefined;
      if (!(components instanceof PDFNumber) || components.asNumber() === 4) continue;
    }
    candidates.push([ref, object]);
  }

  let shrunk = 0;
  if (level && recode) {
    const { maxSide, quality } = compressLevels[level];
    for (const [index, [ref, stream]] of candidates.entries()) {
      if (cancelled?.()) return null;
      onProgress?.(index, candidates.length);
      const result = await recode(stream.contents, maxSide, quality);
      if (!result || result.bytes.length >= stream.contents.length * 0.92) continue;
      const dict = stream.dict.clone(context);
      dict.set(name("Width"), PDFNumber.of(result.width));
      dict.set(name("Height"), PDFNumber.of(result.height));
      dict.set(name("ColorSpace"), name("DeviceRGB"));
      dict.set(name("BitsPerComponent"), PDFNumber.of(8));
      dict.set(name("Filter"), name("DCTDecode"));
      dict.delete(name("DecodeParms"));
      dict.set(name("Length"), PDFNumber.of(result.bytes.length));
      context.assign(ref, PDFRawStream.of(dict, result.bytes));
      shrunk++;
    }
  }
  if (cancelled?.()) return null;
  const saved = await doc.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
  return saved.length < original.length
    ? { bytes: saved, images: candidates.length, shrunk, original: false }
    : { bytes: original, images: candidates.length, shrunk, original: true };
}
