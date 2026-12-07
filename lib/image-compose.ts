export type Box = { x: number; y: number; width: number; height: number };
export type FrameKind = "none" | "macos" | "windows" | "browser" | "phone" | "laptop";

export type StudioOptions = {
  frame: FrameKind;
  padding: number; // % of the framed image's longer side
  aspect: number | null; // canvas width / height, or null for auto
  shape: "rect" | "circle";
};

/** Extra space a device or window frame adds around the screenshot, as a fraction of its width. */
function frameInsets(kind: FrameKind, width: number, height?: number) {
  const bar = Math.round(Math.max(28, width * 0.045));
  switch (kind) {
    case "macos": case "windows": return { top: bar, right: 0, bottom: 0, left: 0 };
    case "browser": return { top: Math.round(bar * 1.9), right: 0, bottom: 0, left: 0 };
    case "phone": { const bezel = Math.round(Math.max(10, Math.min(width, height ?? width) * 0.045)); return { top: bezel, right: bezel, bottom: bezel, left: bezel }; }
    case "laptop": { const bezel = Math.round(Math.max(8, width * 0.03)); return { top: bezel * 1.6, right: bezel, bottom: Math.round(width * 0.07) + bezel, left: bezel }; }
    default: return { top: 0, right: 0, bottom: 0, left: 0 };
  }
}

/**
 * Lays out the canvas: the screenshot (content), the frame around it, and the canvas with padding,
 * grown to the chosen aspect ratio with the frame centered.
 */
export function studioLayout(image: { width: number; height: number }, options: StudioOptions) {
  const side = options.shape === "circle" ? Math.min(image.width, image.height) : 0;
  const content0 = options.shape === "circle" ? { width: side, height: side } : { width: image.width, height: image.height };
  const inset = frameInsets(options.frame, content0.width, content0.height);
  // The laptop base is wider than the screen.
  const extraSide = options.frame === "laptop" ? Math.round(content0.width * 0.08) : 0;
  const frame = { width: content0.width + inset.left + inset.right + extraSide * 2, height: content0.height + inset.top + inset.bottom };
  const pad = Math.round((Math.max(frame.width, frame.height) * Math.max(0, options.padding)) / 100);
  let canvas = { width: frame.width + pad * 2, height: frame.height + pad * 2 };
  if (options.aspect) {
    if (canvas.width / canvas.height < options.aspect) canvas = { width: Math.round(canvas.height * options.aspect), height: canvas.height };
    else canvas = { width: canvas.width, height: Math.round(canvas.width / options.aspect) };
  }
  const frameBox: Box = { x: Math.round((canvas.width - frame.width) / 2), y: Math.round((canvas.height - frame.height) / 2), ...frame };
  const content: Box = { x: frameBox.x + inset.left + extraSide, y: frameBox.y + inset.top, ...content0 };
  // For circles, which part of the source image to use (a centered square).
  const source: Box = options.shape === "circle" ? { x: Math.round((image.width - side) / 2), y: Math.round((image.height - side) / 2), width: side, height: side } : { x: 0, y: 0, width: image.width, height: image.height };
  return { canvas, frame: frameBox, content, source, inset, extraSide };
}

/** Breaks text into lines that fit `maxWidth`, keeping explicit line breaks. Very long words are split. */
export function wrapText(text: string, maxWidth: number, measure: (text: string) => number) {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? line + " " + word : word;
      if (measure(candidate) <= maxWidth || !line) {
        if (!line && measure(word) > maxWidth) {
          // Split a word that is wider than the line on its own.
          let piece = "";
          for (const character of word) {
            if (measure(piece + character) > maxWidth && piece) { lines.push(piece); piece = ""; }
            piece += character;
          }
          line = piece;
        } else line = candidate;
      } else { lines.push(line); line = word; }
    }
    lines.push(line);
  }
  return lines;
}

export type Position = "top-left" | "top" | "top-right" | "left" | "center" | "right" | "bottom-left" | "bottom" | "bottom-right" | "tile";

/** Where to draw a watermark of the given size: one spot, or a staggered grid for "tile". */
export function placements(canvas: { width: number; height: number }, item: { width: number; height: number }, position: Position, margin: number): { x: number; y: number }[] {
  if (position === "tile") {
    const stepX = item.width * 1.8 + margin, stepY = item.height * 3 + margin, spots: { x: number; y: number }[] = [];
    for (let row = -1, y = -item.height; y < canvas.height + item.height; row++, y += stepY)
      for (let x = (row % 2 ? -stepX / 2 : 0) - item.width; x < canvas.width + item.width; x += stepX) spots.push({ x: Math.round(x), y: Math.round(y) });
    return spots;
  }
  const column = position.endsWith("left") || position === "left" ? 0 : position.endsWith("right") || position === "right" ? 2 : 1;
  const row = position.startsWith("top") ? 0 : position.startsWith("bottom") ? 2 : 1;
  const x = column === 0 ? margin : column === 2 ? canvas.width - item.width - margin : (canvas.width - item.width) / 2;
  const y = row === 0 ? margin : row === 2 ? canvas.height - item.height - margin : (canvas.height - item.height) / 2;
  return [{ x: Math.round(x), y: Math.round(y) }];
}
