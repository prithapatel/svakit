// Summaries for sets of files: sizes by type and extension, folder trees, and byte-level comparison.

import { extensionOf } from "./detect.ts";

export type FileInfo = { path: string; size: number; modified: number };

const groups: [string, RegExp][] = [
  ["Images", /^(jpe?g|png|gif|webp|avif|heic|heif|bmp|tiff?|svg|ico|psd|raw|cr2|nef|arw|dng)$/],
  ["Videos", /^(mp4|mov|m4v|mkv|webm|avi|wmv|flv|mpe?g|3gp)$/],
  ["Audio", /^(mp3|wav|flac|aac|m4a|ogg|opus|wma|aiff?|mid)$/],
  ["Documents", /^(pdf|docx?|xlsx?|pptx?|odt|ods|odp|rtf|txt|md|pages|numbers|key|epub|csv|tsv)$/],
  ["Archives", /^(zip|rar|7z|gz|tgz|bz2|xz|tar|zst|dmg|iso)$/],
  ["Code", /^(js|mjs|cjs|ts|tsx|jsx|py|rb|go|rs|java|kt|c|cc|cpp|h|hpp|cs|php|swift|html?|css|scss|json|ya?ml|toml|xml|sh|sql|vue|svelte)$/],
  ["Fonts", /^(ttf|otf|woff2?|eot)$/],
  ["Programs", /^(exe|msi|dll|app|apk|deb|rpm|bat|cmd|ps1|jar)$/],
];
const groupOf = (path: string) => { const ext = extensionOf(path); return groups.find(([, re]) => re.test(ext))?.[0] ?? (ext ? "Other" : "No extension"); };

export function summarize(files: FileInfo[]) {
  const total = files.reduce((s, f) => s + f.size, 0);
  const tally = (key: (f: FileInfo) => string) => {
    const map = new Map<string, { count: number; size: number }>();
    for (const f of files) { const k = key(f), v = map.get(k) ?? { count: 0, size: 0 }; v.count++; v.size += f.size; map.set(k, v); }
    return [...map].map(([name, v]) => ({ name, ...v, share: total ? v.size / total : 0 })).sort((a, b) => b.size - a.size || b.count - a.count);
  };
  const folders = new Set<string>();
  for (const f of files) { const parts = f.path.split("/"); for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join("/")); }
  const depth = Math.max(0, ...files.map((f) => f.path.split("/").length - 1));
  return {
    total, count: files.length, folders: folders.size, depth,
    byGroup: tally((f) => groupOf(f.path)), byExtension: tally((f) => extensionOf(f.path) ? "." + extensionOf(f.path) : "(none)"),
    largest: [...files].sort((a, b) => b.size - a.size).slice(0, 25),
    empty: files.filter((f) => f.size === 0).map((f) => f.path),
    hidden: files.filter((f) => f.path.split("/").some((p) => p.startsWith("."))).map((f) => f.path),
    // Windows Explorer and many tools still fail on paths longer than 260 characters.
    longPaths: files.filter((f) => f.path.length > 200).map((f) => f.path),
    oldest: files.reduce<FileInfo | null>((a, f) => f.modified && (!a || f.modified < a.modified) ? f : a, null),
    newest: files.reduce<FileInfo | null>((a, f) => !a || f.modified > a.modified ? f : a, null),
  };
}

export type Folder = { name: string; path: string; size: number; files: number; children: Folder[]; items: FileInfo[] };
export function folderTree(files: FileInfo[]): Folder {
  const root: Folder = { name: "", path: "", size: 0, files: 0, children: [], items: [] };
  for (const f of files) {
    const parts = f.path.split("/");
    let node = root;
    for (const part of parts.slice(0, -1)) {
      let child = node.children.find((c) => c.name === part);
      if (!child) { child = { name: part, path: node.path ? node.path + "/" + part : part, size: 0, files: 0, children: [], items: [] }; node.children.push(child); }
      node = child;
    }
    node.items.push(f);
  }
  const total = (n: Folder) => { for (const c of n.children) total(c); n.size = n.items.reduce((s, f) => s + f.size, 0) + n.children.reduce((s, c) => s + c.size, 0); n.files = n.items.length + n.children.reduce((s, c) => s + c.files, 0); n.children.sort((a, b) => b.size - a.size); n.items.sort((a, b) => b.size - a.size); };
  total(root);
  // A single top folder (the one the user picked) becomes the root.
  return root.children.length === 1 && !root.items.length ? root.children[0] : root;
}
/** A text tree like the `tree` command, folders with sizes. */
export function treeText(node: Folder, format: (n: number) => string, withFiles = true, prefix = ""): string {
  const lines: string[] = prefix ? [] : [`${node.name || "."} (${format(node.size)}, ${node.files} files)`];
  const kids: (Folder | FileInfo)[] = [...node.children, ...(withFiles ? node.items : [])];
  kids.forEach((k, i) => {
    const last = i === kids.length - 1, branch = last ? "└── " : "├── ", next = prefix + (last ? "    " : "│   ");
    if ("children" in k) { lines.push(`${prefix}${branch}${k.name}/ (${format(k.size)})`); const sub = treeText(k, format, withFiles, next); if (sub) lines.push(sub); }
    else lines.push(`${prefix}${branch}${k.path.split("/").pop()} (${format(k.size)})`);
  });
  return lines.join("\n");
}

/** Compares two byte arrays: where they first differ and how many bytes differ in the overlap. */
export function compareBytes(a: Uint8Array, b: Uint8Array) {
  const n = Math.min(a.length, b.length);
  let first = -1, differing = 0;
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) { if (first < 0) first = i; differing++; }
  if (first < 0 && a.length !== b.length) first = n;
  return { identical: first < 0, first, differing, extra: Math.abs(a.length - b.length) };
}
/** Hex rows (16 bytes) around an offset, for showing a difference. */
export function hexRows(b: Uint8Array, from: number, rows = 4) {
  const start = Math.max(0, Math.floor(from / 16) * 16 - 16);
  return Array.from({ length: rows }, (_, r) => {
    const off = start + r * 16;
    if (off >= b.length) return null;
    const bytes = [...b.subarray(off, off + 16)];
    return { offset: off, hex: bytes.map((x) => x.toString(16).padStart(2, "0")), text: bytes.map((x) => x >= 32 && x < 127 ? String.fromCharCode(x) : ".").join("") };
  }).filter((r): r is NonNullable<typeof r> => r !== null);
}
