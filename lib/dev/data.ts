// JSON queries and diffs, text diffs, mock data, and small developer utilities.

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
const isObject = (value: unknown): value is Record<string, Json> => typeof value === "object" && value !== null && !Array.isArray(value);

// ---------- JSONPath (the common subset) ----------

type Step = { kind: "child"; name: string } | { kind: "index"; index: number } | { kind: "wildcard" } | { kind: "descend" } | { kind: "slice"; start?: number; end?: number; step?: number } | { kind: "union"; keys: (string | number)[] } | { kind: "filter"; test: (value: Json) => boolean };

function parseFilter(expression: string): (value: Json) => boolean {
  // Supports @.a.b, comparisons (== != < <= > >= =~), &&, ||, and existence checks.
  const comparisons = expression.split("||").map((group) => group.split("&&").map((part) => {
    const match = /^\s*@((?:\.[\w$-]+|\[['"][^'"]+['"]\]|\[\d+\])*)\s*(==|!=|<=|>=|<|>|=~)?\s*(.*?)\s*$/.exec(part);
    if (!match) throw new Error(`Unsupported filter: ${part.trim()}`);
    const path = [...match[1].matchAll(/\.([\w$-]+)|\[['"]([^'"]+)['"]\]|\[(\d+)\]/g)].map((step) => step[1] ?? step[2] ?? Number(step[3]));
    const read = (value: Json) => path.reduce<Json | undefined>((node, key) => node === undefined || node === null ? undefined : (node as Record<string, Json>)[key as string], value);
    if (!match[2]) return (value: Json) => read(value) !== undefined;
    let expected: unknown = match[3];
    if (match[2] === "=~") { const regex = /^\/(.*)\/([a-z]*)$/.exec(match[3]); const pattern = regex ? new RegExp(regex[1], regex[2]) : new RegExp(match[3]); return (value: Json) => pattern.test(String(read(value) ?? "")); }
    try { expected = JSON.parse(match[3].replace(/^'(.*)'$/, (_, inner: string) => JSON.stringify(inner))); } catch { expected = match[3]; }
    return (value: Json) => {
      const actual = read(value) as unknown;
      switch (match[2]) {
        case "==": return actual === expected;
        case "!=": return actual !== expected;
        case "<": return (actual as number) < (expected as number);
        case "<=": return (actual as number) <= (expected as number);
        case ">": return (actual as number) > (expected as number);
        default: return (actual as number) >= (expected as number);
      }
    };
  }));
  return (value) => comparisons.some((group) => group.every((test) => test(value)));
}

