// A small table engine for CSV tools: parse, profile, transform, and write back.
import { analyzeCsv } from "../tabular-data.ts";
import type { CsvOptions, Delimiter } from "../tabular-data.ts";

export type Table = { headers: string[]; rows: string[][] };
export type Parsed = Table & { delimiter: Delimiter; problems: number; firstProblem: string | null };

/** Reads CSV/TSV text into a rectangular table (short rows padded, long rows keep extra cells under new columns). */
export function parseTable(text: string, options: CsvOptions): Parsed {
  const csv = analyzeCsv(text, options);
  const width = Math.max(csv.headers.length, ...csv.rows.map((r) => r.fields.length));
  const headers = Array.from({ length: width }, (_, i) => csv.headers[i] ?? `column_${i + 1}`);
  const rows = csv.rows.map((r) => Array.from({ length: width }, (_, i) => r.fields[i]?.value ?? ""));
  return { headers, rows, delimiter: csv.delimiter, problems: csv.issueCount, firstProblem: csv.issues[0]?.message ?? null };
}

export type WriteOptions = { delimiter: string; quote: "needed" | "all" | "text"; lineEnding: "\n" | "\r\n"; header: boolean; protectFormulas: boolean; bom: boolean };
export const defaultWrite: WriteOptions = { delimiter: ",", quote: "needed", lineEnding: "\n", header: true, protectFormulas: false, bom: false };

const isNumberText = (value: string) => /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value.trim());

/** RFC 4180 output. `protectFormulas` stops spreadsheets from running cells that start with = + - @. */
export function writeTable(table: Table, options: WriteOptions = defaultWrite) {
  const cell = (raw: string) => {
    let value = raw;
    if (options.protectFormulas && /^[=+\-@\t\r]/.test(value) && !isNumberText(value)) value = "'" + value;
    const needs = value.includes(options.delimiter) || /["\r\n]/.test(value) || /^\s|\s$/.test(value);
    const quote = options.quote === "all" || needs || (options.quote === "text" && value !== "" && !isNumberText(value));
    return quote ? `"${value.replace(/"/g, '""')}"` : value;
  };
  const lines = (options.header ? [table.headers, ...table.rows] : table.rows).map((row) => row.map(cell).join(options.delimiter));
  return (options.bom ? "\ufeff" : "") + lines.join(options.lineEnding) + (lines.length ? options.lineEnding : "");
}

// --- Column profiles ---

export type ColumnType = "empty" | "integer" | "number" | "percent" | "currency" | "date" | "boolean" | "text";
const missingValues = new Set(["", "na", "n/a", "null", "nil", "none", "nan", "-", "--", "?", "undefined", "#n/a"]);
export const isMissing = (value: string) => missingValues.has(value.trim().toLowerCase());

/** Reads "1,234.5", "$12", "45%", "(3.2)" as numbers. Returns NaN for anything else. */
export function toNumber(value: string) {
  let v = value.trim();
  if (!v) return NaN;
  let negative = false;
  if (/^\(.*\)$/.test(v)) { negative = true; v = v.slice(1, -1); }
  v = v.replace(/^[$€£¥₹]\s?|\s?[$€£¥₹]$/g, "").replace(/%$/, "");
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(v)) v = v.replace(/,/g, "");
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(v)) return NaN;
  const n = Number(v);
  return negative ? -n : n;
}
const dateLike = /^(\d{4}-\d{1,2}-\d{1,2}([ T]\d{1,2}:\d{2}(:\d{2})?)?|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})$/;
const boolLike = new Set(["true", "false", "yes", "no", "y", "n"]);

