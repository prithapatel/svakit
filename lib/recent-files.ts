// Recent files: what a visitor opened, so they can pick up where they left off. Only metadata and a small preview are
// kept by default; the files themselves are kept only when "Keep copies" is on (stored by app/recent-files.ts).

export type RecentFile = {
  id: string;
  /** The tool the files were opened in. */
  slug: string;
  /** Name, size, and type of the first file; `count` says how many were opened together. */
  name: string;
  size: number;
  type: string;
  count: number;
  /** Bytes of all files opened together. */
  totalSize: number;
  time: number;
  /** A small image data URL, for images only. */
  thumb?: string;
  /** True while a copy of the files is stored, so the entry can reopen them. */
  saved?: boolean;
};

export const recentFileLimit = 12;
/** Copies are skipped for one opening larger than this, and older copies are dropped once all of them pass the total. */
export const copyLimits = { maxEntryBytes: 100 * 1048576, maxTotalBytes: 300 * 1048576 };

const sameFiles = (a: RecentFile, b: RecentFile) => a.slug === b.slug && a.name === b.name && a.size === b.size && a.count === b.count;

/** Puts the entry first (replacing an earlier entry for the same files in the same tool) and keeps the newest `limit`. */
export function addRecentFile(list: readonly RecentFile[], entry: RecentFile, limit = recentFileLimit): RecentFile[] {
  return [entry, ...list.filter((item) => !sameFiles(item, entry))].slice(0, limit);
}

/** Entries whose copies should be dropped so the stored copies stay within the total, keeping the newest. */
export function copiesOverLimit(list: readonly RecentFile[], maxTotalBytes = copyLimits.maxTotalBytes): string[] {
  let total = 0;
  const drop: string[] = [];
  for (const item of list) {
    if (!item.saved) continue;
    total += item.totalSize;
    if (total > maxTotalBytes) drop.push(item.id);
  }
  return drop;
}

/** Reads the stored list, dropping anything malformed or for a tool that no longer exists. */
export function parseRecentFiles(raw: string | null, isTool: (slug: string) => boolean): RecentFile[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is RecentFile => !!item && typeof item === "object"
      && typeof item.id === "string" && typeof item.slug === "string" && isTool(item.slug)
      && typeof item.name === "string" && Number.isFinite(item.size) && typeof item.type === "string"
      && Number.isInteger(item.count) && item.count > 0 && Number.isFinite(item.totalSize) && Number.isFinite(item.time)
      && (item.thumb === undefined || (typeof item.thumb === "string" && item.thumb.startsWith("data:image/"))))
      .slice(0, recentFileLimit);
  } catch { return []; }
}

/** The size of the box a preview is drawn into, keeping the aspect ratio. */
export function thumbSize(width: number, height: number, max = 96): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 0, height: 0 };
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
