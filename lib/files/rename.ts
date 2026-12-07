// Batch rename: a pattern with tokens, then find & replace and case rules, with collisions resolved.

export type RenameFile = { name: string; size: number; modified: number; folder?: string };
export type RenameOptions = {
  pattern: string; start: number; step: number; pad: number;
  find: string; replace: string; regex: boolean; matchCase: boolean;
  case: "keep" | "lower" | "upper" | "title" | "slug";
  extension: "keep" | "lower" | "upper";
};
export const defaultRename: RenameOptions = { pattern: "{name}", start: 1, step: 1, pad: 2, find: "", replace: "", regex: false, matchCase: false, case: "keep", extension: "lower" };

/** "photo.jpg" → photo + .jpg; dotfiles like ".gitignore" have no extension. */
export const splitName = (name: string) => { const i = name.lastIndexOf("."); return i <= 0 ? { base: name, ext: "" } : { base: name.slice(0, i), ext: name.slice(i) }; };
const two = (n: number) => String(n).padStart(2, "0");
const dateParts = (ms: number) => { const d = new Date(ms); return { y: String(d.getFullYear()), m: two(d.getMonth() + 1), d: two(d.getDate()), h: two(d.getHours()), i: two(d.getMinutes()), s: two(d.getSeconds()) }; };
const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s_-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
const slug = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "file";
const formatSize = (n: number) => n < 1024 ? `${n}B` : n < 1048576 ? `${Math.round(n / 1024)}KB` : `${(n / 1048576).toFixed(1)}MB`;

/** Characters Windows and macOS refuse in file names. */
const illegal = /[<>:"/\\|?*\x00-\x1f]/g;
export function validatePattern(pattern: string) {
  const unknown = [...pattern.matchAll(/\{([^}]*)\}/g)].map((m) => m[1].split(":")[0]).filter((t) => !["name", "n", "ext", "date", "time", "y", "m", "d", "folder", "size", "original"].includes(t));
  return unknown.length ? `Unknown token${unknown.length > 1 ? "s" : ""}: ${unknown.map((t) => `{${t}}`).join(", ")}` : "";
}

export function renameAll(files: RenameFile[], o: RenameOptions): { from: string; to: string; changed: boolean; error?: string }[] {
  let finder: RegExp | null = null, error = "";
  if (o.find) {
    try { finder = o.regex ? new RegExp(o.find, o.matchCase ? "g" : "gi") : new RegExp(o.find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), o.matchCase ? "g" : "gi"); }
    catch { error = "The search pattern isn’t a valid regular expression."; }
  }
  const used = new Map<string, number>();
  return files.map((f, i) => {
    const { base, ext } = splitName(f.name);
    const dt = dateParts(f.modified);
    const number = o.start + i * o.step;
    let name = o.pattern.replace(/\{([a-z]+)(?::(\d+))?\}/g, (whole, token: string, arg?: string) => {
      switch (token) {
        case "name": return base;
        case "original": return f.name;
        case "ext": return ext.replace(/^\./, "");
        case "n": return String(number).padStart(arg ? Number(arg) : o.pad, "0");
        case "date": return `${dt.y}-${dt.m}-${dt.d}`;
        case "time": return `${dt.h}${dt.i}${dt.s}`;
        case "y": return dt.y; case "m": return dt.m; case "d": return dt.d;
        case "folder": return f.folder?.split("/").filter(Boolean).pop() ?? "";
        case "size": return formatSize(f.size);
        default: return whole;
      }
    });
    if (finder && !error) name = name.replace(finder, o.replace);
    name = o.case === "lower" ? name.toLowerCase() : o.case === "upper" ? name.toUpperCase() : o.case === "title" ? titleCase(name) : o.case === "slug" ? slug(name) : name;
    name = name.replace(illegal, "_").replace(/[. ]+$/, "").trim() || "file";
    // Keep the extension unless the pattern already wrote one with {ext} or {original}.
    const writesExt = /\{(ext|original)\}/.test(o.pattern);
    const finalExt = writesExt ? "" : o.extension === "lower" ? ext.toLowerCase() : o.extension === "upper" ? ext.toUpperCase() : ext;
    let to = name + finalExt;
    const key = to.toLowerCase();
    const seen = used.get(key) ?? 0;
    used.set(key, seen + 1);
    if (seen) { to = `${name} (${seen + 1})${finalExt}`; used.set(to.toLowerCase(), 1); }
    return { from: f.name, to, changed: to !== f.name, ...(error ? { error } : {}) };
  });
}