export function columnType(values: string[]): ColumnType {
  const present = values.filter((v) => !isMissing(v)).map((v) => v.trim());
  if (!present.length) return "empty";
  const all = (test: (v: string) => boolean) => present.every(test);
  if (all((v) => boolLike.has(v.toLowerCase()))) return "boolean";
  if (all((v) => /^-?\d+$/.test(v.replace(/,/g, "")) && !Number.isNaN(toNumber(v)))) return "integer";
  if (all((v) => /%$/.test(v) && !Number.isNaN(toNumber(v)))) return "percent";
  if (all((v) => /^[($€£¥₹-]|[$€£¥₹]$/.test(v) && !Number.isNaN(toNumber(v))) && present.some((v) => /[$€£¥₹]/.test(v))) return "currency";
  if (all((v) => !Number.isNaN(toNumber(v)))) return "number";
  if (all((v) => dateLike.test(v) && !Number.isNaN(Date.parse(v.replace(/(\d{1,2})[/.](\d{1,2})[/.](\d{4})/, "$3-$2-$1"))))) return "date";
  return "text";
}
export const numeric = (type: ColumnType) => type === "integer" || type === "number" || type === "percent" || type === "currency";

function quantile(sorted: number[], p: number) {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * p, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export type Profile = {
  name: string; index: number; type: ColumnType; count: number; missing: number; unique: number;
  top: [string, number][]; min?: number; max?: number; mean?: number; median?: number; sum?: number; sd?: number; q1?: number; q3?: number;
  outliers?: number; minLength: number; maxLength: number;
};

export function profileColumns(table: Table): Profile[] {
  return table.headers.map((name, index) => {
    const values = table.rows.map((row) => row[index] ?? "");
    const present = values.filter((v) => !isMissing(v));
    const type = columnType(values);
    const counts = new Map<string, number>();
    for (const v of present) counts.set(v, (counts.get(v) ?? 0) + 1);
    const top = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5);
    const lengths = present.map((v) => v.length);
    const profile: Profile = { name, index, type, count: values.length, missing: values.length - present.length, unique: counts.size, top, minLength: lengths.length ? Math.min(...lengths) : 0, maxLength: lengths.length ? Math.max(...lengths) : 0 };
    if (numeric(type)) {
      const nums = present.map(toNumber).filter(Number.isFinite).sort((a, b) => a - b);
      const sum = nums.reduce((a, b) => a + b, 0), mean = sum / nums.length;
      const q1 = quantile(nums, 0.25), q3 = quantile(nums, 0.75), iqr = q3 - q1;
      Object.assign(profile, { min: nums[0], max: nums.at(-1), sum, mean, median: quantile(nums, 0.5), q1, q3,
        sd: nums.length > 1 ? Math.sqrt(nums.reduce((a, b) => a + (b - mean) ** 2, 0) / (nums.length - 1)) : 0,
        outliers: nums.filter((n) => n < q1 - 1.5 * iqr || n > q3 + 1.5 * iqr).length });
    }
    return profile;
  });
}

// --- Transforms ---

export type CleanOptions = { trim: boolean; collapseSpaces: boolean; emptyRows: boolean; emptyColumns: boolean; invisible: boolean; headers: "keep" | "snake" | "title" | "lower"; numbers: boolean; missingAs: string | null };

export function cleanTable(table: Table, o: CleanOptions) {
  const changes = { cells: 0, rows: 0, columns: 0 };
  let rows = table.rows.map((row) => row.map((cell) => {
    let v = cell;
    if (o.invisible) v = v.replace(/[\u200b-\u200f\u2060\ufeff\u00ad]/g, "").replace(/[\u00a0\u2007\u202f]/g, " ");
    if (o.trim) v = v.trim();
    if (o.collapseSpaces) v = v.replace(/\s{2,}/g, " ");
    if (o.numbers && /^\s*[-+(]?[$€£¥₹]?\s?\d{1,3}(,\d{3})+(\.\d+)?\)?\s*$/.test(v)) { const n = toNumber(v); if (Number.isFinite(n)) v = String(n); }
    if (o.missingAs !== null && isMissing(v) && v !== o.missingAs) v = o.missingAs;
    if (v !== cell) changes.cells++;
    return v;
  }));
  let headers = table.headers.map((h) => {
    const base = o.trim ? h.trim() : h;
    if (o.headers === "snake") return base.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_|_$/g, "") || "column";
    if (o.headers === "lower") return base.toLowerCase();
    if (o.headers === "title") return base.toLowerCase().replace(/[_-]+/g, " ").replace(/(^|\s)\p{L}/gu, (m) => m.toUpperCase());
    return base;
  });
  if (o.emptyRows) { const before = rows.length; rows = rows.filter((row) => row.some((c) => c.trim() !== "")); changes.rows = before - rows.length; }
  if (o.emptyColumns) {
    const keep = headers.map((_, i) => rows.some((row) => (row[i] ?? "").trim() !== ""));
    changes.columns = keep.filter((k) => !k).length;
    headers = headers.filter((_, i) => keep[i]); rows = rows.map((row) => row.filter((_, i) => keep[i]));
  }
  return { table: { headers: dedupeHeaders(headers), rows }, changes };
}