export function parseJsonPath(path: string): Step[] {
  const text = path.trim();
  if (!text.startsWith("$")) throw new Error("A JSONPath starts with $, for example $.store.book[*].title");
  const steps: Step[] = [];
  let i = 1;
  while (i < text.length) {
    if (text.startsWith("..", i)) { steps.push({ kind: "descend" }); i += 2; if (text[i] === "[") continue; }
    else if (text[i] === ".") i++;
    if (text[i] === "[") {
      // indexOf returns -1 when the bracket is missing; check before adding 1, or the loop never advances.
      const filter = text[i + 1] === "?";
      const end = text.indexOf(filter ? ")]" : "]", i);
      if (end < 0) throw new Error(filter ? "A [?( filter isn’t closed with )]." : "A [ isn’t closed.");
      const close = filter ? end + 1 : end;
      const inner = text.slice(i + 1, close).trim();
      i = close + 1;
      if (inner === "*") steps.push({ kind: "wildcard" });
      else if (inner.startsWith("?(")) steps.push({ kind: "filter", test: parseFilter(inner.slice(2, -1)) });
      else if (/^-?\d*:-?\d*(:-?\d+)?$/.test(inner)) { const [start, end, step] = inner.split(":").map((part) => part === "" ? undefined : Number(part)); steps.push({ kind: "slice", start, end, step }); }
      else if (/^-?\d+$/.test(inner)) steps.push({ kind: "index", index: Number(inner) });
      else steps.push({ kind: "union", keys: inner.split(",").map((key) => key.trim()).map((key) => /^-?\d+$/.test(key) ? Number(key) : key.replace(/^['"]|['"]$/g, "")) });
    } else {
      const match = /^(\*|[\w$-]+)/.exec(text.slice(i));
      if (!match) throw new Error(`Unexpected “${text[i]}” at position ${i + 1}.`);
      steps.push(match[1] === "*" ? { kind: "wildcard" } : { kind: "child", name: match[1] });
      i += match[1].length;
    }
  }
  return steps;
}

export type PathMatch = { path: string; value: Json };
const childPath = (path: string, key: string | number) => typeof key === "number" ? `${path}[${key}]` : /^[A-Za-z_$][\w$]*$/.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`;
const children = (node: PathMatch): PathMatch[] => Array.isArray(node.value) ? node.value.map((value, index) => ({ path: childPath(node.path, index), value })) : isObject(node.value) ? Object.entries(node.value).map(([key, value]) => ({ path: childPath(node.path, key), value })) : [];

export function queryJsonPath(input: unknown, path: string): PathMatch[] {
  const root = input as Json;
  let nodes: PathMatch[] = [{ path: "$", value: root }];
  for (const step of parseJsonPath(path)) {
    const next: PathMatch[] = [];
    for (const node of nodes) {
      if (step.kind === "descend") { const all: PathMatch[] = []; const walk = (item: PathMatch) => { all.push(item); children(item).forEach(walk); }; walk(node); next.push(...all); continue; }
      if (step.kind === "wildcard") { next.push(...children(node)); continue; }
      if (step.kind === "filter") { next.push(...children(node).filter((child) => step.test(child.value))); continue; }
      if (step.kind === "child" && isObject(node.value) && step.name in node.value) next.push({ path: childPath(node.path, step.name), value: node.value[step.name] });
      if (Array.isArray(node.value)) {
        const length = node.value.length, list = node.value;
        const at = (index: number) => { const real = index < 0 ? length + index : index; if (real >= 0 && real < length) next.push({ path: childPath(node.path, real), value: list[real] }); };
        if (step.kind === "index") at(step.index);
        if (step.kind === "slice") { const by = step.step ?? 1, start = step.start ?? (by > 0 ? 0 : length - 1), end = step.end ?? (by > 0 ? length : -length - 1); for (let index = start < 0 ? length + start : start; by > 0 ? index < (end < 0 ? length + end : Math.min(end, length)) : index > (end < 0 ? length + end : end); index += by) at(index); }
        if (step.kind === "union") step.keys.forEach((key) => typeof key === "number" && at(key));
      }
      if (step.kind === "union" && isObject(node.value)) for (const key of step.keys) if (typeof key === "string" && key in node.value) next.push({ path: childPath(node.path, key), value: node.value[key] });
    }
    nodes = next;
  }
  return nodes;
}

// ---------- JSON diff ----------

export type JsonChange = { path: string; kind: "added" | "removed" | "changed"; before?: Json; after?: Json };
/** Structural differences between two JSON values; object key order is ignored, array order isn't. */
export function diffJson(before: Json, after: Json, path = "$"): JsonChange[] {
  if (Array.isArray(before) && Array.isArray(after)) {
    const changes: JsonChange[] = [];
    for (let index = 0; index < Math.max(before.length, after.length); index++) {
      if (index >= after.length) changes.push({ path: childPath(path, index), kind: "removed", before: before[index] });
      else if (index >= before.length) changes.push({ path: childPath(path, index), kind: "added", after: after[index] });
      else changes.push(...diffJson(before[index], after[index], childPath(path, index)));
    }
    return changes;
  }
  if (isObject(before) && isObject(after)) {
    const changes: JsonChange[] = [];
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (!(key in after)) changes.push({ path: childPath(path, key), kind: "removed", before: before[key] });
      else if (!(key in before)) changes.push({ path: childPath(path, key), kind: "added", after: after[key] });
      else changes.push(...diffJson(before[key], after[key], childPath(path, key)));
    }
    return changes;
  }
  return JSON.stringify(before) === JSON.stringify(after) ? [] : [{ path, kind: "changed", before, after }];
}

// ---------- Text diff (Myers, by line, with word-level detail) ----------

export type DiffOp = { type: "same" | "add" | "remove"; text: string };
export function diffSequences<T>(a: T[], b: T[], equal: (x: T, y: T) => boolean = (x, y) => x === y): { type: DiffOp["type"]; item: T }[] {
  // Trim the common prefix and suffix first; real edits are usually small.
  let start = 0; while (start < a.length && start < b.length && equal(a[start], b[start])) start++;
  let endA = a.length, endB = b.length; while (endA > start && endB > start && equal(a[endA - 1], b[endB - 1])) { endA--; endB--; }
  const x = a.slice(start, endA), y = b.slice(start, endB), n = x.length, m = y.length, max = n + m;
  const trace: Int32Array[] = [];
  const v = new Int32Array(2 * max + 2);
  outer: for (let d = 0; d <= max; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let i = k === -d || (k !== d && v[k - 1 + max] < v[k + 1 + max]) ? v[k + 1 + max] : v[k - 1 + max] + 1;
      let j = i - k;
      while (i < n && j < m && equal(x[i], y[j])) { i++; j++; }
      v[k + max] = i;
      if (i >= n && j >= m) break outer;
    }
  }
  const middle: { type: DiffOp["type"]; item: T }[] = [];
  let i = n, j = m;
  for (let d = trace.length - 1; d > 0; d--) {
    const vv = trace[d], k = i - j;
    const prevK = k === -d || (k !== d && vv[k - 1 + max] < vv[k + 1 + max]) ? k + 1 : k - 1;
    const prevI = vv[prevK + max], prevJ = prevI - prevK;
    while (i > prevI && j > prevJ) { middle.push({ type: "same", item: x[--i] }); j--; }
    if (i === prevI) middle.push({ type: "add", item: y[--j] }); else middle.push({ type: "remove", item: x[--i] });
  }
  while (i > 0 && j > 0) { middle.push({ type: "same", item: x[--i] }); j--; }
  while (i > 0) middle.push({ type: "remove", item: x[--i] });
  while (j > 0) middle.push({ type: "add", item: y[--j] });
  middle.reverse();
  return [...a.slice(0, start).map((item) => ({ type: "same" as const, item })), ...middle, ...a.slice(endA).map((item) => ({ type: "same" as const, item }))];
}
export function diffLines(before: string, after: string, options: { ignoreWhitespace: boolean; ignoreCase: boolean }) {
  const norm = (line: string) => { let out = options.ignoreWhitespace ? line.replace(/\s+/g, " ").trim() : line; if (options.ignoreCase) out = out.toLowerCase(); return out; };
  return diffSequences(before.split(/\r?\n/), after.split(/\r?\n/), (x, y) => norm(x) === norm(y)).map(({ type, item }) => ({ type, text: item }));
}
export const diffWords = (before: string, after: string) => diffSequences(before.split(/(\s+)/), after.split(/(\s+)/)).map(({ type, item }) => ({ type, text: item }));

// ---------- Mock data ----------

const first = ["Ana", "Ben", "Chloe", "Diego", "Emma", "Farah", "Gabriel", "Hana", "Ivan", "Julia", "Kenji", "Leila", "Mateo", "Nora", "Omar", "Priya", "Quinn", "Rosa", "Sven", "Tara", "Umar", "Vera", "Wei", "Yara", "Zoe"];
const last = ["Silva", "Okafor", "Müller", "García", "Kim", "Nguyen", "Rossi", "Smith", "Kowalski", "Haddad", "Tanaka", "Johnson", "Dubois", "Petrov", "Singh", "Larsen", "Costa", "Novak", "Ali", "Fischer"];
const cities = [["Lisbon", "Portugal"], ["Toronto", "Canada"], ["Osaka", "Japan"], ["Berlin", "Germany"], ["Austin", "USA"], ["Nairobi", "Kenya"], ["Melbourne", "Australia"], ["Bogotá", "Colombia"], ["Seoul", "South Korea"], ["Pune", "India"], ["Oslo", "Norway"], ["Lyon", "France"]];
const streets = ["Oak Street", "Maple Avenue", "Harbor Road", "Station Lane", "Park Way", "Mill Street", "River Drive", "Church Road"];
const companies = ["Northwind", "Bluefin Labs", "Acme Corp", "Brightpath", "Kestrel Systems", "Lumen & Co", "Orbital Foods", "Pinecone Studio", "Quarry Bank", "Tidewater"];
const products = ["Coffee beans", "Desk lamp", "Notebook", "Water bottle", "Headphones", "Backpack", "Keyboard", "Plant pot", "Tea set", "Running shoes"];
const words = "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud".split(" ");

export function seededRandom(seed: number) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
export const mockFieldTypes = {
  id: "Sequential ID", uuid: "UUID", firstName: "First name", lastName: "Last name", fullName: "Full name", email: "Email", username: "Username", phone: "Phone",
  company: "Company", jobTitle: "Job title", street: "Street address", city: "City", country: "Country", zip: "Postal code", latitude: "Latitude", longitude: "Longitude",
  date: "Date", datetime: "Date and time", boolean: "Boolean", integer: "Integer (1–1000)", price: "Price", percent: "Percent", product: "Product", color: "Hex color",
  url: "URL", ip: "IPv4 address", word: "Word", sentence: "Sentence", paragraph: "Paragraph", status: "Status",
} as const;
export type MockType = keyof typeof mockFieldTypes;
export type MockField = { name: string; type: MockType };

export function mockRecords(fields: MockField[], count: number, seed: number) {
  const random = seededRandom(seed);
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];
  const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
  const hex = (length: number) => Array.from({ length }, () => "0123456789abcdef"[int(0, 15)]).join("");
  return Array.from({ length: count }, (_, index) => {
    const person = { first: pick(first), last: pick(last) };
    const place = pick(cities);
    const record: Record<string, string | number | boolean> = {};
    for (const field of fields) {
      const slug = (person.first + "." + person.last).toLowerCase().normalize("NFKD").replace(/[^a-z.]/g, "");
      const value: string | number | boolean = ({
        id: () => index + 1,
        uuid: () => `${hex(8)}-${hex(4)}-4${hex(3)}-${"89ab"[int(0, 3)]}${hex(3)}-${hex(12)}`,
        firstName: () => person.first, lastName: () => person.last, fullName: () => `${person.first} ${person.last}`,
        email: () => `${slug}@example.${pick(["com", "org", "net"])}`, username: () => slug.replace(".", "_") + int(1, 99),
        phone: () => `+1 555 ${String(int(100, 999))} ${String(int(1000, 9999))}`, company: () => pick(companies),
        jobTitle: () => pick(["Engineer", "Designer", "Product Manager", "Data Analyst", "Support Lead", "Marketing Manager", "Accountant", "Researcher"]),
        street: () => `${int(1, 250)} ${pick(streets)}`, city: () => place[0], country: () => place[1], zip: () => String(int(10000, 99999)),
        latitude: () => Number((random() * 180 - 90).toFixed(5)), longitude: () => Number((random() * 360 - 180).toFixed(5)),
        date: () => new Date(Date.UTC(2020, 0, 1) + Math.floor(random() * 6 * 365) * 86400000).toISOString().slice(0, 10),
        datetime: () => new Date(Date.UTC(2020, 0, 1) + Math.floor(random() * 6 * 365 * 86400) * 1000).toISOString().replace(".000", ""),
        boolean: () => random() < 0.5, integer: () => int(1, 1000), price: () => Number((random() * 200 + 1).toFixed(2)), percent: () => int(0, 100),
        product: () => pick(products), color: () => "#" + hex(6), url: () => `https://${pick(companies).toLowerCase().replace(/[^a-z]/g, "")}.example.com/${pick(words)}`,
        ip: () => `${int(1, 223)}.${int(0, 255)}.${int(0, 255)}.${int(1, 254)}`, word: () => pick(words),
        sentence: () => { const text = Array.from({ length: int(6, 12) }, () => pick(words)).join(" "); return text[0].toUpperCase() + text.slice(1) + "."; },
        paragraph: () => Array.from({ length: int(3, 5) }, () => { const text = Array.from({ length: int(6, 12) }, () => pick(words)).join(" "); return text[0].toUpperCase() + text.slice(1) + "."; }).join(" "),
        status: () => pick(["active", "pending", "inactive", "archived"]),
      } as Record<MockType, () => string | number | boolean>)[field.type]();
      record[field.name || field.type] = value;
    }
    return record;
  });
}
export function recordsToCsv(records: Record<string, unknown>[], delimiter = ",") {
  if (!records.length) return "";
  const columns = Object.keys(records[0]);
  const cell = (value: unknown) => { const text = String(value ?? ""); return /[",\n\r]/.test(text) || text.includes(delimiter) ? '"' + text.replace(/"/g, '""') + '"' : text; };
  return [columns.map(cell).join(delimiter), ...records.map((record) => columns.map((column) => cell(record[column])).join(delimiter))].join("\n") + "\n";
}

// ---------- Small utilities ----------

/** User agent details. Browsers freeze parts of the UA string now, so results are best-effort. */
export function parseUserAgent(ua: string) {
  const find = (pattern: RegExp) => pattern.exec(ua)?.[1];
  const browsers: [string, RegExp][] = [["Edge", /Edg(?:e|A|iOS)?\/([\d.]+)/], ["Opera", /OPR\/([\d.]+)/], ["Samsung Internet", /SamsungBrowser\/([\d.]+)/], ["Firefox", /(?:Firefox|FxiOS)\/([\d.]+)/], ["Chrome", /(?:Chrome|CriOS)\/([\d.]+)/], ["Safari", /Version\/([\d.]+).*Safari/]];
  const browser = browsers.find(([, pattern]) => pattern.test(ua));
  const os: [string, string | undefined] = /Windows NT 10/.test(ua) ? ["Windows", "10 or 11"] : /Windows NT ([\d.]+)/.test(ua) ? ["Windows", find(/Windows NT ([\d.]+)/)] : /iPhone|iPad|iPod/.test(ua) ? [/iPad/.test(ua) ? "iPadOS" : "iOS", find(/OS ([\d_]+)/)?.replace(/_/g, ".")] : /Mac OS X/.test(ua) ? ["macOS", find(/Mac OS X ([\d_.]+)/)?.replace(/_/g, ".")] : /Android/.test(ua) ? ["Android", find(/Android ([\d.]+)/)] : /CrOS/.test(ua) ? ["ChromeOS", undefined] : /Linux/.test(ua) ? ["Linux", undefined] : ["Unknown", undefined];
  const engine = /Gecko\/\d+.*Firefox/.test(ua) ? "Gecko" : /AppleWebKit/.test(ua) && !/Chrome|CriOS|Edg/.test(ua) ? "WebKit" : /Chrome|Chromium|Edg|CriOS/.test(ua) ? "Blink" : "Unknown";
  const device = /iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua)) ? "Tablet" : /Mobi|iPhone|Android/.test(ua) ? "Mobile" : /bot|crawl|spider|slurp/i.test(ua) ? "Bot" : "Desktop";
  const bot = /bot|crawl|spider|slurp|curl|wget|python-requests/i.exec(ua)?.[0];
  return { browser: browser ? browser[0] : "Unknown", version: browser ? find(browser[1]) ?? "" : "", os: os[0], osVersion: os[1] ?? "", engine, device, bot: bot ?? "" };
}

