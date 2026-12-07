import type { PDFDocumentProxy } from "pdfjs-dist";
import { drawEdit, encodeImage, openBitmap } from "./image-edits.ts";
import type { ImageType, Size } from "./image-edits.ts";

export const paperSizes = {
  A4: [595.28, 841.89],
  Letter: [612, 792],
  Legal: [612, 1008],
  A5: [419.53, 595.28],
} as const;

export type ImagePageSettings = {
  size: keyof typeof paperSizes | "image";
  orientation: "auto" | "portrait" | "landscape";
  placement: "fit" | "fill";
  margin: number;
  quality: number;
};

export function imagePageLayout(image: Size, { size, orientation, placement, margin }: ImagePageSettings) {
  let pageWidth: number;
  let pageHeight: number;
  if (size === "image") {
    const imageScale = Math.min(1, (14400 - margin * 2) / Math.max(image.width, image.height));
    pageWidth = image.width * imageScale + margin * 2;
    pageHeight = image.height * imageScale + margin * 2;
  } else {
    const [short, long] = paperSizes[size];
    const landscape = orientation === "landscape" || (orientation === "auto" && image.width > image.height);
    [pageWidth, pageHeight] = landscape ? [long, short] : [short, long];
  }
  const clip = { x: margin, y: margin, width: pageWidth - margin * 2, height: pageHeight - margin * 2 };
  const scale = (placement === "fill" ? Math.max : Math.min)(clip.width / image.width, clip.height / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  return { pageWidth, pageHeight, clip, image: { x: (pageWidth - width) / 2, y: (pageHeight - height) / 2, width, height } };
}

export async function rasterizePdfPage(document: PDFDocumentProxy, page: number, dpi: number, type: ImageType, quality: number) {
  const source = await document.getPage(page + 1);
  const viewport = source.getViewport({ scale: dpi / 72 });
  const width = Math.ceil(viewport.width);
  const height = Math.ceil(viewport.height);
  if (!Number.isFinite(width * height) || width < 1 || height < 1 || width > 16384 || height > 16384 || width * height > 24_000_000) {
    throw new Error("Page " + (page + 1) + " is too large at this resolution. Choose a lower DPI.");
  }
  const canvas = window.document.createElement("canvas");
  try {
    canvas.width = width;
    canvas.height = height;
    await source.render({ canvas, viewport, background: "#ffffff" }).promise;
    return await encodeImage(canvas, type, quality / 100);
  } finally {
    canvas.width = canvas.height = 1;
    source.cleanup();
  }
}

export async function createImagesPdf(
  files: readonly File[],
  settings: ImagePageSettings,
  onPage: (index: number) => void,
  cancelled: () => boolean,
) {
  const { PDFDocument, pushGraphicsState, rectangle, clip, endPath, popGraphicsState } = await import("pdf-lib");
  const output = await PDFDocument.create();
  const canvas = document.createElement("canvas");
  try {
    for (const [index, file] of files.entries()) {
      if (cancelled()) return null;
      onPage(index);
      const bitmap = await openBitmap(file);
      try {
        const layout = imagePageLayout(bitmap, settings);
        drawEdit(canvas, bitmap, { turns: 0, straighten: 0, horizontal: false, vertical: false }, null, { maxSide: 4096, opaque: true });
        const jpg = await encodeImage(canvas, "image/jpeg", settings.quality / 100);
        const embedded = await output.embedJpg(await jpg.arrayBuffer());
        const page = output.addPage([layout.pageWidth, layout.pageHeight]);
        const bounds = layout.clip;
        page.pushOperators(pushGraphicsState(), rectangle(bounds.x, bounds.y, bounds.width, bounds.height), clip(), endPath());
        page.drawImage(embedded, layout.image);
        page.pushOperators(popGraphicsState());
      } finally {
        bitmap.close();
      }
    }
    return cancelled() ? null : await output.save();
  } finally {
    canvas.width = canvas.height = 1;
  }
}

/** Browser JPEG re-encoder for optimizePdf. Ignores EXIF orientation because PDF viewers ignore it too. */
export async function recodeJpeg(jpeg: Uint8Array, maxSide: number, quality: number) {
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(new Blob([new Uint8Array(jpeg)], { type: "image/jpeg" }), { imageOrientation: "none" }); }
  catch { return null; }
  const canvas = document.createElement("canvas");
  try {
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await encodeImage(canvas, "image/jpeg", quality);
    return { bytes: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
  } catch { return null; } finally {
    bitmap.close();
    canvas.width = canvas.height = 1;
  }
}

/** Strong compression: every page becomes a JPEG at the given resolution. Text is no longer selectable. */
export async function rasterizePdf(document: PDFDocumentProxy, dpi: number, quality: number, onPage: (index: number) => void, cancelled: () => boolean) {
  const { PDFDocument } = await import("pdf-lib");
  const output = await PDFDocument.create();
  for (let index = 0; index < document.numPages; index++) {
    if (cancelled()) return null;
    onPage(index);
    const page = await document.getPage(index + 1);
    const { width, height } = page.getViewport({ scale: 1 });
    page.cleanup();
    const jpeg = await rasterizePdfPage(document, index, dpi, "image/jpeg", quality * 100);
    const image = await output.embedJpg(await jpeg.arrayBuffer());
    output.addPage([width, height]).drawImage(image, { x: 0, y: 0, width, height });
  }
  return cancelled() ? null : output.save({ useObjectStreams: true });
}

/** Finds pages that are visually empty: rendered small, almost every pixel is near white. Scanned paper noise is tolerated. */
export async function findBlankPages(pdf: PDFDocumentProxy, onPage?: (index: number) => void, cancelled?: () => boolean) {
  const blank: number[] = [];
  const canvas = window.document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return blank;
  try {
    for (let index = 0; index < pdf.numPages; index++) {
      if (cancelled?.()) return null;
      onPage?.(index);
      const page = await pdf.getPage(index + 1);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: 160 / Math.max(base.width, base.height) });
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      await page.render({ canvas, viewport, background: "#ffffff" }).promise;
      page.cleanup();
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      let ink = 0;
      for (let offset = 0; offset < data.length; offset += 4) if (Math.min(data[offset], data[offset + 1], data[offset + 2]) < 225) ink++;
      if (ink / (canvas.width * canvas.height) < 0.003) blank.push(index);
    }
    return blank;
  } finally {
    canvas.width = canvas.height = 1;
  }
}