/** "name, name" → "name, name_2" so every column has a distinct header. */
export function dedupeHeaders(headers: string[]) {
  const seen = new Map<string, number>();
  return headers.map((h) => { const n = (seen.get(h) ?? 0) + 1; seen.set(h, n); return n === 1 ? h : `${h}_${n}`; });
}

export function findDuplicates(table: Table, options: { columns: number[]; ignoreCase: boolean; trim: boolean }) {
  const cols = options.columns.length ? options.columns : table.headers.map((_, i) => i);
  const key = (row: string[]) => cols.map((i) => { let v = row[i] ?? ""; if (options.trim) v = v.trim(); if (options.ignoreCase) v = v.toLowerCase(); return v; }).join("\u0000");
  const groups = new Map<string, number[]>();
  table.rows.forEach((row, index) => { const k = key(row); groups.set(k, [...(groups.get(k) ?? []), index]); });
  const duplicateGroups = [...groups.values()].filter((g) => g.length > 1);
  const drop = new Set(duplicateGroups.flatMap((g) => g.slice(1)));
  return { groups: duplicateGroups, duplicateRows: drop.size, unique: { headers: table.headers, rows: table.rows.filter((_, i) => !drop.has(i)) }, onlyDuplicates: { headers: table.headers, rows: table.rows.filter((_, i) => duplicateGroups.some((g) => g.includes(i))) } };
}

export type SortKey = { column: number; direction: "asc" | "desc" };
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Stable multi-column sort. Numbers sort as numbers, missing values go last. */
export function sortTable(table: Table, keys: SortKey[]) {
  const types = keys.map((k) => columnType(table.rows.map((r) => r[k.column] ?? "")));
  const indexed = table.rows.map((row, i) => ({ row, i }));
  indexed.sort((a, b) => {
    for (let k = 0; k < keys.length; k++) {
      const { column, direction } = keys[k], x = a.row[column] ?? "", y = b.row[column] ?? "";
      const mx = isMissing(x), my = isMissing(y);
      if (mx || my) { if (mx && my) continue; return mx ? 1 : -1; }
      let cmp = numeric(types[k]) ? toNumber(x) - toNumber(y) : types[k] === "date" ? Date.parse(x) - Date.parse(y) : collator.compare(x, y);
      if (Number.isNaN(cmp)) cmp = collator.compare(x, y);
      if (cmp) return direction === "asc" ? cmp : -cmp;
    }
    return a.i - b.i;
  });
  return { headers: table.headers, rows: indexed.map((x) => x.row) };
}

