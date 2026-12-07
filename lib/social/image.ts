// Layout math for social images: platform sizes, safe areas, photo cropping, and text fitting.

export type Size = { id: string; name: string; width: number; height: number };
export const sizes: Size[] = [
  { id: "instagram-post", name: "Instagram post", width: 1080, height: 1080 },
  { id: "instagram-portrait", name: "Instagram portrait", width: 1080, height: 1350 },
  { id: "instagram-story", name: "Instagram story / Reel", width: 1080, height: 1920 },
  { id: "x-post", name: "X / Twitter post", width: 1600, height: 900 },
  { id: "x-header", name: "X / Twitter header", width: 1500, height: 500 },
  { id: "linkedin-post", name: "LinkedIn post", width: 1200, height: 627 },
  { id: "linkedin-banner", name: "LinkedIn banner", width: 1584, height: 396 },
  { id: "youtube-thumbnail", name: "YouTube thumbnail", width: 1280, height: 720 },
  { id: "youtube-banner", name: "YouTube channel banner", width: 2560, height: 1440 },
  { id: "facebook-cover", name: "Facebook cover", width: 1640, height: 624 },
  { id: "facebook-post", name: "Facebook post", width: 1200, height: 630 },
  { id: "og", name: "Open Graph / link preview", width: 1200, height: 630 },
  { id: "pinterest", name: "Pinterest pin", width: 1000, height: 1500 },
  { id: "profile", name: "Profile picture", width: 800, height: 800 },
];
export const sizeById = (id: string) => sizes.find((s) => s.id === id) ?? sizes[0];

export type Rect = { x: number; y: number; width: number; height: number };
export type Guide = { label: string; kind: "keep" | "covered" | "circle"; rect: Rect };

/** Areas each platform covers with its own UI, or crops on some devices. Text should stay out of them. */
export function guides(id: string, width: number, height: number): Guide[] {
  switch (id) {
    case "instagram-story": return [
      { label: "Profile and progress bar", kind: "covered", rect: { x: 0, y: 0, width, height: 250 } },
      { label: "Reply box and buttons", kind: "covered", rect: { x: 0, y: height - 340, width, height: 340 } },
    ];
    case "x-header": return [
      { label: "Profile picture", kind: "circle", rect: { x: 60, y: height - 180, width: 260, height: 260 } },
      { label: "May be cropped on phones", kind: "covered", rect: { x: 0, y: 0, width, height: 60 } },
      { label: "May be cropped on phones", kind: "covered", rect: { x: 0, y: height - 60, width, height: 60 } },
    ];
    case "youtube-banner": return [
      { label: "Visible on all devices", kind: "keep", rect: { x: (width - 1546) / 2, y: (height - 423) / 2, width: 1546, height: 423 } },
      { label: "Desktop", kind: "keep", rect: { x: 0, y: (height - 423) / 2, width, height: 423 } },
    ];
    case "linkedin-banner": return [{ label: "Profile picture", kind: "circle", rect: { x: 40, y: height - 120, width: 240, height: 240 } }];
    case "facebook-cover": return [{ label: "Cropped on phones", kind: "keep", rect: { x: (width - 1220) / 2, y: 0, width: 1220, height } }];
    case "profile": return [{ label: "Shown as a circle", kind: "circle", rect: { x: 0, y: 0, width, height } }];
    default: return [];
  }
}

/** The box where text is safe: inside "keep" areas and clear of "covered" bands. */
export function textBox(id: string, width: number, height: number, padding: number): Rect {
  let box: Rect = { x: padding, y: padding, width: width - padding * 2, height: height - padding * 2 };
  for (const g of guides(id, width, height)) {
    if (g.kind === "keep" && g.label !== "Desktop") box = { x: g.rect.x + padding, y: g.rect.y + padding * 0.5, width: g.rect.width - padding * 2, height: g.rect.height - padding };
    if (g.kind === "covered" && g.rect.y === 0 && g.rect.height < height / 2) { const top = g.rect.height + padding * 0.5; box = { ...box, y: Math.max(box.y, top), height: box.height - Math.max(0, top - box.y) }; }
    if (g.kind === "covered" && g.rect.y > 0 && g.rect.y + g.rect.height >= height) box = { ...box, height: Math.min(box.height, g.rect.y - padding * 0.5 - box.y) };
  }
  return box;
}

/**
 * The part of a source image to draw so it fills the target (cover), keeping the focal point
 * (0–1 in each direction) as close to the center as the edges allow. `zoom` ≥ 1 crops tighter.
 */
export function coverCrop(srcW: number, srcH: number, dstW: number, dstH: number, fx = 0.5, fy = 0.5, zoom = 1): Rect {
  const scale = Math.max(dstW / srcW, dstH / srcH) * zoom;
  const width = dstW / scale, height = dstH / scale;
  const x = Math.min(srcW - width, Math.max(0, fx * srcW - width / 2));
  const y = Math.min(srcH - height, Math.max(0, fy * srcH - height / 2));
  return { x, y, width, height };
}
/** Where to draw a whole image inside the target (contain), centered. */
export function containRect(srcW: number, srcH: number, dstW: number, dstH: number): Rect {
  const scale = Math.min(dstW / srcW, dstH / srcH);
  const width = srcW * scale, height = srcH * scale;
  return { x: (dstW - width) / 2, y: (dstH - height) / 2, width, height };
}

/** Greedy word wrap. Words longer than the line are broken by character. */
export function wrapText(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.replace(/\r\n?/g, "\n").split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? line + " " + word : word;
      if (measure(next) <= maxWidth) { line = next; continue; }
      if (line) lines.push(line);
      if (measure(word) <= maxWidth) { line = word; continue; }
      let piece = "";
      for (const ch of word) { if (piece && measure(piece + ch) > maxWidth) { lines.push(piece); piece = ""; } piece += ch; }
      line = piece;
    }
    lines.push(line);
  }
  return lines;
}

/**
 * The largest font size (up to `max`) at which the text wraps into the box. `measureAt(size)` returns a
 * width function for that size; line height is `lineHeight` × size.
 */
export function fitText(text: string, box: { width: number; height: number }, max: number, min: number, lineHeight: number, measureAt: (size: number) => (s: string) => number) {
  for (let size = max; size >= min; size = Math.floor(size * 0.94)) {
    const lines = wrapText(text, box.width, measureAt(size));
    if (lines.length * size * lineHeight <= box.height) return { size, lines };
  }
  return { size: min, lines: wrapText(text, box.width, measureAt(min)) };
}

/** A seeded random generator, so "shuffle" layouts and mesh gradients are reproducible. */
export function seeded(seed: number) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

export const backgrounds = [
  ["solid", "Solid"], ["linear", "Linear gradient"], ["radial", "Radial gradient"], ["mesh", "Mesh gradient"], ["noise", "Grain"],
  ["dots", "Dots"], ["grid", "Grid"], ["stripes", "Stripes"], ["diagonal", "Diagonal lines"], ["checks", "Checkerboard"],
  ["waves", "Waves"], ["zigzag", "Zigzag"], ["triangles", "Triangles"], ["circles", "Circles"],
] as const;
export type Background = (typeof backgrounds)[number][0];