/** Parses numbers with 0x/0o/0b prefixes or in a given base; BigInt keeps very large values exact. */
export function parseBase(text: string, base: number | "auto"): bigint {
  let value = text.trim().replace(/[_\s,]/g, "").toLowerCase();
  const negative = value.startsWith("-");
  if (negative) value = value.slice(1);
  let radix = base === "auto" ? 10 : base;
  if (base === "auto" || base === 16 || base === 8 || base === 2) {
    if (value.startsWith("0x")) { radix = 16; value = value.slice(2); }
    else if (value.startsWith("0o")) { radix = 8; value = value.slice(2); }
    else if (value.startsWith("0b")) { radix = 2; value = value.slice(2); }
  }
  const digits = "0123456789abcdefghijklmnopqrstuvwxyz".slice(0, radix);
  if (!value || [...value].some((digit) => !digits.includes(digit))) throw new Error(`“${text.trim()}” isn’t a valid base-${radix} number.`);
  const result = [...value].reduce((sum, digit) => sum * BigInt(radix) + BigInt(digits.indexOf(digit)), BigInt(0));
  return negative ? -result : result;
}
export function baseReport(input: string, base: number | "auto", group: boolean) {
  const g = (text: string, size: number) => group ? text.replace(new RegExp(`\\B(?=(.{${size}})+$)`, "g"), size === 3 ? "," : "_") : text;
  return input.split("\n").filter((line) => line.trim()).map((line) => {
    const value = parseBase(line, base);
    const sign = value < BigInt(0) ? "-" : "", abs = value < BigInt(0) ? -value : value;
    const rows = [["Decimal", sign + g(abs.toString(10), 3)], ["Hex", sign + "0x" + g(abs.toString(16).toUpperCase(), 4)], ["Octal", sign + "0o" + abs.toString(8)], ["Binary", sign + "0b" + g(abs.toString(2), 4)], ["Base 36", sign + abs.toString(36)]];
    if (abs <= BigInt(0xffffffff)) rows.push(["Bits needed", String(abs.toString(2).length)]);
    return rows.map(([label, value2]) => `${label.padEnd(12)}${value2}`).join("\n");
  }).join("\n\n");
}