export type FilterOp = "contains" | "not-contains" | "equals" | "not-equals" | "starts" | "ends" | "gt" | "gte" | "lt" | "lte" | "empty" | "not-empty" | "regex";
export type Filter = { column: number; op: FilterOp; value: string };
export const filterOps: [FilterOp, string][] = [["contains", "contains"], ["not-contains", "doesn’t contain"], ["equals", "is"], ["not-equals", "is not"], ["starts", "starts with"], ["ends", "ends with"], ["gt", ">"], ["gte", "≥"], ["lt", "<"], ["lte", "≤"], ["empty", "is empty"], ["not-empty", "is not empty"], ["regex", "matches regex"]];

export function filterTable(table: Table, filters: Filter[], mode: "all" | "any" = "all") {
  const tests = filters.map((f) => {
    const needle = f.value.toLowerCase(), num = toNumber(f.value);
    let regex: RegExp | null = null;
    if (f.op === "regex") { try { regex = new RegExp(f.value, "i"); } catch { throw new Error(`“${f.value}” isn’t a valid regular expression.`); } }
    return (row: string[]) => {
      const raw = row[f.column] ?? "", v = raw.toLowerCase();
      switch (f.op) {
        case "contains": return v.includes(needle);
        case "not-contains": return !v.includes(needle);
        case "equals": return v.trim() === needle.trim();
        case "not-equals": return v.trim() !== needle.trim();
        case "starts": return v.startsWith(needle);
        case "ends": return v.endsWith(needle);
        case "empty": return isMissing(raw);
        case "not-empty": return !isMissing(raw);
        case "regex": return regex!.test(raw);
        default: {
          const x = toNumber(raw);
          // A number filter never matches text like "N/A".
          if (Number.isFinite(num) && !Number.isFinite(x)) return false;
          const [a, b] =Number.isFinite(x) && Number.isFinite(num) ? [x, num] : [raw, f.value];
          return f.op === "gt" ? a > b : f.op === "gte" ? a >= b : f.op === "lt" ? a < b : a <= b;
        }
      }
    };
  });
  const rows = filters.length ? table.rows.filter((row) => mode === "all" ? tests.every((t) => t(row)) : tests.some((t) => t(row))) : table.rows;
  return { headers: table.headers, rows };
}

/** Splits one column into several by a separator (or fixed character positions). */
export function splitColumn(table: Table, column: number, options: { separator: string; limit: number; names: string[]; keepOriginal: boolean; trim: boolean }) {
  const parts = table.rows.map((row) => {
    const value = row[column] ?? "";
    let pieces = options.separator === "" ? [value] : value.split(options.separator);
    if (options.limit > 0 && pieces.length > options.limit) pieces = [...pieces.slice(0, options.limit - 1), pieces.slice(options.limit - 1).join(options.separator)];
    return options.trim ? pieces.map((p) => p.trim()) : pieces;
  });
  const width = Math.max(1, ...parts.map((p) => p.length));
  const base = table.headers[column];
  const names = Array.from({ length: width }, (_, i) => options.names[i]?.trim() || `${base}_${i + 1}`);
  const headers = [...table.headers.slice(0, column + (options.keepOriginal ? 1 : 0)), ...names, ...table.headers.slice(column + 1)];
  const rows = table.rows.map((row, r) => [...row.slice(0, column + (options.keepOriginal ? 1 : 0)), ...Array.from({ length: width }, (_, i) => parts[r][i] ?? ""), ...row.slice(column + 1)]);
  return { table: { headers: dedupeHeaders(headers), rows }, width };
}