/**
 * Finds how much white space surrounds the content on every listed page, in points as the reader sees the page.
 * Returns the smallest margin on each side so no page loses content.
 */
export async function detectContentInsets(pdf: PDFDocumentProxy, pages: readonly number[], padding = 6) {
  const canvas = window.document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  let found: { top: number; right: number; bottom: number; left: number } | null = null;
  try {
    for (const index of pages.slice(0, 60)) {
      const page = await pdf.getPage(index + 1);
      const base = page.getViewport({ scale: 1 });
      const scale = 400 / Math.max(base.width, base.height);
      const viewport = page.getViewport({ scale });
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      await page.render({ canvas, viewport, background: "#ffffff" }).promise;
      page.cleanup();
      const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
      let minX = width, minY = height, maxX = -1, maxY = -1;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const offset = (y * width + x) * 4;
        if (Math.min(data[offset], data[offset + 1], data[offset + 2]) < 235) {
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
      }
      if (maxX < 0) continue;
      const insets = {
        left: Math.max(0, minX / scale - padding), top: Math.max(0, minY / scale - padding),
        right: Math.max(0, (width - 1 - maxX) / scale - padding), bottom: Math.max(0, (height - 1 - maxY) / scale - padding),
      };
      found = found ? { top: Math.min(found.top, insets.top), right: Math.min(found.right, insets.right), bottom: Math.min(found.bottom, insets.bottom), left: Math.min(found.left, insets.left) } : insets;
    }
    return found;
  } finally {
    canvas.width = canvas.height = 1;
  }
}