export function unicodeReport(input: string) {
  const categories: [string, RegExp][] = [["Uppercase letter", /\p{Lu}/u], ["Lowercase letter", /\p{Ll}/u], ["Letter", /\p{L}/u], ["Digit", /\p{Nd}/u], ["Number", /\p{N}/u], ["Space", /\p{Zs}/u], ["Control", /\p{Cc}/u], ["Format (invisible)", /\p{Cf}/u], ["Combining mark", /\p{M}/u], ["Punctuation", /\p{P}/u], ["Currency symbol", /\p{Sc}/u], ["Math symbol", /\p{Sm}/u], ["Emoji", /\p{Extended_Pictographic}/u], ["Symbol", /\p{S}/u]];
  const chars = Array.from(input).slice(0, 500);
  const rows = chars.map((char) => {
    const code = char.codePointAt(0)!;
    const utf8 = Array.from(new TextEncoder().encode(char), (byte) => byte.toString(16).toUpperCase().padStart(2, "0")).join(" ");
    const utf16 = Array.from({ length: char.length }, (_, index) => char.charCodeAt(index).toString(16).toUpperCase().padStart(4, "0")).join(" ");
    const kind = categories.find(([, pattern]) => pattern.test(char))?.[0] ?? "Other";
    const shown = /\p{Cc}|\p{Cf}|\p{Zs}|\p{M}/u.test(char) ? "◌" + (/\p{M}/u.test(char) ? char : "") : char;
    return `${shown}\tU+${code.toString(16).toUpperCase().padStart(4, "0")}\t${kind}\tUTF-8: ${utf8}\tUTF-16: ${utf16}\t&#${code};`;
  });
  const graphemes = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(input)].length;
  return `${Array.from(input).length} code points · ${graphemes} visible characters · ${input.length} UTF-16 units · ${new TextEncoder().encode(input).length} UTF-8 bytes${chars.length < Array.from(input).length ? " (showing the first 500)" : ""}\n\n${rows.join("\n")}`;
}