/** Joins columns with a separator, or fills a template like "{first} {last}". Empty values don't leave double separators. */
export function mergeColumns(table: Table, columns: number[], options: { separator: string; template: string; name: string; removeOriginal: boolean; skipEmpty: boolean }) {
  const merged = table.rows.map((row) => {
    if (options.template.trim()) return options.template.replace(/\{([^}]+)\}/g, (_, key: string) => { const i = table.headers.findIndex((h) => h.toLowerCase() === key.trim().toLowerCase()); return i >= 0 ? row[i] ?? "" : `{${key}}`; }).replace(/\s{2,}/g, " ").trim();
    const values = columns.map((i) => row[i] ?? "");
    return (options.skipEmpty ? values.filter((v) => v.trim() !== "") : values).join(options.separator);
  });
  // A template can use any columns, so its result goes at the end; a plain join sits where its first column was.
  const at = columns.length && !options.template.trim() ? Math.min(...columns) : table.headers.length;
  const drop = new Set(options.removeOriginal ? columns : []);
  const headers: string[] = [], rows: string[][] = table.rows.map(() => []);
  table.headers.forEach((h, i) => {
    if (i === at) { headers.push(options.name || "merged"); rows.forEach((row, r) => row.push(merged[r])); }
    if (!drop.has(i)) { headers.push(h); rows.forEach((row, r) => row.push(table.rows[r][i] ?? "")); }
  });
  if (at >= table.headers.length) { headers.push(options.name || "merged"); rows.forEach((row, r) => row.push(merged[r])); }
  return { headers: dedupeHeaders(headers), rows };
}

export type FillStrategy = "value" | "mean" | "median" | "mode" | "previous" | "next" | "drop-rows";
/** Fills (or drops) missing values in the chosen columns. */
export function fillMissing(table: Table, columns: number[], strategy: FillStrategy, value = "") {
  if (strategy === "drop-rows") return { headers: table.headers, rows: table.rows.filter((row) => columns.every((c) => !isMissing(row[c] ?? ""))) };
  const rows = table.rows.map((row) => [...row]);
  for (const c of columns) {
    const present = table.rows.map((r) => r[c] ?? "").filter((v) => !isMissing(v));
    const nums = present.map(toNumber).filter(Number.isFinite).sort((a, b) => a - b);
    const counts = new Map<string, number>(); for (const v of present) counts.set(v, (counts.get(v) ?? 0) + 1);
    const round = (n: number) => String(Math.round(n * 1e6) / 1e6);
    const fill = strategy === "value" ? value : strategy === "mean" ? (nums.length ? round(nums.reduce((a, b) => a + b, 0) / nums.length) : value)
      : strategy === "median" ? (nums.length ? round(quantile(nums, 0.5)) : value) : strategy === "mode" ? ([...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? value) : null;
    if (fill !== null) { for (const row of rows) if (isMissing(row[c] ?? "")) row[c] = fill; continue; }
    const order = strategy === "previous" ? rows : [...rows].reverse();
    let last = "";
    for (const row of order) { if (isMissing(row[c] ?? "")) { if (last) row[c] = last; } else last = row[c]; }
  }
  return { headers: table.headers, rows };
}

/** Plain-text table aligned in columns, or a Markdown table. */
export function prettyTable(table: Table, style: "aligned" | "markdown") {
  // Markdown: escape backslashes first, or a cell like a\|b ends in an escaped backslash and splits in two.
  const esc = (v: string) => style === "markdown" ? v.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\n/g, " ") : v.replace(/\n/g, " ");
  // Measure the text as it will be written (escaped), so padding never goes negative.
  const widths = table.headers.map((h, i) => Math.max([...esc(h)].length, ...table.rows.map((r) => [...esc(r[i] ?? "")].length), style === "markdown" ? 3 : 1));
  const pad = (v: string, i: number) => v + " ".repeat(Math.max(0, widths[i] - [...v].length));
  if (style === "markdown") {
    const line = (cells: string[]) => "| " + cells.map((c, i) => pad(esc(c), i)).join(" | ") + " |";
    return [line(table.headers), "| " + widths.map((w) => "-".repeat(w)).join(" | ") + " |", ...table.rows.map(line)].join("\n") + "\n";
  }
  return [table.headers, table.headers.map((_, i) => "-".repeat(widths[i])), ...table.rows].map((row) => row.map((c, i) => pad(esc(c), i)).join("  ").trimEnd()).join("\n") + "\n";
}
