/**
 * An ICO file holding PNG images (supported by every browser and by Windows Vista and later).
 * Each entry must be a PNG of a square size from 1 to 256.
 */
export function encodeIco(images: { size: number; png: Uint8Array }[]) {
  const sorted = [...images].sort((a, b) => a.size - b.size);
  const header = 6 + sorted.length * 16;
  const out = new Uint8Array(header + sorted.reduce((sum, image) => sum + image.png.length, 0));
  const view = new DataView(out.buffer);
  view.setUint16(2, 1, true); // type: icon
  view.setUint16(4, sorted.length, true);
  let offset = header;
  sorted.forEach(({ size, png }, index) => {
    if (size < 1 || size > 256) throw new Error("ICO images must be 1 to 256 pixels.");
    const entry = 6 + index * 16;
    out[entry] = size === 256 ? 0 : size;
    out[entry + 1] = size === 256 ? 0 : size;
    view.setUint16(entry + 4, 1, true); // color planes
    view.setUint16(entry + 6, 32, true); // bits per pixel
    view.setUint32(entry + 8, png.length, true);
    view.setUint32(entry + 12, offset, true);
    out.set(png, offset);
    offset += png.length;
  });
  return out;
}

/** Reads the directory of an ICO file: each image's size and byte range. */
export function readIco(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(0, true) !== 0 || view.getUint16(2, true) !== 1) throw new Error("This is not an ICO file.");
  return Array.from({ length: view.getUint16(4, true) }, (_, index) => {
    const entry = 6 + index * 16;
    return { width: bytes[entry] || 256, height: bytes[entry + 1] || 256, bytes: view.getUint32(entry + 8, true), offset: view.getUint32(entry + 12, true) };
  });
}

export type IconFile = { path: string; size: number; kind?: "png" | "ico" };

export const favicon = {
  files: [
    { path: "favicon.ico", size: 48, kind: "ico" },
    { path: "favicon-16x16.png", size: 16 },
    { path: "favicon-32x32.png", size: 32 },
    { path: "apple-touch-icon.png", size: 180 },
    { path: "android-chrome-192x192.png", size: 192 },
    { path: "android-chrome-512x512.png", size: 512 },
  ] satisfies IconFile[],
  icoSizes: [16, 32, 48],
  html: `<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">
<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">
<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">`,
  manifest: (name: string, color: string) => JSON.stringify({
    name, short_name: name, icons: [{ src: "/android-chrome-192x192.png", sizes: "192x192", type: "image/png" }, { src: "/android-chrome-512x512.png", sizes: "512x512", type: "image/png" }],
    theme_color: color, background_color: color, display: "standalone",
  }, null, 2) + "\n",
};

/** Launcher icon sizes for Android densities, plus iOS single-size and store icons. */
export const appIcons = {
  android: [["mdpi", 48], ["hdpi", 72], ["xhdpi", 96], ["xxhdpi", 144], ["xxxhdpi", 192]] as const,
  files(round: boolean): IconFile[] {
    return [
      { path: "ios/AppIcon.appiconset/AppIcon-1024.png", size: 1024 },
      ...this.android.flatMap(([density, size]) => [
        { path: `android/mipmap-${density}/ic_launcher.png`, size },
        ...(round ? [{ path: `android/mipmap-${density}/ic_launcher_round.png`, size }] : []),
      ]),
      { path: "android/play-store-512.png", size: 512 },
      { path: "web/icon-192.png", size: 192 },
      { path: "web/icon-512.png", size: 512 },
    ];
  },
  // Xcode 14+ accepts one 1024 px image and makes every other size from it.
  contents: JSON.stringify({ images: [{ filename: "AppIcon-1024.png", idiom: "universal", platform: "ios", size: "1024x1024" }], info: { author: "xcode", version: 1 } }, null, 2) + "\n",
};

/** A short label for a letter favicon: up to two characters, keeping emoji and other symbols whole. */
export function initials(text: string, max = 2) {
  const segments = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text.trim())].map((part) => part.segment).filter((part) => part.trim());
  return segments.slice(0, max).join("").toLocaleUpperCase();
}