const invisibles: Record<string, string> = { "\u00a0": "⍽NBSP", "\u200b": "⟨ZWSP⟩", "\u200c": "⟨ZWNJ⟩", "\u200d": "⟨ZWJ⟩", "\u2060": "⟨WJ⟩", "\ufeff": "⟨BOM⟩", "\u00ad": "⟨SHY⟩", "\u2028": "⟨LS⟩", "\u2029": "⟨PS⟩", "\u202f": "⍽NNBSP", "\u2009": "⍽THIN", "\u3000": "⍽IDEO" };
/** Makes whitespace and invisible characters visible: · space, → tab, ¶ line end, and labels for the rest. */
export function visualizeWhitespace(input: string) {
  const counts = new Map<string, number>();
  const add = (name: string) => counts.set(name, (counts.get(name) ?? 0) + 1);
  const out = input.replace(/\r\n|[\r\n\t \u00a0\u200b\u200c\u200d\u2060\ufeff\u00ad\u2028\u2029\u202f\u2009\u3000]/g, (char) => {
    if (char === " ") { add("Spaces"); return "·"; }
    if (char === "\t") { add("Tabs"); return "→   "; }
    if (char === "\r\n") { add("Windows line endings (CRLF)"); return "␍¶\n"; }
    if (char === "\n") { add("Line endings (LF)"); return "¶\n"; }
    if (char === "\r") { add("Old Mac line endings (CR)"); return "␍\n"; }
    add(invisibles[char].replace(/[⍽⟨⟩]/g, "") + " (invisible)");
    return invisibles[char];
  });
  const trailing = input.split(/\r?\n/).filter((line) => /[ \t]+$/.test(line)).length;
  if (trailing) counts.set("Lines with trailing whitespace", trailing);
  const summary = [...counts].map(([name, count]) => `${name}: ${count}`).join("\n");
  return (summary || "No whitespace found.") + "\n\n" + out;
}

