export type DiffPart = { type: "same" | "added" | "removed"; text: string };

/** Splits text into words, keeping punctuation attached so changes read naturally. */
const tokenize = (text: string) => text.split(/\s+/).filter(Boolean);

/**
 * Word-level diff using Myers' algorithm (shortest edit script), merged into runs.
 * `limit` caps the edit distance explored, so huge rewrites stay fast; beyond it the texts are reported as replaced.
 */
export function diffWords(before: string, after: string, limit = 4000): DiffPart[] {
  const a = tokenize(before), b = tokenize(after);
  const n = a.length, m = b.length, max = Math.min(n + m, limit);
  const offset = max + 1;
  let v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let found = -1;
  for (let d = 0; d <= max && found < 0; d++) {
    trace.push(v.slice());
    const next = v.slice();
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1]) ? v[offset + k + 1] : v[offset + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      next[offset + k] = x;
      if (x >= n && y >= m) { found = d; break; }
    }
    v = next;
  }
  if (found < 0) return merge([...a.map((text) => ({ type: "removed" as const, text })), ...b.map((text) => ({ type: "added" as const, text }))]);
  // Walk the trace backwards to recover the edits.
  const parts: DiffPart[] = [];
  let x = n, y = m;
  for (let d = found; d > 0; d--) {
    const previous = trace[d];
    const k = x - y;
    const down = k === -d || (k !== d && previous[offset + k - 1] < previous[offset + k + 1]);
    const prevK = down ? k + 1 : k - 1;
    const prevX = previous[offset + prevK], prevY = prevX - prevK;
    while (x > prevX && y > prevY) { parts.push({ type: "same", text: a[--x] }); y--; }
    if (down) parts.push({ type: "added", text: b[--y] });
    else parts.push({ type: "removed", text: a[--x] });
  }
  while (x > 0 && y > 0) { parts.push({ type: "same", text: a[--x] }); y--; }
  return merge(parts.reverse());
}

function merge(parts: DiffPart[]) {
  const merged: DiffPart[] = [];
  for (const part of parts) {
    const last = merged[merged.length - 1];
    if (last && last.type === part.type) last.text += " " + part.text;
    else merged.push({ ...part });
  }
  return merged;
}

/**
 * Compares two RGBA images of the same size. Returns the share of pixels that differ noticeably, an overlay
 * that is red where they differ, and boxes around changed areas (grid cells merged along each row) so small edits stand out.
 */
export function pixelDiff(before: Uint8ClampedArray, after: Uint8ClampedArray, width: number, height: number, threshold = 48, cell = 16) {
  const overlay = new Uint8ClampedArray(width * height * 4);
  const columns = Math.ceil(width / cell), rows = Math.ceil(height / cell);
  const hit = new Uint8Array(columns * rows);
  let changed = 0;
  for (let index = 0; index < width * height; index++) {
    const p = index * 4;
    const delta = Math.abs(before[p] - after[p]) + Math.abs(before[p + 1] - after[p + 1]) + Math.abs(before[p + 2] - after[p + 2]);
    if (delta > threshold) {
      changed++;
      overlay[p] = 239; overlay[p + 1] = 68; overlay[p + 2] = 68; overlay[p + 3] = 150;
      hit[Math.floor(Math.floor(index / width) / cell) * columns + Math.floor((index % width) / cell)] = 1;
    }
  }
  const boxes: { x: number; y: number; width: number; height: number }[] = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      if (!hit[row * columns + column]) continue;
      let end = column;
      while (end + 1 < columns && (hit[row * columns + end + 1] || hit[row * columns + Math.min(columns - 1, end + 2)])) end++;
      boxes.push({ x: column * cell, y: row * cell, width: Math.min(width, (end + 1) * cell) - column * cell, height: Math.min(height, (row + 1) * cell) - row * cell });
      column = end;
    }
  }
  return { ratio: changed / Math.max(1, width * height), changed, overlay, boxes };
}
