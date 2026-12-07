/** Start offsets of every case-insensitive occurrence of `query` in `text`. */
export function findOffsets(text: string, query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const haystack = text.toLowerCase();
  // Lowercasing must keep offsets aligned with the original text; skip the rare characters that change length.
  if (haystack.length !== text.length) return [];
  const offsets: number[] = [];
  for (let index = haystack.indexOf(needle); index !== -1; index = haystack.indexOf(needle, index + needle.length)) offsets.push(index);
  return offsets;
}

export type Zoom = "width" | "page" | number;

/** The render scale (CSS pixels per PDF point) for a zoom choice in a viewport of the given size. */
export function zoomScale(zoom: Zoom, viewport: { width: number; height: number }, page: { width: number; height: number }) {
  if (typeof zoom === "number") return zoom;
  const byWidth = Math.max(0.1, viewport.width / page.width);
  return zoom === "width" ? Math.min(byWidth, 4) : Math.min(byWidth, Math.max(0.1, viewport.height / page.height));
}

const zoomSteps = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

export function stepZoom(current: number, direction: 1 | -1) {
  if (direction > 0) return zoomSteps.find((step) => step > current + 0.01) ?? zoomSteps[zoomSteps.length - 1];
  return [...zoomSteps].reverse().find((step) => step < current - 0.01) ?? zoomSteps[0];
}

export type Rect = { x: number; y: number; width: number; height: number };

/** Normalizes a drag between two points into a rectangle clamped to the page. */
export function dragRect(start: { x: number; y: number }, end: { x: number; y: number }, bounds: { width: number; height: number }): Rect {
  const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), max);
  const x1 = clamp(Math.min(start.x, end.x), bounds.width), x2 = clamp(Math.max(start.x, end.x), bounds.width);
  const y1 = clamp(Math.min(start.y, end.y), bounds.height), y2 = clamp(Math.max(start.y, end.y), bounds.height);
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}