/** chmod: octal digits ⇄ symbolic rwx, including setuid, setgid, and sticky bits. */
export function chmodFromOctal(octal: string) {
  const digits = octal.trim().replace(/^0o?/, "");
  if (!/^[0-7]{3,4}$/.test(digits)) throw new Error("Use three or four octal digits, like 755 or 4755.");
  const [special, ...modes] = digits.length === 4 ? [...digits].map(Number) : [0, ...[...digits].map(Number)];
  const rwx = modes.map((mode) => [mode & 4 ? "r" : "-", mode & 2 ? "w" : "-", mode & 1 ? "x" : "-"]);
  if (special & 4) rwx[0][2] = rwx[0][2] === "x" ? "s" : "S";
  if (special & 2) rwx[1][2] = rwx[1][2] === "x" ? "s" : "S";
  if (special & 1) rwx[2][2] = rwx[2][2] === "x" ? "t" : "T";
  return { special, modes, symbolic: rwx.map((part) => part.join("")).join("") };
}
export function chmodFromSymbolic(symbolic: string) {
  const text = symbolic.trim().replace(/^[-dlbcps]/, (char) => symbolic.trim().length === 10 ? "" : char);
  if (!/^([r-][w-][xsS-]){2}[r-][w-][xtT-]$/.test(text)) throw new Error("Use nine characters like rwxr-xr-x.");
  let special = 0;
  const modes = [0, 1, 2].map((group) => {
    const [r, w, x] = text.slice(group * 3, group * 3 + 3);
    if (/[sS]/.test(x) && group < 2) special |= group === 0 ? 4 : 2;
    if (/[tT]/.test(x) && group === 2) special |= 1;
    return (r === "r" ? 4 : 0) + (w === "w" ? 2 : 0) + (/[xst]/.test(x) ? 1 : 0);
  });
  return { special, modes, octal: (special ? String(special) : "") + modes.join("") };
}

