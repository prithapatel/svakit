export type Size = { width: number; height: number };
export type Crop = Size & { x: number; y: number };
export type Corner = "nw" | "ne" | "sw" | "se";
export type Orientation = { turns: number; straighten: number; horizontal: boolean; vertical: boolean };

export const imageTypes = { "image/webp": "webp", "image/jpeg": "jpg", "image/png": "png" } as const;
export type ImageType = keyof typeof imageTypes;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function centeredCrop(size: Size, ratio: number | null): Crop {
  const width = ratio === null ? size.width : clamp(Math.round(size.height * ratio), 1, size.width);
  const height = ratio === null ? size.height : clamp(Math.round(width / ratio), 1, size.height);
  return { x: Math.floor((size.width - width) / 2), y: Math.floor((size.height - height) / 2), width, height };
}

export function moveCrop(crop: Crop, size: Size, x: number, y: number): Crop {
  return {
    ...crop,
    x: clamp(Math.round(x), 0, size.width - crop.width),
    y: clamp(Math.round(y), 0, size.height - crop.height),
  };
}

export function resizeCrop(crop: Crop, size: Size, corner: Corner, width: number, height: number, ratio: number | null): Crop {
  const west = corner.endsWith("w");
  const north = corner.startsWith("n");
  const anchorX = west ? crop.x + crop.width : crop.x;
  const anchorY = north ? crop.y + crop.height : crop.y;
  const maxWidth = west ? anchorX : size.width - anchorX;
  const maxHeight = north ? anchorY : size.height - anchorY;
  if (ratio !== null) {
    const maxLockedWidth = Math.max(1, Math.min(maxWidth, Math.floor(maxHeight * ratio)));
    width = clamp(Math.round(width), 1, maxLockedWidth);
    height = Math.round(width / ratio);
  }
  width = clamp(Math.round(width), 1, maxWidth);
  height = clamp(Math.round(height), 1, maxHeight);
  return { x: west ? anchorX - width : anchorX, y: north ? anchorY - height : anchorY, width, height };
}

export function orientedSize(size: Size, orientation: Orientation): Size {
  const sideways = orientation.turns % 2 !== 0;
  const { width, height } = sideways ? { width: size.height, height: size.width } : size;
  if (orientation.straighten === 0) return { width, height };
  const radians = orientation.straighten * Math.PI / 180;
  const sin = Math.abs(Math.sin(radians));
  const cos = Math.abs(Math.cos(radians));
  return { width: Math.ceil(width * cos + height * sin), height: Math.ceil(width * sin + height * cos) };
}

export function drawEdit(canvas: HTMLCanvasElement, source: ImageBitmap, orientation: Orientation, crop: Crop | null,
  { maxSide, opaque }: { maxSide?: number; opaque?: boolean } = {}): Size {
  const size = crop ?? orientedSize(source, orientation);
  const scale = maxSide ? Math.min(1, maxSide / Math.max(size.width, size.height)) : 1;
  if (size.width * size.height * scale ** 2 > 64_000_000) throw new Error("This image is too large to export. Try cropping it first or open a smaller file.");
  canvas.width = Math.max(1, Math.round(size.width * scale));
  canvas.height = Math.max(1, Math.round(size.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser could not prepare the image.");
  if (opaque) {
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  if (crop) {
    context.drawImage(source, crop.x, crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height);
  } else {
    // Use the same coordinate space for preview and the full-size export.
    context.scale(canvas.width / size.width, canvas.height / size.height);
    context.translate(size.width / 2, size.height / 2);
    context.scale(orientation.horizontal ? -1 : 1, orientation.vertical ? -1 : 1);
    context.rotate((orientation.turns * 90 + orientation.straighten) * Math.PI / 180);
    context.drawImage(source, -source.width / 2, -source.height / 2);
  }
  return size;
}

export async function encodeImage(canvas: HTMLCanvasElement, type: ImageType, quality: number) {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  if (!blob || blob.type !== type) throw new Error("This browser cannot export that format. Try PNG or JPEG.");
  return blob;
}

export { isImageFile } from "./tools.ts";

export async function openBitmap(file: File): Promise<ImageBitmap> {
  try { return await createImageBitmap(file); }
  catch {
    // Some browsers can display formats they cannot decode directly to an ImageBitmap.
    const url = URL.createObjectURL(file);
    try {
      const image = new window.Image();
      image.src = url;
      await image.decode();
      return await createImageBitmap(image);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}