/** "Fix login button on Safari" + JIRA-123 → fix/JIRA-123-fix-login-button-on-safari */
export function branchName(input: string, options: { prefix: string; ticket: string; separator: string; maxLength: number; lowercase: boolean }) {
  return input.split("\n").filter((line) => line.trim()).map((line) => {
    let slug = line.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/['’]/g, "").replace(/[^A-Za-z0-9]+/g, options.separator).replace(new RegExp(`^\\${options.separator}+|\\${options.separator}+$`, "g"), "");
    if (options.lowercase) slug = slug.toLowerCase();
    const ticket = options.ticket.trim().replace(/\s+/g, "-");
    let name = (options.prefix ? options.prefix.replace(/\/?$/, "/") : "") + (ticket ? ticket + options.separator : "") + slug;
    if (options.maxLength && name.length > options.maxLength) name = name.slice(0, options.maxLength).replace(new RegExp(`\\${options.separator}[^\\${options.separator}]*$`), "") || name.slice(0, options.maxLength);
    // Git refuses names ending in "." or ".lock", or containing "..".
    return name.replace(/\.+$/, "").replace(/\.lock$/, "").replace(/\.\./g, ".");
  }).join("\n");
}

export const commitTypes = [["feat", "A new feature"], ["fix", "A bug fix"], ["docs", "Documentation only"], ["style", "Formatting, no code change"], ["refactor", "Code change that neither fixes a bug nor adds a feature"], ["perf", "A performance improvement"], ["test", "Adding or fixing tests"], ["build", "Build system or dependencies"], ["ci", "CI configuration"], ["chore", "Other changes that don’t touch src or tests"], ["revert", "Reverts a previous commit"]] as const;
export function conventionalCommit(options: { type: string; scope: string; breaking: boolean; subject: string; body: string; breakingNote: string; issues: string }) {
  const header = `${options.type}${options.scope.trim() ? `(${options.scope.trim()})` : ""}${options.breaking ? "!" : ""}: ${options.subject.trim()}`;
  const parts = [header];
  if (options.body.trim()) parts.push(options.body.trim());
  const footers: string[] = [];
  if (options.breaking && options.breakingNote.trim()) footers.push(`BREAKING CHANGE: ${options.breakingNote.trim()}`);
  for (const issue of options.issues.split(/[,\s]+/).filter(Boolean)) footers.push(`Refs: ${issue.startsWith("#") || /^[A-Z]+-\d+$/.test(issue) ? issue : "#" + issue}`);
  if (footers.length) parts.push(footers.join("\n"));
  const problems: string[] = [];
  if (!options.subject.trim()) problems.push("Write a short description.");
  if (header.length > 72) problems.push(`The first line is ${header.length} characters; keep it under 72.`);
  if (/\.$/.test(options.subject.trim())) problems.push("Leave off the period at the end of the description.");
  if (/^[A-Z]/.test(options.subject.trim())) problems.push("Descriptions usually start lowercase.");
  return { message: parts.join("\n\n") + "\n", problems };
}

/** A classic hex dump: offset, 16 bytes in hex, and the printable ASCII. */
export function hexDumpLines(bytes: Uint8Array, start: number, count: number, width = 16) {
  const lines: { offset: string; hex: string; ascii: string }[] = [];
  for (let line = 0; line < count; line++) {
    const at = start + line * width;
    if (at >= bytes.length) break;
    const row = bytes.subarray(at, Math.min(at + width, bytes.length));
    const hex = Array.from(row, (byte) => byte.toString(16).padStart(2, "0")).join(" ").padEnd(width * 3 - 1);
    lines.push({ offset: at.toString(16).padStart(8, "0"), hex: hex.slice(0, 23) + " " + hex.slice(23), ascii: Array.from(row, (byte) => byte >= 0x20 && byte < 0x7f ? String.fromCharCode(byte) : ".").join("") });
  }
  return lines;
}

const signatures: [string, number[], number?][] = [["PNG image", [0x89, 0x50, 0x4e, 0x47]], ["JPEG image", [0xff, 0xd8, 0xff]], ["GIF image", [0x47, 0x49, 0x46, 0x38]], ["PDF document", [0x25, 0x50, 0x44, 0x46]], ["ZIP archive (also DOCX, XLSX, APK, JAR)", [0x50, 0x4b, 0x03, 0x04]], ["GZIP archive", [0x1f, 0x8b]], ["WebAssembly module", [0x00, 0x61, 0x73, 0x6d]], ["ELF executable", [0x7f, 0x45, 0x4c, 0x46]], ["Windows executable", [0x4d, 0x5a]], ["RIFF (WebP, WAV, AVI)", [0x52, 0x49, 0x46, 0x46]], ["MP3 audio (ID3)", [0x49, 0x44, 0x33]], ["7-Zip archive", [0x37, 0x7a, 0xbc, 0xaf]], ["SQLite database", [0x53, 0x51, 0x4c, 0x69, 0x74, 0x65]], ["UTF-8 text with BOM", [0xef, 0xbb, 0xbf]], ["MP4 / MOV video", [0x66, 0x74, 0x79, 0x70], 4]];
export function detectFileType(bytes: Uint8Array) {
  return signatures.find(([, magic, offset = 0]) => magic.every((byte, index) => bytes[offset + index] === byte))?.[0] ?? null;
}

/** Splits tabular input (CSV, TSV, or JSON array) into rows for SQL INSERT generation. */
export function rowsFromTable(input: string): Record<string, unknown>[] {
  const text = input.trim();
  if (/^[[{]/.test(text)) { const value = JSON.parse(text); return Array.isArray(value) ? value : [value]; }
  const delimiter = text.split("\n")[0].includes("\t") ? "\t" : text.split("\n")[0].includes(";") && !text.split("\n")[0].includes(",") ? ";" : ",";
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  const split = (line: string) => { const cells: string[] = []; let cell = "", quoted = false; for (let i = 0; i < line.length; i++) { const char = line[i]; if (quoted) { if (char === '"' && line[i + 1] === '"') { cell += '"'; i++; } else if (char === '"') quoted = false; else cell += char; } else if (char === '"') quoted = true; else if (char === delimiter) { cells.push(cell); cell = ""; } else cell += char; } cells.push(cell); return cells.map((value) => value.trim()); };
  const headers = split(lines[0]);
  return lines.slice(1).map((line) => { const cells = split(line); return Object.fromEntries(headers.map((header, index) => { const value = cells[index] ?? ""; return [header, value === "" ? null : /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : /^(true|false)$/i.test(value) ? value.toLowerCase() === "true" : value]; })); });
}
